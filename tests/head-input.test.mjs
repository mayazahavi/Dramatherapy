import { test } from 'node:test'
import assert from 'node:assert/strict'
import { headInput } from '../web/src/headInput.ts'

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
test('head displacement must be sustained, mirrored and explicitly confirmed', () => {
  const sample = trial()
  for (let i = 0; i < 12; i++) assert.equal(sample(310).phase, 'ready')
  assert.equal(sample(340).target, left)
  assert.equal(sample(300).phase, 'ready')
  for (let i = 0; i < 6; i++) assert.equal(sample(260).phase, 'hold')
  assert.deepEqual(sample(260), { phase: 'locked', target: right })
  assert.equal(sample(260, 200, 163).phase, 'locked')
  assert.deepEqual(sample(260, 200, 183), { phase: 'trigger', target: right })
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
