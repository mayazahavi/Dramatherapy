import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Rooms } from '../src/rooms.js'
import { validBackdrop } from '../src/backdrop.js'

const line = {
  tool: 'brush',
  width: 4,
  color: '#b58ac1',
  group: 'test-mark',
  points: [
    [5, 6],
    [10, 4],
    [13, 20],
  ],
}

function studio() {
  const rooms = new Rooms()
  const h = rooms.create('host', 'מנחה', false)
  const act = (socket: string, action: string, fields: Record<string, unknown> = {}) =>
    rooms.act(socket, { op: 'director', action, ...fields })
  const host = (action: string, fields = {}) => act('host', action, fields)
  const view = (socket = 'host') => rooms.view(socket)!.director!
  const add = (name: string) => {
    const { selfId } = rooms.join(name, h.roomId, name)
    rooms.act('host', { op: 'approve', id: selfId })
    return selfId
  }
  rooms.act('host', { op: 'start' })
  const a = add('a'),
    b = add('b'),
    c = add('c')
  host('launch', {
    lead: a,
    cast: [
      { id: a, role: 'מורה' },
      { id: b, role: 'תלמיד' },
    ],
  })
  host('permission', { key: 'draw', value: true })
  const append = (who: string, target = '') =>
    act(who, 'appendInk', { target, strokes: [{ ...line, author: 'wrong' }] })
  return { rooms, act, host, view, a, b, c, append }
}

test('QA-06: three artists append and undo independently with a locked backdrop', () => {
  const { host, append, act, view, a, b, c } = studio()
  const scene = () => view().drawings.find((q) => !q.target)!.strokes
  host('backdropPolicy', { key: 'backdropLocked', value: true })
  for (const who of ['a', 'b', 'c']) append(who)
  assert.deepEqual(
    scene().map((l) => l.author),
    [a, b, c],
  )
  const [first, second, third] = scene()
  assert.equal(new Set(scene().map((l) => l.id)).size, 3)
  assert.throws(() => act('b', 'undoInk', { target: '', id: third.id }))
  act('b', 'undoInk', { target: '', id: second.id })
  assert.deepEqual(scene(), [first, third])
  assert.throws(() => act('b', 'undoInk', { target: '', id: second.id }))
  append('b')
  const change = { target: '', group: line.group, base: [first.id], rotation: 45, scale: 0.75 }
  act('a', 'transformInk', change)
  assert.equal(scene()[0].scale, 0.75)
  assert.deepEqual(scene()[1], third)
  assert.equal(scene()[2].author, b)
  assert.throws(() => act('a', 'transformInk', change))
  const before = scene()
  assert.throws(() => act('b', 'appendInk', { target: '', strokes: [line, { ...line, width: -1 }] }))
  assert.throws(() => act('b', 'appendInk', { target: '', strokes: [third] }))
  assert.deepEqual(scene(), before)
  host('permission', { key: 'draw', value: false, id: c })
  assert.throws(() => append('c'))
  assert.throws(() => act('c', 'undoInk', { target: '', id: third.id }))
  assert.deepEqual(scene(), before)
})

test('QA-06: body marks respect owner, consent withdrawal, stale drafts and resets', () => {
  const { host, append, act, view, a, b } = studio()
  host('leadDirecting', { id: a, value: true })
  assert.throws(() => append('a', b))
  act('b', 'artConsent', { value: true })
  append('a', b)
  const old = view().drawings[0].strokes
  append('b', b)
  const current = view().drawings[0].strokes
  assert.deepEqual(
    current.map((s) => s.author),
    [a, b],
  )
  assert.throws(() => host('drawing', { target: b, strokes: old, base: old.map((s) => s.id) }))
  assert.throws(() => act('b', 'drawing', { target: b, strokes: [], base: current.map((s) => s.id) }))
  act('b', 'artConsent', { value: false })
  assert.throws(() => append('a', b))
  assert.throws(() => act('a', 'undoInk', { target: b, id: current[0].id }))
  assert.deepEqual(view().drawings[0].strokes, current)
  host('circle')
  assert.deepEqual(view().drawings, [])
})

test('QA-06: one private draft per creator is filtered until explicit merge, cancel or revocation', () => {
  const { act, host, view, a } = studio()
  const offer = () => act('a', 'offerInk', { target: '', strokes: [line], mayPublish: true })
  offer()
  const old = view().artOffers[0].id
  offer()
  assert.equal(view().artOffers.length, 1)
  const { id } = view('a').artOffers[0]
  assert.notEqual(old, id)
  assert.deepEqual(view('b').artOffers, [])
  assert.deepEqual(view('c').drawings, [])
  assert.throws(() => act('b', 'dismissInk', { id }))
  assert.throws(() => act('a', 'acceptInk', { id }))
  assert.throws(() => host('acceptInk', { id: old }))
  host('acceptInk', { id })
  assert.equal(view('b').drawings[0].strokes[0].author, a)
  assert.throws(() => host('acceptInk', { id }))
  offer()
  act('a', 'dismissInk', { id: view().artOffers[0].id })
  assert.deepEqual(view().artOffers, [])
  offer()
  host('permission', { id: a, key: 'draw', value: false })
  assert.deepEqual(view().artOffers, [])
})

test('QA-06: per-prop version checks, lock, role swap and restore', () => {
  const { act, host, view, a, b } = studio()
  act('a', 'prop', { kind: 'star', target: a })
  act('b', 'prop', { kind: 'flower', target: b, scope: 'personal' })
  const stale = view().props.map((item) => [item.id, item.rev])
  assert.throws(() => act('a', 'clearProps', { base: stale }))
  const [role, personal] = view().props
  const { id, rev } = role
  act('a', 'editProp', { id, rev, x: 10 })
  act('b', 'editProp', { id: personal.id, rev: personal.rev, x: 35 })
  assert.throws(() => host('editProp', { id, rev, x: 20 }))
  assert.throws(() => act('a', 'removeProp', { id }))
  assert.throws(() => host('clearProps', { base: stale }))
  assert.equal(view().props[0].x, 10)
  assert.equal(view().props[1].x, 35)
  host('editProp', { id, rev: 1, locked: true })
  assert.throws(() => act('a', 'editProp', { id, rev: 2, locked: false }))
  assert.throws(() => act('a', 'removeProp', { id, rev: 2 }))
  host('swap', { from: a, to: b })
  act('a', 'acceptSwap', { ref: view().swap!.ref })
  act('b', 'acceptSwap', { ref: view().swap!.ref })
  assert.deepEqual(
    view().props.map((p) => p.target),
    [b, b],
  )
  host('restoreRoles')
  assert.deepEqual(
    view().props.map((p) => p.target),
    [a, b],
  )
  host('clearProps', { base: view().props.map((item) => [item.id, item.rev]) })
  host('circle')
  assert.deepEqual(view().props, [])
})

test('QA-06: backdrop lock does not prevent adding objects and stale scenery is rejected', () => {
  const { rooms, act, host, view, a, append } = studio()
  host('permission', { key: 'background', value: true })
  const scene = (rev: number) => rooms.act('a', { op: 'scene', value: 'garden', rev })
  const rev = view().backdropRev
  scene(rev)
  assert.throws(() => scene(rev))
  host('backdropPolicy', { key: 'backdropLocked', value: true })
  assert.throws(() => scene(view().backdropRev))
  append('a')
  act('a', 'prop', { kind: 'hat', target: a })
  rooms.act('host', { op: 'scene', value: 'home', rev: view().backdropRev })
  assert.equal(view().props.length, 1)
  assert.equal(view().drawings.length, 1)
  for (const bytes of ['', '/9j/4P/Z', '/9j/4QAC/9k=', '/9j/2wAA/9k=']) {
    assert.equal(validBackdrop('data:image/jpeg;base64,' + bytes), false)
  }
})

test('role ink follows the cast slot across swaps and replacements but personal and scene lines stay', () => {
  const { host, view, act, append, a, b, c } = studio()
  const role = { ...line, group: 'costume', followsRole: true }
  assert.throws(() => act('a', 'appendInk', { target: '', strokes: [role] }))
  append('c')
  for (const [socket, target] of [
    ['a', a],
    ['b', b],
  ]) {
    act(socket, 'appendInk', { target, strokes: [{ ...line, followsRole: false }] })
    act(socket, 'appendInk', { target, strokes: [target === a ? role : line] })
  }
  const authors = (id: string) =>
    view()
      .drawings.find((q) => q.target === id)
      ?.strokes.map((stroke) => stroke.author)
  host('swap', { from: a, to: b })
  act('a', 'acceptSwap', { ref: view().swap!.ref })
  act('b', 'acceptSwap', { ref: view().swap!.ref })
  assert.deepEqual(authors(a), [a, b])
  assert.deepEqual(authors(b), [a, b])
  assert.deepEqual(authors(''), [c])
  host('restoreRoles')
  assert.deepEqual(authors(a), [a, a])
  assert.deepEqual(authors(b), [b, b])
  host('replaceActor', { id: a, next: c })
  assert.deepEqual(authors(c), [a])
  assert.equal(authors(a), undefined)
  assert.deepEqual(authors(''), [c])
})

test('the facilitator can pause all guest creation without resetting individual grants', () => {
  const { rooms, act, host, view, a, append } = studio()
  host('permission', { key: 'draw', id: a, value: true })
  host('permission', { key: 'background', id: a, value: true })
  append('a')
  const pause = (value: boolean) => host('backdropPolicy', { key: 'creationPaused', value })
  assert.throws(() => act('a', 'backdropPolicy', { key: 'creationPaused', value: true }))
  pause(true)
  assert.equal(view('a').overrides[a].draw, false)
  assert.equal(view().overrides[a].draw, true)
  assert.throws(() => append('a'))
  assert.throws(() => act('b', 'prop', { kind: 'star' }))
  assert.throws(() => rooms.act('a', { op: 'scene', value: 'home' }))
  assert.throws(() => rooms.act('a', { op: 'workshop', action: 'stroke', ...line }))
  assert.equal(view().drawings[0].strokes.length, 1)
  pause(false)
  assert.equal(view('a').overrides[a].draw, true)
  append('a')
  assert.equal(view().drawings[0].strokes.length, 2)
})

test('preview-only art cannot be merged, even by a facilitator, until replaced by an explicit offer', () => {
  const { act, host, view } = studio()
  const submit = (mayPublish?: boolean) =>
    act('a', 'offerInk', {
      target: '',
      strokes: [line, { ...line, group: 'door' }],
      mayPublish,
    })
  submit()
  const preview = view().artOffers[0].id
  assert.throws(() => host('acceptInk', { id: preview, mayPublish: true }))
  assert.deepEqual(view('b').drawings, [])
  submit(true)
  const id = view().artOffers[0].id
  assert.throws(() => host('acceptInk', { id: preview }))
  assert.throws(() => host('acceptInk', { id, group: 'missing' }))
  host('acceptInk', { id, group: 'door' })
  assert.deepEqual(
    view('b').drawings[0].strokes.map((s) => s.group),
    ['door'],
  )
  assert.deepEqual(view('b').artOffers, [])
  assert.throws(() => host('acceptInk', { id }))
  const rest = view().artOffers[0]
  assert.deepEqual(
    rest.strokes.map((s) => s.group),
    [line.group],
  )
  act('a', 'dismissInk', { id: rest.id })
  assert.throws(() => host('acceptInk', { id: rest.id }))
  assert.deepEqual(view().artOffers, [])
})

test('independent art can be removed without permission to change the backdrop', () => {
  const { host, act, view, append } = studio()
  host('permission', { key: 'background', value: false })
  host('backdropPolicy', { key: 'backdropLocked', value: true })
  append('a')
  append('b')
  append('a')
  const [one, two, three] = view().drawings[0].strokes
  assert.throws(() => act('b', 'removeMark', { id: one.id }))
  act('a', 'removeMark', { id: one.id })
  assert.deepEqual(view().drawings[0].strokes, [two, three])
})
