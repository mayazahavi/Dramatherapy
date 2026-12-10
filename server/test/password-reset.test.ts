import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  authenticateFacilitator,
  issueStaffResetCode,
  registerFacilitator,
  resetFacilitatorPassword,
} from '../src/facilitator.js'

const secret = () => randomBytes(32).toString('base64url')
const user = () => secret().slice(0, 20) + '@example.invalid'
const username = user()
const other = user()

test('reset is bound to an enabled, activated identity, expires, and invalidates every prior code', async () => {
  delete process.env.DATABASE_URL
  delete process.env.STAGE_SHARED_DB
  const invitation = (process.env.STAGE_STAFF_KEY = secret())
  const second = (process.env.STAGE_STAFF_KEY_2 = secret())
  const password = secret()
  const next = secret()
  const time = Date.now()
  const clock = () => time
  assert.equal(await issueStaffResetCode(username), null)
  assert.equal(await registerFacilitator({ username, invitation, password }), true)
  assert.equal(await registerFacilitator({ username: other, invitation: second, password }), true)
  const identity = await authenticateFacilitator({ username, password })
  assert.ok(identity)
  const code = await issueStaffResetCode(' ' + username.toUpperCase() + ' ', clock)
  const alternate = await issueStaffResetCode(username, clock)
  assert.ok(code && alternate && code !== alternate)
  const request = { username, code, password: next }
  for (const bad of [
    { username: other }, { username: user() }, { password: 'short' }, { code: invitation },
    { code: code.slice(0, -1) }, { code: code.slice(0, -1) + (code.endsWith('A') ? 'B' : 'A') },
  ]) assert.equal(await resetFacilitatorPassword({ ...request, ...bad }, clock), false)
  assert.equal(await resetFacilitatorPassword(request, () => time - 1), false)
  assert.equal(await resetFacilitatorPassword(request, () => time + 600_000), false)
  process.env.STAGE_STAFF_KEY = secret()
  assert.equal(await resetFacilitatorPassword(request, clock), false)
  assert.equal(await issueStaffResetCode(username), null)
  process.env.STAGE_STAFF_KEY = invitation
  assert.equal(await authenticateFacilitator({ username, password }), identity)
  assert.equal(await resetFacilitatorPassword(request, clock), true)
  assert.equal(await resetFacilitatorPassword(request, clock), false)
  assert.equal(await resetFacilitatorPassword({ ...request, code: alternate }, clock), false)
  assert.equal(await authenticateFacilitator({ username, password }), null)
  assert.equal(await authenticateFacilitator({ username, password: next }), identity)
  assert.ok(await authenticateFacilitator({ username: other, password }))
})

test('only one concurrent reset can consume a code and register a new password', async () => {
  delete process.env.DATABASE_URL
  delete process.env.STAGE_SHARED_DB
  const invitation = (process.env.STAGE_STAFF_KEY = secret())
  const username = user()
  assert.equal(await registerFacilitator({ username, invitation, password: secret() }), true)
  const code = await issueStaffResetCode(username)
  assert.ok(code)
  const passwords = [secret(), secret()]
  const result = await Promise.all(passwords.map(password =>
    resetFacilitatorPassword({ username, code, password })))
  assert.equal(result.filter(Boolean).length, 1)
  for (const [i, password] of passwords.entries())
    assert.equal(!!(await authenticateFacilitator({ username, password })), result[i])
})

test('operator CLI refuses pipes before reading configuration or accessing a registry', () => {
  const cli = fileURLToPath(new URL('../src/reset-staff.ts', import.meta.url))
  const run = spawnSync(process.execPath, ['--import', 'tsx', cli], {
    env: { PATH: process.env.PATH }, input: '', encoding: 'utf8',
  })
  assert.equal(run.status, 1)
  assert.equal(run.stdout, '')
  assert.match(run.stderr, /interactive terminal/)
})
