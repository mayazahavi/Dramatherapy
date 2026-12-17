import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Rooms } from '../src/rooms.js'

function pair(media = false) {
  let now = 0
  const rooms = new Rooms(() => now, media)
  const first = rooms.create('first', 'א', false, 'group', 'staff-id-A')
  const invite = rooms.view('first')!.hostInvite!
  const peer = rooms.joinHost('second', first.roomId, invite, 'ב', 'staff-id-B')
  const child = rooms.join('child', first.roomId, 'ג')
  rooms.act('second', { op: 'approve', id: child.selfId })
  rooms.act('second', { op: 'start' })
  return {
    rooms,
    first,
    peer,
    child,
    invite,
    tick: (ms: number) => {
      now += ms
    },
  }
}
test('facilitators join the stage independently, without occupying child roles', () => {
  const { rooms, first, peer, child } = pair()
  const enter = (socket: string, id: string, value = true) =>
    rooms.act(socket, { op: 'director', action: 'stageActor', id, value })
  const stage = () => rooms.view('child')!.director!
  rooms.act('first', { op: 'director', action: 'stageOpen', value: true })
  assert.throws(() => enter('child', first.selfId))
  assert.throws(() => enter('first', peer.selfId))
  enter('first', first.selfId)
  enter('second', peer.selfId)
  assert.deepEqual(stage().stageHostIds, [first.selfId, peer.selfId])
  assert.deepEqual(stage().cast, [])
  enter('first', child.selfId)
  assert.equal(stage().lead, child.selfId)
  enter('first', first.selfId, false)
  assert.deepEqual(stage().stageHostIds, [peer.selfId])
  rooms.disconnect('second')
  assert.deepEqual(stage().stageHostIds, [])
  assert.equal(stage().lead, child.selfId)
  assert.equal(rooms.view('child')!.status, 'active')
})

test('separate staff key + private invitation, never a child link, never a third facilitator', () => {
  const rooms = new Rooms()
  const h = rooms.create('a', 'א', false, 'group', 'primary-id')
  const invite = rooms.view('a')!.hostInvite
  assert.equal(invite?.length, 43)
  assert.throws(() => rooms.joinHost('b', h.roomId, h.roomId, 'ב', 'other-id'))
  assert.throws(() => rooms.joinHost('b', h.roomId, invite, 'ב', 'primary-id'))
  assert.throws(() => rooms.joinHost('b', h.roomId, invite, 'ב', ''))
  rooms.joinHost('b', h.roomId, invite, 'ב', 'other-id')
  assert.throws(() => rooms.joinHost('c', h.roomId, invite, 'ג', 'other-id-2'))
  assert.equal(rooms.view('b')?.hostInvite, undefined)
  assert.equal(rooms.view('b')?.people.filter((p) => p.isHost).length, 2)
  assert.equal(rooms.view('b')?.people.find((p) => p.isCoHost)?.name, 'ב')
  const child = rooms.join('child', h.roomId, 'ג')
  for (const s of ['a', 'b', 'child']) {
    const payload = JSON.stringify(rooms.view(s))
    assert.ok(
      !payload.includes('primary-id') && !payload.includes('other-id') && !payload.includes(invite!),
    )
  }
  rooms.act('a', { op: 'approve', id: child.selfId })
  assert.equal(rooms.view('child')?.hostInvite, undefined)
  assert.throws(() => rooms.act('child', { op: 'recoverMedia' }))
})
test('same rights, retained session when one leaves, last departure starts recovery', () => {
  const { rooms, peer, first, tick } = pair()
  rooms.act('first', { op: 'leave' })
  tick(301000)
  assert.equal(rooms.view('child')?.status, 'active')
  rooms.act('second', { op: 'movement', value: true })
  rooms.act('second', { op: 'pause' })
  rooms.act('second', { op: 'continue' })
  rooms.disconnect('second')
  assert.equal(rooms.view('child')?.status, 'paused')
  tick(299900)
  rooms.resume('second-2', peer.roomId, peer.token)
  assert.equal(rooms.view('child')?.status, 'active')
  rooms.resume('first-2', first.roomId, first.token)
  rooms.act('second-2', { op: 'end' })
  assert.equal(rooms.view('first-2')?.status, 'ended')
  assert.throws(() => rooms.resume('first-3', first.roomId, first.token))
})
test('verified media supervision survives one provider disconnect but not the second', () => {
  const { rooms, first, tick } = pair(true)
  assert.equal(rooms.authorized('child'), false)
  const hand = () => rooms.act('child', { op: 'director', action: 'hand', value: true })
  assert.throws(hand)
  rooms.confirmMedia('first')
  hand()
  rooms.confirmMedia('second')
  assert.equal(rooms.authorized('child'), true)
  rooms.loseMedia('first')
  hand()
  assert.equal(rooms.view('child')?.status, 'active')
  assert.equal(rooms.authorized('first'), false)
  assert.equal(rooms.authorized('child'), true)
  rooms.loseMedia('second')
  assert.throws(hand)
  assert.equal(rooms.view('child')?.status, 'paused')
  assert.equal(rooms.authorized('child'), false)
  tick(5000)
  rooms.act('first', { op: 'recoverMedia' })
  assert.equal(rooms.authorized('first'), true)
  assert.equal(rooms.view('child')?.status, 'paused')
  rooms.confirmMedia('first')
  assert.equal(rooms.view('child')?.status, 'active')
  rooms.disconnect('first')
  assert.equal(rooms.view('child')?.status, 'paused')
  tick(299000)
  rooms.resume('first-2', first.roomId, first.token)
  tick(1001)
  assert.equal(rooms.view('child')?.status, 'ended')
})
test('second facilitator alone is sufficient when first never connected to media', () => {
  const { rooms } = pair(true)
  rooms.confirmMedia('second')
  rooms.loseMedia('first')
  assert.equal(rooms.authorized('child'), true)
  rooms.act('first', { op: 'recoverMedia' })
  rooms.confirmMedia('first')
  rooms.act('second', { op: 'leave' })
  assert.equal(rooms.view('child')?.status, 'active')
  rooms.loseMedia('first')
  assert.equal(rooms.view('child')?.status, 'paused')
})
