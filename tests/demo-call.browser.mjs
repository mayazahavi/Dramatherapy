// Run against the local development server with loopback LiveKit and fake devices.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { joinChild } from './join-child.mjs';

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
  args: ['--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
const button = (page, name) => page.getByRole('button', { name, exact: true });
const click = (page, name) => button(page, name).click();
async function open() {
  const page = await browser.newPage({ locale: 'he-IL', permissions: ['camera', 'microphone'] });
  page.setDefaultTimeout(10500);
  await page.addInitScript(() => {
    const WS = window.WebSocket;
    window.WebSocket = class extends WS {
      constructor(url, ...args) {
        if (new URL(url).hostname !== '127.0.0.1') throw Error('Local tests only');
        super(url, ...args);
      }
    };
  });
  return page;
}
try {
  const host = await open();
  const child = await open();
  const origin = 'http://127.0.0.1:' + (Number(process.env.STAGE_DEV_WEB_PORT) || 4310);
  await host.goto(origin);
  await click(host, 'פתיחת הדגמה');
  await click(host, 'הדגמה עם שמע ווידאו');
  await host.getByText('השיחה מחוברת', { exact: true }).waitFor();
  await click(host, 'הזמנה למפגש');
  const link = await host.getByRole('link', { name: /פתיחת חלון משתתף/ }).getAttribute('href');
  assert.equal(new URL(link).origin, origin);
  await child.goto(link);
  await joinChild(child, 'יעל');
  await child.getByRole('heading', { name: 'ממתינים לאישור' }).waitFor();
  assert.equal(await child.locator('video,audio,.actor').count(), 0);
  await click(host, 'משתתפים במפגש');
  await click(host, 'אישור כניסה');
  await child.getByText('מחוברים לשיחה', { exact: true }).waitFor();
  await button(child, 'כיבוי מצלמה').waitFor();
  await button(child, 'השתקת מיקרופון').waitFor();
  await click(host, 'הפעלת מצלמה');
  await click(host, 'הפעלת מיקרופון');
  for (const page of [host, child]) {
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.face video')].filter((v) => v.videoWidth && v.currentTime > 0).length === 2 &&
      [...document.querySelectorAll('audio')].some((a) =>
        a.srcObject?.getAudioTracks().some((t) => t.readyState === 'live')),
    );
  }
  await click(host, 'פעולות עבור יעל');
  await click(host, 'השתקת המיקרופון של יעל');
  await button(child, 'הפעלת מיקרופון').waitFor();
  await button(child, 'כיבוי מצלמה').waitFor();
  await click(host, 'כיבוי המצלמה של יעל');
  await button(child, 'הפעלת מצלמה').waitFor();
  await host.waitForFunction(() => document.querySelectorAll('.face video').length === 1 &&
    ![...document.querySelectorAll('audio')].some(el => el.srcObject?.active));
  await click(host, 'בקשה להפעלת מצלמה');
  await click(child, 'בקשה שממתינה לאישור שלך');
  await child.getByText('המטפלת מבקשת להפעיל את המצלמה').waitFor();
  await click(child, 'לא עכשיו');
  await button(child, 'הפעלת מצלמה').waitFor();
  await click(child, 'הפעלת מצלמה');
  await click(child, 'הפעלת מיקרופון');
  await button(child, 'כיבוי מצלמה').waitFor();
  await button(child, 'השתקת מיקרופון').waitFor();
  await click(child, 'כיבוי מצלמה');
  await click(child, 'השתקת מיקרופון');
  await button(child, 'הפעלת מצלמה').waitFor();
  await button(child, 'הפעלת מיקרופון').waitFor();
  // Opt out of video and stop a delayed mic before permission resolves.
  const late = await open();
  await late.addInitScript(() => {
    const devices = navigator.mediaDevices;
    const acquire = devices.getUserMedia.bind(devices);
    window.calls = [];
    devices.getUserMedia = async constraints => {
      window.calls.push({ camera: !!constraints.video, mic: !!constraints.audio });
      await new Promise(resolve => { window.releaseCapture = resolve; });
      window.delayed = await acquire(constraints);
      return window.delayed;
    };
  });
  await late.goto(link);
  await late.getByLabel('איך קוראים לך?', { exact:true }).fill('רוני');
  await click(late, 'המשך להכנה למפגש');
  await late.getByRole('checkbox', {name:'מצלמה', exact:true}).uncheck();
  await click(late, 'הצטרפות למפגש');
  await late.getByRole('heading', { name:'ממתינים לאישור' }).waitFor();
  assert.deepEqual(await late.evaluate(() => window.calls), []);
  await click(host, 'אישור כניסה');
  await late.waitForFunction(() => !!window.releaseCapture);
  assert.deepEqual(await late.evaluate(() => window.calls), [{camera:false, mic:true}]);
  await click(host, 'פעולות עבור רוני');
  await click(host, 'השתקת המיקרופון של רוני');
  await late.getByText('צוות ההנחיה השתיק את המיקרופון').waitFor();
  await late.evaluate(() => window.releaseCapture());
  await late.waitForFunction(() => window.delayed && !window.delayed.active);
  await button(late, 'הפעלת מיקרופון').waitFor();
  await button(late, 'הפעלת מצלמה').waitFor();
  await click(host, 'השהיה');
  await child.locator('.dt-frozen').waitFor();
  await child.waitForFunction(() => !document.querySelector('video,audio'));
  await click(host, 'המשך המפגש');
  await child.getByText('מחוברים לשיחה', { exact: true }).waitFor();
  for (const page of [host, child]) {
    await button(page, 'הפעלת מצלמה').waitFor();
    assert.equal(await page.locator('video').count(), 0);
  }
  await click(host, 'סיום המפגש');
  await click(host, 'סיום לכולם');
  await child.getByRole('heading', { name: 'המפגש הסתיים' }).waitFor();
  console.log('PASS auto-join after admission, two-way live demo, host stops, voluntary restart, child stops, muted resume and end.');
} finally {
  await browser.close();
}
