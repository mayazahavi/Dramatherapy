// Uses only the disposable local development stack and temporary identities.
// Closing the browser and removing both test rows are required even on an assertion failure.
import { chromium } from 'playwright';
import pg from 'pg';
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
const secret = (n) => randomBytes(n).toString('base64url');
const people = ['מנחה א', 'מנחה ב'].map((name) => {
  const key = secret(32);
  return {
    key,
    name,
    hash: createHash('sha256').update(key).digest(),
    username: 'qa_' + randomBytes(8).toString('hex'),
    password: secret(25),
  };
});
const base = process.env.STAGE_TEST_WEB === '4312' ? 'http://127.0.0.1:4312' : 'http://127.0.0.1:4310';
const db = new pg.Client({
  host: '127.0.0.1',
  port: 55432,
  database: 'postgres',
  user: 'stage_dev',
  password: readFileSync(new URL('../.local/postgres-password', import.meta.url), 'utf8').trim(),
});
const bin = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const failures = [],
  temporary = [];
let browser,
  step = 'setup';
async function page() {
  const c = await browser.newContext({ viewport: { width: 1366, height: 768 }, locale: 'he-IL' });
  const p = await c.newPage();
  p.setDefaultTimeout(11000);
  await p.addInitScript(() => {
    const Native = window.WebSocket;
    window.WebSocket = class LocalOnlySocket extends Native {
      constructor(url, ...options) {
        if (new URL(url, location.href).hostname !== '127.0.0.1')
          throw Error('Non-local WebSocket disabled for account tests');
        super(url, ...options);
      }
    };
  });
  p.on('pageerror', () => failures.push(step));
  return p;
}
const button = (p, name) => p.getByRole('button', { name, exact: true });
const click = (p, text) => button(p, text).click();
const actor = (p, name) =>
  p.locator('.actor').filter({ has: p.locator('.actor-name bdi', { hasText: name }) });
const control = (p, name) =>
  p.locator('.person').filter({ has: p.locator('strong', { hasText: name }) });
async function establish(p, user) {
  await p.goto(base);
  await click(p, 'כניסת מנחים');
  await click(p, 'הפעלת חשבון מנחה');
  await p.getByLabel('קוד הזמנה').fill(user.key);
  await p.getByLabel('שם משתמש').fill(user.username);
  await p.getByLabel('סיסמה', { exact: true }).fill(user.password);
  await click(p, 'הפעלת חשבון');
  await p.getByText('החשבון הופעל. אפשר להתחבר.', { exact: true }).waitFor();
  const check = await db.query(
    'SELECT username,octet_length(password_salt) as salt,octet_length(password_hash) as digest FROM stage_facilitators WHERE key_hash=$1',
    [user.hash],
  );
  assert.equal(check.rows[0]?.username, user.username);
  assert.equal(check.rows[0]?.salt, 16);
  assert.equal(check.rows[0]?.digest, 64);
}
async function credentials(p, u) {
  await p.getByLabel('שם משתמש').fill(u.username);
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
  await db.connect();
  try {
    for (const user of people) {
      const r = await db.query(
        'INSERT INTO stage_facilitators(key_hash) VALUES($1) RETURNING key_hash',
        [user.hash],
      );
      assert.ok(r.rowCount === 1 && user.hash.equals(r.rows[0].key_hash));
      temporary.push(user);
    }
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
    await click(host, 'מפגש חדש');
    await host.getByLabel('כינוי').fill(people[0].name);
    await click(host, 'פתיחת חדר');
    const coLink = await host.getByRole('link', { name: /פתיחת חלון למנחה נוסף/ }).getAttribute('href');
    const guestLink = await host.getByRole('link', { name: /פתיחת חלון משתתף/ }).getAttribute('href');
    assert.ok(coLink.startsWith(base + '/#joinHost=') && guestLink.startsWith(base + '/#join='));
    await co.goto(coLink);
    await credentials(co, people[1]);
    await co.getByLabel('כינוי').fill(people[1].name);
    await click(co, 'כניסה כמנחה נוסף');
    await button(co, 'התחלת המפגש').waitFor();
    assert.ok(!co.url().includes('invitation='));
    step = 'lobby admissions for seven guests';
    const guests = [];
    for (let i = 0; i < 7; i++) {
      const p = await page();
      guests.push(p);
      await p.goto(guestLink);
      await p.getByLabel('כינוי').fill('משתתף ' + (i + 1));
      await click(p, 'בקשת כניסה');
      await p.getByRole('heading', { name: 'ממתינים לאישור' }).waitFor();
      assert.equal(await p.locator('.actor').count(), 0);
      await click(i % 2 ? co : host, 'אישור כניסה');
      await p.getByText('הכניסה אושרה. ממתינים לתחילת המפגש.', { exact: true }).waitFor();
    }
    step = 'nine people in a circle';
    await click(co, 'התחלת המפגש');
    await checkFaces(host, 9);
    const [lead, shadow, helper] = guests;
    await button(host, 'הפעלת מצלמה').waitFor();
    await button(co, 'הפעלת מצלמה').waitFor();
    await host.getByLabel('רקע לבמה').selectOption('garden');
    await co.locator('.backdrop.garden').waitFor();
    for (const i of [1, 3])
      await control(host, 'משתתף ' + i)
        .getByRole('button', { name: 'לבמה', exact: true })
        .click();
    step = 'two actors and seven observers';
    await button(host, 'התחלת תרגיל').waitFor();
    await checkFaces(host, 9);
    await click(host, 'התחלת תרגיל');
    await click(lead, 'בקשת החלפה');
    await click(co, 'אישור החלפה');
    await actor(shadow, 'משתתף 1').getByText('תפקיד שני', { exact: true }).waitFor();
    await click(host, 'סיום התרגיל');
    step = 'workshop check-in and warm-up';
    await click(host, 'כלי במה');
    await click(host, 'פתיחת כלי המפגש');
    for (const p of [co, lead, shadow, helper]) await click(p, 'כלי במה');
    const choose = (v) => host.getByRole('combobox', { name: 'פעילות' }).selectOption(v);
    await choose('warmup');
    await host.getByLabel('למי להעביר?').selectOption({ label: 'משתתף 1' });
    await click(host, 'מסירת הכדור');
    await actor(co, 'משתתף 1').getByText('כדור', { exact: true }).waitFor();
    await lead.getByLabel('למי להעביר?').selectOption({ label: 'משתתף 2' });
    await click(lead, 'מסירת הכדור');
    await actor(host, 'משתתף 2').getByText('כדור', { exact: true }).waitFor();
    step = 'protagonist, helper, and consent for a double';
    await choose('scene');
    await click(lead, 'אני רוצה להציע סיפור');
    await host.getByText(/התנדבו.*משתתף 1/).waitFor();
    await host.getByLabel('משתתף בסצנה').selectOption({ label: 'משתתף 1' });
    await click(host, 'בחירת מספר הסיפור');
    await lead.getByLabel('משתתף בסצנה').selectOption({ label: 'משתתף 3' });
    await click(lead, 'בחירת שחקן מסייע');
    await actor(co, 'משתתף 3').getByText('שחקן מסייע', { exact: true }).waitFor();
    await click(shadow, 'בקשה להצטרף ככפיל');
    await click(co, 'אישור המנחה לכפיל');
    await click(lead, 'הסכמה להצטרפות הכפיל');
    await actor(host, 'משתתף 2').getByText('כפיל', { exact: true }).waitFor();
    await click(shadow, 'סיום הכפיל');
    step = 'shared fabric and drawing';
    await host.getByLabel('פתיחת כלי תפאורה ובדים').click();
    await host.getByRole('combobox', { name: 'בד לדמות' }).selectOption('#365e66');
    await actor(lead, 'משתתף 1').locator('.ribbon').waitFor();
    await click(lead, 'ציור');
    const paper = await lead.getByLabel('ציור ישירות על הבמה').boundingBox();
    await lead.mouse.move(paper.x + paper.width * .3, paper.y + paper.height * .5);
    await lead.mouse.down();
    await lead.mouse.move(paper.x + paper.width * .7, paper.y + paper.height * .6, { steps: 12 });
    await lead.mouse.up();
    await click(lead, 'סיימתי');
    await co.locator('.workshop-scenery polyline').waitFor();
    step = 'drag and keyboard movement scope';
    await host.getByLabel('תנועה חופשית במרחב').click();
    const movable = actor(lead, 'משתתף 1');
    await lead.locator('.actor.movable').waitFor();
    assert.equal(await lead.locator('.actor.movable').count(), 1);
    const rect = await movable.boundingBox(),
      stage = await lead.locator('.theater').boundingBox();
    await lead.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await lead.mouse.down();
    await lead.mouse.move(stage.x + stage.width * 0.5, stage.y + stage.height * 0.5, { steps: 6 });
    await lead.mouse.up();
    await host.waitForFunction(() =>
      [...document.querySelectorAll('.actor')].some(
        (a) => a.innerText.includes('משתתף 1') && Math.abs(parseFloat(a.style.left) - 50) < 2,
      ),
    );
    await movable.press('ArrowRight');
    await co.waitForFunction(() =>
      [...document.querySelectorAll('.actor')].some(
        (a) =>
          a.innerText.includes('משתתף 1') &&
          parseFloat(a.style.left) > 52 &&
          parseFloat(a.style.left) < 57,
      ),
    );
    await host.getByLabel('תנועה חופשית במרחב').click();
    await lead.locator('.actor.movable').waitFor({ state: 'hidden' });
    step = 'empty chair and sharing';
    await choose('chair');
    await co.locator('.empty-chair').waitFor();
    await choose('sharing');
    await click(host, 'העברת תור');
    await co.locator('.marker').first().waitFor();
    step = 'cohost exits and recovers';
    await click(co, 'יציאה זמנית');
    await button(co, 'חזרה למפגש').waitFor();
    await host.getByLabel('רקע לבמה').selectOption('classroom');
    await lead.locator('.backdrop.classroom').waitFor();
    assert.equal(await lead.locator('.pause-banner').count(), 0);
    await click(co, 'חזרה למפגש');
    await co.locator('.backdrop.classroom').waitFor();
    await button(co, 'הפעלת מצלמה').waitFor();
    step = 'end and sign out';
    await click(co, 'סיום המפגש');
    await click(co, 'כן, לסיים');
    await click(host, 'חזרה למסך הבית');
    await click(host, 'התנתקות');
    await button(host, 'כניסת מנחים').waitFor();
    assert.equal(failures.length, 0);
    console.log(
      'PASS: two activated accounts, admission by both, seven guests, 9 faces with no overlap in circle or scene at 1366x768, role swap, pass-the-ball, volunteer, casting, double consent, cloth, drawing, drag, keyboard controls, empty chair, sharing, cohost recovery, end and logout.',
    );
  } finally {
    try {
      await browser?.close();
    } finally {
      try {
        for (const u of temporary) {
          const deletion = await db.query(
            'DELETE FROM stage_facilitators WHERE key_hash=$1 AND (username=$2 OR username IS NULL)',
            [u.hash, u.username],
          );
          assert.equal(deletion.rowCount, 1);
          const remaining = await db.query('SELECT 1 FROM stage_facilitators WHERE key_hash=$1', [
            u.hash,
          ]);
          assert.equal(remaining.rowCount, 0);
        }
        console.log('Temporary staff fixtures removed and verified.');
      } finally {
        await db.end();
      }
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
