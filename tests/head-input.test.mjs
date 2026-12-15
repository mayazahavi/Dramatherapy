import { test } from 'node:test'
import assert from 'node:assert/strict'
import { headInput } from '../web/src/headInput.ts'
import { pinchInput } from '../web/src/pinchInput.ts'
import { headPose } from '../web/src/headVision.ts'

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
  const sample = pinchInput([left, right])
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
