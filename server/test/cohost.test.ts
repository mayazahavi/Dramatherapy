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

test('a staged facilitator can play opposite one child, without becoming the lead or losing supervision', () => {
  for (const staffFirst of [true, false]) {
    const { rooms, first, peer, child } = pair()
    const act = (who: string, action: string, fields: Record<string, unknown>) =>
      rooms.act(who, { op: 'director', action, ...fields })
    const d = () => rooms.view('child')!.director!
    const actor = first.selfId, lead = child.selfId
    act('first', 'stageOpen', { value: true })
    for (const id of staffFirst ? [actor, lead] : [lead, actor])
      act('first', 'stageActor', { id, value: true })
    assert.deepEqual(d().cast.map(q => q.id), [lead, actor])
    assert.throws(() => act('first', 'stageLead', { id: actor }))
    assert.throws(() => act('second', 'stageActor', { id: actor, value: false }))
    assert.throws(() => act('second', 'role', { id: actor, value: 'אחר' }))
    act('first', 'role', { id: actor, value: 'מורה' })
    act('first', 'swap', { from: actor, to: lead, immediate: true })
    assert.equal(d().cast[0].role, 'מורה')
    assert.equal(d().lead, lead)
    assert.ok(rooms.view('child')!.people.find(q => q.id === actor)?.supervising)
    act('first', 'restoreRoles', {})
    act('child', 'swap', { from: lead, to: actor })
    const ref = d().swap!.ref
    assert.throws(() => act('child', 'acceptSwap', { ref }))
    act('second', 'approveSwap', { ref })
    assert.deepEqual(d().swap?.pendingIds, [actor])
    act('first', 'acceptSwap', { ref })
    assert.equal(d().swap, null)
    rooms.disconnect('first')
    assert.equal(rooms.view('child')!.status, 'active')
    assert.equal(d().activityPaused, false)
    assert.deepEqual(d().cast.map(q => q.id), [lead])
    assert.deepEqual(d().originalCast.map(q => q.id), [lead])
    act('second', 'stageActor', { id: peer.selfId, value: true })
    act('child', 'stageActor', { id: lead, value: false })
    assert.deepEqual(d().cast, [])
    assert.equal(d().lead, '')
  }
})

test('only the directing facilitator can opt into their own supporting role at launch', () => {
  const { rooms, first, peer, child } = pair()
  const launch = (id: string, lead = child.selfId) => rooms.act('first', {
    op: 'director', action: 'launch', lead, cast: [
      { id: child.selfId, role: 'ילד' }, { id, role: 'מורה' },
    ],
  })
  assert.throws(() => launch(peer.selfId))
  assert.throws(() => launch(first.selfId, first.selfId))
  launch(first.selfId)
  const d = () => rooms.view('child')!.director!
  assert.deepEqual(d().stageHostIds, [first.selfId])
  assert.equal(d().cast[1].role, 'מורה')
  rooms.act('first', { op: 'director', action: 'permission', id: child.selfId, key: 'swap', value: false })
  assert.throws(() => rooms.act('first', {
    op: 'director', action: 'swap', from: first.selfId, to: child.selfId, immediate: true,
  }))
  rooms.act('first', { op: 'director', action: 'permission', id: child.selfId, key: 'swap', value: true })
  rooms.act('child', { op: 'director', action: 'swap', from: child.selfId, to: first.selfId })
  rooms.act('first', { op: 'director', action: 'approveSwap', ref: d().swap!.ref })
  assert.equal(d().swap, null)
  assert.equal(d().cast[0].role, 'מורה')
  rooms.act('first', { op: 'director', action: 'stageActor', id: first.selfId, value: false })
  assert.equal(d().cast[0].role, 'ילד')
})

test('a child can ask their facilitator to double without moving either facilitator before consent', () => {
  const { rooms, first, peer, child } = pair()
  const act = (socket: string, action: string, fields: Record<string, unknown>) =>
    rooms.act(socket, { op: 'director', action, ...fields })
  const d = () => rooms.view('child')!.director!
  const id = first.selfId, target = child.selfId
  act('first', 'launch', { lead: target, cast: [{id:target,role:'ילד'},{id,role:'מורה'}] })
  act('first', 'pose', { id, value:'wave' })
  const ask = () => act('child', 'double', {id,target})
  assert.throws(() => act('child', 'double', { id, target, immediate:true }))
  assert.throws(() => act('child', 'double', { id:peer.selfId, target:id }))
  assert.throws(() => act('second', 'double', { id, target, immediate:true }))
  ask()
  const stale = d().double!.ref
  assert.deepEqual(d().double?.pendingIds, [id])
  assert.throws(() => act('child', 'approveDouble', {ref:stale}))
  act('first', 'permission', { id: target, key:'double', value:false })
  assert.equal(d().double,null)
  assert.equal(d().poses[id],'wave')
  assert.equal(d().cast[1].role,'מורה')
  assert.throws(ask)
  act('first', 'permission', { id: target, key:'double', value:true })
  ask()
  assert.throws(() => act('first', 'approveDouble', {ref:stale}))
  const ref = d().double!.ref
  act('second', 'approveDouble', { ref })
  assert.equal(d().double?.accepted,false)
  assert.deepEqual(d().stageHostIds,[id])
  act('first', 'acceptDouble', { ref })
  assert.equal(d().double?.accepted,true)
  assert.equal(d().double?.id,id)
  assert.deepEqual(d().stageHostIds,[])
  assert.deepEqual(d().cast.map(a=>a.id),[target])
  assert.equal(d().lead,target)
  assert.throws(() => act('first','stageActor',{id,value:true}))
  act('child','stopDouble',{ref})
  assert.equal(d().double,null)
  ask()
  act('first','approveDouble',{ref:d().double!.ref})
  assert.equal(d().double?.accepted,true)
  act('first','stageActor',{id,value:false})
  assert.equal(d().double,null)
  act('first','double',{id,target,immediate:true})
  assert.equal(d().double?.accepted,true)
  rooms.disconnect('first')
  assert.equal(d().double,null)
  assert.equal(d().activityPaused,false)
  assert.equal(rooms.view('child')!.status,'active')
  act('second','double',{id:peer.selfId,target,immediate:true})
  act('child','stageActor',{id:target,value:false})
  assert.equal(d().double,null)
  assert.equal(d().cast.length,0)
  assert.equal(rooms.view('second')!.status,'active')
})

test('facilitators customize only their own body, independent of the role roster', () => {
  const { rooms, first, peer, child } = pair()
  const act = (who: string, action: string, fields: Record<string, unknown>) =>
    rooms.act(who, { op: 'director', action, ...fields })
  const view = () => rooms.view('child')!
  const id = first.selfId
  const size = () => view().people.find(p => p.id === id)!.size
  const resize = (who: string) => rooms.act(who, { op: 'size', id, value: 1.25 })
  const crown = (who: string) => act(who, 'prop', { kind: 'crown', target: id })
  act('first', 'stageOpen', { value: true })
  assert.throws(() => resize('first'))
  assert.throws(() => crown('first'))
  act('first', 'stageActor', { id, value: true })
  act('second', 'stageActor', { id: peer.selfId, value: true })
  resize('first')
  crown('first')
  act('first', 'pose', { id, value: 'dance' })
  act('first', 'appendInk', { target: id, strokes: [
    { tool: 'brush', width: 4, color: '#b58ac1', points: [[3, 4], [5, 6]] },
  ] })
  assert.equal(size(), 1.25)
  assert.equal(view().director!.poses[id], 'dance')
  assert.equal(view().director!.props[0].scope, 'personal')
  const crownId = view().director!.props[0].id
  assert.throws(() => act('second', 'editProp', { id: crownId, target: '' }))
  assert.throws(() => act('second', 'removeProp', { id: crownId }))
  assert.equal(view().director!.drawings[0].target, id)
  assert.equal(view().exercise, false)
  assert.throws(() => act('first', 'prop', { kind: 'hat', target: id, scope: 'role' }))
  act('first', 'stageActor', { id: child.selfId, value: true })
  act('first', 'permission', { key: 'props', value: true })
  for (const who of ['child', 'second']) {
    assert.throws(() => resize(who))
    assert.throws(() => crown(who))
    assert.throws(() => act(who, 'pose', { id, value: 'dance' }))
  }
  act('first', 'pauseActivity', { value: true })
  assert.throws(() => resize('first'))
  assert.throws(() => crown('first'))
  assert.throws(() => act('first', 'pose', { id, value: 'dance' }))
  act('first', 'pauseActivity', { value: false })
  act('second', 'prop', { kind: 'heart', target: peer.selfId })
  act('first', 'stageActor', { id, value: false })
  assert.equal(size(), 1)
  assert.equal(view().director!.poses[id], undefined)
  assert.deepEqual(view().director!.drawings, [])
  assert.deepEqual(view().director!.props.map(p => p.target), [peer.selfId])
  rooms.disconnect('second')
  assert.deepEqual(view().director!.props, [])
  assert.equal(view().director!.lead, child.selfId)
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
  assert.equal(rooms.view('child')?.status, 'paused')
  assert.equal(rooms.authorized('child'), false)
  assert.throws(hand)
  rooms.confirmMedia('first-2')
  assert.equal(rooms.view('child')?.status, 'active')
  assert.equal(rooms.authorized('child'), true)
  hand()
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
