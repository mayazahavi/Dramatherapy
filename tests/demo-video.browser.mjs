import { joinChild } from './join-child.mjs';
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
  args: ['--use-fake-device-for-media-stream'],
});
const base = 'http://127.0.0.1:' + (process.env.STAGE_TEST_WEB === '4312' ? 4312 : 4310) + '/';
const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
async function demo() {
  const p = await browser.newPage({ permissions: ['camera'], locale: 'he-IL' });
  p.setDefaultTimeout(4500);
  await p.addInitScript(() => {
    window.requests = [];
    window.tracks = [];
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      window.requests.push(constraints);
      if (window.deny) throw new DOMException('denied', 'NotAllowedError');
      const stream = await capture(constraints);
      window.tracks.push(...stream.getTracks());
      if (window.hold) await new Promise((resolve) => (window.release = resolve));
      return stream;
    };
  });
  await p.goto(base);
  await click(p, 'פתיחת הדגמה');
  const quiet = p.getByRole('button', { name: 'הדגמה שקטה' });
  await quiet.or(p.locator('.actor.facilitator')).first().waitFor();
  if (await quiet.isVisible()) await quiet.click();
  await p.locator('.actor.facilitator').waitFor();
  assert.equal(await p.evaluate(() => window.requests.length), 0);
  return p;
}
async function frames(p, selector) {
  await p.waitForFunction((s) => {
    const v = document.querySelector(s + ' video');
    return (
      v && v.muted && v.videoWidth > 0 && v.currentTime > 0 && v.srcObject?.getAudioTracks().length === 0
    );
  }, selector);
  assert.equal(await p.locator('.actor video').count(), 1);
}
async function stopped(p) {
  await p.waitForFunction(
    () =>
      window.tracks.length > 0 &&
      window.tracks.every((t) => t.readyState === 'ended') &&
      !document.querySelector('.actor video'),
  );
}
async function closeRoom(p) {
  await click(p, 'סיום המפגש');
  await click(p, 'סיום לכולם');
  await p.getByRole('heading', { name: 'המפגש הסתיים' }).waitFor();
}
try {
  const p = await demo();
  const guest = await browser.newPage();
  guest.setDefaultTimeout(4500);
  await click(p, 'הזמנה למפגש');
  await guest.goto(await p.getByRole('link', { name: /פתיחת חלון משתתף/ }).getAttribute('href'));
  await joinChild(guest, 'צופה');
  await click(p, 'משתתפים במפגש');
  await click(p, 'אישור כניסה');
  await guest.locator('.actor.facilitator').waitFor();
  await p.evaluate(() => (window.deny = true));
  await click(p, 'הפעלת מצלמה');
  await p.getByRole('alert').filter({ hasText: /מצלמה/ }).waitFor();
  await p.evaluate(() => (window.deny = false));
  await click(p, 'הפעלת מצלמה');
  await frames(p, '.facilitator');
  const target = p.getByLabel('הצגת הווידאו על');
  assert.equal(await target.locator('option').count(), 4);
  await target.selectOption({ label: 'אור' });
  await click(p, 'פעולות עבור אור');
  await click(p, 'העברה לבמה');
  await frames(p, '.onstage');
  await guest.locator('.onstage').waitFor();
  assert.equal(await guest.locator('.actor video').count(), 0);
  assert.equal(await p.evaluate(() => window.tracks.length), 1);
  await click(p, 'כיבוי מצלמה');
  await stopped(p);
  await click(p, 'הפעלת מצלמה');
  await frames(p, '.onstage');
  await click(p, 'השהיה');
  await stopped(p);
  await click(p, 'המשך המפגש');
  await p.getByRole('button', { name: 'הפעלת מצלמה' }).waitFor();
  assert.equal(await p.evaluate(() => window.requests.length), 3);
  await click(p, 'הפעלת מצלמה');
  await frames(p, '.onstage');
  assert.ok(await p.evaluate(() => window.requests.every((c) => c.audio === false && !!c.video)));
  await closeRoom(p);
  await stopped(p);
  const late = await demo();
  await late.evaluate(() => (window.hold = true));
  await click(late, 'הפעלת מצלמה');
  await late.waitForFunction(() => !!window.release);
  await closeRoom(late);
  await late.evaluate(() => window.release());
  await stopped(late);
  console.log(
    'PASS: opt-in camera, denied permission, local-only video on stage, no audio, stop, pause, end and late permission cleanup.',
  );
} finally {
  await browser.close();
}
