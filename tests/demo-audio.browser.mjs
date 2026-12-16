// Run with loopback LiveKit and STAGE_DEV_WEB_PORT pointing to the dev app.
// Synthetic devices and new browser profiles only. Do not use a cloud-backed server.
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { joinChild } from './join-child.mjs';

const origin = 'http://127.0.0.1:' + (Number(process.env.STAGE_DEV_WEB_PORT) || 4310);
const browser = await chromium.launch({
  ...(existsSync('/Applications/Google Chrome.app') ? { channel: 'chrome' } : {}),
  args: [
    '--use-fake-device-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
    '--mute-audio',
  ],
});
const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
async function profile() {
  const context = await browser.newContext({ permissions: ['camera', 'microphone'] });
  await context.addInitScript(() => {
    const WS = window.WebSocket;
    window.WebSocket = class extends WS {
      constructor(url, ...args) {
        if (new URL(url).hostname !== '127.0.0.1') throw Error('Local media only');
        super(url, ...args);
      }
    };
    const RTC = window.RTCPeerConnection;
    const connections = [];
    window.RTCPeerConnection = class extends RTC {
      constructor(...args) {
        super(...args);
        connections.push(this);
      }
    };
    window.audioStats = async () => {
      const stats = [];
      for (const connection of connections) {
        if (connection.connectionState !== 'connected') continue;
        for (const s of (await connection.getStats()).values()) {
          if (s.kind !== 'audio' || s.type !== 'inbound-rtp') continue;
          stats.push({
            stream: s.id,
            audible: window.playing().some(track => track.id === s.trackIdentifier),
            samples: s.totalSamplesReceived,
            hidden: s.concealedSamples,
            energy: s.totalAudioEnergy,
            delay: s.jitterBufferDelay,
            emitted: s.jitterBufferEmittedCount,
            packets: s.packetsReceived,
          });
        }
      }
      return stats;
    };
    window.playing = () => [...document.querySelectorAll('audio')]
      .filter(el => !el.paused && !el.muted && el.srcObject?.active && el.currentTime > 0)
      .flatMap(el => el.srcObject.getAudioTracks());
    window.speakers = () => window.playing().length;
    const getMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async constraints => {
      const stream = await getMedia(constraints);
      if (constraints.audio) {
        const device = stream.getAudioTracks()[0];
        window.micSettings = device.getSettings();
        // Chrome's default intermittent beep may fall between speech samples.
        // Use a continuous local tone for deterministic active-speaker events.
        const context = new AudioContext();
        const tone = context.createOscillator();
        const out = context.createMediaStreamDestination();
        tone.frequency.value = 370;
        tone.connect(out);
        tone.start();
        await context.resume();
        stream.removeTrack(device);
        device.stop();
        const track = out.stream.getAudioTracks()[0];
        stream.addTrack(track);
        const stop = track.stop.bind(track);
        track.stop = () => { stop(); void context.close(); };
      }
      return stream;
    };
  });
  context.setDefaultTimeout(15000);
  return context;
}
try {
  const local = await profile();
  const host = await local.newPage();
  await host.goto(origin);
  await click(host, 'פתיחת הדגמה');
  await click(host, 'הדגמה עם שמע ווידאו');
  await host.getByText('השיחה מחוברת', { exact: true }).waitFor();
  await click(host, 'הפעלת מיקרופון');
  await host.getByRole('button', {name: 'השתקת מיקרופון', exact: true}).waitFor();
  assert.equal(await host.locator('audio').count(), 0, 'A single participant must not hear their own mic');
  await click(host, 'הזמנה למפגש');
  await host.getByRole('button', { name: 'סיכום פעיל', exact: true }).waitFor();
  const link = await host.getByRole('link', { name: /פתיחת חלון משתתף/ }).getAttribute('href');
  assert.equal(new URL(link).origin, origin);
  await click(host, 'משתתפים במפגש');
  const child = async (profile, name) => {
    const page = await profile.newPage();
    await page.goto(link);
    await joinChild(page, name);
    await click(host, 'אישור כניסה');
    await page.getByRole('button', { name: 'השתקת מיקרופון', exact: true }).waitFor();
    return page;
  };
  const sibling = await child(local, 'אחת');
  await host.getByRole('button', { name: 'סיכום פעיל', exact: true }).waitFor({ state: 'hidden' });
  const pair = [host, sibling];
  for (const page of pair) {
    await page.waitForFunction(async () => (await window.audioStats()).some(s => s.packets > 0));
  }
  const speakers = pages => Promise.all(pages.map(page => page.evaluate(() => window.speakers())));
  assert.deepEqual(await speakers(pair), [0, 0], 'Local copies must not play the mic back into the same browser');
  await click(host, 'הגדרות שיחה');
  const monitor = host.getByRole('checkbox', { name: 'השמעת חלונות אחרים בדפדפן הזה' });
  await host.getByText(/השמע בין החלונות בדפדפן הזה מושתק/).waitFor();
  await click(host, 'בדיקת רמקולים');
  await host.getByText(/אם לא שמעתם צליל/).waitFor();
  assert.deepEqual(await speakers(pair), [0, 0], 'Local speaker check must not enable monitoring');
  await monitor.check();
  await host.getByText(/השמע בין החלונות פועל/).waitFor();
  await host.waitForFunction(() => window.speakers() === 1);
  await monitor.uncheck();
  await host.waitForFunction(() => window.speakers() === 0);
  await click(host, 'משתתפים במפגש');
  const remote = await child(await profile(), 'שתיים');
  const pages = [...pair, remote];
  for (const page of pages) {
    await page.waitForFunction(() => window.speakers() > 0);
    await page.waitForFunction(async () => (await window.audioStats()).filter(s => s.packets > 0).length === 2);
    const settings = await page.evaluate(() => window.micSettings);
    assert.equal(settings.echoCancellation, true);
    assert.equal(settings.noiseSuppression, true);
    assert.equal(settings.channelCount, 1);
  }
  assert.deepEqual(await speakers(pages), [1, 1, 2], 'Independent browser profile must hear and be heard');
  await click(host, 'הגדרות שיחה');
  await click(host, 'איסוף לסיכום');
  await host.getByLabel(/המפגש מיועד לבדיקה/).check();
  await click(host, 'בקשת הסכמה מהקבוצה');
  for (const peer of [sibling, remote]) await click(peer.locator('.session-notice'), 'כן');
  await host.getByRole('button', { name: 'סיכום פעיל', exact: true }).waitFor();
  const sample = () => Promise.all(pages.map(page => page.evaluate(() => window.audioStats())));
  for (const page of pages) {
    const steady = await page.locator('.studio-person .face').evaluateAll(faces => faces.every(face => {
      const actor = face.closest('.studio-person');
      const original = actor.hasAttribute('data-speaking');
      const box = () => JSON.stringify(face.getBoundingClientRect());
      const before = box();
      actor.toggleAttribute('data-speaking');
      const unchanged = box() === before;
      actor.toggleAttribute('data-speaking', original);
      return unchanged;
    }));
    assert.ok(steady);
    assert.equal(await page.locator('.actor-voice').count(), 0);
  }
  const start = await sample();
  // Compare exactly the same streams over a fixed observation period.
  await delay(6000);
  const end = await sample();
  const report = [];
  for (const [index, streams] of end.entries()) {
    assert.equal(streams.length, 2);
    assert.equal(streams.filter(s => s.audible).length, index === 2 ? 2 : 1);
    for (const stream of streams) {
      const before = start[index].find(s => s.stream === stream.stream);
      const lost = stream.hidden - before.hidden;
      const received = stream.samples - before.samples;
      assert.ok(received > 240000, 'Less than five seconds of audio arrived in six seconds');
      // A suppressed duplicate still receives packets but need not be decoded for playout.
      assert.ok(stream.packets > before.packets);
      if (stream.audible) assert.ok(stream.energy > before.energy, 'No signal on an audible track');
      assert.ok(lost / received < 0.05, 'Excessive concealed samples on loopback');
      const emitted = stream.emitted - before.emitted;
      const jitterMs = emitted ? Math.round(1000 * (stream.delay - before.delay) / emitted) : null;
      if (stream.audible) assert.ok(jitterMs !== null && jitterMs < 150, 'Excessive loopback jitter buffering');
      report.push({ received, lost, packets: stream.packets - before.packets, jitterMs: stream.audible ? jitterMs : 'muted' });
    }
  }
  await host.getByText(/לפי זיהוי קול/).waitFor({ timeout: 5000 }).catch(async err => {
    console.error('Speaker indicators', await host.locator('[data-speaking]').count(),
      await host.locator('.dt-side').innerText());
    throw err;
  });
  assert.equal(await remote.getByText(/לפי זיהוי קול/).count(), 0);
  assert.equal(await host.locator('.session-speech dt').count(), 6);
  assert.equal(await remote.locator('.session-speech').count(), 0);
  console.log('PASS speaker estimate from a synthetic microphone visible only to host');
  await click(host, 'השהיה');
  for (const page of pages) await page.waitForFunction(() => !document.querySelector('audio'));
  console.log('PASS two demo tabs, monitor override, independent peer, 6 active inbound tracks and pause', report);
} finally {
  await browser.close();
}
