// Local-only acceptance flow. No test account is activated and no live call is started.
import { chromium } from 'playwright';
import { existsSync, readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const root = new URL('../', import.meta.url);
const keyPath = new URL('.local/staff-key', root);
const key = process.env.STAGE_TEST_KEY || readFileSync(keyPath, 'utf8').trim();
const port = Number(process.env.STAGE_TEST_WEB || 4312);
assert.ok(
  port === 4312 || (port === 4325 && process.env.STAGE_TEST_KEY),
  'Run the portal tests only against local QA',
);
const base = 'http://127.0.0.1:' + port + '/';
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
  headless: true,
  args: ['--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
const mobile = process.env.STAGE_TEST_MOBILE === 'yes';
const context = await browser.newContext({
  permissions: ['camera', 'microphone'],
  locale: 'he-IL',
  viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 768 },
});
const p = await context.newPage();
p.setDefaultTimeout(8500);
const errors = [];
p.on('pageerror', (e) => errors.push(e.name));
const button = (name, page = p) => page.getByRole('button', { name, exact: typeof name === 'string' });
const click = async (name, page = p) => button(name, page).click();
const heading = (n) => p.getByRole('heading', { name: n, exact: true }).waitFor();
let step = 'home';
async function capture(name) {
  step = name;
  await p.evaluate(async () => {
    await document.fonts.ready;
  });
  if (!mobile && name !== 'available') {
    const initial = p.viewportSize();
    for (const [width, height] of [
      [1366, 768],
      [1280, 720],
      [1024, 600],
      [844, 390],
      [320, 568],
    ]) {
      await p.setViewportSize({ width, height });
      const [w, h] = await p.evaluate(() => [
        document.documentElement.scrollWidth,
        document.documentElement.scrollHeight,
      ]);
      const label = name + ' at ' + width + 'x' + height;
      assert.ok(w <= width + 1, 'Horizontal overflow ' + label);
      if (width >= 1024 || name === 'home' || name === 'login') {
        assert.ok(h <= height + 1, 'Vertical overflow ' + label + ' height=' + h);
      }
    }
    await p.setViewportSize(initial);
    // Let Chrome repaint the desktop layout after the narrow viewport pass.
    await p.evaluate(() => new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(() => done())),
    ));
  }
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
    false,
    'overflow at ' + name,
  );
  if (process.env.STAGE_SCREENSHOTS === 'yes') {
    await p.evaluate(async () => {
      const panel = document.querySelector('.foyer-portal, .foyer-admin-work');
      const src = getComputedStyle(panel).backgroundImage.match(/url\(["']?([^"')]+)/)?.[1];
      if (src) {
        const asset = new Image();
        asset.src = src;
        await asset.decode();
      }
    });
    assert.equal(
      await p.evaluate(() =>
        [...document.querySelectorAll('input')].some(
          (input) =>
            !!input.value &&
            (input.autocomplete === 'username' ||
              input.type === 'password' ||
              input.autocomplete.includes('password') ||
              input.value.includes('#join')),
        ),
      ),
      false,
      'Cannot capture a populated sign-in or unmasked invite',
    );
    assert.equal(await p.locator('video,.foyer-fallback,dialog[open]').count(), 0);
    const path = new URL(mobile ? 'test-results/entrance-mobile/' : 'test-results/entrance/', root);
    mkdirSync(path, { recursive: true });
    await p.screenshot({ path: fileURLToPath(new URL(name + '.png', path)), fullPage: mobile || name === 'available', animations: 'disabled' });
  }
}
try {
  await p.addInitScript(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    window.testStreams = [];
    navigator.mediaDevices.getUserMedia = async (...args) => {
      if (window.denyTestDevice) throw new DOMException('Fixture denial', 'NotAllowedError');
      const stream = await original(...args);
      window.testStreams.push(stream);
      return stream;
    };
  });
  await p.goto(base);
  await button('כניסת מטפלות').waitFor();
  await capture('home');
  await click('עזרה');
  await p.getByRole('dialog').waitFor();
  await p.keyboard.press('Escape');
  await click('מדיניות פרטיות');
  await click('סגירה');
  await click('הצטרפות למפגש');
  await p.getByLabel('קישור ההזמנה מהמנחה').fill('https://example.invalid/#join=x');
  await click('המשך לבחירת כינוי');
  await p.getByRole('alert').waitFor();
  await click('חזרה');
  await click('כניסת מטפלות');
  await capture('login');
  await click('שכחתי סיסמה');
  const recovery = p.getByRole('dialog', { name: 'שחזור סיסמה' });
  await recovery.getByLabel('כתובת דוא״ל').fill('qa@example.invalid');
  await recovery.getByLabel('קוד שחזור').fill('not-an-operator-code');
  await recovery.getByLabel('סיסמה חדשה').fill('synthetic-test-only');
  await click('עדכון סיסמה', recovery);
  await recovery.getByRole('alert').waitFor();
  await p.keyboard.press('Escape');
  assert.equal(await p.getByLabel('סיסמה', { exact: true }).inputValue(), '');
  await p.getByLabel('סיסמה', { exact: true }).fill('not-a-real-pass');
  await click('הצגת סיסמה');
  assert.equal(await p.getByLabel('סיסמה', { exact: true }).getAttribute('type'), 'text');
  await click('הסתרת סיסמה');
  await p.getByText('כלי פיתוח', { exact: true }).click();
  await click('כניסה עם מפתח');
  step = 'authenticated dashboard';
  await p.getByLabel('מפתח מנחה מקומי').fill(key);
  await click('התחברות');
  await heading('המפגשים שלי');
  await capture('dashboard');
  await click('הגדרות אישיות');
  await p.getByLabel('כינוי', { exact: true }).fill('מטפלת לדוגמה');
  await click('שמירת ההגדרות');
  await click(/יצירת מפגש טיפולי חדש/);
  await capture('details');
  await click(/מפגש אישי/);
  assert.equal(await p.getByRole('button', { name: 'הגדלת מספר המטופלים' }).count(), 0);
  await click(/מפגש קבוצתי/);
  await click('שתי מטפלות');
  await click('הגדלת מספר המטופלים');
  assert.equal(await button('הגדלת מספר המטופלים').isDisabled(), true);
  await p.getByLabel('שם המפגש', { exact: false }).fill('מפגש תרגול');
  await p.getByLabel('מועד המפגש').click();
  await p.getByLabel('תאריך ושעת המפגש').fill('2027-01-10T10:00');
  await click('המשך להרשאות');
  const creation = p.getByRole('switch', { name: 'יצירת רקעים וציור' });
  const props = p.getByRole('switch', { name: 'שימוש באביזרים' });
  assert.equal(await p.getByRole('switch', { checked: true }).count(), 8);
  await p.getByRole('status').getByText('8 מתוך 8').waitFor();
  await capture('permissions');
  const warmupSwitch = p.getByRole('switch', { name: 'פעילויות חימום' });
  assert.ok(await warmupSwitch.isChecked());
  await warmupSwitch.click();
  assert.ok(!(await warmupSwitch.isChecked()));
  await warmupSwitch.click();
  await creation.click();
  await props.click();
  assert.equal(await p.getByRole('switch', { checked: true }).count(), 6);
  assert.equal(await p.locator('.foyer-dialogue input[type=checkbox]').count(), 0);
  const speech=p.getByLabel('דיבור בפתיחה');
  assert.equal(await speech.inputValue(),'free');
  await speech.selectOption('staff');
  await click('יצירת מפגש');
  await heading('ההזמנה מוכנה');
  await capture('invitation');
  await p.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async () => {
          throw new Error('Simulated clipboard unavailable');
        },
      },
    }),
  );
  await click('העתקת קישור');
  const manual = p.locator('.foyer-fallback input');
  await manual.focus();
  assert.ok(
    await manual.evaluate(
      (el) =>
        el.selectionStart === 0 && el.selectionEnd === el.value.length && el.value.includes('#join='),
    ),
  );
  await manual.blur();
  await click('שיתוף קישור');
  const childLink = await p.getByRole('link', { name: 'פתיחת חלון משתתף' }).getAttribute('href');
  assert.ok(childLink.startsWith(base + '#join='));
  await click('סגירה');
  await click(/הזמנת מטפלת נוספת/);
  await click('שיתוף קישור למטפלת');
  const coLink = await p.getByRole('link', { name: 'פתיחת חלון למטפלת נוספת' }).getAttribute('href');
  assert.ok(coLink.startsWith(base + '#joinHost=') && coLink !== childLink);
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  await click(/חזרה לעריכה/);
  assert.equal(await p.getByLabel('שם המפגש').inputValue(), 'מפגש תרגול');
  await p.getByLabel('שם המפגש').fill('טיוטה');
  await p.getByLabel('כינוי').fill('טיוטה ללא שמירה');
  await click('חזרה');
  await click(/חזרה לעריכה/);
  assert.equal(await p.getByLabel('שם המפגש').inputValue(), 'מפגש תרגול');
  assert.equal(await p.getByLabel('כינוי').inputValue(), 'מטפלת לדוגמה');
  await click('מטפלת אחת');
  await click('המשך להרשאות');
  assert.equal(await creation.isChecked(), false);
  assert.equal(await props.isChecked(), false);
  await creation.click();
  assert.equal(await speech.inputValue(),'staff');
  await speech.selectOption('free');
  await click('שמירת השינויים');
  await heading('ההזמנה מוכנה');
  assert.equal(await button(/הזמנת מטפלת נוספת/).count(), 0);
  await click(/חזרה לעריכה/);
  await click('שתי מטפלות');
  await click('המשך להרשאות');
  assert.ok(await creation.isChecked());
  assert.equal(await props.isChecked(), false);
  await click('שמירת השינויים');
  await click('המשך להכנת המפגש');
  await heading('הכנה למפגש');
  await capture('equipment');
  assert.equal(await p.evaluate(() => window.testStreams.length), 0);
  await p.evaluate(() => (window.denyTestDevice = true));
  await click('בדיקת מצלמה');
  await p
    .getByRole('alert')
    .filter({ hasText: /לא התקבלה הרשאת גישה/ })
    .waitFor();
  await p.evaluate(() => (window.denyTestDevice = false));
  await click('בדיקת מצלמה');
  await p.waitForFunction(() => document.querySelector('.foyer-preview video')?.videoWidth > 0);
  await click('בדיקת מיקרופון');
  await p.locator('meter').waitFor();
  await click('בדיקת רמקולים');
  await p.getByText(/אם לא שמעתם צליל/).waitFor();
  await click('חזרה להזמנה');
  await p.waitForFunction(() =>
    window.testStreams.every((s) => s.getTracks().every((t) => t.readyState === 'ended')),
  );
  await click('חזרה לעמוד הבית');
  await button('פתיחת מפגש').waitFor();
  await capture('available');
  await click('פתיחת מפגש');
  await click('ביטול');
  await click('חזרה');
  await heading('ההזמנה מוכנה');
  await click('ביטול');
  await click('כן, לבטל את המפגש');
  await heading('המפגשים שלי');
  await click('התנתקות');
  await button('כניסת מטפלות').waitFor();
  await click('כניסת מטפלות');
  await p.getByText('כלי פיתוח', { exact: true }).click();
  await click('כניסה עם מפתח');
  await p.getByLabel('מפתח מנחה מקומי').fill(key);
  await click('התחברות');
  await heading('המפגשים שלי');
  await click('התנתקות');
  await button('כניסת מטפלות').waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'PASS: entry, help, privacy, invalid invitation, authenticated dashboard, editable wizard and permissions, separate invitations, actual local preflight, device denial and cleanup, available meeting, cancel and logout.',
  );
} catch (e) {
  const message = String(e?.message)
    .replaceAll(key, '[redacted]')
    .replace(/https?:\S+/g, '[URL]')
    .split('\n')
    .slice(0, 4)
    .join(' ')
    .slice(0, 320);
  console.error('Failed at ' + step + ': ' + message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
