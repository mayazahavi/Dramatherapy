import { chromium } from 'playwright';
import { existsSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
  args: ['--use-fake-device-for-media-stream'],
});
const base = 'http://127.0.0.1:' + (process.env.STAGE_TEST_WEB === '4312' ? 4312 : 4310) + '/';
const out = 'test-results/therapist/';
mkdirSync(out, { recursive: true });
const errors = [];
const page = await browser.newPage({
  viewport: { width: 1366, height: 768 },
  locale: 'he-IL',
  permissions: ['camera'],
});
const open = async (p) => {
  p.on('pageerror', (e) => errors.push(e.message));
  p.setDefaultTimeout(4200);
};
await open(page);
const b = (name, p = page) => p.getByRole('button', { name, exact: true });
const click = async (name, p = page) => b(name, p).click();
const shot = async (n) => {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: out + n + '.png', animations: 'disabled' });
};
const side = page.locator('.dt-side');
const back = () => click('חזרה לתפריט', side);
const panel = async (name) => {
  if (await b('חזרה לתפריט', side).isVisible()) await back();
  await click(name, side);
};
try {
  await page.goto(base);
  await click('פתיחת הדגמה');
  await page.getByRole('navigation', { name: 'ניהול המפגש' }).waitFor();
  await shot('circle');
  await panel('סבב דופק');
  await click('התחלת סבב');
  await click('הבא בתור');
  await shot('pulse');
  await click('שיתוף חופשי');
  await click('סיום הסבב');
  await panel('פעילויות חימום');
  await click('משחק כדור');
  await click('השהיית הפעילות');
  await click('המשך הפעילות');
  await click('סיום החימום');
  await panel('משחקי תפקידים');
  await side.getByLabel('תפקיד בסצנה 1').fill('תלמידה');
  await side.getByLabel('תפקיד בסצנה 2').fill('מורה');
  await click('התחלת משחק ופתיחת במה');
  await page.locator('.onstage').nth(1).waitFor();
  await shot('stage');
  await click('חילופי תפקידים', side);
  await click('בקשת החלפה');
  await click('אישור החלפה');
  await side.getByText('מורה', { exact: false }).first().waitFor();
  await panel('הכפיל');
  await click('הוספת כפיל');
  await click('סיום הכפיל');
  await panel('הרשאות');
  await shot('permissions');
  await panel('שיתוף וסגירה');
  await click('מעבר לשיתוף');
  await page.locator('.onstage').first().waitFor({ state: 'hidden' });
  await click('השהיה');
  await click('המשך המפגש');
  await click('סיום המפגש');
  await click('חזרה למפגש');
  await click('סיום המפגש');
  await click('סיום לכולם');
  await page.getByRole('heading', { name: 'המפגש הסתיים' }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'PASS therapist session, check-in, warmup, roleplay, swap, doubling, sharing, pause and end',
  );
} catch (e) {
  console.error(
    errors,
    await page
      .locator('body')
      .innerText()
      .catch(() => ''),
  );
  await shot('error');
  throw e;
} finally {
  await browser.close();
}
