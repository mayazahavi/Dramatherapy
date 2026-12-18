import test from 'node:test';
import assert from 'node:assert/strict';
import { childActions } from '../web/src/childActions.ts';
const scene = (changes = {}, actor = true) => ({
  started: true,
  isHost: false,
  status: 'active',
  selfId: 'a',
  exercise: true,
  people: [
    { id: 'host', isHost: true, supervising: true },
    { id: 'a', online: true, stage: actor },
    { id: 'b', online: true, stage: true },
  ],
  director: {
    phase: 'stage',
    stageOpen: true,
    movement: 'free',
    cast: actor ? [{ id: 'a' }, { id: 'b' }] : [{ id: 'b' }],
    permissions: {
      move: true,
      swap: true,
      double: true,
      props: true,
      draw: true,
      size: true,
      warmup: true,
      role: true,
    },
    overrides: {},
    lead: 'b',
    ...changes,
  },
});
test('no activities while the last facilitator reconnects to media', () => {
  const r = scene();
  r.people[0].supervising = false;
  const a = childActions(r);
  assert.ok(!a.play && !a.swap && !a.draw && !a.move);
});
test('audience may offer to double but cannot control actors or backgrounds', () => {
  const view = childActions(scene({}, false));
  assert.ok(view.double && !view.body && !view.move && !view.swap && !view.background);
});
test('only a lead with direction and double permission can invite an audience member', () => {
  function invite(changes = {}) {
    const r = scene({ lead: 'a', leadDirecting: true, ...changes });
    r.people.push({ id: 'c', online: true, stage: false });
    return childActions(r).canInviteDouble;
  }
  assert.ok(invite()('c'));
  for (const id of ['a', 'b', 'host', 'unknown']) assert.equal(invite()(id), false);
  for (const change of [
    { lead: 'b' },
    { leadDirecting: false },
    { overrides: { a: { double: false } } },
    { overrides: { a: { role: false } } },
    { roleInvites: [{ id: 'c' }] },
    { activityPaused: true },
    { stageOpen: false },
    { doubleBusy: true },
    { swapBusy: true },
  ]) assert.equal(invite(change)('c'), false);
});
test('direct stage entry requires permission and an open stage, not an empty cast', () => {
  assert.ok(childActions(scene({}, false)).joinStage);
  assert.ok(!childActions(scene()).joinStage);
  for (const change of [
    { overrides: { a: { move: false } } },
    { overrides: { a: { role: false } } },
    { movement: 'locked' },
    { activityPaused: true },
    { stageOpen: false },
    { roleInvites: [{id: 'a'}] },
  ]) assert.equal(childActions(scene(change, false)).joinStage, false);
});
test('actor tools react to locks and personal grants', () => {
  const v = childActions(
    scene({ movement: 'locked', overrides: { a: { size: false, props: false, draw: false } } }),
  );
  assert.ok(!v.move && !v.size && !v.props && !v.draw && v.swap && !v.double);
});
test('a child playing with a facilitator can request a swap or a staff double independently', () => {
  const room = scene({lead:'a',cast:[{id:'a'},{id:'host'}]});
  room.people[0].online = true;
  const requests = () => childActions(room);
  assert.equal(requests().swap,true);
  assert.deepEqual(requests().hostDoubles.map(p=>p.id),['host']);
  room.director.overrides.a = {swap:false};
  assert.equal(requests().swap,false);
  assert.equal(requests().hostDoubles.length,1);
  room.director.overrides.a = {double:false};
  assert.equal(requests().swap,true);
  assert.equal(requests().hostDoubles.length,0);
  room.director.overrides.a = {};
  room.director.doubleBusy = true;
  assert.equal(requests().hostDoubles.length,0);
  room.director.doubleBusy = false;
  room.director.cast = [{id:'a'}];
  assert.equal(requests().swap,false);
  assert.equal(requests().hostDoubles.length,1);
  room.people[0].supervising = false;
  assert.equal(requests().hostDoubles.length,0);
});
test('paused activities suppress active tools', () => {
  const v = childActions(scene({ activityPaused: true }));
  assert.ok(!v.move && !v.swap && !v.size && !v.draw && !v.pose);
});
test('motion offers imitation, theatre uses a prompt and size stays on stage', () => {
  const warmup = { phase: 'warmup', stageOpen: false, cast: [], warmup: 'motion' };
  const a = childActions(scene(warmup, false));
  assert.ok(a.pose && !a.size);
  for (const change of [
    { warmup: 'theatre' },
    { warmupPaused: true },
    { overrides: { a: { warmup: false } } },
  ])
    assert.equal(childActions(scene({ ...warmup, ...change }, false)).pose, false);
});
test('only current holder can pass during a free warmup', () => {
  const v = { phase: 'warmup', stageOpen: false, warmup: 'ball', cast: [], pass: 'free', turn: 'a' };
  assert.ok(childActions(scene(v, false)).pass);
  for (const change of [{ turn: 'b' }, { pass: 'guided' }, { warmupPaused: true }, { warmup: 'motion' }])
    assert.ok(!childActions(scene({ ...v, ...change }, false)).pass);
});
