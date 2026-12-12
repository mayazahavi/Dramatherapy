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
  await host.goto('http://127.0.0.1:4310/');
  await click(host, 'פתיחת הדגמה');
  await click(host, 'הדגמה עם שמע ווידאו');
  await host.getByText('השיחה מחוברת', { exact: true }).waitFor();
  await click(host, 'הזמנה למפגש');
  const link = await host.getByRole('link', { name: /פתיחת חלון משתתף/ }).getAttribute('href');
  assert.equal(new URL(link).origin, 'http://127.0.0.1:4310');
  await child.goto(link);
  await joinChild(child, 'יעל');
  await child.getByRole('heading', { name: 'ממתינים לאישור' }).waitFor();
  assert.equal(await child.locator('video,audio,.actor').count(), 0);
  await click(host, 'משתתפים במפגש');
  await click(host, 'אישור כניסה');
  await child.getByText('מחוברים לשיחה', { exact: true }).waitFor();
  for (const page of [host, child]) {
    assert.equal(await page.locator('video').count(), 0);
    await click(page, 'הפעלת מצלמה');
    await click(page, 'הפעלת מיקרופון');
  }
  for (const page of [host, child]) {
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.face video')].filter((v) => v.videoWidth && v.currentTime > 0).length === 2 &&
      [...document.querySelectorAll('audio')].some((a) =>
        a.srcObject?.getAudioTracks().some((t) => t.readyState === 'live')),
    );
  }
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
  console.log('PASS live demo with independent consent, bidirectional media, pause, muted resume and end.');
} finally {
  await browser.close();
}
