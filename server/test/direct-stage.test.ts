import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Rooms } from '../src/rooms.js'

function fixture(count = 3) {
  let now = 10_000
  const rooms = new Rooms(() => now)
  const h = rooms.create('host', 'מנחה', false, 'group', 'team')
  const act = (socket: string, action: string, fields: Record<string, unknown> = {}) =>
    rooms.act(socket, { op: 'director', action, ...fields })
  const host = (action: string, fields: Record<string, unknown> = {}) => act('host', action, fields)
  const ids = Array.from({ length: count }, (_, i) => {
    const key = 'guest' + i
    const guest = rooms.join(key, h.roomId, key)
    rooms.act('host', { op: 'approve', id: guest.selfId })
    return guest.selfId
  })
  rooms.act('host', { op: 'start' })
  const state = (socket = 'host') => rooms.view(socket)!.director!
  const advance = (ms: number) => {
    now += ms
    return rooms.expirePrompts(h.roomId)
  }
  return { h, ids, host, act, state, advance, rooms }
}

test('dragging actors into a scene needs no role form and returning the lead hands over the story', () => {
  const { ids: [a,b,c], host, act, rooms, state } = fixture()
  const enter = (id: string) => host('stageActor', { id, value: true })
  const exit = (id: string) => host('stageActor', { id, value: false })
  assert.throws(() => enter(a))
  host('stageOpen', { value: true })
  enter(a)
  assert.equal(rooms.view('guest1')?.exercise, true)
  assert.throws(() => enter(a))
  enter(b)
  enter(c)
  assert.deepEqual(state('guest1').cast.map(q => q.role), ['בעל הסיפור', '', ''])
  assert.equal(rooms.view('guest1')?.people.find(q => q.id === b)?.role, '')
  host('leadDirecting', { id: a, value: true })
  host('role', { id: c, value: 'מורה' })
  assert.throws(() => act('guest0', 'stageLead', { id: b }))
  host('stageLead', { id: b })
  assert.equal(state().leadDirecting, false)
  assert.equal(state().lead, b)
  assert.deepEqual(state().cast.map(q => q.role), ['', 'בעל הסיפור', 'מורה'])
  host('position', { id: b, x: 10, y: 40 })
  host('leadDirecting', { id: b, value: true })
  exit(b)
  assert.equal(state().lead, a)
  assert.equal(state().leadDirecting, false)
  assert.equal(state().positions[b], undefined)
  assert.equal(rooms.view('host')?.people.find(q => q.id === b)?.stage, false)
  host('restoreRoles')
  assert.deepEqual(state().cast, [{ id: a, role: 'בעל הסיפור' }, { id: c, role: '' }])
  exit(c)
  exit(a)
  assert.equal(state().stageOpen, true)
  assert.equal(rooms.view('host')?.exercise, false)
  assert.deepEqual(state().cast, [])
  host('circle')
  assert.throws(() => enter(a))
})

test('stage entry follows move and role permissions, never accepts an invitation or changes another child', () => {
  const { ids: [a,b], h, host, act, state } = fixture()
  const join = (id: string = a) => act('guest0', 'stageActor', { id, value: true })
  host('stageOpen', { value: true })
  assert.throws(() => host('stageActor', { id: h.selfId, value: true }))
  assert.throws(() => join())
  host('permission', { id: a, key: 'move', value: true })
  assert.throws(() => join(b))
  host('movement', { value: 'locked' })
  assert.throws(() => join())
  host('movement', { value: 'guided' })
  host('permission', { id: a, key: 'role', value: false })
  assert.throws(() => join())
  assert.throws(() => host('stageActor', { id: a, value: true }))
  host('permission', { id: a, key: 'role', value: true })
  host('stageActor', { id: b, value: true })
  host('offerRole', { id: a, role: 'שכן' })
  assert.throws(() => join())
  act('guest0', 'respondRole', { ref: state('guest0').roleInvites[0].ref, value: false })
  host('pauseActivity', { value: true })
  assert.throws(() => join())
  host('pauseActivity', { value: false })
  join()
  assert.equal(state().cast[1].id, a)
  host('permission', { id: a, key: 'move', value: false })
  assert.throws(() => act('guest0', 'stageActor', { id: b, value: false }))
  act('guest0', 'stageActor', { id: a, value: false })
  assert.equal(state().cast.length, 1)
  assert.equal(state().lead, b)
})

test('facilitator can resize a permitted live actor, not a spectator or a paused or locked actor', () => {
  const { ids: [a,b], rooms, host } = fixture()
  host('stageOpen', { value: true })
  host('stageActor', { id: a, value: true })
  const size = (id: string, value = 1.25) => rooms.act('host', { op: 'size', id, value })
  assert.throws(() => size(b))
  assert.throws(() => size(a, 10))
  size(a)
  assert.equal(rooms.view('guest1')?.people.find(p => p.id === a)?.size, 1.25)
  assert.throws(() => rooms.act('guest1', { op: 'size', id: a, value: 1 }))
  host('pauseActivity', { value: true })
  assert.throws(() => size(a))
  host('pauseActivity', { value: false })
  host('permission', { id: a, key: 'size', value: false })
  assert.throws(() => size(a))
})

for (const count of [3, 9])
  test('X-03 clockwise transfers are atomic with ' + (count + 1) + ' callers', () => {
    const { h, ids, host, act, state } = fixture(count)
    host('warmup', { value: 'ball', first: ids[0] })
    host('pass', { value: 'clockwise' })
    for (const [i, current] of ids.entries()) {
      const next = ids[(i + 1) % ids.length]
      const { turn, turnSeq, passTargets } = state('guest' + i)
      assert.equal(turn, current)
      assert.deepEqual(passTargets, [next])
      assert.throws(() => act('guest' + i, 'turn', { id: ids[(i + 2) % ids.length], turnSeq }))
      act('guest' + i, 'turn', { id: next, turnSeq })
      assert.equal(state().turn, next)
      assert.throws(() => host('turn', { id: ids[(i + 2) % ids.length], turnSeq }))
      assert.equal(state().turnSeq, turnSeq + 1)
    }
    host('pass', { value: 'clockwise', includeHosts: true })
    for (const id of ids.slice(1)) host('turn', { id })
    assert.deepEqual(state().passTargets, [h.selfId])
  })

test('X-03/04 catch timeout, invalidation, pause, disconnect and stale object edits', () => {
  const {
    host,
    act,
    ids: [a, b, c],
    state,
    advance,
    rooms,
  } = fixture()
  host('warmup', { value: 'object', first: a, object: 'כוכב' })
  host('pass', { value: 'free', catchEnabled: true })
  const first = state().turnSeq
  act('guest0', 'turn', { id: b, turnSeq: first })
  assert.equal(state().catchUntil, 14_000)
  assert.deepEqual(state('guest1').passTargets, [])
  assert.throws(() => act('guest1', 'turn', { id: c }))
  assert.throws(() => act('guest1', 'objectLook', { shape: 'ball' }))
  assert.throws(() => act('guest2', 'catch'))
  act('guest1', 'catch', { turnSeq: state().turnSeq })
  assert.throws(() => act('guest1', 'catch'))
  act('guest1', 'turn', { id: a })
  assert.equal(advance(3999), false)
  assert.equal(advance(1), true)
  assert.throws(() => act('guest0', 'objectLook', { shape: 'ball', turnSeq: first }))
  act('guest0', 'objectLook', { shape: 'ball', turnSeq: state().turnSeq })
  assert.equal(state().objectLook.shape, 'ball')
  host('warmupPaused', { value: true })
  assert.deepEqual(state().passTargets, [])
  host('warmupPaused', { value: false })
  act('guest0', 'turn', { id: b })
  rooms.disconnect('guest1')
  assert.equal(state().catchUntil, 0)
  assert.equal(state().turn, '')
})

test('X-01 group permissions validated for every participant before committing', () => {
  const {
    host,
    act,
    ids: [a, b, c],
    state,
  } = fixture()
  const grant = { ids: [a, b], key: 'draw', value: true }
  assert.throws(() => host('permissionGroup', { ...grant, ids: [a, b, 'unknown'] }))
  assert.throws(() => host('permissionGroup', { ...grant, ids: [a, a] }))
  assert.throws(() => act('guest1', 'permissionGroup', grant))
  assert.deepEqual(state().overrides, {})
  host('permissionGroup', grant)
  assert.deepEqual(state().overrides, { [a]: { draw: true }, [b]: { draw: true } })
  assert.deepEqual(state('guest0').overrides, { [a]: { draw: true } })
  assert.deepEqual(state('guest2').overrides, {})
  host('warmup', { value: 'ball', first: a })
  host('permissionGroup', { ids: [a, c], key: 'warmup', value: false })
  assert.equal(state().turn, '')
})

test('X-06/08 direct role offers, assigned chair drag and server revocation', () => {
  const {
    host,
    act,
    ids: [a, b, c],
    state,
  } = fixture()
  host('launch', { lead: a, cast: [{ id: a, role: 'ילד' }] })
  host('offerRole', { id: b, role: 'מורה' })
  let ref = state('guest1').roleInvites[0].ref
  assert.equal(state('guest0').roleInvites.length, 0)
  assert.equal(state('guest2').roleInvites.length, 0)
  assert.throws(() => act('guest2', 'respondRole', { value: true, ref }))
  act('guest1', 'respondRole', { value: false, ref })
  assert.equal(state().cast.length, 1)
  host('offerRole', { id: b, role: 'שכן' })
  ref = state('guest1').roleInvites[0].ref
  act('guest1', 'respondRole', { value: true, ref })
  assert.equal(state().cast[1].role, 'שכן')
  assert.throws(() => act('guest1', 'respondRole', { value: true, ref }))
  host('permissionGroup', { ids: [a, b, c], key: 'move', value: true })
  host('chair', { visible: true, actor: b, figure: true })
  assert.throws(() => act('guest0', 'chair', { x: 34 }))
  assert.throws(() => act('guest1', 'chair', { actor: a }))
  act('guest1', 'chair', { x: 38, name: 'אבא' })
  assert.equal(state().chair.x, 38)
  assert.equal(state().chair.figure, true)
  host('permission', { id: b, key: 'move', value: false })
  assert.throws(() => act('guest1', 'chair', { x: 44 }))
  host('chair', { visible: false })
  assert.equal(state().chair.figure, false)
})

test('X-02 hiding the question preserves private choices and skips', () => {
  const {
    host,
    act,
    ids: [a],
    state,
  } = fixture()
  host('phase', { value: 'checkin', first: a, question: 'איך הגעתי היום?' })
  host('allowExpression', { value: true })
  act('guest0', 'expression', { value: '#332266' })
  act('guest0', 'skip', { value: true })
  assert.throws(() => act('guest0', 'questionHidden', { value: true }))
  host('questionHidden', { value: true })
  assert.equal(state('guest1').question, '')
  assert.deepEqual(state('guest1').expressions, {})
  assert.equal(state('guest1').skipId, '')
  host('questionHidden', { value: false })
  assert.equal(state('guest0').question, 'איך הגעתי היום?')
  assert.deepEqual(state().expressions, { [a]: '#332266' })
  assert.equal(state().skipId, a)
})

test('X-05 second performer explicitly opts in and can withdraw', () => {
  const {
    host,
    act,
    ids: [a, b, c],
    state,
  } = fixture()
  host('warmup', { value: 'theatre', first: a })
  const invite = () => host('improvInvite', { lead: a, id: b })
  invite()
  const ref = state('guest1').improvInvite!.ref
  assert.equal(state('guest0').improvInvite, null)
  assert.throws(() => act('guest2', 'improvReply', { ref, value: true }))
  act('guest1', 'improvReply', { ref, value: false })
  assert.equal(state().improvPartner, '')
  invite()
  assert.throws(() => act('guest1', 'improvReply', { ref, value: true }))
  act('guest1', 'improvReply', { ref: state('guest1').improvInvite!.ref, value: true })
  assert.equal(state('guest2').improvPartner, b)
  act('guest1', 'pose', { id: b, value: 'wave' })
  assert.throws(() => act('guest2', 'pose', { id: c, value: 'wave' }))
  act('guest0', 'skip', { value: true })
  assert.equal(state().skipId, a)
  assert.equal(state('guest1').skipId, '')
  act('guest1', 'improvStop')
  assert.throws(() => act('guest1', 'pose', { id: b, value: 'wave' }))
  invite()
  host('turn', { id: c })
  assert.equal(state('guest1').improvInvite, null)
  assert.equal(state().skipId, '')
})

test('only staff can direct swap and double immediately in a non-demo room', () => {
  const { host, act, ids: [a, b, c], state } = fixture()
  host('launch', { lead: a, cast: [{ id: a, role: 'א' }, { id: b, role: 'ב' }] })
  const swap = { from: a, to: b, immediate: true }
  const twin = { id: c, target: a, atLead: true, immediate: true }
  assert.throws(() => act('guest0', 'swap', swap))
  assert.throws(() => act('guest2', 'double', twin))
  host('permission', { key: 'swap', id: b, value: false })
  assert.throws(() => host('swap', swap))
  host('permission', { key: 'swap', id: b, value: true })
  host('swap', swap)
  assert.equal(state('guest0').swap, null)
  assert.equal(state('guest0').cast.find(x => x.id === a)?.role, 'ב')
  host('permission', { key: 'double', id: c, value: false })
  assert.throws(() => host('double', twin))
  host('permission', { key: 'double', id: c, value: true })
  host('double', twin)
  const active = state('guest2').double!
  assert.deepEqual(active.pendingIds, [])
  assert.ok(active.approved && active.accepted)
  act('guest2', 'stopDouble', { ref: active.ref })
  assert.equal(state().double, null)
})

test('X-08 both real participants must consent to a proposed double', () => {
  const {
    host,
    act,
    ids: [a, b, c],
    state,
    rooms,
  } = fixture()
  host('launch', {
    lead: a,
    cast: [
      { id: a, role: 'א' },
      { id: b, role: 'ב' },
    ],
  })
  host('double', { id: c, target: b })
  const ref = state().double!.ref
  assert.deepEqual(state().double!.pendingIds, [c, b])
  assert.equal(state('guest0').double, null)
  act('guest1', 'acceptDouble', { ref })
  assert.equal(state().double!.accepted, false)
  assert.throws(() => act('guest1', 'acceptDouble', { ref }))
  act('guest2', 'acceptDouble', { ref })
  assert.equal(state().double!.accepted, true)
  rooms.disconnect('guest1')
  assert.equal(state().double, null)
})

test('X-06 scene preapproval never accepts on behalf of a real actor', () => {
  const {
    host,
    act,
    ids: [a, b, c],
    state,
  } = fixture()
  host('launch', { lead: a, cast: [{ id: a, role: 'א' }] })
  host('leadDirecting', { id: a, value: true })
  host('preapproveRoles', { lead: a, value: true })
  act('guest0', 'inviteActor', { id: b, role: 'ב' })
  const offer = state('guest1').roleInvites[0]
  assert.equal(offer.approved, true)
  assert.equal(offer.accepted, false)
  assert.equal(state().cast.length, 1)
  act('guest1', 'respondRole', { ref: offer.ref, value: true })
  assert.equal(state().cast.length, 2)
  act('guest0', 'inviteActor', { id: c, role: 'ג' })
  const ref = state('guest2').roleInvites[0].ref
  host('preapproveRoles', { lead: a, value: false })
  assert.throws(() => act('guest2', 'respondRole', { ref, value: true }))
  host('permission', { id: a, key: 'move', value: true })
  act('guest1', 'moveConsent', { lead: a, value: true })
  act('guest0', 'position', { id: b, x: 20, y: 60 })
  act('guest1', 'moveConsent', { lead: a, value: false })
  assert.throws(() => act('guest0', 'position', { id: b, x: 50, y: 60 }))
  assert.deepEqual(state().positions[b], [20, 60])
})
