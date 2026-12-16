// The browser is a participant. An isolated, synthetic facilitator controls the same room.
import { chromium } from 'playwright';
import { io } from 'socket.io-client';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
assert.equal(process.env.STAGE_TEST_WEB, '4312');
const base = 'http://127.0.0.1:4312/';
const host = io(base, { transports: ['websocket'], reconnection: false, autoConnect: false });
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
});
const p = await browser.newPage({
  locale: 'he-IL',
  viewport: { width: 1366, height: 768 },
  reducedMotion: 'reduce',
});
const errors = [],
  issues = [],
  seen = new Set(),
  dir = 'test-results/child-states/';
mkdirSync(dir, { recursive: true });
p.setDefaultTimeout(5500);
p.on('pageerror', (err) => errors.push(err.message));
let state;
host.on('state', (s) => (state = s));
const cmd = async (op, attrs = {}) => {
  const reply = await host.timeout(4000).emitWithAck('command', { op, ...attrs });
  assert.ok(reply.ok, op + ' ' + (attrs.action || '') + ' ' + (reply.error || ''));
  return reply;
};
const act = (action, attrs = {}) => cmd('director', { action, ...attrs });
async function until(check) {
  for (let i = 0; i < 180; i++) {
    if (check()) return;
    await delay(20);
  }
  assert.fail('No update: ' + check.toString());
}
const b = (name) => p.getByRole('button', { name, exact: true });
const click = (name) => b(name).click();
const close = () => click('סגירת החלונית');
const panel = p.locator('#child-panel');
const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
async function shot(n) {
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(130);
  assert.equal(
    await p.locator('.alert,video,input[type=password],input[value*="join="],.dt-menu,.dt-time').count(),
    0,
  );
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.screenshot({
    path: dir + String(n).padStart(2, '0') + '.jpg',
    type: 'jpeg',
    quality: 86,
    animations: 'disabled',
  });
  seen.add(n);
  if (!(await p.evaluate(() => !!window.axe))) await p.addScriptTag({ path: axePath });
  const failures = await p.evaluate(async () =>
    (
      await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
      })
    ).violations.map((v) => [v.id, v.nodes[0].target]),
  );
  if (failures.length) issues.push([n, failures]);
  console.log('Captured', n, ...failures);
}
async function mobile() {
  for (const [width, height] of [
    [320, 568],
    [568, 320],
    [320, 680],
    [390, 844],
    [844, 390],
    [912, 640],
    [1024, 768],
  ]) {
    await p.setViewportSize({ width, height });
    await p.waitForTimeout(100);
    assert.ok(await p.locator('.child-dock').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    assert.ok(
      await p
        .locator('#child-panel')
        .evaluateAll((panels) => panels.every((el) => el.scrollWidth <= el.clientWidth + 1)),
      'panel width ' + width,
    );
    assert.ok(
      await p.evaluate(() =>
        [...document.querySelectorAll('.child-dock button,.child-header,.child-cue,.dt-stage')].every(
          (n) => {
            const r = n.getBoundingClientRect();
            return r.x >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 && r.height > 0;
          },
        ),
      ),
    );
  }
  await p.setViewportSize({ width: 1366, height: 768 });
}
try {
  await new Promise((ok, fail) => {
    host.once('connect', ok);
    host.once('connect_error', fail);
    host.connect();
  });
  const { roomId } = await cmd('create', { name: 'מנחה', seed: true });
  const link = base + '#join=' + roomId;
  await p.goto(link);
  await p.getByLabel('איך קוראים לך?').fill('יעל');
  await shot(1);
  await click('המשך להכנה למפגש');
  await b('הצטרפות למפגש').waitFor();
  await shot(2);
  await click('הצטרפות למפגש');
  await b('ביטול בקשת הכניסה').waitFor();
  await shot(3);
  await until(() => state.waiting.length === 1);
  const id = state.waiting[0].id;
  await cmd('approve', { id });
  const [friend, other] = state.people.filter((x) => x.simulated);
  await p.locator('.self-suffix').waitFor();
  await shot(4);
  await mobile();
  await click('הרמת יד');
  await until(() => state.director.hands.includes(id));
  await act('hand', { id, value: false });
  await b('הרמת יד').waitFor();
  await act('all', { value: true, id });
  await click('תנועה');
  await shot(5);
  await click('מעבר למרכז המעגל');
  await click('חזרה למקום שלי');
  await close();
  await act('phase', { value: 'checkin' });
  await act('question', { value: 'איך הגעתי היום למפגש?' });
  await act('turn', { id });
  await act('allowExpression', { value: true });
  await click('בחירת צבע');
  await click('ירוק');
  await until(() => state.director.expressions[id]);
  await shot(6);
  await close();
  await click('אני רוצה לדלג');
  await until(() => state.director.skipId === id);
  await act('turn', { id: friend.id });
  await b('אני רוצה לדלג').waitFor({ state: 'hidden' });
  for (const value of ['ball', 'object']) {
    await act('warmup', { value });
    assert.equal(state.director.pass, 'free');
    await act('turn', { id });
    if (value === 'object') {
      await click('עיצוב החפץ');
      await click('לב');
      await click('ורוד');
      await click('גדול');
      await until(() => state.director.objectLook.size === 1.25);
      await shot(8);
      await close();
    }
    await b('בחירה למסירה אל ' + friend.name).waitFor();
    if (value === 'ball') {
      await shot(7);
      await mobile();
    }
    await click('בחירה למסירה אל ' + friend.name);
    await until(() => state.director.turn === friend.id);
    await b('ביטול בחירה').waitFor({ state: 'hidden' });
  }
  await act('warmup', { value: 'theatre' });
  await act('instruction', { value: 'בואו נדמיין שאנחנו הולכים על ענן' });
  await act('turn', { id });
  await p.getByText(/עכשיו תורך להציג/).waitFor();
  assert.equal(await p.locator('.child-cue').getByText(/הולכים על ענן/).count(), 0);
  await click('הכלים שלי');
  await click('ידיים למעלה');
  await until(() => state.director.poses[id] === 'handsUp');
  await close();
  await shot(9);
  await act('turn', { id: friend.id });
  await p.locator('.child-cue').getByText('עכשיו התור של ' + friend.name).waitFor();
  assert.equal(await b('הכלים שלי').count(), 0);
  await act('warmup', { value: 'motion' });
  await p.locator('.child-cue').getByText(/אפשר לבחור תנועה או הבעה/).waitFor();
  await click('הכלים שלי');
  await click('ידיים למעלה');
  await p.locator('[data-pose=handsUp]').first().waitFor();
  assert.equal(await p.locator('.actor-body').count(), state.people.length);
  await click('שמחה');
  const expression = p.locator('.studio-person[data-self] .studio-motion-face');
  await expression.waitFor();
  assert.ok(await expression.evaluate((node) => {
    const face = node.parentElement.querySelector('.face');
    return Number(getComputedStyle(node).zIndex) > Number(getComputedStyle(face).zIndex);
  }));
  await shot(10);
  await close();
  const launch = (lead, second) =>
    act('launch', {
      lead,
      cast: [
        { id: lead, role: 'נהגת' },
        { id: second, role: 'נוסע' },
      ],
    });
  await launch(friend.id, other.id);
  await b('הצטרפות ככפיל').waitFor();
  await shot(11);
  await click('הצטרפות ככפיל');
  await shot(18);
  await click('בקשה להצטרף ככפיל');
  await until(() => !!state.director.double);
  await act('approveDouble', { ref: state.director.double.ref });
  await p.locator('.double-player').waitFor();
  await p.locator('.child-cue').getByText('בתפקיד הכפיל לצד ' + friend.name).waitFor();
  await shot(19);
  await click('סיום הכפיל');
  await close();
  await act('endActivity', { value: 'circle' });
  await launch(friend.id, id);
  await cmd('size', { id: friend.id, value: 1.25 });
  await act('prop', { target: friend.id, kind: 'hat' });
  await act('appendInk', { target: friend.id, strokes: [
    { tool: 'line', color: '#2061af', width: 5, points: [[32, 16], [65, 16]] },
  ] });
  await click('התפקיד שלי');
  await shot(12);
  await mobile();
  await b('בקשת החלפת תפקידים').focus();
  await shot(15);
  await click('בקשת החלפת תפקידים');
  await until(() => !!state.director.swap);
  await act('cancelSwap', { ref: state.director.swap.ref });
  await b('בקשת החלפת תפקידים').waitFor();
  await click('בקשת החלפת תפקידים');
  await panel.getByText('ממתינים לאישור המטפלת.').waitFor();
  await shot(16);
  const actor = (who) => p.locator('.actor[data-id="' + who + '"]');
  // Closing the tools panel makes the field wider. Compare positions within it.
  const left = (who) => actor(who).evaluate((el) =>
    Math.round(1000 * parseFloat(el.style.left) / el.closest('.studio-field').clientWidth));
  const before = (await left(id)) - (await left(friend.id));
  await act('approveSwap', { ref: state.director.swap.ref });
  await panel.locator('.child-role strong').getByText('נהגת').waitFor();
  await shot(17);
  const sizeOf = (who) => actor(who).locator('.figure').evaluate(el => Number(el.style.getPropertyValue('--body-scale')));
  async function verifyCostume(driver, passenger) {
    const items = '.hat-anchor .stage-prop, .actor-body .applied-drawing';
    assert.equal(await actor(driver).locator(items).count(), 2);
    assert.equal(await actor(passenger).locator(items).count(), 0);
  }
  async function verifySwap() {
    await actor(id).getByText('נהגת', { exact: true }).waitFor();
    assert.equal((await left(id)) - (await left(friend.id)), -before);
    assert.equal(await sizeOf(id), 1.25);
    assert.equal(await sizeOf(friend.id), 1);
    await verifyCostume(id, friend.id);
  }
  await verifySwap();
  assert.equal(await actor(id).locator('.self-suffix').count(), 1);
  assert.equal(await actor(friend.id).locator('.self-suffix').count(), 0);
  await close();
  await p.reload();
  await verifySwap();
  if (state.director.activityPaused) await act('pauseActivity', { value: false });
  await act('restoreRoles');
  await actor(friend.id).getByText('נהגת', { exact: true }).waitFor();
  assert.equal((await left(id)) - (await left(friend.id)), before);
  assert.equal(await sizeOf(id), 1);
  assert.equal(await sizeOf(friend.id), 1.25);
  await verifyCostume(friend.id, id);
  await act('endActivity', { value: 'circle' });
  await launch(id, friend.id);
  await act('leadDirecting', { id, value: true });
  await click('הסצנה שלי');
  await shot(13);
  await click('הסצנה מוכנה');
  await until(() => state.director.sceneReady);
  await act('chair', { actor: id, visible: true, name: 'חבר', x: 72, y: 55 });
  await close();
  await click('הכיסא שלי');
  await click('מעבר ליד הכיסא');
  await panel.getByLabel('שם לדמות על הכיסא').fill('שכן');
  await click('הצעת שם לכיסא');
  await until(() => !!state.director.chairRequest);
  await act('respondChair', { ref: state.director.chairRequest.ref, value: true });
  await p.locator('.physical-chair').getByText('שכן').waitFor();
  await shot(20);
  const chair = await p.locator('.physical-chair').boundingBox();
  for (const person of await p.locator('.onstage').all()) {
    const box = await person.boundingBox();
    assert.ok(
      box.x + box.width <= chair.x ||
        box.x >= chair.x + chair.width ||
        box.y + box.height <= chair.y ||
        box.y >= chair.y + chair.height,
      'the empty chair must remain visible beside the actors',
    );
  }
  await act('chair', { visible: false });
  await close();
  await act('permission', { key: 'background', id, value: false });
  const sharedPencil = p.getByRole('button', { name: 'עיפרון משותף', exact: true });
  await sharedPencil.waitFor();
  await act('permission', { key: 'draw', id, value: false });
  await sharedPencil.waitFor({ state: 'hidden' });
  await act('permission', { key: 'draw', id, value: true });
  await click('עיפרון משותף');
  await click('חמרה');
  const sheet = p.getByLabel('ציור ישירות על הבמה');
  await sheet.click({ position: { x: 50, y: 75 } });
  await until(() => state.workshop.strokes.some((s) => s.author === id && s.color === '#b96b54'));
  await click('ביטול הקו שלי');
  await until(() => !state.workshop.strokes.length);
  await click('סיימתי');
  await sheet.waitFor({ state: 'hidden' });
  await act('permission', { key: 'background', id, value: true });
  await click('הכלים שלי');
  await shot(21);
  await click('הגוף שלי');
  await click('הגדלת הגוף');
  await until(() => state.people.find((q) => q.id === id).size === 1.25);
  await shot(14);
  await mobile();
  await click('הגדרות');
  await p.getByLabel('טקסט גדול').check();
  await mobile();
  await click('הכלים שלי');
  await click('הגוף שלי');
  await mobile();
  await click('הגדרות');
  await p.getByLabel('טקסט גדול').uncheck();
  await click('הכלים שלי');
  await click('הגוף שלי');
  const resize = async (button, value) => {
    await click(button);
    await until(() => state.people.find((q) => q.id === id).size === value);
  };
  await resize('הגדלת הגוף', 1.5);
  await b('הגדלת הגוף').and(p.locator(':disabled')).waitFor();
  await resize('חזרה לגודל רגיל', 1);
  await resize('הקטנת הגוף', 0.75);
  await b('הקטנת הגוף').and(p.locator(':disabled')).waitFor();
  await resize('חזרה לגודל רגיל', 1);
  await act('permission', { key: 'size', id, value: false });
  await b('הגדלת הגוף').waitFor({ state: 'hidden' });
  await click('אביזרים');
  await click('כתר');
  await shot(22);
  await click('ציור על הגוף');
  const ink = p.getByLabel('ציור ישיר על הגוף');
  await ink.focus();
  await ink.press('Space');
  await ink.press('ArrowRight');
  await ink.press('ArrowUp');
  await ink.press('Space');
  await shot(23);
  await until(() => state.director.drawings.some((q) => q.target === id));
  await click('סיימתי');
  await click('הכלים שלי');
  await click('רקע');
  await click('בית');
  await p.locator('.backdrop.home').waitFor();
  await shot(24);
  await click('יצירת רקע');
  const pad = p.locator('.direct-stage-pad');
  await pad.waitFor();
  const rect = await pad.boundingBox();
  const point = ([x, y]) =>
    p.mouse.move(rect.x + (x + 0.3) * rect.width, rect.y + y * rect.height, { steps: 6 });
  for (const points of [
    [
      [0.4, 0.6],
      [0.58, 0.6],
      [0.58, 0.66],
      [0.4, 0.66],
      [0.4, 0.6],
    ],
    [
      [0.42, 0.66],
      [0.42, 0.8],
    ],
    [
      [0.56, 0.66],
      [0.56, 0.8],
    ],
    [
      [0.41, 0.6],
      [0.41, 0.45],
      [0.57, 0.45],
      [0.57, 0.6],
    ],
  ]) {
    await point(points[0]);
    await p.mouse.down();
    for (const xy of points.slice(1)) await point(xy);
    await p.mouse.up();
  }
  await shot(25);
  assert.equal(await b('התפאורה מוכנה').count(), 0);
  await until(() => state.director.drawings.some((q) => !q.target));
  await act('phase', { value: 'sharing' });
  await act('question', { value: 'מה אני לוקחת איתי מהסיפור?' });
  await act('turn', { id });
  await p.locator('.shared-studio.circle').waitFor();
  assert.equal(await p.locator('.onstage,.backdrop,.physical-chair,.attached-prop').count(), 0);
  await shot(26);
  await click('יציאה מהמפגש');
  await shot(27);
  await click('להישאר במפגש');
  await cmd('pause');
  await p.locator('.dt-frozen').waitFor();
  assert.equal(await p.locator('.actor,.child-dock,video,audio').count(), 0);
  await shot(29);
  await cmd('continue');
  await p.locator('.child-dock').waitFor();
  await cmd('end');
  await p.getByRole('heading', { name: 'המפגש הסתיים' }).waitFor();
  await shot(28);
  await p.reload();
  await p.getByRole('heading', { name: /המפגש כבר הסתיים|לא הצלחנו לפתוח/ }).waitFor();
  await shot(30);
  assert.equal(seen.size, 30);
  assert.deepEqual(errors, []);
  assert.deepEqual(issues, []);
  console.log(
    'PASS 30 child views, activity controls, approvals, offline safety and accessibility checks',
  );
} finally {
  host.disconnect();
  await browser.close();
}
