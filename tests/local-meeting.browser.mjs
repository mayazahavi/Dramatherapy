// Local development only. Use an isolated checkout with the bundled loopback server.
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright';
import { readFileSync, existsSync } from 'node:fs';
import { joinChild } from './join-child.mjs';
import { local } from '../scripts/local.mjs';
import assert from 'node:assert/strict';

const port = Number(process.env.STAGE_DEV_WEB_PORT || 4310);
assert.ok(Number.isInteger(port) && port >= 1024 && port < 65535);
const base = 'http://127.0.0.1:' + port;
const browser = await chromium.launch({
  ...(existsSync('/Applications/Google Chrome.app') ? { channel: 'chrome' } : {}),
  args: ['--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
const click = (p, name) => p.getByRole('button', { name, exact: true }).click();
try {
  const page = async () => (await browser.newContext({ permissions: ['camera', 'microphone'], locale: 'he-IL' })).newPage();
  const host = await page();
  const sameBrowser = process.argv.includes('--same-browser');
  const guest = sameBrowser ? await host.context().newPage() : await page();
  for (const p of [host, guest]) p.setDefaultTimeout(12000);
  await host.goto(base);
  await click(host, 'כניסת מטפלות');
  assert.equal(new URL(host.url()).origin, base);
  let password;
  if (process.argv.includes('--key')) {
    await host.getByText('כלי פיתוח', { exact: true }).click();
    await click(host, 'כניסה עם מפתח');
    await host.getByLabel('מפתח מנחה מקומי').fill(readFileSync(local + 'staff-key', 'utf8').trim());
  } else if (process.argv.includes('--local-env')) {
    await host.getByText('כלי פיתוח', { exact: true }).click();
    await click(host, 'הפעלת חשבון מנחה');
    const user = randomBytes(8).toString('hex') + '@example.test';
    password = randomBytes(24).toString('base64url');
    await host.getByLabel('קוד הזמנה').fill(readFileSync(local + 'staff-key', 'utf8').trim());
    await host.getByLabel('כתובת דוא״ל').fill(user);
    await host.getByLabel('סיסמה', { exact: true }).fill(password);
    await click(host, 'הפעלת חשבון');
    await host.getByText('החשבון הופעל. אפשר להתחבר.', { exact: true }).waitFor();
    await host.getByLabel('כתובת דוא״ל').fill(user);
  } else {
    await host.getByText('.local/test-facilitator-password', { exact: true }).waitFor();
    password = readFileSync(local + 'test-facilitator-password', 'utf8').trim();
  }
  if (password) await host.getByLabel('סיסמה', { exact: true }).fill(password);
  await click(host, 'התחברות');
  await host.getByRole('button', { name: /יצירת מפגש טיפולי חדש/ }).click();
  await host.getByLabel('כינוי').fill('מנחה לבדיקה');
  await click(host, 'המשך להרשאות');
  await click(host, 'יצירת מפגש');
  await click(host, 'שיתוף קישור');
  const link = await host.getByRole('link', { name: 'פתיחת חלון משתתף' }).getAttribute('href');
  assert.equal(new URL(link).origin, base);
  await host.keyboard.press('Escape');
  await click(host, 'המשך להכנת המפגש');
  await click(host, 'בדיקת מצלמה');
  await click(host, 'בדיקת מיקרופון');
  const muted = process.argv.includes('--mute-mic');
  await host.locator('meter').waitFor();
  await host.locator('.foyer-preview video').waitFor();
  if (muted) await click(host,'כיבוי מיקרופון');
  await host.getByText(muted ? /המצלמה תופעל והמיקרופון יישאר כבוי/ : /המצלמה תופעל והמיקרופון יופעל/).waitFor();
  await guest.goto(link);
  await joinChild(guest, 'אור');
  await click(host, 'אישור כניסה');
  await guest.getByRole('heading', { name: 'הכניסה אושרה' }).waitFor();
  await click(host, 'התחלת המפגש');
  const verifyCall = async (first = false) => {
    if (first) {
      await guest.getByRole('button', {name:'כיבוי מצלמה', exact:true}).waitFor();
      await guest.getByRole('button', {name:'השתקת מיקרופון', exact:true}).waitFor();
      // The host started with a live preview, the child opted in at admission.
      await host.getByRole('button', {name:'כיבוי מצלמה', exact:true}).waitFor();
      if (muted) await click(host, 'הפעלת מיקרופון');
      await host.getByRole('button', {name:'השתקת מיקרופון', exact:true}).waitFor();
    }
    for (const p of first ? [] : [host, guest]) {
      await click(p, 'הפעלת מצלמה');
      await click(p, 'הפעלת מיקרופון');
    }
    for (const p of [host, guest]) {
      await p.waitForFunction(() => ['[data-local]', ':not([data-local])'].every(selector => {
        const video = document.querySelector('.studio-person' + selector + ' .face video');
        return video?.videoWidth && !video.paused && video.currentTime > 0 && video.srcObject?.active;
      }));
      assert.ok(await p.locator('.studio-person .face video').evaluateAll(all =>
        all.every(video => new DOMMatrix(getComputedStyle(video).transform).a === -1 && video.muted)),
        'A turn towards the other avatar must face the same direction on both screens');
      if (sameBrowser) {
        // Both cameras and microphones are on, but neither tab should play its own device back.
        assert.equal(await p.locator('audio').count(), 0, 'Same-browser microphone echo');
      } else {
        await p.waitForFunction(() => [...document.querySelectorAll('audio')].some(el =>
          !el.paused && !el.muted && el.currentTime > 0 && el.srcObject?.active));
        assert.equal(await p.locator('audio').count(), 1, 'Exactly one incoming microphone per peer');
      }
    }
  };
  await verifyCall(true);
  if (sameBrowser) {
    await click(host, 'הגדרות שיחה');
    const monitor = host.getByRole('checkbox', { name: 'השמעת חלונות אחרים בדפדפן הזה' });
    await monitor.check();
    await host.waitForFunction(() => {
      const el = document.querySelector('audio');
      return el?.srcObject?.active && !el.paused && !el.muted && el.currentTime > 0;
    });
    assert.equal(await guest.locator('audio').count(), 0, 'Monitoring is local to the tab that opts in');
    await monitor.uncheck();
    await host.locator('audio').waitFor({ state: 'detached' });
  }
  await click(host, 'השהיה');
  await host.getByRole('heading', { name: 'המפגש מושהה' }).waitFor();
  for (const p of [host, guest]) await p.locator('video, audio').first().waitFor({ state: 'detached' });
  await click(host, 'המשך המפגש');
  await verifyCall();
  await click(host, 'סיום המפגש');
  await click(host, 'סיום לכולם');
  await guest.getByRole('heading', { name: 'המפגש הסתיים' }).waitFor();
  console.log('PASS meeting setup, admission, mirrored cameras, pause, resume, end,',
    sameBrowser ? 'same-browser echo protection' : 'two-way audio between independent peers');
} finally {
  await browser.close();
}
