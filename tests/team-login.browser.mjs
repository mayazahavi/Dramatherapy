import { chromium } from 'playwright';
import { readFileSync, existsSync } from 'node:fs';
import { local } from '../scripts/local.mjs';
import { randomBytes } from 'node:crypto';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const b = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
});
let step = 'navigation';
try {
  const page = await b.newPage({ locale: 'he-IL' });
  page.setDefaultTimeout(9000);
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  await page.goto('http://127.0.0.1:4310/');
  for (const name of ['shared-staff-key', 'shared-staff-key-2']) {
    await click('כניסת מטפלות');
    await page.getByText('כלי פיתוח', { exact: true }).click();
    await click('כניסה עם מפתח');
    const field = page.locator('input[type="password"]');
    step = 'reject invalid credential';
    await field.fill(randomBytes(32).toString('base64url'));
    await click('התחברות');
    await page.getByRole('alert').waitFor();
    step = 'authenticate unactivated invitation';
    await field.fill(readFileSync(local + name, 'utf8').trim());
    await click('התחברות');
    await page.getByRole('heading', { name: 'שלום, ברוכה הבאה' }).waitFor();
    await click('התנתקות');
    await page.getByRole('button', { name: 'כניסת מטפלות', exact: true }).waitFor();
  }
  console.log(
    'PASS: both distinct shared credentials, invalid login rejection and logout via browser; no activation or room creation.',
  );
} catch {
  console.error('Shared verification failed at', step);
  process.exitCode = 1;
} finally {
  await b.close();
}
