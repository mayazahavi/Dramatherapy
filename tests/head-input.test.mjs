import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aimAt, headInput } from '../web/src/headInput.ts'
import { pinchInput } from '../web/src/pinchInput.ts'
import { headPose } from '../web/src/headVision.ts'
import { arrange } from '../web/src/stageLayout.ts'

const left = { id: 'a', name: 'א', x: -100, y: 0 },
  right = { id: 'b', name: 'ב', x: 100, y: 0 }
function trial(catching = false, targets = [left, right]) {
  const read = headInput(targets, catching)
  let time = 0
  const sample = (x = 300, y = 200, width = 160, dt = 100) => read({ x, y, width }, (time += dt))
  for (let i = 0; i < 5; i++) assert.equal(sample().phase, 'calibrate')
  assert.equal(sample().phase, catching ? 'locked' : 'ready')
  return sample
}
test('head displacement must be sustained, mirrored and single-use', () => {
  const sample = trial()
  for (let i = 0; i < 12; i++) assert.equal(sample(310).phase, 'ready')
  assert.equal(sample(340).target, left)
  assert.equal(sample(300).phase, 'ready')
  for (let i = 0; i < 6; i++) assert.equal(sample(260).phase, 'hold')
  assert.deepEqual(sample(260), { phase: 'trigger', target: right })
  assert.equal(sample(260, 200, 183).phase, 'stop')
})
test('ambiguity, signal loss and expired locks never send a command', () => {
  const sample = trial(false, [left, { ...left, id: 'c', y: 8 }])
  assert.equal(sample(340).phase, 'ready')
  assert.equal(sample(340, 200, 160, 501).phase, 'stop')
  const catchInput = trial(true)
  for (let i = 0; i < 30; i++) assert.equal(catchInput().phase, 'locked')
  assert.equal(catchInput(300, 200, 190).phase, 'stop')
  const read = headInput([left], false)
  assert.equal(read(undefined, 100).phase, 'stop')
  assert.equal(read({ x: 100, y: 100, width: 80 }, 200).phase, 'stop')
})
test('catch uses an explicit motion after calibration and is single-use', () => {
  const sample = trial(true)
  assert.equal(sample().phase, 'locked')
  assert.equal(sample(300, 200, 185).phase, 'trigger')
  assert.equal(sample(300, 200, 185).phase, 'stop')
})

function handTrial() {
  const sample = pinchInput(aimAt([left, right]))
  let now = 0
  return (x, gap = 50, dt = 100) => {
    const hand = []
    if (x !== undefined) {
      hand[5] = { x, y: 120 }
      hand[17] = { x: x + 50, y: 120 }
      hand[4] = { x, y: 90 }
      hand[8] = { x: x + gap, y: 90 }
    }
    return sample(hand, now += dt)
  }
}
test('open, pinch, move and release exactly once in mirrored coordinates', () => {
  const h = handTrial()
  assert.equal(h(120, 10).phase, 'ready')
  assert.equal(h(120).phase, 'ready')
  assert.equal(h(120, 10).phase, 'grip')
  assert.equal(h(65, 10).target, right)
  assert.equal(h(65, 10).phase, 'hold')
  assert.deepEqual(h(65), { phase: 'trigger', target: right })
  assert.equal(h(65).phase, 'stop')
})
test('a small move and a release on the next 60 ms frame pass to the highlighted recipient only', () => {
  for (const side of [-1,1]) {
    const h = handTrial()
    h(150)
    assert.equal(h(150, 11).phase, 'grip')
    const x = 150 + side * 16
    const target = side > 0 ? left : right
    assert.equal(h(x, 10, 60).target, target)
    assert.deepEqual(h(x, 44, 60), {phase:'trigger', target})
  }
})
test('inner palm tracking rejects a one-joint flick without losing a deliberate short pass', () => {
  const h = pinchInput(aimAt([left, right]))
  const frame = (x, edgeOffset, gap, at) => {
    const hand = Array.from({length: 21}, () => ({x, y:100}))
    hand[5].x -= 25
    hand[17].x += 25 + edgeOffset
    hand[8].x += gap
    return h(hand, at)
  }
  frame(120,0,40,0)
  frame(120,0,10,60)
  assert.equal(frame(120,32,10,120).phase,'grip')
  assert.equal(frame(101,0,10,180).target,right)
  assert.deepEqual(frame(101,0,40,240),{phase:'trigger',target:right})
})
test('pinch cannot pass after hand loss, stale frames, no travel or abrupt retarget', () => {
  for (const finish of [h => h(), h => h(180, 50, 510), h => h(120), h => h(60)]) {
    const h = handTrial()
    h(120)
    h(120, 12)
    assert.equal(h(180, 12).target, left)
    h(180, 12)
    assert.equal(finish(h).phase, 'stop')
    assert.equal(h(180).phase, 'stop')
  }
})

function turnTrial(targets = [left, right]) {
  const read = headInput(targets, false)
  let time = 0
  const sample = (turn = 0, tilt = 0, width = 160) => {
    const face = []
    face[234] = { x: 0.5 - width / 1280, y: 0.5 }
    face[454] = { x: 0.5 + width / 1280, y: 0.5 }
    face[10] = { x: 0.5, y: 0.25 }
    face[152] = { x: 0.5, y: 0.75 }
    face[1] = { x: 0.5 + (width * turn) / 640, y: 0.5 + 0.5 * tilt }
    return read(headPose(face, 640, 480), (time += 100))
  }
  for (let i = 0; i < 5; i++) assert.equal(sample().phase, 'calibrate')
  assert.equal(sample().phase, 'ready')
  return sample
}

test('a sustained turn at a fixed position selects in the mirrored direction, without leaning forward', () => {
  const down = { id: 'c', name: 'ג', x: 0, y: 100 }
  for (const [turn, tilt, target] of [
    [0.15, 0, left],
    [-0.15, 0, right],
    [0, 0.13, down],
  ]) {
    const sample = turnTrial([left, right, down])
    for (let i = 0; i < 6; i++) assert.equal(sample(turn, tilt).phase, 'hold')
    assert.deepEqual(sample(turn, tilt), { phase: 'trigger', target })
    assert.equal(sample(turn, tilt, 185).phase, 'stop')
  }
})

test('jitter, an ambiguous turn or turning back towards the camera cannot pass', () => {
  const sample = turnTrial()
  for (let i = 0; i < 8; i++) assert.equal(sample(0.03).phase, 'ready')
  assert.equal(turnTrial([left, { ...left, id: 'c', y: 2 }])(0.12).phase, 'ready')
  for (let i = 0; i < 6; i++) assert.equal(sample(0.16, 0, 138).phase, 'hold')
  assert.equal(sample(0, 0, 160).phase, 'ready')
  assert.equal(sample(0.16, 0, 138).phase, 'hold')
  assert.equal(turnTrial()(NaN).phase, 'stop')
})

const host = { id: 'host', name: 'מנחה', x: 0, y: -210 }
const gal = { id: 'gal', name: 'גל', x: 0, y: 210 }

// Rotate a simple face around the ear-to-ear axis. The forehead and chin
// move with the nose, so moving only the nose would overstate the signal.
function tilted(degrees, aspect = 4 / 3) {
  const angle = degrees * Math.PI / 180
  const face = []
  const point = (x, y, depth) => ({
    x: 0.5 + x / (480 * aspect),
    y: 0.5 + (y * Math.cos(angle) + depth * Math.sin(angle)) / 480,
  })
  face[234] = point(-75, 0, 0)
  face[454] = point(75, 0, 0)
  face[1] = point(0, 20, 105)
  face[10] = point(0, -75, 74)
  face[152] = point(0, 106, 57)
  return headPose(face, 480 * aspect, 480)
}

test('a small sustained nod passes from host to Gal and back across camera aspect ratios', () => {
  for (const aspect of [4 / 3, 16 / 9, 9 / 16]) {
    for (const [direction, target] of [[1, gal], [-1, host]]) {
      const read = headInput([left, right, target], false)
      let time = 0
      const sample = (angle) => read(tilted(angle, aspect), time += 100)
      for (const angle of [1, 0, 2, 1, 1, 1]) sample(angle)
      for (const angle of [-1, 3, 1, 2, 0, 1, 1, 1]) assert.equal(sample(angle).phase, 'ready')
      for (const angle of [10, 9, 8, 10, 9, 9])
        assert.deepEqual(sample(1 + angle * direction), { phase: 'hold', target })
      assert.deepEqual(sample(1 + 10 * direction), { phase: 'trigger', target })
      assert.equal(sample(1).phase, 'stop')
    }
  }
})

test('a brief nod, an unavailable target or face loss during a nod cannot pass', () => {
  const read = headInput([left, right, gal], false)
  let time = 0
  const sample = (angle) => read(tilted(angle), time += 100)
  for (let i = 0; i < 6; i++) sample(0)
  for (let i = 0; i < 9; i++) assert.equal(sample(-12).phase, 'ready')
  for (let i = 0; i < 5; i++) assert.equal(sample(12).phase, 'hold')
  assert.equal(sample(0).phase, 'ready')
  for (let i = 0; i < 5; i++) assert.equal(sample(12).phase, 'hold')
  assert.equal(read(undefined, time += 100).phase, 'stop')
  assert.equal(sample(12).phase, 'stop')
})

// Grip and release beside the body on either side of a 640x480 frame.
// Mirror the knuckles too. A side-on hand relies on wrist-to-middle scale.
function shoulder(targets, side) {
  const read = pinchInput(aimAt(targets))
  let time = 0
  return (dx, dy, open) => {
    const x = 320 + side * 210 - dx, y = 310 + dy
    const hand = []
    hand[0] = { x, y: y + 50 }
    hand[9] = { x, y }
    hand[5] = { x: x - side * 7, y }
    hand[17] = { x: x + side * 7, y }
    hand[4] = { x, y: y - 20 }
    hand[8] = { x: x + side * (open ? 35 : 9), y: y - 20 }
    return read(hand, time += 100)
  }
}

test('both hands can pass upward and downward with short travel beside the body', () => {
  for (const side of [-1, 1]) for (const target of [host, gal]) {
    const read = shoulder([host, gal, left, right], side)
    assert.equal(read(0, 0, true).phase, 'ready')
    assert.equal(read(0, 0, false).phase, 'grip')
    assert.equal(read(0, 6, false).phase, 'grip')
    const dy = Math.sign(target.y) * 23
    read(1, dy, false)
    assert.equal(read(0, dy, false).target, target)
    assert.deepEqual(read(0, dy, true), { phase: 'trigger', target })
  }
})

test('head and pinch resolve each of the 72 ordered pairs in nine-person circles', () => {
  for (const [width, height] of [[390, 670], [1024, 570], [1800, 510]]) {
    const people = Array.from({ length: 9 }, (_, i) => ({ id: String(i), stage: false, body: false, size: 1 }))
    const positions = arrange(width, height, people, false, '', {})
    for (const origin of positions) {
      const targets = positions.filter(slot => slot !== origin).map(({ id, x, y }) =>
        ({ id, name: id, x: x - origin.x, y: y - origin.y }))
      for (const target of targets) {
        const length = Math.hypot(target.x, target.y)
        const dx = target.x / length, dy = target.y / length
        const turn = headInput(targets, false)
        for (let i = 0; i < 13; i++) {
          const scale = i < 6 ? 0 : 0.14
          const sample = turn({ x: 320, y: 240, width: 160, turn: -scale * dx, tilt: scale * dy }, i * 100)
          if (i === 12) assert.deepEqual(sample, { phase: 'trigger', target })
        }
        for (const side of [-1, 1]) {
          const read = shoulder(targets, side)
          read(0, 0, true)
          read(0, 0, false)
          read(24 * dx, 24 * dy, false)
          read(24 * dx, 24 * dy, false)
          assert.deepEqual(read(24 * dx, 24 * dy, true), { phase: 'trigger', target })
        }
      }
    }
  }
})

test('a quick pinch keeps its highlight through a brief ambiguous direction on either side', () => {
  for (const side of [-1, 1]) {
    const target = { ...right, y: 12 * side }
    const other = { ...right, id: 'other', y: -12 * side }
    const read = shoulder([target, other], side)
    read(0, 0, true)
    read(0, 0, false)
    assert.equal(read(40, 5 * side, false).target, target)
    assert.deepEqual(read(46, 0, false), { phase: 'hold', target })
    assert.deepEqual(read(50, 6 * side, true), { phase: 'trigger', target })
    assert.equal(read(50, 6 * side, true).phase, 'stop')
  }
})

test('ambiguous motion expires, cannot send on release or hide a clear change of target', () => {
  const targets = [{ ...right, y: 12 }, { ...right, id: 'other', y: -12 }]
  const begin = () => {
    const read = shoulder(targets, 1)
    read(0, 0, true)
    read(0, 0, false)
    read(40, 5, false)
    assert.equal(read(45, 0, false).target, targets[0])
    return read
  }
  const expired = begin()
  assert.equal(expired(45, 0, false).phase, 'grip')
  assert.equal(expired(45, 6, true).phase, 'stop')
  assert.equal(begin()(45, 0, true).phase, 'stop')
  assert.equal(begin()(45, -6, true).phase, 'stop')
  assert.equal(begin()(0, 0, false).phase, 'grip')
  const switchTarget = begin()
  assert.equal(switchTarget(45, -6, false).target, targets[1])
  assert.equal(switchTarget(45, -6, true).target, targets[1])
})

test('a quick release needs a recent reading and cannot revive a stale highlight', () => {
  for (const delay of [49, 50, 60, 280, 281]) {
    const h = handTrial()
    h(150)
    h(150, 10)
    assert.equal(h(120, 10, 60).target, right)
    const release = h(120, 48, delay)
    if (delay >= 50 && delay <= 280) assert.deepEqual(release, { phase: 'trigger', target: right })
    else assert.deepEqual(release, { phase: 'stop' })
    assert.equal(h(120).phase, 'stop')
  }
})

test('a release between neighbors, a hand switch or a missing open hand cannot pass', () => {
  const targets = [{ ...right, y: 12 }, { ...right, id: 'other', y: -12 }]
  const read = shoulder(targets, 1)
  read(0, 0, true)
  read(0, 0, false)
  read(40, 5, false)
  read(40, 5, false)
  assert.equal(read(40, 0, true).phase, 'stop')
  const switched = shoulder([right], 1)
  switched(0, 0, true)
  switched(0, 0, false)
  assert.equal(switched(420, 0, false).phase, 'stop')
  const interrupted = handTrial()
  interrupted(120)
  interrupted()
  assert.equal(interrupted(120, 10).phase, 'ready')
})

test('side seats can target top and bottom even on a shallow oval', () => {
  const top = { ...host, x: 480, y: -150 }
  const bottom = { ...gal, x: 480, y: 150 }
  const targets = [top, bottom, right]
  for (const side of [-1, 1]) for (const sign of [-1, 1]) {
    const grip = shoulder(targets, side)
    grip(0, 0, true)
    grip(0, 0, false)
    const target = sign === 1 ? bottom : top
    assert.equal(grip(0, sign * 16, false).target, target)
    assert.deepEqual(grip(1, sign * 15, true), { phase:'trigger', target })
    const move = trial(false, targets)
    for (let i = 0; i < 6; i++) move(300, 200 + sign * 23)
    assert.deepEqual(move(301, 200 + sign * 20), { phase:'trigger', target })
  }
  assert.equal(aimAt(targets)(-1, 0), undefined)
})

test('catch needs a fresh open hand then a sustained pinch and fires only once', () => {
  const hand = []
  hand[5] = { x: 90, y: 100 }
  hand[17] = { x: 140, y: 100 }
  hand[4] = { x: 90, y: 70 }
  const read = pinchInput(aimAt([]), true)
  let time = 0
  const sample = gap => {
    hand[8] = { x: 90 + gap, y: 70 }
    return read(hand, time += 70).phase
  }
  assert.deepEqual([10,10,44,11,10,10].map(sample), ['ready','ready','ready','grip','trigger','stop'])
})
