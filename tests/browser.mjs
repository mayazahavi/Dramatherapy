import { joinChild } from './join-child.mjs';
import { openStageTool } from './stage-tools.mjs';
import { chromium } from 'playwright';
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const req = createRequire(import.meta.url),
  base = 'http://127.0.0.1:' + (Number(process.env.STAGE_TEST_WEB) || 4310);
const B =
  process.env.STAGE_BROWSER_BIN ||
  (existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : undefined);
const browser = await chromium.launch({
  executablePath: B,
  headless: true,
  args: [
    '--use-fake-device-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling',
  ],
});
const dir = fileURLToPath(new URL('../test-results/', import.meta.url));
mkdirSync(dir, { recursive: true });
const family = B?.includes('Microsoft Edge') ? 'edge' : 'chrome';
const audit = [];
const evidence = {
  browser: family,
  version: browser.version(),
  viewports: [],
  timings: {},
  accessibility: audit,
  checks: [],
};
const pageErrors = [];
const newPage = async (width = 1366, height = 768) => {
  const ctx = await browser.newContext({
      viewport: { width, height },
      locale: 'he-IL',
    }),
    p = await ctx.newPage();
  p.setDefaultTimeout(9000);
  p.on('pageerror', (e) => pageErrors.push(e.message));
  return p;
};
const btn = (p, name) => p.getByRole('button', { name, exact: true });
async function scan(p, label) {
  await p.addScriptTag({ path: req.resolve('axe-core/axe.min.js') });
  const v = await p.evaluate(async () => {
    const r = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
    });
    return r.violations.map((x) => ({
      id: x.id,
      impact: x.impact,
      elements: x.nodes.map((n) => n.target.join(' ')),
    }));
  });
  audit.push({ label, violations: v });
}
async function label(p, t) {
  await p.getByText(t, { exact: true }).first().waitFor();
}
function percentile95(a) {
  return [...a].sort((a, b) => a - b)[Math.ceil(0.95 * a.length) - 1];
}
try {
  const h = await newPage();
  await h.goto(base);
  await btn(h, 'פתיחת הדגמה').waitFor();
  await h.screenshot({ path: dir + family + '-welcome.png' });
  await scan(h, 'welcome');
  await btn(h, 'פתיחת הדגמה').click();
  const quiet = btn(h, 'הדגמה שקטה');
  await quiet.or(h.locator('.actor.facilitator')).first().waitFor();
  if (await quiet.isVisible()) await quiet.click();
  await h.locator('.dt-menu').waitFor();
  await btn(h, 'הזמנה למפגש').click();
  const link = await h.getByRole('link', { name: /פתיחת חלון משתתף/ }).getAttribute('href');
  const child = await newPage();
  await child.goto(link);
  await joinChild(child, 'צופה לדוגמה');
  await child.getByRole('heading', { name: 'ממתינים לאישור' }).waitFor();
  assert.equal(await child.locator('.actor').count(), 0);
  await scan(child, 'waiting');
  await btn(h, 'משתתפים במפגש').click();
  await btn(h, 'אישור כניסה').click();
  await child.waitForFunction(() => document.querySelectorAll('.actor').length === 5);
  const side = h.locator('.dt-side');
  await btn(side, 'חזרה לתפריט').click();
  await btn(side, 'מעבר לבמה').click();
  await h.locator('.theater.performing').waitFor();
  await openStageTool(h, 'הכנת תפקידים מראש');
  await h.getByLabel('תפקיד בסצנה 1').fill('מורה');
  await h.getByLabel('תפקיד בסצנה 2').fill('תלמיד');
  await btn(side, 'התחלת משחק ופתיחת במה').click();
  await btn(side, 'חילופי תפקידים').click();
  await btn(side, 'בקשת החלפה').click();
  await btn(h, 'אישור החלפה').click();
  await child.waitForFunction(() =>
    [...document.querySelectorAll('.onstage')].some(
      (x) => x.textContent.includes('אור') && x.textContent.includes('תלמיד'),
    ),
  );
  await btn(side, 'חזרה למשחק').click();
  await btn(side, 'גודל הגוף').click();
  const hostTimes = [],
    peerTimes = [];
  for (let i = 0; i < 24; i++) {
    const value = i % 2 ? 1 : 1.25;
    const t = performance.now();
    const size = side.getByRole('group', { name: 'גודל הדמות של אור' });
    await btn(size, i % 2 ? 'הקטנת הגוף' : 'הגדלת הגוף').click();
    const isSize = (v) => {
      const a = [...document.querySelectorAll('.onstage')].find((x) => x.textContent.includes('אור'));
      return a?.querySelector('.figure')?.style.getPropertyValue('--body-scale').trim() === String(v);
    };
    await h.waitForFunction(isSize, value);
    hostTimes.push(performance.now() - t);
    await child.waitForFunction(isSize, value);
    peerTimes.push(performance.now() - t);
  }
  evidence.timings = {
    samples: 24,
    hostP95ms: Math.ceil(percentile95(hostTimes)),
    observerP95ms: Math.ceil(percentile95(peerTimes)),
  };
  assert.ok(evidence.timings.hostP95ms <= 2000 && evidence.timings.observerP95ms <= 3000);
  await scan(h, 'active therapist');
  await scan(child, 'active participant');
  for (const [width, height] of [
    [1366, 768],
    [1920, 1080],
    [390, 844],
  ]) {
    await h.setViewportSize({ width, height });
    const overflow = await h.evaluate(() => document.documentElement.scrollWidth > innerWidth + 2);
    assert.equal(overflow, false);
    const end = btn(h, 'סיום המפגש');
    await end.scrollIntoViewIfNeeded();
    assert.ok(await end.isVisible());
    evidence.viewports.push([width, height]);
    if (width === 1366) await h.screenshot({ path: dir + family + '-stage.png', fullPage: true });
  }
  if (await side.isVisible()) await btn(side, 'הסתרת התפריט').click();
  await btn(h, 'השהיה').click();
  await child.locator('.dt-frozen').waitFor();
  await btn(h, 'המשך המפגש').click();
  await child.locator('.dt-frozen').waitFor({ state: 'hidden' });
  await btn(h, 'סיום המפגש').click();
  const finish = performance.now();
  await btn(h, 'סיום לכולם').click();
  await child.getByRole('heading', { name: 'המפגש הסתיים' }).waitFor();
  evidence.timings.endMs = Math.ceil(performance.now() - finish);
  assert.ok(evidence.timings.endMs < 5000);
  const late = await newPage();
  await late.goto(link);
  await late.getByRole('heading', {name:/המפגש כבר הסתיים|המפגש הסתיים|לא הצלחנו לפתוח/}).waitFor();
  assert.equal(await late.locator('.actor').count(), 0);
  evidence.checks.push(
    'demo, separate child admission, assignment, approved swap, 24 body updates, pause/resume, close and old invitation',
  );
  assert.deepEqual(pageErrors, []);
  console.log(JSON.stringify(evidence, null, 2));
  assert.ok(
    audit.every((x) => x.violations.length === 0),
    'Accessibility scan reported findings; see report',
  );
} finally {
  writeFileSync(dir + family + '-ui.json', JSON.stringify(evidence, null, 2));
  await browser.close();
}
