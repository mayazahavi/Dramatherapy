import { chromium } from 'playwright';
import { existsSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
});
const base = 'http://127.0.0.1:4310/';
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
  await click(h, 'כניסת מנחים');
  await capture(h, 'login');
  await click(h, 'חזרה לסטודיו');
  await h.setViewportSize({ width: 390, height: 844 });
  await capture(h, 'mobile-home');
  await h.setViewportSize({ width: 1440, height: 900 });
  await click(h, 'פתיחת הדגמה');
  await checkLayout(h, 4);
  await capture(h, 'circle');
  const link = await h.getByRole('link', { name: /פתיחת חלון משתתף/ }).getAttribute('href');
  await click(h, 'הסתרת התפריט');
  assert.equal(await h.locator('.panel').isVisible(), false);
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
  await guest.getByLabel('כינוי').fill('צופה');
  await click(guest, 'בקשת כניסה');
  await click(h, 'אישור כניסה');
  await checkLayout(guest, 5);
  for (const name of ['אור', 'גל'])
    await click(
      h.locator('.person').filter({ has: h.locator('strong').getByText(name, { exact: true }) }),
      'לבמה',
    );
  await click(h, 'התחלת תרגיל');
  await click(h, 'רקעים');
  await click(h, 'כיתה');
  await guest.locator('.backdrop.classroom').waitFor();
  for (const [name, role] of [
    ['אור', 'מורה'],
    ['גל', 'תלמיד'],
  ]) {
    await h.getByLabel('תפקיד של ' + name).fill(role);
    await click(
      h.locator('.person').filter({ has: h.locator('strong').getByText(name, { exact: true }) }),
      'שמירה',
    );
  }
  await h.locator('.actor-name').filter({ hasText: 'תלמיד' }).waitFor();
  await capture(h, 'classroom');
  await h.setViewportSize({ width: 390, height: 844 });
  await capture(h, 'mobile-stage');
  await checkLayout(h, 5);
  await h.setViewportSize({ width: 1366, height: 768 });
  for (let i = 1; i <= 4; i++) {
    const p = await page();
    await p.goto(link);
    await p.getByLabel('כינוי').fill('צופה ' + i);
    await click(p, 'בקשת כניסה');
    await click(h, 'אישור כניסה');
  }
  await checkLayout(h, 9);
  for (const width of [1366, 390]) {
    await h.setViewportSize({ width, height: width === 390 ? 844 : 768 });
    await checkLayout(h, 9);
    const y = await h
      .locator('.actor.seated')
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().y));
    assert.ok(y[0] < y[3] && y[6] < y[3], 'Audience must form an arc');
  }
  await h.setViewportSize({ width: 1366, height: 768 });
  await click(h, 'סיום התרגיל');
  await h.locator('.theater.circle').waitFor();
  await checkLayout(h, 9);
  await h.setViewportSize({ width: 390, height: 844 });
  await checkLayout(h, 9);
  await click(h, 'סיום המפגש');
  await click(h, 'כן, לסיים');
  await guest.getByRole('heading', { name: 'המפגש הסתיים' }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'PASS: invite paste and invalid link rejection, menu recovery, synchronized thumbnails, mobile and desktop, nine demo-room faces and labels.',
  );
} finally {
  await browser.close();
}
