import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Rooms } from '../src/rooms.js'

function setup() {
  const rooms = new Rooms()
  const host = rooms.create('h', 'מנחה', false)
  rooms.act('h', { op: 'start' })
  const join = (id: string) => rooms.join(id, host.roomId, id)
  const act = (socket: string, op: string, extra: Record<string, unknown> = {}) =>
    rooms.act(socket, { op, ...extra })
  return { rooms, host, join, act }
}
test('admission protects private group and pending actions; rejected tokens cannot resume', () => {
  const { rooms, join, act } = setup()
  const a = join('a'),
    b = join('b')
  assert.equal(rooms.view('a')?.status, 'waiting')
  assert.deepEqual(rooms.view('a')?.people, [])
  assert.throws(() => act('a', 'approve', { id: b.selfId }))
  assert.throws(() => act('a', 'end'))
  act('h', 'approve', { id: a.selfId })
  assert.equal(rooms.view('a')?.status, 'active')
  assert.deepEqual(rooms.view('a')?.waiting, [])
  act('h', 'reject', { id: b.selfId })
  assert.equal(rooms.view('b')?.status, 'removed')
  assert.throws(() => rooms.resume('b2', b.roomId, b.token))
})
test('loss of facilitator pauses immediately; only token owner can resume and end invalidates all', () => {
  const { rooms, host, join, act } = setup()
  const a = join('a')
  act('h', 'approve', { id: a.selfId })
  rooms.disconnect('h')
  assert.equal(rooms.view('a')?.status, 'paused')
  assert.equal(rooms.authorized('a'), false)
  assert.throws(() => act('a', 'stage', { id: a.selfId }))
  assert.throws(() => rooms.resume('bogus', host.roomId, 'wrong'))
  rooms.resume('h2', host.roomId, host.token)
  assert.equal(rooms.authorized('a'), true)
  act('h2', 'end')
  assert.equal(rooms.view('a')?.status, 'ended')
  assert.throws(() => rooms.resume('a2', host.roomId, a.token))
  assert.throws(() => rooms.join('new', host.roomId, 'new'))
})
test('supervision grace expires after 5 minutes even when nobody requested updates', () => {
  let now = 1
  const rooms = new Rooms(() => now)
  const h = rooms.create('h', 'מנחה', false)
  const a = rooms.join('a', h.roomId, 'א')
  rooms.act('h', { op: 'approve', id: a.selfId })
  rooms.disconnect('h')
  now += 300001
  assert.throws(() => rooms.resume('h2', h.roomId, h.token))
  assert.equal(rooms.view('a')?.status, 'ended')
})
test('manual staging and body size controls do not allow a legacy swap with a real child', () => {
  const { rooms, join, act } = setup()
  const a = join('a'),
    b = join('b')
  for (const p of [a, b]) act('h', 'approve', { id: p.selfId })
  assert.throws(() => act('a', 'stage', { id: a.selfId }))
  act('h', 'movement', { value: true })
  assert.throws(() => act('a', 'stage', { id: a.selfId }))
  act('h', 'director', { action: 'stageOpen', value: true })
  assert.throws(() => act('a', 'stage', { id: b.selfId }))
  act('a', 'stage', { id: a.selfId })
  act('b', 'stage', { id: b.selfId })
  act('h', 'exercise', { value: true })
  act('h', 'role', { id: a.selfId, value: 'תלמידה' })
  act('h', 'role', { id: b.selfId, value: 'מורה' })
  act('a', 'size', { id: a.selfId, value: 1.5 })
  assert.throws(() => act('b', 'size', { id: a.selfId, value: 1 }))
  assert.throws(() => act('a', 'requestSwap'))
  assert.throws(() => act('b', 'approveSwap'))
  assert.throws(() => act('h', 'approveSwap'))
  assert.equal(rooms.view('a')?.people.find((p: any) => p.id === a.selfId)?.role, 'תלמידה')
  assert.equal(rooms.view('b')?.people.find((p: any) => p.id === a.selfId)?.size, 1.5)
})
test('manual role swap rehearsal remains available for two simulated actors only', () => {
  const rooms = new Rooms()
  rooms.create('h', 'מנחה', true)
  const [a, b] = rooms.view('h')!.people.filter((p) => p.simulated)
  for (const q of [a, b]) rooms.act('h', { op: 'stage', id: q.id })
  rooms.act('h', { op: 'exercise', value: true })
  rooms.act('h', { op: 'requestSwap', id: a.id })
  rooms.act('h', { op: 'approveSwap' })
  assert.equal(rooms.view('h')?.people.find((p) => p.id === a.id)?.role, 'תפקיד שני')
})
test('swaps require both actors online and a fresh request after either actor disconnects', () => {
  for (const lost of ['a', 'b']) {
    const { rooms, join, act } = setup()
    const a = join('a'),
      b = join('b'),
      observer = join('observer')
    for (const actor of [a, b]) {
      act('h', 'approve', { id: actor.selfId })
      act('h', 'stage', { id: actor.selfId })
    }
    act('h', 'approve', { id: observer.selfId })
    const direct = (s: string, action: string, extra = {}) => act(s, 'director', { action, ...extra })
    direct('h', 'launch', {
      lead: a.selfId,
      cast: [
        { id: a.selfId, role: 'תפקיד ראשון' },
        { id: b.selfId, role: 'תפקיד שני' },
      ],
    })
    direct('a', 'swap', { from: a.selfId, to: b.selfId })
    const old = rooms.view('h')!.director!.swap!.ref
    rooms.disconnect('observer')
    assert.equal(rooms.view('h')?.director?.swap?.from, a.selfId)
    rooms.disconnect(lost)
    assert.equal(rooms.view('h')?.director?.swap, null)
    assert.throws(() => direct('h', 'approveSwap', { ref: old }))
    const present = lost === 'a' ? 'b' : 'a'
    const missing = lost === 'a' ? a : b
    const pair = { from: lost === 'a' ? b.selfId : a.selfId, to: missing.selfId }
    assert.throws(() => direct(present, 'swap', pair))
    rooms.resume('returned', missing.roomId, missing.token)
    direct('h', 'pauseActivity', { value: false })
    direct(present, 'swap', pair)
    const ref = rooms.view('h')!.director!.swap!.ref
    assert.throws(() => direct('h', 'approveSwap', { ref: old }))
    direct('h', 'approveSwap', { ref })
    direct('returned', 'acceptSwap', { ref })
    assert.equal(rooms.view('h')?.people.find((p) => p.id === a.selfId)?.role, 'תפקיד שני')
  }
})
test('room separation, manual pause, simulated rehearsal, link refusal and identity uniqueness', () => {
  const { rooms, host, join, act } = setup()
  const a = join('a')
  assert.throws(() => rooms.create('a', 'מנחה', true))
  assert.throws(() => rooms.resume('x', a.roomId, a.token))
  const h2 = rooms.create('h2', 'מנחה', true)
  assert.throws(() => act('h2', 'approve', { id: a.selfId }))
  assert.equal(rooms.view('h2')?.people.filter((p: any) => p.simulated).length, 3)
  assert.equal(rooms.mediaRoom('h2'), false)
  assert.equal(rooms.mediaRoom('h'), true)
  act('h', 'pause')
  rooms.disconnect('h')
  rooms.resume('h3', host.roomId, host.token)
  assert.equal(rooms.view('h3')?.status, 'paused')
  act('h3', 'continue')
  act('h3', 'end')
  assert.throws(() => rooms.join('late', host.roomId, 'late'))
  assert.equal(rooms.view('h2')?.roomId, h2.roomId)
})
test('host-only supervision pause is independent of controls and opt-in media', () => {
  const { rooms, join, act, host } = setup()
  const a = join('a')
  act('h', 'approve', { id: a.selfId })
  assert.equal(rooms.isSupervisor('a'), false)
  assert.equal(rooms.isSupervisor('h'), true)
  rooms.pauseForSafety(host.roomId)
  assert.equal(rooms.view('a')?.status, 'paused')
  assert.equal(rooms.authorized('h'), false)
  act('h', 'continue')
  assert.equal(rooms.authorized('a'), true)
  act('h', 'end')
  rooms.pauseForSafety(host.roomId)
  assert.equal(rooms.view('a')?.status, 'ended')
})
test('individual lobby admits a single child and requires host start before activity', () => {
  const rooms = new Rooms()
  const h = rooms.create('h', 'מטפל', false, 'individual')
  const a = rooms.join('a', h.roomId, 'א')
  const b = rooms.join('b', h.roomId, 'ב')
  rooms.act('h', { op: 'approve', id: a.selfId })
  assert.equal(rooms.view('a')?.started, false)
  assert.equal(rooms.authorized('a'), false)
  assert.throws(() => rooms.act('h', { op: 'approve', id: b.selfId }))
  assert.throws(() => rooms.act('a', { op: 'start' }))
  assert.throws(() => rooms.act('h', { op: 'stage', id: a.selfId }))
  rooms.act('h', { op: 'start' })
  assert.equal(rooms.authorized('a'), true)
})
test('leaving supervision explicitly suspends without ending; host can return before deadline', () => {
  const { rooms, join, act, host } = setup()
  const a = join('a')
  act('h', 'approve', { id: a.selfId })
  act('h', 'leave')
  assert.equal(rooms.view('a')?.status, 'paused')
  assert.equal(rooms.authorized('h'), false)
  rooms.resume('h2', host.roomId, host.token)
  assert.equal(rooms.view('a')?.status, 'active')
  assert.equal(rooms.view('h'), undefined)
})
test('ending exercise clears all roles and body sizes, including after a participating child leaves', () => {
  const { rooms, join, act } = setup()
  const a = join('a'),
    b = join('b')
  for (const p of [a, b]) {
    act('h', 'approve', { id: p.selfId })
    act('h', 'stage', { id: p.selfId })
  }
  assert.throws(() => act('a', 'size', { id: a.selfId, value: 1.5 }))
  act('h', 'exercise', { value: true })
  act('a', 'size', { id: a.selfId, value: 1.5 })
  act('b', 'leave')
  assert.equal(rooms.view('h')?.exercise, false)
  const actor = rooms.view('h')!.people.find((v: any) => v.id === a.selfId)!
  assert.equal(actor.size, 1)
  assert.equal(actor.role, '')
  assert.equal(actor.stage, false)
})
test('an outsider with a link cannot infer an ongoing exercise or read its members', () => {
  const { rooms, join, act } = setup()
  const a = join('a'),
    b = join('b')
  for (const p of [a, b]) {
    act('h', 'approve', { id: p.selfId })
    act('h', 'stage', { id: p.selfId })
  }
  act('h', 'exercise', { value: true })
  join('outsider')
  assert.equal(rooms.view('outsider')?.exercise, false)
  assert.equal(rooms.view('outsider')?.people.length, 0)
})
test('default neutral backdrop, only either facilitator can select a shared preset', () => {
  const { rooms, act, join } = setup()
  assert.equal(rooms.view('h')?.scene, 'studio')
  const child = join('a')
  act('h', 'approve', { id: child.selfId })
  assert.throws(() => act('a', 'scene', { value: 'garden' }))
  act('h', 'scene', { value: 'garden' })
  assert.equal(rooms.view('a')?.scene, 'garden')
  rooms.create('demo', 'בדיקה', true)
  act('demo', 'scene', { value: 'classroom' })
  assert.equal(rooms.view('demo')?.scene, 'classroom')
  assert.equal(rooms.view('demo')?.seeded, true)
})
