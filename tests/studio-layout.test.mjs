import test from 'node:test'
import assert from 'node:assert/strict'
import { arrange, unproject, project, handoffPoint } from '../web/src/stageLayout.ts'
const ids = (n) => Array.from({ length: n }, (_, i) => 'person-' + i)
function check(size, count, cast, open, center, positions = {}, compact = false) {
  const [width, height] = size
  const roster = ids(count)
  const slots = arrange(
    width,
    height,
    roster.map((id, i) => ({ id, stage: i < cast, size: 1.5, body: true, compact })),
    open,
    center,
    positions,
  )
  assert.equal(slots.length, count)
  assert.equal(new Set(slots.map((p) => p.id)).size, count)
  for (const [i, a] of slots.entries()) {
    assert.ok(
      a.x >= a.w / 2 && a.x + a.w / 2 <= width && a.y >= a.h / 2 && a.y + a.h / 2 <= height,
      'out of bounds ' + JSON.stringify(a),
    )
    for (const b of slots.slice(i + 1))
      assert.ok(
        Math.abs(a.x - b.x) >= (a.w + b.w) / 2 - 0.1 ||
          Math.abs(a.y - b.y) >= (a.h + b.h) / 2 - 0.1,
        'collision ' + JSON.stringify([width, height, count, cast, a, b]),
      )
  }
  return slots
}
for (const size of [
  [1020, 630],
  [970, 405],
  [640, 480],
  [330, 360],
  [350, 280],
])
  test('No overlap when stage or circle is full at ' + size, () => {
    for (let n = 1; n <= 10; n++) {
      check(size, n, 0, false, '')
      check(size, n, 0, false, '', {}, true)
      check(size, n, 0, false, 'person-0')
      for (let stage = 0; stage <= n; stage++) check(size, n, stage, true, '')
    }
  })
test('drag matches shared normalized position and refuses overlapping drops', () => {
  const pos = Object.fromEntries(ids(10).map((id) => [id, [50, 50]]))
  check([1000, 600], 10, 3, true, '', pos)
  const box = { w: 100, h: 120 }
  const [x, y] = project([18, 40], box, 1000, 600)
  assert.deepEqual(unproject([x, y], box, 1000, 600), [18, 40])
})
test('the holder can resize the object, including on a narrow phone', () => {
  for (const [w, h] of [
    [360, 500],
    [1030, 615],
  ]) {
    const people = check([w, h], 10, 0, false, '')
    const size = (n) => handoffPoint(w, h, people, people[0], true, n).width
    assert.equal(size(1.25) / size(0.75), 1.25 / 0.75)
  }
})
test('passing a ball or an imaginary object never covers a participant or a label', () => {
  for (const [w, h] of [
    [360, 500],
    [390, 630],
    [880, 460],
    [1030, 615],
  ]) {
    for (let count = 1; count <= 10; count++) {
      const actors = check([w, h], count, 0, false, '')
      for (const person of actors)
        for (const scale of [0.75, 1, 1.25]) {
          const { x, y, width } = handoffPoint(w, h, actors, person, true, scale)
          assert.ok(
            x >= width * 0.75 && x <= w - width * 0.75 && y >= width / 2 && y < h - width / 2 - 20,
          )
          for (const slot of actors) {
            assert.ok(
              Math.abs(slot.x - x) >= (slot.w + width * 1.5) / 2 ||
                Math.abs(slot.y - (y + 10)) >= (slot.h + width + 20) / 2,
              JSON.stringify([w, h, person, slot, x, y, width]),
            )
          }
        }
    }
  }
})
test('opening an empty stage forms an audience arc; center participant appears only once', () => {
  const p = check([900, 540], 9, 0, true, '')
  assert.ok(p[0].y < p[4].y && p.at(-1).y < p[4].y)
  const c = check([900, 540], 8, 0, false, 'person-0')
  assert.equal(c[0].x, 450)
  assert.equal(c[0].y, 270)
})
test('portrait layouts use the stage, preserving readable faces for a full audience', () => {
  for (const [width, height] of [
    [320, 495],
    [360, 560],
    [390, 640],
    [430, 750],
  ]) {
    for (let n = 1; n <= 10; n++) {
      check([width, height], n, 0, false, '')
      check([width, height], n, 0, false, 'person-0')
      for (let actors = 0; actors <= n; actors++) {
        const layout = check([width, height], n, actors, true, '')
        const audience = layout.filter((q) => !q.stage)
        for (const q of audience) {
          assert.ok(
            q.face >= 35,
            'Small audience face ' + JSON.stringify([width, height, n, actors, q]),
          )
          assert.ok(
            q.w >= 48,
            'Narrow audience caption ' + JSON.stringify([width, height, n, actors, q]),
          )
        }
        if (actors > 0 && actors <= 2) {
          const q = layout[0]
          assert.ok(q.face >= width * 0.19, 'Small performing head ' + JSON.stringify(q))
          assert.ok(q.y + q.h / 2 > height * 0.52, 'Feet need to reach the floor')
        }
      }
    }
  }
})
test('a role exchange moves two entire actors between slots without reordering the audience', () => {
  const roster = ids(4).map((id, i) => ({
    id,
    stage: i < 2,
    body: true,
    size: i === 0 ? 1.5 : 1,
  }))
  for (const [w, h] of [
    [1030, 615],
    [365, 610],
  ]) {
    for (const manual of [true, false]) {
      const layout = (swapped) =>
        arrange(w, h, roster, true, '', manual ? { [roster[swapped ? 1 : 0].id]: [76, 36] } : {}, [
          { id: roster[0].id, slot: swapped ? 1 : 0 },
          { id: roster[1].id, slot: swapped ? 0 : 1 },
        ])
      const before = layout(false)
      const after = layout(true)
      for (const i of [0, 1]) {
        const actor = after[i]
        assert.equal(actor.id, before[i].id)
        assert.equal(actor.bodyHeight, before[i].bodyHeight)
        assert.equal(actor.x, before[1 - i].x)
        assert.equal(actor.y, before[1 - i].y)
      }
      assert.deepEqual(after.slice(2), before.slice(2))
    }
  }
})
test('the double follows the selected actor through swaps and vacates a requested drop', () => {
  for (const [w, h] of [
    [1030, 615],
    [365, 610],
  ]) {
    for (const body of [true, false]) {
      const roster = [
        { id: 'twin', stage: true, body, size: 1, pairedWith: 'a' },
        { id: 'b', stage: true, body: true, size: 1 },
        { id: 'a', stage: true, body: true, size: 1 },
      ]
      const roles = [{ id: 'a' }, { id: 'b' }]
      const swapped = [{ id: 'a', slot: 1 }, { id: 'b', slot: 0 }]
      const [, b, a] = arrange(w, h, roster, true, '', {}, roles)
      const [twin, nextB, nextA] = arrange(w, h, roster, true, '', {}, swapped)
      assert.equal(nextA.x, b.x)
      assert.equal(nextB.x, a.x)
      assert.ok(Math.abs(twin.x - nextA.x) < Math.abs(twin.x - nextB.x))
      const [movedTwin, , movedA] = arrange(w, h, roster, true, '', {
        a: [50, 50],
        twin: [0, 100],
      }, swapped)
      assert.ok(Math.abs(movedA.x - w / 2) < 1)
      assert.ok(Math.abs(movedTwin.x - movedA.x) <= (movedA.w + movedTwin.w) / 2 + 6)
      assert.ok(Math.abs(movedTwin.x - movedA.x) >= (movedA.w + movedTwin.w) / 2)
    }
  }
})
test('a double sits next to its own partner, even at row boundaries and after a manual placement', () => {
  for (const [width, height] of [
    [1030, 615],
    [365, 610],
  ]) {
    for (const count of [2, 3, 4, 5, 6, 7, 8, 9]) {
      for (let target = 0; target < count - 1; target++) {
        const roster = ids(count).map((id, i) => ({
          id,
          stage: true,
          size: 1,
          body: true,
          pairedWith: i === target + 1 ? 'person-' + target : undefined,
        }))
        const slots = arrange(width, height, roster, true, '', {})
        const a = slots.find((q) => q.id === 'person-' + target)
        const b = slots.find((q) => q.id === 'person-' + (target + 1))
        assert.ok(
          Math.abs(a.y - b.y) < 1,
          'Pair split across rows ' + JSON.stringify([width, count, target]),
        )
        assert.ok(Math.abs(a.x - b.x) < width * 0.48, 'Pair too far apart')
      }
    }
    const roster = ids(3).map((id, i) => ({
      id,
      stage: true,
      size: 1,
      body: true,
      pairedWith: i === 1 ? 'person-0' : undefined,
    }))
    const [target, twin] = arrange(width, height, roster, true, '', { 'person-0': [99, 50] })
    assert.ok(Math.abs(target.x - twin.x) < width * 0.5)
  }
})

test('stage audience sits on the painted cushions, leaving the middle open for even groups', () => {
  const seats = [[793], [1069, 519], [1329, 793, 271], [1329, 1069, 519, 271], [1329, 1069, 793, 519, 271]]
  for (const [width, height] of [[1053, 644], [1600, 800], [390, 590], [320, 495]]) {
    for (const [i, centers] of seats.entries()) {
      for (const players of [0, 2]) {
        const spectators = check([width, height], i + 1 + players, players, true, '').slice(players)
        for (const [j, slot] of spectators.entries()) {
          const x = 0.5 + (centers[j] / 1586 - 0.5) * (width < 620 ? 1.16 : 1)
          assert.ok(Math.abs(slot.x - x * width) < 1, JSON.stringify({ width, players, i, j, x, slot }))
        }
      }
    }
  }
})

test('the name tag rests on the seat even when the toolbar changes the usable height', () => {
  for (const [width, height, offset, usable] of [[1053, 707, 0, 644], [390, 791, 52, 590]]) {
    const people = ids(4).map(id => ({ id, stage: false, size: 1, body: true }))
    const seats = arrange(width, usable, people, true, '', {}, [], undefined, { height, offset })
    for (const [i, seat] of seats.entries()) {
      const top = i === 0 || i === 3 ? 765 : 811
      const tagTop = offset + seat.y + (seat.face - seat.label) / 2
      // If the dock covers a seat, the entire label must still clear it.
      const safeTop = offset + usable - 4 - seat.label - 1.5
      assert.ok(Math.abs(tagTop - Math.min(height * top / 992, safeTop)) < 1)
      assert.ok(seat.y + seat.h / 2 <= usable - 4)
    }
  }
})

test('larger groups get centred extra cushions that stay put when a person moves', () => {
  for (const size of [[1053, 644], [390, 590]]) {
    for (let n = 6; n <= 10; n++) {
      const resting = check(size, n, 0, true, '')
      const moved = check(size, n, 0, true, '', { 'person-0': [50, 30] })
      for (const [i, person] of resting.entries()) {
        assert.equal(person.extraSeat.x, person.x)
        assert.deepEqual(moved[i].extraSeat, person.extraSeat)
      }
      assert.notEqual(moved[0].y, resting[0].y)
      assert.ok(check(size, n, 0, false, '').every(p => !p.extraSeat))
    }
  }
})
