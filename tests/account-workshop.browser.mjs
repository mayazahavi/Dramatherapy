import { joinChild } from './join-child.mjs';
import { openStageTool } from './stage-tools.mjs';
// The browser uses the QA frontend only. Socket traffic goes to a new in-memory
// backend with generated credentials, no database connection and no media provider.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
const secret = (n) => randomBytes(n).toString('base64url');
const people = ['מטפלת א', 'מטפלת ב'].map((name) => ({
  key: secret(32),
  name,
  username: 'qa_' + randomBytes(8).toString('hex') + '@example.invalid',
  password: secret(25),
}));
const webPort = process.env.STAGE_TEST_WEB || '4312';
assert.match(webPort, /^(4310|4312|4410|4420)$/);
const base = 'http://127.0.0.1:' + webPort;
const port = await new Promise((ok, fail) => {
  const tcp = createServer().once('error', fail);
  tcp.listen(0, '127.0.0.1', () => {
    const n = tcp.address().port;
    tcp.close(() => ok(n));
  });
});
const backend = spawn(
  process.execPath,
  ['--import', 'tsx', fileURLToPath(new URL('../server/src/main.ts', import.meta.url))],
  {
    cwd: fileURLToPath(new URL('../server/', import.meta.url)),
    env: {
      PATH: process.env.PATH,
      STAGE_STAFF_KEY: people[0].key,
      STAGE_STAFF_KEY_2: people[1].key,
      STAGE_PORT: String(port),
      STAGE_DEV_WEB_PORT: webPort,
      STAGE_TRIAL_SUMMARY: 'yes',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  },
);
const ready = new Promise((ok, fail) => {
  const timer = setTimeout(() => fail(Error('Isolated test server did not start')), 15000);
  backend.once('exit', () => {
    clearTimeout(timer);
    fail(Error('Isolated test server exited'));
  });
  backend.stdout.on('data', (data) => {
    if (data.toString().includes('Stage server ready')) {
      clearTimeout(timer);
      ok();
    }
  });
});
const bin = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const failures = [];
let browser,
  step = 'setup';
async function page() {
  const c = await browser.newContext({ viewport: { width: 1366, height: 768 }, locale: 'he-IL' });
  const p = await c.newPage();
  p.setDefaultTimeout(11000);
  await p.route('**/socket.io/**', async (route) => {
    const url = new URL(route.request().url());
    assert.equal(url.origin, base);
    url.port = String(port);
    await route.continue({ url: url.href });
  });
  await p.addInitScript((target) => {
    const Native = window.WebSocket;
    window.WebSocket = class LocalOnlySocket extends Native {
      constructor(url, ...args) {
        const endpoint = new URL(url, location.href);
        if (endpoint.hostname !== '127.0.0.1') throw Error('Non-local test socket blocked');
        if (endpoint.pathname === '/socket.io/') endpoint.port = String(target);
        super(endpoint.href, ...args);
      }
    };
  }, port);
  p.on('pageerror', () => failures.push(step));
  return p;
}
const button = (p, name) => p.getByRole('button', { name, exact: true });
const click = (p, text) => button(p, text).click();
const actor = (p, name) =>
  p.locator('.actor').filter({ has: p.locator('.actor-name bdi', { hasText: name }) });
const panel = async (p, name) => {
  const side = p.locator('.dt-side');
  if (await button(side, 'חזרה לתפריט').isVisible()) await click(side, 'חזרה לתפריט');
  await click(side, name);
  return side;
};
async function establish(p, user) {
  await p.goto(base);
  await click(p, 'כניסת מטפלות');
  await p.getByText('כלי פיתוח', { exact: true }).click();
  await click(p, 'הפעלת חשבון מנחה');
  await p.getByLabel('קוד הזמנה').fill(user.key);
  await p.getByLabel('כתובת דוא״ל').fill(user.username);
  await p.getByLabel('סיסמה', { exact: true }).fill(user.password);
  await click(p, 'הפעלת חשבון');
  await p.getByText('החשבון הופעל. אפשר להתחבר.', { exact: true }).waitFor();
}
async function credentials(p, u) {
  await p.getByLabel('כתובת דוא״ל').fill(u.username);
  await p.getByLabel('סיסמה', { exact: true }).fill(u.password);
}
async function checkFaces(p, n) {
  await p.waitForFunction((count) => document.querySelectorAll('.actor .face').length === count, n);
  await delay(720);
  const stats = await p.evaluate(() => {
    const faces = Array.from(document.querySelectorAll('.actor .face'), (e) =>
      e.getBoundingClientRect(),
    );
    const stage = document.querySelector('.theater').getBoundingClientRect();
    let contacts = 0,
      overflow = 0;
    for (const [i, a] of faces.entries()) {
      if (a.left < stage.left || a.right > stage.right || a.top < stage.top || a.bottom > stage.bottom)
        overflow++;
      for (const b of faces.slice(i + 1)) {
        if (
          Math.hypot(a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height / 2 - b.y - b.height / 2) <
          (a.width + b.width) / 2 - 1
        )
          contacts++;
      }
    }
    return { contacts, overflow };
  });
  assert.deepEqual(stats, { contacts: 0, overflow: 0 });
}
async function run() {
  try {
    await ready;
    browser = await chromium.launch({
      executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(bin) ? bin : undefined),
      headless: true,
      args: [
        '--use-fake-device-for-media-stream',
        '--autoplay-policy=no-user-gesture-required',
        '--disable-background-timer-throttling',
        '--disable-backgrounding-occluded-windows',
      ],
    });
    const host = await page(),
      co = await page();
    step = 'account activation';
    await establish(host, people[0]);
    await establish(co, people[1]);
    step = 'independent username and password login';
    await credentials(host, people[0]);
    await click(host, 'התחברות');
    await host.getByRole('button', { name: /יצירת מפגש טיפולי חדש/ }).click();
    await host.getByLabel('כינוי').fill(people[0].name);
    await click(host, 'שתי מטפלות');
    await click(host, 'המשך להרשאות');
    assert.ok(await host.getByRole('switch', { name: 'פעילויות חימום' }).isChecked());
    assert.ok(await host.getByRole('switch', { name: 'יצירת רקעים וציור' }).isChecked());
    assert.ok(await host.getByRole('switch', { name: 'שימוש באביזרים' }).isChecked());
    await click(host, 'יצירת מפגש');
    await click(host, 'שיתוף קישור');
    const guestLink = await host.getByRole('link', { name: 'פתיחת חלון משתתף' }).getAttribute('href');
    await host.keyboard.press('Escape');
    await host.getByRole('button', { name: /הזמנת מטפלת נוספת/ }).click();
    await click(host, 'שיתוף קישור למטפלת');
    const coLink = await host
      .getByRole('link', { name: 'פתיחת חלון למטפלת נוספת' })
      .getAttribute('href');
    assert.ok(coLink.startsWith(base + '/#joinHost=') && guestLink.startsWith(base + '/#join='));
    await host.keyboard.press('Escape');
    await host.keyboard.press('Escape');
    await click(host, 'המשך להכנת המפגש');
    await co.goto(coLink);
    await credentials(co, people[1]);
    await co.getByLabel('כינוי').fill(people[1].name);
    await click(co, 'כניסה כמטפלת נוספת');
    await button(co, 'התחלת המפגש').waitFor();
    assert.ok(!co.url().includes('invitation='));
    step = 'concurrent meeting edits cannot silently overwrite each other';
    for (const actor of [host, co]) {
      await click(actor, 'חזרה להזמנה');
      await actor.getByRole('button', { name: /חזרה לעריכה/ }).click();
      assert.equal(await button(actor, 'מטפלת אחת').isDisabled(), true);
    }
    await host.getByLabel('שם המפגש').fill('טיוטה מקומית');
    await co.getByLabel('שם המפגש').fill('מפגש משותף');
    await click(co, 'המשך להרשאות');
    assert.equal(await co.getByRole('switch', { checked: true }).count(), 8);
    await click(co, 'שמירת השינויים');
    await click(host, 'חזרה למפגש המעודכן');
    await host.getByRole('button', { name: /חזרה לעריכה/ }).click();
    assert.equal(await host.getByLabel('שם המפגש').inputValue(), 'מפגש משותף');
    await click(host, 'חזרה');
    for (const actor of [host, co]) await click(actor, 'המשך להכנת המפגש');
    step = 'lobby admissions for seven guests';
    const guests = [];
    for (let i = 0; i < 7; i++) {
      const p = await page();
      guests.push(p);
      await p.goto(guestLink);
      await joinChild(p, 'משתתף ' + (i + 1));
      await p.getByRole('heading', { name: 'ממתינים לאישור' }).waitFor();
      assert.equal(await p.locator('.actor').count(), 0);
      await click(i % 2 ? co : host, 'אישור כניסה');
      await p.getByRole('heading', { name: 'הכניסה אושרה' }).waitFor();
    }
    step = 'nine people in a circle';
    await click(co, 'התחלת המפגש');
    await checkFaces(host, 9);
    const [lead, helper, shadow] = guests;
    for (const page of [lead, helper, shadow]) {
      await page.locator('.shared-studio').waitFor();
      assert.equal(await page.locator('.dt-side,.dt-time,.dt-menu').count(), 0);
    }
    step = 'both facilitators can open a live report only after all seven guests agree';
    for (const staff of [host, co]) await click(staff.locator('.dt-top'), 'סיכום');
    await host.getByLabel(/המפגש מיועד לבדיקה/).check();
    await click(host, 'בקשת הסכמה מהקבוצה');
    for (const guest of guests.slice(1)) await click(guest.locator('.session-notice'), 'כן');
    for (const staff of [host, co]) {
      await button(staff, 'סיכום · ממתינים').waitFor();
      assert.equal(await staff.locator('.session-roster').count(), 0);
    }
    await click(lead.locator('.session-notice'), 'כן');
    for (const staff of [host, co]) {
      const roster = staff.locator('.session-roster');
      await roster.waitFor();
      assert.equal(await roster.locator('li').count(), 9);
      await staff.getByLabel('הצגת שמות החדר ברשימה').check();
      for (const person of people)
        await roster.getByText(person.name, { exact: true }).waitFor();
      assert.equal(await roster.locator('bdi').count(), 9);
    }
    for (const guest of guests)
      assert.equal(await guest.locator('.session-toggle,.session-report').count(), 0);
    await click(helper.locator('.session-notice'), 'הפסקת הסיכום');
    for (const staff of [host, co]) {
      await staff.locator('.session-roster').waitFor({ state: 'hidden' });
      await click(staff.locator('.dt-top'), 'סיכום');
    }
    console.log('PASS direct summary for two facilitators, seven consents, display names and withdrawal');
    step = 'warm-up and shared ball';
    const ribbon = await panel(host, 'פעילויות חימום');
    const chest = host.locator('.room-chest');
    const warmup = chest.locator('.chest-settings');
    for (const [activity, verb] of [['משחק כדור', 'מסירת הכדור'], ['העברת חפץ דמיוני', 'העברת החפץ']]) {
      step = 'participant round trip: ' + activity;
      await click(chest, activity);
      await co.locator('.passing-item').waitFor();
      await click(chest, 'אפשרויות מסירה');
      const mode = warmup.getByLabel('סדר העברה');
      assert.equal(await mode.inputValue(), 'free');
      const pick = 'בחירה למסירה אל ';
      await host.locator('.actor.facilitator[data-turn][data-local]').waitFor();
      await warmup.getByLabel('למי להעביר?', {exact:true}).selectOption({label:'משתתף 1'});
      await click(warmup, verb);
      const target = button(lead, pick + 'משתתף 2');
      await target.waitFor();
      assert.equal(await helper.locator('.pass-target').count(), 0);
      await mode.selectOption('guided');
      await button(lead, 'ביטול בחירה').waitFor({ state: 'hidden' });
      await lead.getByText(/המטפלת בוחרת למי להעביר/).waitFor();
      await mode.selectOption('free');
      await target.waitFor();
      assert.equal(await button(lead, 'ביטול בחירה').count(), 0);
      await target.click();
      await click(helper, pick + 'משתתף 1');
      await target.waitFor();
      await click(ribbon, 'עצירת חימום');
      await target.waitFor({ state: 'hidden' });
      await click(ribbon, 'המשך חימום');
      await target.waitFor();
      await click(warmup, verb);
      await target.waitFor({ state: 'hidden' });
      await click(chest, 'סגירה');
      await click(chest, 'ארגז אביזרים');
      await click(chest, 'החזרה לארגז');
      await co.locator('.passing-item').waitFor({ state: 'hidden' });
    }
    step = 'the facilitator can still revoke and restore default props for just one child';
    const practice = await panel(host, 'מעבר לבמה');
    await host.locator('.theater.performing').waitFor();
    const kit = (p) => button(p.locator('.child-stage-tools'), 'ארגז אביזרים');
    await kit(lead).waitFor();
    await kit(helper).waitFor();
    for (const enabled of [true, false]) {
      await click(host, 'פעולות מהירות עבור משתתף 1');
      const quick = host.locator('.stage-direct');
      await quick.getByText('הרשאות לבחירה').click();
      const props = quick.getByLabel('שימוש באביזרים', { exact: true });
      assert.equal(await props.isChecked(), enabled);
      await props.click();
      await quick.waitFor({ state: 'hidden' });
      await kit(lead).waitFor({ state: enabled ? 'hidden' : 'visible' });
      assert.ok(await kit(helper).isVisible());
    }
    step = 'real volunteers can withdraw and cannot cast through the practice tools';
    await openStageTool(host, 'התנדבות לסיפור וכלי תרגול');
    await click(practice, 'פתיחת כלי המפגש');
    await practice.locator('.workshop-panel select').first().selectOption('scene');
    await click(lead, 'השתתפות');
    await click(lead, 'אני רוצה להציע סיפור');
    const volunteers = practice.getByText(/התנדבו.*משתתף 1/);
    await volunteers.waitFor();
    assert.equal(await button(practice, 'בחירת מספר הסיפור').count(), 0);
    assert.equal(await button(lead, 'בחירת שחקן מסייע').count(), 0);
    assert.equal(
      await helper
        .locator('.workshop-panel')
        .getByText(/התנדבו/)
        .count(),
      0,
    );
    await click(lead, 'ביטול ההתנדבות');
    await volunteers.waitFor({ state: 'hidden' });
    await click(lead, 'אני רוצה להציע סיפור');
    await volunteers.waitFor();
    step = 'two actors and seven observers';
    await openStageTool(host, 'הכנת תפקידים מראש');
    const roles = host.locator('.dt-side');
    await roles.getByLabel('תפקיד בסצנה 1').fill('מורה');
    await roles.getByLabel('תפקיד בסצנה 2').fill('תלמידה');
    await roles.getByRole('combobox', { name: /תפאורה/ }).selectOption('garden');
    await click(roles, 'התחלת משחק ופתיחת במה');
    await co.locator('.backdrop.garden').waitFor();
    await co.locator('.actor.onstage').nth(1).waitFor();
    await lead.locator('.workshop-panel').waitFor({ state: 'hidden' });
    await checkFaces(host, 9);
    for (const page of [host, co, lead, helper, shadow]) {
      await page.locator('.actor.onstage').nth(1).waitFor();
      assert.equal(await page.locator('.actor.seated .audience-cushion').count(), 7);
      assert.equal(await page.locator('.actor.onstage .audience-cushion').count(), 0);
    }
    for (const p of [lead, helper])
      if (!(await p.locator('.dt-side').isVisible())) await click(p, 'התפקיד שלי');
    step = 'role swap requires participant and host consent';
    await click(lead, 'בקשת החלפת תפקידים');
    await button(roles, 'אישור החלפה').waitFor();
    await click(helper, 'לא להחליף');
    await button(roles, 'אישור החלפה').waitFor({ state: 'hidden' });
    await click(lead, 'בקשת החלפת תפקידים');
    await click(roles, 'אישור החלפה');
    await click(helper, 'כן, להחליף');
    await actor(co, 'משתתף 1').getByText('תלמידה', { exact: true }).waitFor();
    step = 'facilitator drags an audience member into a live double without dialogs';
    await panel(co, 'הכפיל');
    const face = actor(co, 'משתתף 3').locator('.face');
    const zone = co.locator('.double-drop').first();
    const from = await face.boundingBox();
    await co.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await co.mouse.down();
    await co.mouse.move(from.x + from.width / 2, from.y - 12, { steps: 4 });
    await zone.waitFor();
    const dest = await zone.boundingBox();
    await co.mouse.move(dest.x + dest.width / 2, dest.y + dest.height / 2, { steps: 10 });
    await co.mouse.up();
    await shadow.locator('.double-player[data-self]').waitFor();
    await lead.locator('.double-player').waitFor();
    assert.equal(await button(shadow, 'בקשה שממתינה לאישור שלך').count(), 0);
    await click(shadow, 'כפיל פעיל');
    await click(shadow, 'סיום הכפיל');
    await host.locator('.double-player').waitFor({ state: 'detached' });
    if (await button(shadow, 'סגירת החלונית').isVisible()) await click(shadow, 'סגירת החלונית');
    step = 'participant draws on a shared background in an authenticated room';
    const artist = guests[3];
    await click(artist, 'הכלים שלי');
    await click(artist.locator('#child-panel'), 'רקע');
    await click(artist.locator('#child-panel'), 'יצירת רקע');
    const pad = artist.locator('.scene-inset .direct-stage-pad');
    await pad.waitFor();
    for (const shape of ['קו','מלבן','אליפסה']) {
      await click(artist, shape);
      const rect = await pad.boundingBox();
      await artist.mouse.move(rect.x + rect.width * 0.3, rect.y + rect.height * 0.27);
      await artist.mouse.down();
      await artist.mouse.move(rect.x + rect.width * 0.56, rect.y + rect.height * 0.54);
      await artist.mouse.up();
      await host.locator('.scene-inset > canvas').first().waitFor();
      await click(artist, 'החזרת הקו האחרון שלי');
      await host.locator('.scene-inset > canvas').first().waitFor({state:'detached'});
    }
    await click(artist, 'סיימתי');
    console.log('PASS non-demo facilitator drag, participant exit and shared background shapes');
    step = 'double consent';
    await click(shadow, 'הצטרפות ככפיל');
    await click(shadow, 'בקשה להצטרף ככפיל');
    await button(roles, 'אישור כפיל').waitFor();
    await click(lead, 'לא לצרף');
    await button(roles, 'אישור כפיל').waitFor({ state: 'hidden' });
    await click(shadow, 'בקשה להצטרף ככפיל');
    await click(roles, 'אישור כפיל');
    await click(lead, 'כן, אפשר להצטרף');
    await co.locator('.double-player').waitFor();
    await click(shadow, 'סיום הכפיל');
    await host.locator('.double-player').waitFor({ state: 'hidden' });
    step = 'lead withdraws a role invitation';
    await roles.getByLabel('בימוי בידי בעל הסיפור').click();
    await lead.getByLabel('למי להציע?').selectOption({ label: 'משתתף 3' });
    await lead.getByLabel('התפקיד המוצע').fill('חבר');
    await click(lead, 'שליחת הצעה');
    if (!(await shadow.locator('.dt-side').isVisible())) await click(shadow, 'בקשה שממתינה לאישור שלך');
    await button(shadow, 'כן, להצטרף').waitFor();
    await click(lead, 'ביטול ההצעה');
    await button(shadow, 'כן, להצטרף').waitFor({ state: 'hidden' });
    step = 'empty chair and sharing';
    await openStageTool(co, 'הגדרות הכיסא הריק');
    const chair = co.locator('.dt-side');
    await chair.getByLabel('מי יושב בכיסא?').fill('חבר');
    await click(chair, 'הוספת כיסא');
    await lead.locator('.physical-chair').waitFor();
    await click(chair, 'הסרת הכיסא');
    await lead.locator('.physical-chair').waitFor({ state: 'hidden' });
    await panel(host, 'שיתוף וסגירה');
    await helper.getByText('מעגל שיתוף', { exact: true }).waitFor();
    await helper.locator('.actor.onstage').first().waitFor({ state: 'hidden' });
    assert.equal(await helper.locator('.audience-cushion').count(), 0);
    step = 'cohost exit and resume';
    await click(co, 'יציאה מהמפגש');
    await click(co, 'אישור יציאה');
    await button(co, 'חזרה למפגש').waitFor();
    assert.equal(await lead.locator('.dt-frozen').count(), 0);
    await click(co, 'חזרה למפגש');
    await co.locator('.shared-studio').waitFor();
    step = 'end and sign out';
    await click(host, 'סיום המפגש');
    await click(host, 'סיום לכולם');
    await co.getByRole('heading', { name: 'המפגש הסתיים' }).waitFor();
    await click(host, 'חזרה למסך הבית');
    await click(host, 'התנתקות');
    await button(host, 'כניסת מטפלות').waitFor();
    step = 'sign out before starting a meeting and sign in again';
    await click(host, 'כניסת מטפלות');
    await credentials(host, people[0]);
    await click(host, 'התחברות');
    await host.getByRole('button', { name: /יצירת מפגש טיפולי חדש/ }).click();
    await click(host, 'מטפלת אחת');
    await click(host, 'המשך להרשאות');
    await click(host, 'יצירת מפגש');
    await button(host, 'המשך להכנת המפגש').waitFor();
    assert.equal(await host.getByRole('button', { name: /הזמנת מטפלת נוספת/ }).count(), 0);
    await click(host, 'התנתקות');
    await click(host, 'יציאה והתנתקות');
    await click(host, 'כניסת מטפלות');
    await credentials(host, people[0]);
    await click(host, 'התחברות');
    await host.getByRole('heading', { name: 'המפגשים שלי' }).waitFor();
    assert.equal(await host.evaluate(() => sessionStorage.getItem('stage.room.v1') === null), true);
    await click(host, 'התנתקות');
    assert.deepEqual(failures, []);
    console.log(
      'PASS isolated accounts: email and password, two facilitators, seven admissions, nine faces, child-to-child ball and object passes, guided turns, volunteer and withdraw, scenery, refusal and consent for swap and double, role withdrawal, empty chair, sharing, cohost leave and recovery, end and logout.',
    );
  } finally {
    try {
      await browser?.close();
    } finally {
      backend.kill('SIGTERM');
    }
  }
}
run().catch((error) => {
  let msg = String(error?.message).split('\n').slice(0, 4).join(' ');
  for (const person of people)
    for (const field of ['key', 'username', 'password'])
      msg = msg.replaceAll(person[field], '[redacted]');
  console.error('Failed at ' + step + ':', msg.replace(/https?:\S+/g, '[local URL]').slice(0, 260));
  process.exitCode = 1;
});
