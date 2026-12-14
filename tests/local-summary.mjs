// Explicit opt-in: this acceptance test fails if the model falls back to a template.
import assert from 'node:assert/strict'
import { localDraft, validateDraft } from '../server/dist/localDraft.js'
process.env.STAGE_TRIAL_LLAMA = 'yes'
const totals = { passes: 2, turns: 3, swaps: 0, outages: 1 }
const zero = { passes: 0, turns: 0, swaps: 0, outages: 0 }
const signal = new AbortController().signal
const cancelled = new AbortController()
const pending = localDraft(totals, cancelled.signal)
assert.equal(await localDraft(zero, signal), null, 'busy request must not share context')
cancelled.abort()
assert.equal(await pending, null)
for (const sample of [totals, zero, { passes: 15, turns: 11, swaps: 4, outages: 0 }]) {
  const start = performance.now()
  const result = await localDraft(sample, signal)
  assert.ok(result, 'No valid model response. Run node scripts/setup-summary.mjs on a supported Mac.')
  const lines = result.split(/(?<=\.) /)
  assert.equal(validateDraft(lines, sample), result)
  assert.equal(validateDraft(lines, sample === zero ? totals : zero), null)
  assert.match(result, /[א-ת]/)
  console.log('PASS isolated Hebrew inference in', Math.round(performance.now() - start), 'ms')
}
delete process.env.STAGE_TRIAL_LLAMA
assert.equal(await localDraft(totals, signal), null)
console.log('PASS isolation, cancellation, verified counters and opt-out')
