import { joinChild } from './join-child.mjs';
// Reproducible reference gallery of synthetic sessions. Use only the isolated local QA stack.
import { chromium } from 'playwright';
import { openStageTool } from './stage-tools.mjs';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const findings = [];
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
  args: ['--use-fake-device-for-media-stream'],
});
const base = 'http://127.0.0.1:4312/';
const dir = 'test-results/therapist-states/';
mkdirSync(dir, { recursive: true });
const captured = new Set(),
  errors = [];
async function open(url) {
  assert.equal(new URL(url).origin, new URL(base).origin);
  const p = await browser.newPage({
    viewport: { width: 1366, height: 768 },
    locale: 'he-IL',
    reducedMotion: 'reduce',
  });
  p.setDefaultTimeout(6700);
  p.on('pageerror', (e) => errors.push(e.name));
  await p.addInitScript(() => {
    const WS = window.WebSocket;
    window.WebSocket = class extends WS {
      constructor(url, ...args) {
        if (new URL(url, location.href).hostname !== '127.0.0.1') throw Error('Local tests only');
        super(url, ...args);
      }
    };
  });
  await p.goto(url);
  return p;
}
const b = (p, name) => p.getByRole('button', { name, exact: typeof name === 'string' });
const press = (p, name) => b(p, name).click();
async function shot(n, page) {
  const label = String(n).padStart(2, '0');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(120);
  assert.equal(await page.locator('.alert').count(), 0);
  assert.equal(
    await page
      .locator('input[value*="joinHost="],input[value*="join="],input[type=password],video')
      .count(),
    0,
  );
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({
    path: dir + label + '.jpg',
    type: 'jpeg',
    quality: 85,
    animations: 'disabled',
  });
  captured.add(n);
  if (!(await page.evaluate(() => !!window.axe))) await page.addScriptTag({ path: axePath });
  const results = await page.evaluate(async () =>
    (
      await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
      })
    ).violations.map((v) => ({ rule: v.id, targets: v.nodes.map((node) => node.target.join(' ')) })),
  );
  if (results.length) findings.push({ state: n, results });
}
async function secondary() {
  const host = await open(base + '#dev-key');
  const key = (n) =>
    (n ? process.env.STAGE_TEST_KEY_2 : process.env.STAGE_TEST_KEY) ||
    readFileSync(new URL('../.local/staff-key' + n, import.meta.url), 'utf8').trim();
  await host.getByLabel('מפתח מנחה מקומי').fill(key(''));
  await press(host, 'התחברות');
  await press(host, /יצירת מפגש טיפולי חדש/);
  await host.getByLabel('כינוי').fill('מטפלת א');
  await press(host, 'שתי מטפלות');
  await press(host, 'המשך להרשאות');
  await press(host, 'יצירת מפגש');
  await press(host, /הזמנת מטפלת נוספת/);
  await press(host, 'שיתוף קישור למטפלת');
  const second = await open(
    await host.getByRole('link', { name: 'פתיחת חלון למטפלת נוספת' }).getAttribute('href'),
  );
  await host.keyboard.press('Escape');
  await host.keyboard.press('Escape');
  await press(host, 'המשך להכנת המפגש');
  await second.getByText('כלי פיתוח', { exact: true }).click();
  await press(second, 'כניסה עם מפתח');
  await second.getByLabel('כינוי').fill('מטפלת ב');
  await second.getByLabel('מפתח מנחה מקומי').fill(key('-2'));
  await press(second, 'כניסה כמטפלת נוספת');
  await second.getByRole('heading', { name: 'הכנה למפגש' }).waitFor();
  await press(host, 'התחלת המפגש');
  await press(host, 'משתתפים במפגש');
  await press(host.locator('.dt-side'), 'ניהול מטפלת נוספת');
  await host
    .locator('.dt-side')
    .getByText(/מחוברת למפגש/)
    .waitFor();
  await shot(22, host);
  await host.locator('.dt-side').getByRole('checkbox').click();
  await b(second, 'סיום המפגש').waitFor({ state: 'hidden' });
  await press(host, /העברת הניהול אל/);
  await b(second, 'סיום המפגש').waitFor();
  await press(host, 'יציאה מהמפגש');
  await press(host, 'אישור יציאה');
  await host.getByRole('heading', { name: 'יצאת מהחדר' }).waitFor();
  assert.equal(await second.locator('.dt-frozen').count(), 0);
  await press(second, 'סיום המפגש');
  await press(second, 'סיום לכולם');
  await second.getByRole('heading', { name: 'המפגש הסתיים' }).waitFor();
}
try {
  const h = await open(base),
    side = h.locator('.dt-side');
  const c = (name) => press(h, name),
    panel = async (name) => {
      if (await b(side, 'חזרה לתפריט').isVisible()) await press(side, 'חזרה לתפריט');
      await press(side, name);
    };
  const save = (n) => shot(n, h);
  await c('פתיחת הדגמה');
  await side.waitFor();
  await save(1);
  await c('הזמנה למפגש');
  const g = await open(await h.getByRole('link', { name: /פתיחת חלון משתתף/ }).getAttribute('href'));
  await joinChild(g, 'יעל');
  await c('משתתפים במפגש');
  await b(side, 'אישור כניסה').waitFor();
  await save(2);
  await c(/התראות/);
  await save(23);
  await c('אישור כניסה');
  await g.locator('.shared-studio.circle').waitFor();
  await panel('סבב דופק');
  await c('עריכת שאלת הסבב');
  await h.getByLabel('שאלת הסבב', { exact: true }).fill('איך בחרתי להגיע היום?');
  await c('הצגת השאלה לכולם');
  await g.getByText('איך בחרתי להגיע היום?').waitFor();
  await h.locator('.actor').filter({ hasText: 'גל' }).locator('.face').click();
  await g.locator('.actor[data-turn]').filter({ hasText: 'גל' }).waitFor();
  await save(3);
  await c('עריכת שאלת הסבב');
  await c('הסתרת השאלה');
  await g.getByText('איך בחרתי להגיע היום?').waitFor({state:'hidden'});
  await c('הוספת שאלה');
  await g.getByText('איך בחרתי להגיע היום?').waitFor({state:'hidden'});
  await c('הצגת השאלה לכולם');
  await g.getByText('איך בחרתי להגיע היום?').waitFor();
  await panel('פתיחה במעגל');
  await panel('פעילויות חימום');
  const chest = h.locator('.room-chest');
  await chest.getByRole('button', {name:'משחק כדור'}).waitFor();
  await save(4);
  await c('משחק כדור');
  await c('אפשרויות מסירה');
  await c('מסירת הכדור');
  await save(5);
  await c('ארגז אביזרים');
  await c('העברת חפץ דמיוני');
  await c('אפשרויות מסירה');
  await c('העברת החפץ');
  await save(6);
  await c('ארגז אביזרים');
  await chest.getByText('אלתור', {exact:true}).waitFor();
  await c('תנועה והבעות');
  await c('הוספת הנחיה');
  await h.getByLabel('הנחיה לתרגיל').fill('נעשה תנועה וכולם יחזרו אחרינו');
  await c('הצגת הנחיה');
  await c('תנועות והבעות');
  await c('הפעלת תנועה');
  await g.locator('[data-pose=handsUp] .actor-body').first().waitFor();
  assert.equal(await g.locator('[data-pose=handsUp] .actor-body').count(), await g.locator('.actor').count());
  await c('הצגת הבעה לכולם');
  await g.locator('.studio-motion-face').first().waitFor();
  await save(7);
  await panel('מעבר לבמה');
  await h.locator('.shared-studio.performing').waitFor();
  await openStageTool(h, 'הכנת תפקידים מראש');
  await side.getByLabel('תפקיד בסצנה 1').fill('תלמידה');
  await side.getByLabel('תפקיד בסצנה 2').fill('מורה');
  await save(8);
  await c('התחלת משחק ופתיחת במה');
  await h.locator('.onstage').nth(1).waitFor();
  const roleSlots = () => g.locator('.onstage').evaluateAll((actors) => Object.fromEntries(actors.map((actor) => [
    actor.querySelector('.actor-name small').textContent.trim(),
    { left: actor.style.left, top: actor.style.top, portrait: actor.querySelector('.portrait')?.innerHTML },
  ])));
  await g.locator('.onstage').nth(1).waitFor();
  const before = await roleSlots();
  await save(9);
  await b(side, 'חילופי תפקידים').focus();
  await save(10);
  await panel('חילופי תפקידים');
  await g.locator('.onstage').filter({ hasText: 'אור' }).filter({ hasText: 'מורה' }).waitFor();
  const after = await roleSlots();
  assert.equal(after['תלמידה'].left, before['תלמידה'].left);
  assert.equal(after['תלמידה'].top, before['תלמידה'].top);
  assert.notEqual(after['תלמידה'].portrait, before['תלמידה'].portrait);
  assert.equal(after['תלמידה'].portrait, before['מורה'].portrait);
  await save(11);
  await panel('משחקי תפקידים');
  await c('גודל הגוף');
  const size = side.getByRole('group', { name: 'גודל הדמות של אור' });
  if (process.env.STAGE_TIMING === 'yes') {
    // From the start of a Playwright interaction to an observable local or remote
    // render, on the same machine. Includes browser automation time.
    const local=[], remote=[]
    const target=g.locator('.onstage').filter({hasText:'אור'}).locator('.figure')
    for (let i=0;i<20;i++) {
      const value = i%2 === 0 ? '1.25' : '1'
      const start=performance.now()
      await press(size, i%2 === 0 ? 'הגדלת הגוף' : 'הקטנת הגוף')
      await Promise.all([
        size.locator('[data-size="'+value+'"]').waitFor().then(()=>local.push(performance.now()-start)),
        target.evaluate((el, v) => new Promise((resolve,reject)=>{
          const start=performance.now()
          const poll=()=>{
            if (el.style.getPropertyValue('--body-scale').trim()===v) resolve(true)
            else if (performance.now()-start>4000) reject(Error('remote scale timeout'))
            else requestAnimationFrame(poll)
          }
          poll()
        }),value).then(()=>remote.push(performance.now()-start)),
      ])
    }
    for (const [type,samples,limit] of [['NFR-01',local,2000],['NFR-02',remote,3000]]) {
      const sorted=samples.sort((a,b)=>a-b).map(Math.ceil)
      assert.equal(sorted.length,20)
      console.log(type,'body size in 2 tabs (ms)',{n:20,p95:sorted[18],max:sorted[19]})
      assert.ok(sorted[18]<=limit)
    }
  }
  await press(size, 'הגדלת הגוף');
  await h.locator('.onstage .figure[style*="1.25"]').waitFor();
  await press(size, 'הגדלת הגוף');
  await save(12);
  await c('איפוס כל הגופים');
  await panel('הכפיל');
  await c('בחירה לפי שם');
  await c('הדגמת בקשת כפיל');
  await b(side, 'אישור כפיל').waitFor();
  await save(13);
  await c('אישור כפיל');
  await g.locator('.double-player').waitFor();
  await save(14);
  await c('סיום הכפיל');
  await panel('משחקי תפקידים');
  await c('כיסא ריק');
  await side.getByLabel('מי יושב בכיסא?').fill('חבר מהכיתה');
  await c('הוספת כיסא');
  await g.locator('.physical-chair').waitFor();
  await save(15);
  await c('הסרת הכיסא');
  await c('הגדרות שיחה');
  await c('שליטה במרחב');
  const actor = h.locator('.onstage').filter({ hasText: 'אור' });
  const position = await actor.evaluate((el) => parseFloat(el.style.left));
  await actor.press('ArrowRight');
  await h.waitForFunction((x) =>
    [...document.querySelectorAll('.onstage')].some((el) =>
      el.innerText.includes('אור') && parseFloat(el.style.left) > x
    ), position
  );
  await save(16);
  await c('איפוס מיקומים');
  await panel('משחקי תפקידים');
  await c('אביזרים');
  await c('כתר');
  await side.getByLabel('יעד האביזר').selectOption({ index: 1 });
  await c('הצמדה לגוף');
  await g.locator('.attached-prop').first().waitFor();
  await save(17);
  await panel('משחקי תפקידים');
  await c('ציור');
  await side.getByLabel('אזור הציור').selectOption({ index: 1 });
  async function sketch(pad = h.getByLabel('משטח יצירה')) {
    await pad.scrollIntoViewIfNeeded();
    const box = await pad.boundingBox();
    const point = (x, y) => h.mouse.move(box.x + x * box.width, box.y + y * box.height, { steps: 5 });
    await point(0.28, 0.48);
    await h.mouse.down();
    await point(0.51, 0.73);
    await point(0.72, 0.48);
    await h.mouse.up();
  }
  await sketch();
  await c('החלה על הדמות');
  await save(18);
  await panel('רקעים ותפאורה');
  await c('פארק');
  await g.locator('.backdrop.garden').waitFor();
  const file = side.getByLabel('העלאת תמונת רקע');
  const apply = side.getByRole('button', { name: 'שיתוף התמונה עם כולם', exact: true });
  assert.equal(await apply.count(), 0);
  const preview = side.locator('.creation-preview[style*="data:image/jpeg"]');
  await file.setInputFiles('web/src/assets/study.webp');
  await preview.waitFor();
  await file.setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('invalid') });
  await side.getByRole('alert').filter({ hasText: 'לא הצלחנו לפתוח' }).waitFor();
  assert.equal(await preview.count(), 0);
  assert.equal(await apply.count(), 0);
  await g.locator('.backdrop.garden').waitFor();
  await file.setInputFiles('web/src/assets/study.webp');
  await preview.waitFor();
  await c('ביטול');
  assert.equal(await apply.count(), 0);
  assert.equal(await preview.count(), 0);
  await file.setInputFiles('web/src/assets/study.webp');
  await side.locator('.creation-preview[style*="data:image/jpeg"]').waitFor();
  assert.equal(await g.locator('.backdrop[style*="data:image/jpeg"]').count(), 0);
  await apply.click();
  await g.locator('.backdrop[style*="data:image/jpeg"]').waitFor();
  await save(19);
  await c('יצירת רקע');
  await sketch(h.locator('.scene-inset .live-pad'));
  await save(20);
  await c('סיימתי');
  await g.locator('.scene-inset .applied-drawing').first().waitFor();
  await c('הגדרות שיחה');
  await c('הרשאות');
  await side.getByLabel('ההרשאות של').selectOption({ label: 'יעל' });
  await side.getByRole('checkbox', { name: 'ציור', exact: true }).click();
  await side.getByText('הגדרה אישית').waitFor();
  await save(21);
  await c('הגדרות שיחה');
  await save(24);
  await panel('שיתוף וסגירה');
  await g.locator('.shared-studio.circle').waitFor();
  assert.equal(await g.locator('.attached-prop,.onstage,.physical-chair,.backdrop').count(), 0);
  await save(25);
  await c('השהיה');
  await b(h, 'המשך המפגש').waitFor();
  await save(28);
  await c('המשך המפגש');
  await c('סיום המפגש');
  await save(26);
  await c('סיום לכולם');
  await h.getByRole('heading', { name: 'המפגש הסתיים' }).waitFor();
  await save(27);
  await secondary();
  assert.equal(captured.size, 28);
  if (findings.length) console.log(JSON.stringify(findings));
  assert.equal(findings.length, 0, 'Accessibility findings in room states');
  console.log('PASS automated accessibility scan across all 28 states');
  assert.deepEqual(errors, []);
  console.log(
    'PASS all 28 reference states, two independent staff accounts, privilege transfer and continued supervision',
  );
} catch (e) {
  console.error('Completed states', Array.from(captured), errors);
  throw e;
} finally {
  await browser.close();
}
