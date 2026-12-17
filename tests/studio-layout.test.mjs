import test from 'node:test'
import assert from 'node:assert/strict'
import { arrange, unproject, project, handoffPoint, chairRegion, doubleTargets, swapButton } from '../web/src/stageLayout.ts'
import { nextBallRecipient } from '../web/src/ballPass.ts'

test('ball follows clockwise seats, skipping facilitators, absences and blocked children', () => {
  for (let count = 3; count <= 10; count++) {
    const circle = ids(count).map((id, i) => ({
      id, online: true, isHost: i === 0, stage: false, body: false, size: 1,
    }))
    const slots = arrange(1100, 640, circle, false, '', {})
    for (let i = 1; i < count; i++) {
      const next = nextBallRecipient(circle, circle[i].id, () => true)
      assert.equal(next, circle[i === count - 1 ? 1 : i + 1].id)
      const a = slots[i - 1], b = slots[i], c = slots[(i + 1) % count]
      assert.ok((b.x - a.x) * (c.y - a.y) > (b.y - a.y) * (c.x - a.x))
    }
    if (count === 7) {
      circle[2].online = false
      circle[3].isHost = true
      assert.equal(nextBallRecipient(circle, circle[1].id, id => id !== circle[4].id), circle[5].id)
    }
    assert.equal(nextBallRecipient(circle, circle[1].id, id => id === circle[1].id), '')
    assert.equal(nextBallRecipient(circle, '', () => true), circle[1].id)
  }
})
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
test('five or more actors start on one centered floor line and still allow manual moves', () => {
  for (const size of [[1366, 660], [1024, 640], [640, 360], [390, 640], [320, 495]]) {
    let last = Infinity
    for (let n = 5; n <= 10; n++) {
      const cast = check(size, 11, n, true, '').filter(actor => actor.stage)
      const pitch = cast[1].x - cast[0].x
      assert.ok(Math.abs(cast[0].x + cast.at(-1).x - size[0]) < 0.1)
      assert.ok(cast.every((actor, i) => actor.y === cast[0].y &&
        Math.abs(actor.x - cast[0].x - pitch * i) < 0.1))
      assert.ok(cast[0].face <= last)
      last = cast[0].face
      const moved = check(size, 11, n, true, '', { 'person-0': [37, 0] })
      assert.notEqual(moved[0].y, cast[0].y)
    }
  }
})
test('actors and doubles stand on the painted deck above the dock and below the top controls', () => {
  // Measured fields from host and child views, including a panel and a portrait phone.
  for (const [width, height, theaterHeight, offset = 0] of [
    [1366, 420, 490], [1366, 376, 376], [1920, 652, 730], [1920, 616, 616],
    [910, 340, 490, 70], [390, 634, 739], [390, 571, 571], [844, 210, 210],
  ]) {
    const chair = chairRegion([width * 0.76, height * 0.66], width / 2, height * 0.045, { x: 50, y: 55 })
    for (const prop of [undefined, chair]) {
      for (let count = 1; count <= 10; count++) {
        for (const double of [false, true]) {
          const roster = ids(10).map((id, i) => ({
            id, stage: i < count, body: true, size: i % 2 ? 0.75 : 1.5,
            pairedWith: double && count > 1 && i === 1 ? 'person-0' : undefined,
          }))
          const slots = arrange(width, height, roster, true, '', {}, [], prop, { height: theaterHeight, offset })
          if (count === 2 && double && !prop) assert.ok(Math.abs(slots[0].x + slots[1].x - width) < 1)
          for (const actor of slots.filter(p => p.stage)) {
            // The foot shadow is at y=121 in the 130-unit body SVG.
            const feet = (offset + actor.y + actor.h / 2 - actor.bodyHeight * 9 / 130) / theaterHeight
            assert.ok(feet >= 0.57 && feet <= 0.66, JSON.stringify({ width, height, count, actor, feet }))
            const left = width / theaterHeight < 0.8 ? 0.06 : 0.17
            assert.ok(actor.x >= left * width && actor.x <= (1 - left) * width)
            for (const other of prop ? [...slots, prop] : slots) {
              if (actor === other) continue
              assert.ok(Math.abs(actor.x - other.x) >= (actor.w + other.w) / 2 ||
                Math.abs(actor.y - other.y) >= (actor.h + other.h) / 2)
            }
          }
        }
      }
    }
  }
})
test('moving beside the empty chair keeps both actors clear of the chair and the audience', () => {
  for (const [w,h] of [[1003,583], [820,470], [390,510]]) {
    for (const size of [1,1.25,1.5]) {
      const roster = ids(5).map((id,i) => ({id, stage:i === 1 || i === 4, size, body:true}))
      const chair = chairRegion([w * .76,h * .66], w / 2, h * .045, {x:72,y:55})
      const slots = arrange(w,h,roster,true,'',{'person-4':[50,55]},[{id:'person-4'},{id:'person-1'}],chair)
      for (const actor of slots.filter(p => p.stage)) {
        for (const other of [...slots,chair]) {
          if (other === actor) continue
          assert.ok(Math.abs(actor.x-other.x) >= (actor.w+other.w)/2 ||
            Math.abs(actor.y-other.y) >= (actor.h+other.h)/2, 'overlap at ' + [w,h,size])
        }
      }
    }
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
test('a role exchange swaps bodies and default or dragged positions while preserving audience order', () => {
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
      const layout = (swapped) => {
        const actors = roster.map((actor, i) => swapped && i < 2 ? { ...actor, size: roster[1 - i].size } : actor)
        return arrange(w, h, actors, true, '', manual ? { [roster[swapped ? 1 : 0].id]: [76, 36] } : {}, [
          { id: roster[0].id, slot: swapped ? 1 : 0 },
          { id: roster[1].id, slot: swapped ? 0 : 1 },
        ])
      }
      const before = layout(false)
      const after = layout(true)
      for (const i of [0, 1]) {
        const actor = after[i]
        assert.equal(actor.id, before[i].id)
        assert.equal(actor.bodyHeight, before[1 - i].bodyHeight)
        assert.equal(actor.x, before[1 - i].x)
        assert.equal(actor.y, before[1 - i].y)
      }
      assert.deepEqual(after.slice(2), before.slice(2))
    }
  }
})
test('drag targets remain reachable and the swap button clears both actors on narrow stages', () => {
  for (const [W, H] of [[1366, 632], [390, 584], [360, 535], [320, 490], [768, 1031]]) {
    for (const n of [1, 2, 3]) {
      const roster = ids(5).map((id, i) => ({ id, size: 1, stage: i < n, body: true }))
      const slots = arrange(W, H, roster, true, '', {})
      const cast = slots.filter(a => a.stage)
      const top = Math.min(H * 0.78, ...slots.filter(a => !a.stage).map(a => a.y - a.h / 2))
      for (const lead of cast) {
        const zones = doubleTargets(lead, cast, W, top)
        assert.ok(zones.length > 0)
        for (const zone of zones) {
          assert.ok(zone.x >= zone.w / 2 && zone.x + zone.w / 2 <= W)
          assert.ok(zone.y >= zone.h / 2 && zone.y + zone.h / 2 <= top)
        }
      }
      if (n === 2) {
        const point = swapButton(cast, W, top)
        assert.ok(point)
        for (const a of cast)
          assert.ok(Math.abs(a.x - point.x) > a.w / 2 + 20 || Math.abs(a.y - point.y) > a.h / 2 + 20)
      }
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
          b.y <= a.y && a.y - b.y <= b.face * 0.16 + 1,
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

test('one centered cushion per spectator, none on stage or in the circle', () => {
  for (const size of [[1053,644], [1600,800], [1080,1760], [390,590], [320,495]]) {
    for (let count = 1; count <= 12; count++) {
      for (let players = 0; players <= count; players++) {
        const slots = check(size, count, players, true, '')
        assert.equal(slots.filter(p => p.cushionWidth).length, count - players)
        for (const slot of slots) assert.equal(!!slot.cushionWidth, !slot.stage)
      }
      assert.ok(check(size, count, 0, false, '').every(p => !p.cushionWidth))
    }
  }
})

test('cushions fit inside the field above the dock, including both rows on narrow screens', () => {
  for (const size of [[1053,644], [1600,800], [1080,1760], [390,590], [320,495], [680,330]]) {
    const [w, h] = size
    for (let n = 1; n <= 12; n++) {
      const seats = check(size, n, 0, true, '')
      const cushions = seats.map(p => {
        const top = p.y + (p.face - p.label) / 2 - 0.27 * 0.56 * p.cushionWidth
        return { x: p.x, top, bottom: top + 0.56 * p.cushionWidth, width: p.cushionWidth }
      })
      for (const [i, a] of cushions.entries()) {
        const info = JSON.stringify([size, n, i, a])
        assert.ok(a.x >= a.width / 2 && a.x + a.width / 2 <= w, info)
        assert.ok(a.top >= 0 && a.bottom <= h, info)
        for (const b of cushions.slice(i + 1)) {
          assert.ok(Math.abs(b.x - a.x) >= (a.width + b.width) / 2 ||
            b.top >= a.bottom || a.top >= b.bottom, info)
        }
      }
    }
  }
})

test('a spectator can move without leaving a spare seat behind', () => {
  for (const size of [[1053,644], [390,590]]) {
    for (let n = 1; n <= 10; n++) {
      const resting = check(size, n, 0, true, '')
      const moved = check(size, n, 0, true, '', { 'person-0': [50, 30] })
      assert.notEqual(moved[0].y, resting[0].y)
      assert.equal(moved[0].cushionWidth, resting[0].cushionWidth)
      assert.equal(moved.filter(s => s.cushionWidth).length, n)
    }
  }
})
