import { joinChild } from './join-child.mjs';
import { chromium } from 'playwright';
import { openStageTool } from './stage-tools.mjs';
import { existsSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
});
const port = process.env.STAGE_TEST_WEB || '4310';
assert.match(port, /^(4310|4312|4410|4420)$/);
const base = 'http://127.0.0.1:' + port + '/';
const dir = process.env.STAGE_PREVIEWS === 'yes' ? 'docs/preview/' : 'test-results/design/';
mkdirSync(dir, { recursive: true });
const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
const errors = [];
async function page() {
  const p = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    locale: 'he-IL',
    reducedMotion: 'reduce',
  });
  p.on('pageerror', (e) => errors.push(e.message));
  p.setDefaultTimeout(6000);
  await p.goto(base);
  return p;
}
async function capture(p, name) {
  await p.evaluate(async () => {
    await document.fonts.ready;
    const urls = [
      ...new Set(
        [...document.querySelectorAll('*')]
          .map((el) => getComputedStyle(el).backgroundImage)
          .filter((bg) => bg.startsWith('url("http'))
          .map((bg) => bg.slice(5, -2)),
      ),
    ];
    await Promise.all(
      urls.map((src) => {
        const image = new Image();
        image.src = src;
        return image.decode();
      }),
    );
  });
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
    false,
    name,
  );
  await p.screenshot({
    path: dir + name + '.png',
    animations: 'disabled',
    fullPage: name === 'mobile-stage',
  });
}
async function checkLayout(p, count) {
  await p.waitForFunction((n) => document.querySelectorAll('.actor .face').length === n, count);
  // Read after the viewport ResizeObserver and the resulting React commit.
  await p.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
  const issues = await p.evaluate(() => {
    const stage = document.querySelector('.theater').getBoundingClientRect();
    const boxes = [...document.querySelectorAll('.actor .face,.actor .actor-name')].map((el) => [
      el,
      el.getBoundingClientRect(),
    ]);
    const problems = [];
    for (const [index, [el, b]] of boxes.entries()) {
      if (
        b.top < stage.top - 1 ||
        b.bottom > stage.bottom + 1 ||
        b.left < stage.left - 1 ||
        b.right > stage.right + 1
      )
        problems.push('edge ' + index);
      for (const [other, c] of boxes.slice(index + 1)) {
        if (el.closest('.actor') === other.closest('.actor')) continue;
        if (
          Math.min(b.right, c.right) - Math.max(b.left, c.left) > 1 &&
          Math.min(b.bottom, c.bottom) - Math.max(b.top, c.top) > 1
        )
          problems.push('overlap ' + index);
      }
    }
    return problems;
  });
  if (issues.length) await p.screenshot({ path: 'test-results/layout-issue.png' });
  assert.deepEqual(issues, []);
}
try {
  const h = await page();
  await capture(h, 'home');
  await click(h, 'כניסת מטפלות');
  await capture(h, 'login');
  await click(h, 'חזרה');
  await h.setViewportSize({ width: 390, height: 844 });
  await capture(h, 'mobile-home');
  await h.setViewportSize({ width: 1440, height: 900 });
  await click(h, 'פתיחת הדגמה');
  const quiet = h.getByRole('button', { name: 'הדגמה שקטה', exact: true });
  await quiet.or(h.locator('.actor.facilitator')).first().waitFor();
  if (await quiet.isVisible()) await quiet.click();
  await checkLayout(h, 4);
  await capture(h, 'circle');
  await click(h, 'הזמנה למפגש');
  const link = await h.getByRole('link', { name: /פתיחת חלון משתתף/ }).getAttribute('href');
  await click(h, 'הסתרת התפריט');
  await click(h, 'הסתרת התפריט');
  assert.equal(await h.locator('.dt-side').isVisible(), false);
  const guest = await page();
  await click(guest, 'הצטרפות למפגש');
  const field = guest.getByLabel('קישור ההזמנה מהמנחה');
  for (const bad of [link.replace('127.0.0.1', 'example.org'), link.replace('#join=', '#joinHost=')]) {
    await field.fill(bad);
    await click(guest, 'המשך לבחירת כינוי');
    await guest.getByRole('alert').waitFor();
    assert.equal(guest.url(), base + '#invite');
    await click(guest, 'סגירה');
  }
  await field.fill(link);
  await click(guest, 'המשך לבחירת כינוי');
  await joinChild(guest, 'צופה');
  await click(h, 'משתתפים במפגש');
  await click(h, 'אישור כניסה');
  await checkLayout(guest, 5);
  const side = h.locator('.dt-side');
  await click(side, 'חזרה לתפריט');
  await click(side, 'מעבר לבמה');
  await h.locator('.shared-studio.performing').waitFor();
  await openStageTool(h, 'הכנת תפקידים מראש');
  await side.getByLabel('תפקיד בסצנה 1').fill('מורה');
  await side.getByLabel('תפקיד בסצנה 2').fill('תלמיד');
  await side.getByLabel('תפאורה').selectOption('classroom');
  await click(side, 'התחלת משחק ופתיחת במה');
  await guest.locator('.backdrop.classroom').waitFor();
  await h.locator('.actor-name').filter({ hasText: 'תלמיד' }).waitFor();
  await capture(h, 'classroom');
  await h.setViewportSize({ width: 390, height: 844 });
  await capture(h, 'mobile-stage');
  await checkLayout(h, 5);
  await h.setViewportSize({ width: 1366, height: 768 });
  await click(h, 'משתתפים במפגש');
  for (let i = 1; i <= 4; i++) {
    const p = await page();
    await p.goto(link);
    await joinChild(p, 'צופה ' + i);
    await click(h, 'אישור כניסה');
  }
  await checkLayout(h, 9);
  for (const width of [1366, 390]) {
    await h.setViewportSize({ width, height: width === 390 ? 844 : 768 });
    await checkLayout(h, 9);
    const y = await h
      .locator('.actor.seated')
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().y));
    assert.equal(y.length, 7);
    if (width === 390) {
      // In portrait the audience wraps to two arcs, four seats above three.
      assert.ok(Math.max(...y.slice(0, 4)) < Math.min(...y.slice(4)), 'Audience rows must be separate');
      assert.ok(
        y[0] < y[1] && y[3] < y[2] && y[4] < y[5] && y[6] < y[5],
        'Both mobile rows must curve around the stage',
      );
    } else {
      assert.ok(y[0] < y[3] && y[6] < y[3], 'Desktop audience must form an arc');
    }
  }
  await h.setViewportSize({ width: 1366, height: 768 });
  await click(h, 'משתתפים במפגש');
  await click(side, 'חזרה לתפריט');
  await click(side, 'משחקי תפקידים');
  await click(side, 'סיום וחזרה למעגל');
  await h.locator('.theater.circle').waitFor();
  await checkLayout(h, 9);
  await h.setViewportSize({ width: 390, height: 844 });
  await checkLayout(h, 9);
  await click(h, 'סיום המפגש');
  await click(h, 'סיום לכולם');
  await guest.getByRole('heading', { name: 'המפגש הסתיים' }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'PASS: invite paste and invalid link rejection, menu recovery, synchronized thumbnails, mobile and desktop, nine demo-room faces and labels.',
  );
} finally {
  await browser.close();
}
