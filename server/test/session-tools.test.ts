import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Rooms } from '../src/rooms.js'
import { factualDraft, validateDraft } from '../src/localDraft.js'

function setup() {
  let now = 500
  const rooms = new Rooms(() => now)
  const host = rooms.create('h', 'צוות', true)
  const child = rooms.join('g', host.roomId, 'בדיקה')
  const act = (socket: string, action: string, fields: Record<string, unknown> = {}) =>
    rooms.act(socket, { op: 'session', action, ...fields })
  const tools = (socket = 'h') => rooms.view(socket)!.tools!
  assert.equal(tools('g'), undefined)
  assert.throws(() => act('g', 'stopSummary'))
  rooms.act('h', { op: 'approve', id: child.selfId })
  return {
    rooms,
    host,
    act,
    child,
    tools,
    tick: (dt: number) => {
      now += dt
    },
  }
}

test('X-09 speech modes, scoped override, removal and server-side aliases', () => {
  const { rooms, act, child, tools } = setup()
  assert.equal(rooms.canSpeak('g'), true)
  assert.throws(() => act('g', 'speech', { mode: 'staff' }))
  act('h', 'speech', { mode: 'actors' })
  assert.equal(rooms.canSpeak('g'), false)
  act('h', 'speech', { mode: 'staff' })
  assert.equal(rooms.canSpeak('h'), true)
  assert.equal(rooms.canSpeak('g'), false)
  rooms.act('h', { op: 'director', action: 'warmup', value: 'ball', first: child.selfId })
  act('h', 'speech', { mode: 'turn', activityOnly: true })
  assert.equal(rooms.canSpeak('g'), true)
  rooms.act('h', { op: 'director', action: 'phase', value: 'open' })
  assert.equal(tools().speech, 'staff')
  act('h', 'speech', { mode: 'selected', ids: [child.selfId] })
  assert.equal(rooms.canSpeak('g'), true)
  act('h', 'names', { hidden: true })
  assert.ok(rooms.view('h')!.people.some((q) => q.name === 'אור'))
  assert.ok(!rooms.view('g')!.people.some((q) => q.name === 'אור'))
  assert.equal(tools('g').speakers, undefined)
  rooms.act('g', { op: 'leave' })
  assert.deepEqual(tools().speakers, [])
})

test('Feedback is opt-in, scoped, rate-limited and transient', () => {
  const { act, child, tools, tick } = setup()
  assert.throws(() => act('g', 'react', { kind: 'heart' }))
  act('h', 'feedback', { key: 'enabled', value: true })
  assert.throws(() => act('g', 'react', { kind: 'group' }))
  act('g', 'react', { kind: 'heart' })
  assert.equal(tools().effects[0].kind, 'heart')
  assert.throws(() => act('g', 'react', { kind: 'clap' }))
  tick(2500)
  assert.deepEqual(tools().effects, [])
  act('h', 'feedback', { key: 'blocked', ids: [child.selfId] })
  assert.throws(() => act('g', 'react', { kind: 'heart' }))
  assert.equal(tools('g').feedback, undefined)
})

test('I-07/08 summary counts only after consent, excludes pauses, accepts withdrawal while unsupervised', async () => {
  const { rooms, act, child, tools, tick } = setup()
  act('h', 'summary', { synthetic: true })
  assert.equal(tools().summary, 'asking')
  assert.equal(tools().facts, undefined)
  tick(800)
  act('g', 'consent', { value: true })
  tick(450)
  rooms.act('h', { op: 'pause' })
  tick(700)
  rooms.act('h', { op: 'continue' })
  assert.equal(tools().facts!.durations.open, 450)
  rooms.act('h', { op: 'director', action: 'warmup', value: 'ball', first: child.selfId })
  const next = rooms.view('h')!.people.find((p) => p.simulated)!
  rooms.act('h', { op: 'director', action: 'turn', id: next.id })
  assert.equal(tools().facts!.passes, 1)
  assert.equal(tools('g').facts, undefined)
  assert.throws(() => rooms.draft('g', { version: 0 }))
  await rooms.draft('h', { version: 0 })
  assert.ok(tools().draft!.body.includes('1'))
  assert.equal(tools('g').draft, undefined)
  act('h', 'editDraft', { version: 1, body: 'טקסט דוגמה' })
  assert.throws(() => act('h', 'editDraft', { version: 1, body: 'ישן' }))
  rooms.disconnect('h')
  act('g', 'stopSummary')
  assert.equal(tools('g').summary, 'off')
})

test('Approval invalidates earlier collection, stopping in flight prevents repopulation', async () => {
  const { rooms, act, host, tools } = setup()
  act('h', 'summary', { synthetic: true })
  act('g', 'consent', { value: true })
  const pending = rooms.draft('h', { version: 0 })
  act('g', 'stopSummary')
  await pending
  assert.equal(tools().draft, undefined)
  act('h', 'summary', { synthetic: true })
  act('g', 'consent', { value: true })
  const join = rooms.join('j', host.roomId, 'נוסף')
  rooms.act('h', { op: 'approve', id: join.selfId })
  assert.equal(tools().facts, undefined)
  assert.equal(tools().summary, 'off')
  rooms.act('h', { op: 'end' })
  assert.equal(tools('g'), undefined)
})

test('I-04 stale command, replay, wrong room and old resume tokens are refused', () => {
  const { rooms, act, child, tools } = setup()
  const initial = tools().revision
  const data = { hidden: true, actionId: 'demo-action' }
  act('h', 'names', data)
  assert.throws(() => act('h', 'names', data))
  assert.throws(() => act('h', 'names', { hidden: false, expectedRevision: initial }))
  assert.throws(() => act('h', 'names', { hidden: false, roomId: 'elsewhere' }))
  rooms.disconnect('g')
  const fresh = rooms.resume('fresh', child.roomId, child.token)
  rooms.disconnect('fresh')
  assert.throws(() => rooms.resume('stale', child.roomId, child.token))
  rooms.resume('resumed', fresh.roomId, fresh.token)
})

test('I-08 fabricated values, duplicates, missing counters and interpretation never pass validation', () => {
  const totals = { passes: 12, turns: 3, swaps: 4, outages: 0 }
  const text = factualDraft(totals)
  const valid = text.split(/(?<=\.) /)
  assert.equal(validateDraft(valid, totals), text)
  assert.equal(validateDraft(valid.slice(1), totals), null)
  for (const bad of ['פרשנות', valid[1], valid[0].replace('12', '11')])
    assert.equal(validateDraft([bad, ...valid.slice(1)], totals), null)
})

test('T-04 opening policy persists through edits, validates before committing and applies on entry',()=>{
  const rooms = new Rooms()
  const host = rooms.create('h','צוות',false,'group',undefined,{speech:'staff',hideNames:true,reactions:true})
  const guest = rooms.join('g',host.roomId,'משתתף')
  rooms.act('h',{op:'approve',id:guest.selfId})
  assert.equal(rooms.view('g')?.tools,undefined)
  assert.throws(()=>rooms.act('h',{op:'director',action:'settings',speech:'free',reactions:'yes'}))
  assert.equal(rooms.view('h')?.tools?.speech,'staff')
  rooms.act('h',{op:'director',action:'settings',title:'חדר בדיקה'})
  rooms.act('h',{op:'start'})
  assert.equal(rooms.canSpeak('g'),false)
  assert.equal(rooms.view('g')?.tools?.hideNames,true)
  assert.equal(rooms.view('g')?.tools?.reactions,true)
  assert.throws(()=>rooms.act('h',{op:'director',action:'requestAV',id:guest.selfId,device:'mic',on:true}))
  rooms.act('h',{op:'director',action:'warmup',value:'ball'})
  rooms.act('h',{op:'session',action:'speech',mode:'free',activityOnly:true})
  assert.equal(rooms.canSpeak('g'),true)
  rooms.act('h',{op:'director',action:'warmup',value:'object'})
  assert.equal(rooms.canSpeak('g'),false)
})

test('talking stick follows the speaker and restores the prior rule on release or phase change', () => {
  const { rooms, act, child, tools } = setup()
  const phase = { op:'director', action:'phase', value:'sharing', first:child.selfId, stick:true }
  const other = rooms.view('h')!.people.find(p=>p.simulated)!.id
  act('h','speech',{mode:'staff'})
  assert.throws(()=>rooms.act('g', phase))
  rooms.act('h',phase)
  assert.equal(tools('g').talkingStick,true)
  assert.equal(rooms.canSpeak('g'),true)
  assert.throws(()=>act('g','releaseStick'))
  rooms.act('h',{op:'director',action:'turn',id:other})
  assert.equal(rooms.canSpeak('g'),false)
  assert.equal(rooms.canSpeak('h'),true)
  act('h','releaseStick')
  assert.equal(tools().talkingStick,false)
  assert.equal(tools().speech,'staff')
  rooms.act('h',phase)
  rooms.act('h',{op:'director',action:'circle'})
  assert.equal(tools().speech,'staff')
  assert.equal(tools('g').talkingStick,false)
  assert.throws(()=>act('h','releaseStick'))
})

test('warmup waits for an item and only staff can put it away',()=>{
  const {rooms,child}=setup()
  rooms.act('h',{op:'director',action:'phase',value:'warmup'})
  const director=()=>rooms.view('h')!.director
  assert.equal(director().warmup,'choose')
  assert.throws(()=>rooms.act('h',{op:'director',action:'turn',id:child.selfId}))
  rooms.act('h',{op:'director',action:'warmup',value:'object',first:child.selfId,object:'כוכב'})
  assert.throws(()=>rooms.act('g',{op:'director',action:'putAway'}))
  rooms.act('h',{op:'director',action:'putAway'})
  assert.equal(director().warmup,'choose')
  assert.equal(director().turn,'')
  assert.equal(director().object,'')
})
