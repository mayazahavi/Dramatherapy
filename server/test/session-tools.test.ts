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

test('The facilitator alone can match current display names to consented live aliases', async () => {
  const { rooms, act, child, tools } = setup()
  const alias = (socket: string) => rooms.view(socket)!.people.find(p => p.id === child.selfId)?.summaryAlias
  act('h', 'summary', { synthetic: true })
  assert.equal(alias('h'), undefined)
  act('g', 'consent', { value: true })
  assert.equal(alias('h'), 'משתתף 4')
  assert.ok(rooms.view('g')!.people.every(p => p.summaryAlias === undefined))
  await rooms.draft('h', { version: 0 })
  for (const value of ['בדיקה', child.selfId, 'צוות'])
    assert.ok(!JSON.stringify(tools()).includes(value))
  rooms.disconnect('g')
  rooms.resume('return', child.roomId, child.token)
  assert.equal(alias('h'), 'משתתף 4')
  act('return', 'stopSummary')
  assert.ok(rooms.view('h')!.people.every(p => p.summaryAlias === undefined))
  assert.equal(tools().facts, undefined)
  assert.equal(tools().draft, undefined)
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

test('Both demos start events only, real rooms stay off, admission and reconnect cannot restart collection', () => {
  const rooms = new Rooms(() => 1000, true)
  const quiet = rooms.create('quiet', 'צוות', true)
  const video = rooms.create('connected', 'צוות', true, 'group', undefined, { demoMedia: true })
  rooms.create('ordinary', 'צוות', false)
  assert.equal(rooms.view('quiet')!.tools!.summary, 'active')
  const videoTools = rooms.view('connected')!.tools!
  assert.equal(videoTools.summary, 'active')
  assert.equal(videoTools.facts!.demoEventsOnly, true)
  assert.equal(videoTools.facts!.since, 1000)
  assert.deepEqual(videoTools.facts!.roster, ['מנחה 1', 'משתתף 1', 'משתתף 2', 'משתתף 3'])
  assert.throws(() => rooms.act('connected', { op: 'session', action: 'voiceSample', since: 1000, ids: [video.selfId] }))
  assert.deepEqual(rooms.view('connected')!.tools!.facts!.speechMs, {})
  const person = rooms.join('guest', video.roomId, 'אורח')
  rooms.act('connected', {op: 'approve', id: person.selfId})
  assert.equal(rooms.view('connected')!.tools!.facts, undefined)
  assert.equal(rooms.view('guest')!.tools!.summary, 'off')
  assert.equal(rooms.view('ordinary')!.tools!.summary, 'off')
  rooms.act('quiet', { op: 'session', action: 'stopSummary' })
  rooms.disconnect('quiet')
  rooms.resume('back', quiet.roomId, quiet.token)
  assert.equal(rooms.view('back')!.tools!.summary, 'off')
  const demo = setup()
  assert.equal(demo.tools().summary, 'off')
  assert.equal(demo.tools().liveSummary, undefined)
})

test('Live text follows committed actions only and never replaces staff edits', async () => {
  const { rooms, act, child, tools } = setup()
  act('h', 'summary', { synthetic: true })
  assert.equal(tools().liveSummary, undefined)
  act('g', 'consent', { value: true })
  assert.equal(tools('g').liveSummary, undefined)
  assert.match(tools().liveSummary!.body, /מספר המסירות היה 0/)
  await rooms.draft('h', { version: 0 })
  act('h', 'editDraft', { version: 1, body: 'הערה פרטית' })
  rooms.act('h', { op: 'director', action: 'warmup', value: 'ball', first: child.selfId })
  const target = rooms.view('h')!.people.find((p) => p.simulated)!
  rooms.act('h', { op: 'director', action: 'turn', id: target.id })
  assert.match(tools().liveSummary!.body, /מספר המסירות היה 1/)
  assert.equal(tools().draft!.body, 'הערה פרטית')
  assert.equal(tools('g').liveSummary, undefined)
  act('g', 'stopSummary')
  assert.equal(tools().liveSummary, undefined)
  assert.equal(tools().draft, undefined)
})

test('Live report keeps ordered intervals, marks and stable anonymous presence separate from turns', () => {
  const { rooms, act, host, child, tools, tick } = setup()
  act('h', 'summary', { synthetic: true })
  tick(2000)
  act('g', 'consent', { value: true })
  tick(500)
  act('h', 'mark')
  tick(500)
  rooms.act('h', { op: 'director', action: 'warmup', value: 'ball', first: child.selfId })
  tick(2000)
  const other = rooms.view('h')!.people.find((p) => p.simulated)!
  rooms.act('h', { op: 'director', action: 'turn', id: other.id })
  const previous = tools().facts!
  rooms.act('h', { op: 'pause' })
  tick(3500)
  rooms.act('h', { op: 'continue' })
  tick(1200)
  rooms.act('h', { op: 'director', action: 'stageOpen', value: true })
  rooms.act('h', { op: 'director', action: 'stageActor', id: child.selfId, value: true })
  tick(750)
  const facts = tools().facts!
  assert.deepEqual(facts.timeline.map((s) => [s.event, s.at, s.ms]), [
    ['open', 0, 1000], ['ball', 1000, 2000], ['pause', 3000, 3500],
    ['ball', 6500, 1200], ['stage', 7700, 750],
  ])
  assert.deepEqual(facts.marks, [500])
  assert.equal(facts.durations.ball, 3200)
  assert.equal(previous.timeline.length, 2)
  assert.equal(facts.timeline[0].present.length, 5)
  assert.deepEqual(facts.roster, facts.timeline[0].present)
  assert.equal(facts.demoEventsOnly, false)
  assert.deepEqual(facts.timeline[0].involved, [])
  assert.deepEqual(facts.timeline[1].involved, ['משתתף 4', 'משתתף 1'])
  assert.deepEqual(facts.timeline[2].present, [])
  assert.deepEqual(facts.timeline[4].involved, ['משתתף 4'])
  assert.deepEqual(facts.speechMs, {})
  for (const value of ['צוות', 'בדיקה', host.selfId, child.selfId, child.roomId, other.id])
    assert.ok(!JSON.stringify(facts).includes(value))
  rooms.disconnect('g')
  rooms.act('h', { op: 'director', action: 'circle' })
  assert.equal(tools().facts!.timeline.at(-1)!.present.length, 4)
  rooms.resume('returned', child.roomId, child.token)
  assert.ok(tools().facts!.timeline.at(-1)!.present.includes('משתתף 4'))
})

test('Voice activity is opt-in, host-only, anonymous, bounded by server time and revocable', () => {
  const { rooms, act, host, child, tools, tick } = setup()
  const sample = (since: number, ids = [child.selfId]) => act('h', 'voiceSample', { since, ids })
  act('h', 'summary', { synthetic: true })
  assert.throws(() => sample(500))
  act('g', 'consent', { value: true })
  const since = tools().facts!.since
  tick(1750)
  assert.throws(() => act('g', 'voiceSample', { since, ids: [child.selfId] }))
  assert.throws(() => sample(since, [rooms.view('h')!.people.find((p) => p.simulated)!.id]))
  assert.throws(() => sample(since, ['bad-id']))
  sample(since, [host.selfId, child.selfId, child.selfId])
  sample(since)
  tick(450)
  sample(since)
  assert.deepEqual(tools().facts!.speechMs, { 'מנחה 1': 1000, 'משתתף 4': 1450 })
  assert.equal(tools('g').facts, undefined)
  rooms.act('h', { op: 'pause' })
  tick(2000)
  assert.throws(() => sample(since))
  rooms.act('h', { op: 'continue' })
  tick(100)
  sample(since)
  assert.equal(tools().facts!.speechMs['משתתף 4'], 1550)
  act('g', 'stopSummary')
  assert.equal(tools().facts, undefined)
  assert.throws(() => sample(since))
  act('h', 'summary', { synthetic: true })
  act('g', 'consent', { value: true })
  assert.throws(() => sample(since))
  assert.deepEqual(tools().facts!.speechMs, {})
})

test('Repeated intervals and marks remain bounded without losing cumulative activity time', () => {
  const { rooms, act, tools, tick } = setup()
  act('h', 'summary', { synthetic: true })
  act('g', 'consent', { value: true })
  for (let i = 0; i < 75; i++) {
    tick(100)
    rooms.act('h', { op: 'director', action: 'phase', value: i % 2 ? 'open' : 'sharing' })
    act('h', 'mark')
  }
  const facts = tools().facts!
  assert.equal(facts.timeline.length, 60)
  assert.equal(facts.omitted, 16)
  assert.equal(facts.marks.length, 60)
  assert.equal(facts.durations.open + facts.durations.sharing, 7500)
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

test('a warmup stick starts without a speaker, honors permissions and stays separate from closing', () => {
  const { rooms, act, child, tools } = setup()
  const director = () => rooms.view('g')!.director
  const start = { op: 'director', action: 'warmup', value: 'stick', question: 'שאלת חימום' }
  const other = rooms.view('h')!.people.find(p => p.simulated)!.id
  const turn = (id: string) => rooms.act('h', {op: 'director', action: 'turn', id})
  act('h', 'speech', {mode: 'staff'})
  assert.throws(() => rooms.act('g', start))
  rooms.act('h', start)
  assert.equal(director().phase, 'warmup')
  assert.equal(director().warmup, 'stick')
  assert.equal(director().question, 'שאלת חימום')
  assert.equal(director().turn, '')
  assert.equal(tools('g').talkingStick, true)
  assert.equal(rooms.canSpeak('g'), false)
  assert.throws(() => rooms.act('g', {op: 'director', action: 'turn', id: child.selfId}))
  turn(child.selfId)
  assert.equal(rooms.canSpeak('g'), true)
  rooms.act('h', {op: 'director', action: 'question', value: 'שאלה חדשה'})
  assert.equal(director().question, 'שאלה חדשה')
  rooms.act('g', {op: 'director', action: 'skip', value: true})
  assert.equal(director().skipId, child.selfId)
  turn(other)
  assert.equal(rooms.canSpeak('g'), false)
  rooms.act('h', {op: 'director', action: 'putAway'})
  assert.equal(director().warmup, 'choose')
  assert.equal(director().question, '')
  assert.equal(tools().speech, 'staff')
  assert.equal(tools().talkingStick, false)

  act('h', 'speech', {mode: 'free'})
  rooms.act('h', start)
  assert.equal(rooms.canSpeak('g'), true)
  turn(other)
  assert.equal(rooms.canSpeak('g'), false)
  rooms.act('h', {op:'director', action:'permission', key:'warmup', id:child.selfId, value:false})
  assert.throws(() => turn(child.selfId))
  assert.throws(() => rooms.act('h', {...start, first:child.selfId}))
  rooms.act('h', {op:'director', action:'phase', value:'sharing', question:'שאלת סגירה'})
  assert.equal(director().turn, '')
  assert.equal(tools().talkingStick, false)
  assert.equal(director().question, 'שאלת סגירה')
  assert.equal(rooms.canSpeak('g'), true)
})

test('circle props preserve the selected phase, question visibility and scoped speech rules', () => {
  const { rooms, host, child, tools, act } = setup()
  const director = () => rooms.view('g')!.director
  const send = (action: string, fields: Record<string, unknown> = {}) =>
    rooms.act('h', { op:'director', action, ...fields })
  for (const phase of ['open', 'checkin', 'warmup', 'sharing']) {
    const question = phase === 'checkin' || phase === 'sharing'
    send('phase', { value:phase, question:'שאלת הסבב' })
    if (question) {
      send('turn', {id:host.selfId})
      assert.equal(director().turn, host.selfId)
      send('questionHidden', {value:true})
      act('h','speech',{mode:'staff',activityOnly:true})
    }
    for (const value of ['ball','object','stick']) {
      const first = value === 'stick' ? undefined : host.selfId
      assert.throws(() => rooms.act('g', {op:'director', action:'circleItem',value,first}))
      send('circleItem',{value, first})
      assert.equal(director().turn, first ?? '')
      assert.equal(director().phase, phase)
      assert.equal(director().question, '')
      assert.equal(tools().speech, question ? 'staff' : 'free')
      send('turn',{id:child.selfId})
      if (value === 'stick') {
        assert.equal(tools().speech,'turn')
        assert.equal(rooms.canSpeak('g'),true)
        send('turn',{id:''})
        assert.equal(tools().speech,question ? 'staff' : 'free')
      } else {
        rooms.act('g',{op:'director', action:'turn',id:host.selfId})
        assert.equal(director().turn,host.selfId)
      }
      send('putAway')
      assert.equal(director().phase,phase)
      assert.equal(director().turn,'')
      assert.equal(tools().speech,question ? 'staff' : 'free')
      assert.equal(tools().talkingStick,false)
      if (question) assert.equal(rooms.view('h')!.director.question, 'שאלת הסבב')
    }
    send('circle')
    assert.equal(tools().speech,'free')
  }
  send('phase',{value:'stage'})
  assert.throws(() => send('circleItem',{value:'ball', first:host.selfId}))
})

test('manual microphone restrictions take precedence over an active talking stick', () => {
  const { rooms, child, tools, act } = setup()
  rooms.act('h', {op:'director', action:'circleItem', value:'stick',first:child.selfId})
  assert.equal(rooms.canSpeak('g'),true)
  act('h','speech',{mode:'staff'})
  assert.equal(rooms.canSpeak('g'),false)
  assert.equal(tools().speech,'staff')
  rooms.act('h',{op:'director',action:'putAway'})
  assert.equal(tools().speech,'staff')
})

test('exercise instructions are private when hidden and can only be edited by staff', () => {
  const { rooms } = setup()
  for (const value of ['theatre','motion']) {
    rooms.act('h',{op:'director',action:'warmup',value})
    const show = {op:'director',action:'instruction',value:'ננוע יחד'}
    const hide = {op:'director',action:'questionHidden',value:true}
    assert.throws(() => rooms.act('g', show))
    rooms.act('h', show)
    assert.equal(rooms.view('g')!.director.instruction,show.value)
    assert.throws(() => rooms.act('g',hide))
    rooms.act('h',hide)
    assert.equal(rooms.view('g')!.director.instruction,'')
    assert.equal(rooms.view('h')!.director.instruction,show.value)
    rooms.act('h', show)
    assert.equal(rooms.view('g')!.director.instruction,show.value)
  }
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

test('Trial requests consent at start or late admission, never collecting before agreement or after refusal', t => {
  const before = process.env.STAGE_TRIAL_SUMMARY
  t.after(() => {
    if (before === undefined) delete process.env.STAGE_TRIAL_SUMMARY
    else process.env.STAGE_TRIAL_SUMMARY = before
  })
  for (const enabled of [false, true]) {
    process.env.STAGE_TRIAL_SUMMARY = enabled ? 'yes' : 'no'
    const rooms = new Rooms(() => 1000)
    const h = rooms.create('h', 'צוות', false)
    const tools = () => rooms.view('h')!.tools!
    const admit = (name: string) => rooms.act('h', { op: 'approve', id: rooms.join(name, h.roomId, name).selfId })
    rooms.act('h', { op: 'start', requestSummary: true })
    assert.equal(tools().summary, enabled ? 'asking' : 'off')
    assert.equal(tools().facts, undefined)
    admit('a')
    assert.equal(tools().facts, undefined)
    if (!enabled) continue
    rooms.act('a', { op: 'session', action: 'consent', value: true })
    assert.ok(tools().facts)
    admit('b')
    assert.equal(tools().summary, 'asking')
    assert.equal(tools().facts, undefined)
    assert.equal(rooms.view('a')!.tools!.consented, false)
    rooms.act('b', { op: 'session', action: 'stopSummary' })
    admit('c')
    assert.equal(tools().summary, 'off')
    assert.equal(tools().facts, undefined)
    const other = rooms.create('manual', 'צוות', false)
    rooms.act('manual', { op: 'start', requestSummary: false })
    rooms.act('manual', { op: 'approve', id: rooms.join('d', other.roomId, 'דנה').selfId })
    assert.equal(rooms.view('manual')!.tools!.summary, 'off')
  }
})
