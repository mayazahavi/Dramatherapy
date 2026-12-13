// The test runner supplies a disposable key and loopback-only server without a database or live media.
import { chromium } from 'playwright';
import { existsSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { io } from 'socket.io-client';
import { joinChild } from './join-child.mjs';

const port = Number(process.env.STAGE_TEST_WEB);
const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
assert.ok([4312, 4325].includes(port) && process.env.STAGE_TEST_KEY, 'Use the isolated browser runner');
const base = 'http://127.0.0.1:' + port + '/';
const host = io(base, { transports: ['websocket'], autoConnect: false, reconnection: false });
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
  args: ['--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
const context = await browser.newContext({
  locale: 'he-IL',
  permissions: ['camera', 'microphone'],
  viewport: { width: 1366, height: 768 },
});
const p = await context.newPage();
p.setDefaultTimeout(8500);
let state,
  step = 'setup';
const errors = [];
p.on('pageerror', (e) => errors.push(e.name));
host.on('state', (v) => {
  state = v;
});
const cmd = async (op, payload = {}) => {
  const ack = await host.timeout(5000).emitWithAck('command', { op, ...payload });
  assert.equal(ack.ok, true, 'Host command ' + op);
  return ack;
};
async function until(condition) {
  for (let i = 0; i < 150; i++) {
    if (condition()) return;
    await wait(25);
  }
  assert.fail('Host state did not synchronize');
}
const button = (name) => p.getByRole('button', { name, exact: true });
const click = (name) => button(name).click();
const heading = (name) => p.getByRole('heading', { name, exact: true }).waitFor();
const name = p.getByLabel('איך קוראים לך?', { exact: true });
const clean = async () => {
  assert.equal(await p.locator('audio,video,.actor,.child-room,.dt-side').count(), 0);
  assert.equal(
    await p.evaluate(() =>
      window.streams.every((stream) => stream.getTracks().every((t) => t.readyState === 'ended')),
    ),
    true,
  );
};
async function capture(id) {
  await p.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  if (['join', 'equipment', 'waiting'].includes(id)) {
    const initial = p.viewportSize();
    for (const [width, height] of [
      [1366, 768],
      [1280, 720],
      [1024, 600],
      [844, 390],
      [320, 568],
    ]) {
      await p.setViewportSize({ width, height });
      const [w, h, actionBottom] = await p.evaluate(() => {
        const root = document.documentElement;
        const action = document.querySelector('.child-paper .foyer-primary, .child-status button');
        return [root.scrollWidth, root.scrollHeight, action.getBoundingClientRect().bottom + scrollY];
      });
      const label = id + ' at ' + width + 'x' + height;
      assert.ok(w <= width + 1, 'Horizontal overflow ' + label);
      if (width >= 844) assert.ok(h <= height + 1, 'Vertical overflow ' + label + ' height ' + h);
      assert.ok(actionBottom <= height, 'Action below the fold ' + label + ' bottom ' + actionBottom);
    }
    await p.setViewportSize(initial);
  }
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
    false,
    'Horizontal overflow ' + id,
  );
  if (!(await p.evaluate(() => !!window.axe))) await p.addScriptTag({ path: axePath });
  const issues = await p.evaluate(async () => {
    const { violations } = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
    });
    return violations.map((v) => ({ rule: v.id, elements: v.nodes.map((node) => node.target) }));
  });
  assert.deepEqual(issues, [], 'Accessibility issue at ' + id + ' ' + JSON.stringify(issues));
  if (process.env.STAGE_SCREENSHOTS !== 'yes') return;
  await clean();
  const dir = new URL('../test-results/child-entry/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  await p.screenshot({ path: fileURLToPath(new URL(id + '.png', dir)), fullPage: true, animations: 'disabled' });
}
try {
  await new Promise((ok, fail) => {
    host.once('connect', ok);
    host.once('connect_error', fail);
    host.connect();
  });
  const { roomId } = await cmd('create', {
    name: 'בדיקת צוות',
    credential: process.env.STAGE_TEST_KEY,
    seed: false,
    title: 'שם שאסור להציג בהמתנה',
  });
  const link = base + '#join=' + roomId;
  await p.addInitScript(() => {
    const NativeSocket = window.WebSocket;
    window.WebSocket = class TestSocket extends NativeSocket {
      constructor(url, ...rest) {
        super(url, ...rest);
        if (new URL(url).pathname === '/socket.io/') window.roomTestConnection = this;
      }
    };
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    window.streams = [];
    navigator.mediaDevices.getUserMedia = async (...args) => {
      if (window.testDenied) throw new DOMException('Fixture', 'NotAllowedError');
      const stream = await original(...args);
      window.streams.push(stream);
      return stream;
    };
  });
  step = 'invalid, unknown and alternate link';
  await p.goto(base + '#join=bad');
  await heading('לא הצלחנו לפתוח את המפגש');
  await p.goto(base + '#join=' + randomUUID());
  await heading('לא הצלחנו לפתוח את המפגש');
  await clean();
  await click('קישור אחר');
  await p.getByLabel('קישור ההזמנה מהמנחה').fill(link);
  await click('המשך לבחירת כינוי');
  await heading('מצטרפים למפגש');
  await capture('join');
  await click('עזרה');
  await p.getByRole('dialog').waitFor();
  await p.keyboard.press('Escape');
  step = 'name validation and back';
  await name.fill('   ');
  await click('המשך להכנה למפגש');
  await p.getByRole('alert').waitFor();
  await name.fill('אור');
  await click('המשך להכנה למפגש');
  await heading('מתכוננים למפגש');
  assert.equal(await p.evaluate(() => window.streams.length), 0);
  await capture('equipment');
  await click('חזרה');
  assert.equal(await name.inputValue(), 'אור');
  await click('המשך להכנה למפגש');
  step = 'denied permission, preview and settings';
  await p.evaluate(() => {
    window.testDenied = true;
  });
  await click('בדיקת מצלמה');
  await p
    .getByRole('alert')
    .filter({ hasText: /אין כרגע הרשאה/ })
    .waitFor();
  await p.evaluate(() => {
    window.testDenied = false;
  });
  await click('בדיקת מצלמה');
  await p.waitForFunction(() => document.querySelector('video')?.videoWidth > 0);
  await click('בדיקת מיקרופון');
  await p.locator('meter').waitFor();
  await click('בדיקת שמע');
  await p.getByText(/לא שמעת צליל/).waitFor();
  await p.locator('summary').filter({ hasText: 'הגדרות ציוד' }).click();
  await p.getByRole('combobox', { name: 'בחירת מצלמה' }).waitFor();
  await p.getByRole('combobox', { name: 'בחירת מיקרופון' }).waitFor();
  assert.equal(state.waiting.length, 0);
  await click('חזרה');
  await name.waitFor();
  await clean();
  await click('המשך להכנה למפגש');
  await click('בדיקת מצלמה');
  await p.waitForFunction(() => document.querySelector('video')?.videoWidth > 0);
  await click('בדיקת מיקרופון');
  await p.locator('meter').waitFor();
  await click('הצטרפות למפגש');
  step = 'waiting privacy and withdrawal';
  await heading('ממתינים לאישור');
  await until(() => state.waiting.length === 1);
  await capture('waiting');
  await clean();
  const waitingId = state.waiting[0].id;
  await p.reload();
  await heading('ממתינים לאישור');
  assert.deepEqual(
    state.waiting.map((entry) => entry.id),
    [waitingId],
  );
  await clean();
  assert.equal(await p.getByText('שם שאסור להציג בהמתנה').count(), 0);
  await click('עזרה');
  await p.getByRole('dialog').waitFor();
  await click('הבנתי');
  await click('ביטול בקשת הכניסה');
  await name.waitFor();
  await until(() => !state.waiting.length);
  assert.equal(await p.evaluate(() => sessionStorage.getItem('stage.room.v1') === null), true);
  step = 'mobile preview and denial';
  await p.setViewportSize({ width: 320, height: 700 });
  await capture('small-join');
  await name.fill('אור');
  await click('המשך להכנה למפגש');
  await capture('small-equipment');
  await click('הצטרפות למפגש');
  await heading('ממתינים לאישור');
  await until(() => state.waiting.length === 1);
  await cmd('reject', { id: state.waiting[0].id });
  await heading('הכניסה למפגש לא אושרה');
  await capture('denied');
  await clean();
  await click('סגירה');
  await button('הצטרפות למפגש').waitFor();
  step = 'approval before start, exit and rejoin';
  await p.goto(link);
  await joinChild(p, 'אור');
  await until(() => state.waiting.length === 1);
  await cmd('approve', { id: state.waiting[0].id });
  await heading('הכניסה אושרה');
  await clean();
  await click('יציאה מהמפגש');
  await heading('יצאת מהמפגש');
  await click('הצטרפות מחדש');
  await name.waitFor();
  await until(() => state.people.length === 1);
  await cmd('start');
  await cmd('pause');
  await p.reload();
  await heading('המפגש עדיין לא התחיל');
  await cmd('continue');
  await click('ניסיון חוזר');
  await name.waitFor();
  step = 'active room offline exit and withdrawal after reconnect';
  await joinChild(p, 'אור');
  await until(() => state.waiting.length === 1);
  await cmd('approve', { id: state.waiting[0].id });
  await p.locator('.child-room .actor').first().waitFor();
  await p.waitForFunction(() => window.roomTestConnection?.readyState === WebSocket.OPEN);
  await context.setOffline(true);
  await p.evaluate(() => window.roomTestConnection.close());
  await heading('מנסים להתחבר מחדש');
  await click('יציאה מהמפגש');
  await click('יציאה');
  await heading('יצאת מהמפגש');
  await clean();
  assert.equal(await p.evaluate(() => sessionStorage.getItem('stage.room.v1') === null), true);
  await context.setOffline(false);
  await click('הצטרפות מחדש');
  await name.waitFor();
  await until(() => state.people.length === 1);
  step = 'staff removal after admission is distinct from a denied request';
  await joinChild(p, 'אור');
  await until(() => state.waiting.length === 1);
  const admitted = state.waiting[0].id;
  await cmd('approve', { id: admitted });
  await p.locator('.child-room .actor').first().waitFor();
  await cmd('director', { action: 'remove', id: admitted });
  await heading('החיבור למפגש הסתיים');
  await clean();
  await click('סגירה');
  await button('הצטרפות למפגש').waitFor();
  await p.goto(link);
  step = 'room end while waiting, expired invitation';
  await joinChild(p, 'אור');
  await heading('ממתינים לאישור');
  await cmd('end');
  await heading('המפגש הסתיים');
  await clean();
  await p.reload();
  await heading('המפגש כבר הסתיים');
  assert.equal(await name.count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    'PASS child portal: invalid link, local-only preview, waiting resume, cancellation, denial, admission, offline exit, withdrawal, rejoin, staff removal, paused and ended links, 320px and desktop.',
  );
} catch (e) {
  const message = String(e?.message)
    .replaceAll(process.env.STAGE_TEST_KEY, '[private]')
    .replace(/https?:\S+/g, '[private URL]')
    .split('\n')
    .slice(0, 4)
    .join(' ')
    .slice(0, 280);
  console.error('Child portal test failed at ' + step + ': ' + message);
  process.exitCode = 1;
} finally {
  host.disconnect();
  await browser.close();
}
