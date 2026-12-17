import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomBytes } from 'node:crypto'
import { HardenedStaff, hardenedStaff, totpCode } from '../src/hardenedStaff.js'
import { Rooms } from '../src/rooms.js'

const seed = Buffer.from('12345678901234567890')
const base32 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
const siteKey = randomBytes(32).toString('base64url')
const seeds = JSON.stringify({ 'therapist@example.test': base32 })
test('RFC 6238 SHA-1 test vector (six-digit truncation)', () => {
  assert.equal(totpCode(seed, 1), '287082')
  assert.equal(totpCode(seed, Math.floor(1111111109 / 30)), '081804')
})
test('hardened mode fails closed on missing/invalid secrets or unsuitable transport', () => {
  const env = { STAGE_HARDENED: 'yes', SITE_ACCESS_KEY: siteKey, STAFF_TOTP_SEEDS: seeds }
  assert.equal(hardenedStaff({}, false, false), null)
  assert.throws(() => hardenedStaff({ SITE_ACCESS_KEY: siteKey }, true, false))
  assert.throws(() => hardenedStaff(env, false, false))
  assert.throws(() => hardenedStaff(env, true, true))
  assert.throws(() => hardenedStaff({ ...env, SITE_ACCESS_KEY: 'weak' }, true, false))
  assert.throws(() => hardenedStaff({ ...env, STAFF_TOTP_SEEDS: '{}' }, true, false))
  assert.throws(() => hardenedStaff({ ...env, STAFF_TOTP_SEEDS: JSON.stringify({ a: base32, b: base32 }) }, true, false))
  assert.ok(hardenedStaff(env, true, false))
})
test('password, site key and TOTP are all required; code consumed once even with concurrent requests', async () => {
  let now = 600_000
  const auth = new HardenedStaff(siteKey, seeds, () => now)
  const verify = async (c: unknown) => {
    const input = c as Record<string, unknown>
    return input.username === 'therapist@example.test' && input.password === 'fixture-password' ? 'staff-id' : null
  }
  now += 30_000
  const credential = { username: 'therapist@example.test', password: 'fixture-password', siteKey, otp: totpCode(seed, now / 30_000) }
  assert.equal(await auth.authenticate({ ...credential, siteKey: 'bad' }, verify), null)
  assert.equal(await auth.authenticate({ ...credential, password: 'bad' }, verify), null)
  assert.equal(await auth.authenticate({ ...credential, otp: '' }, verify), null)
  const results = await Promise.all([auth.authenticate(credential, verify), auth.authenticate(credential, verify)])
  assert.equal(results.filter(result => result === 'staff-id').length, 1)
  await assert.rejects(auth.authenticate(credential, verify), /יותר מדי/)
  now += 60_000
  const fresh = { ...credential, otp: totpCode(seed, now / 30_000) }
  assert.equal(await auth.authenticate(fresh, verify), 'staff-id')
  const restart = new HardenedStaff(siteKey, seeds, () => now)
  assert.equal(await restart.authenticate(fresh, verify), null)
  assert.equal(await restart.authenticate({ ...fresh, otp: totpCode(seed, now / 30_000 + 1) }, verify), null)
  now += 30_000
  assert.equal(await restart.authenticate({ ...fresh, otp: totpCode(seed, now / 30_000) }, verify), 'staff-id')
})
test('personal invitation is separate from the room ID, one-use, revocable, expiring and restricted to a host', () => {
  let now = 100_000
  const rooms = new Rooms(() => now, false, true)
  const host = rooms.create('host', 'מנחה', false, 'group', 'staff')
  const other = rooms.create('other', 'מנחה שניה', false, 'group', 'staff2')
  assert.equal(rooms.checkGuestInvite(host.roomId), 'invalid')
  assert.throws(() => rooms.joinGuest('unknown', host.roomId, 'guest'))
  assert.throws(() => rooms.issueGuestInvite('unknown'))
  const invite = rooms.issueGuestInvite('host')
  assert.notEqual(invite.token, host.roomId)
  assert.deepEqual(rooms.view('host')?.personalInvites, [{ id: invite.id, expiresAt: invite.expiresAt }])
  assert.throws(() => rooms.revokeGuestInvite('other', invite.id))
  assert.equal(rooms.checkGuestInvite(invite.token), 'ready')
  assert.throws(() => rooms.joinGuest('guest', invite.token, ''))
  const guest = rooms.joinGuest('guest', invite.token, 'משתתף')
  assert.equal(guest.roomId, host.roomId)
  assert.equal(rooms.view('guest')?.status, 'waiting')
  assert.equal(rooms.view('guest')?.personalInvites, undefined)
  assert.equal(rooms.view('guest')?.people.length, 0)
  assert.throws(() => rooms.issueGuestInvite('guest'))
  assert.throws(() => rooms.joinGuest('imposter', invite.token, 'guest'))
  assert.equal(rooms.checkGuestInvite(invite.token), 'invalid')
  assert.deepEqual(rooms.view('host')?.personalInvites, [])
  const revoked = rooms.issueGuestInvite('host')
  rooms.revokeGuestInvite('host', revoked.id)
  assert.equal(rooms.checkGuestInvite(revoked.token), 'invalid')
  const expired = rooms.issueGuestInvite('host')
  now += 60 * 60_000
  assert.equal(rooms.checkGuestInvite(expired.token), 'invalid')
  assert.throws(() => rooms.joinGuest('late', expired.token, 'guest'))
  const final = rooms.issueGuestInvite('host')
  rooms.act('host', { op: 'end' })
  assert.equal(rooms.checkGuestInvite(final.token), 'invalid')
  assert.equal(rooms.roomStatus(other.roomId), 'active')
})
test('reconnection capability rotates and is time-limited; media rotation requires a newly verified supervisor', () => {
  let now = 100_000
  const rooms = new Rooms(() => now, true, true)
  const host = rooms.create('host', 'מנחה', false, 'group', 'staff')
  const invitation = rooms.issueGuestInvite('host')
  const guest = rooms.joinGuest('guest', invitation.token, 'משתתף')
  rooms.act('host', { op: 'approve', id: guest.selfId })
  rooms.act('host', { op: 'start' })
  rooms.confirmMedia('host')
  assert.equal(rooms.authorized('guest'), true)
  rooms.resetMediaForRotation(host.roomId)
  assert.equal(rooms.authorized('host'), true)
  assert.equal(rooms.authorized('guest'), false)
  rooms.confirmMedia('host')
  assert.equal(rooms.authorized('guest'), true)
  rooms.disconnect('guest')
  const resumed = rooms.resume('new-guest', host.roomId, guest.token)
  assert.notEqual(resumed.token, guest.token)
  rooms.disconnect('new-guest')
  assert.throws(() => rooms.resume('old', host.roomId, guest.token))
  now += 5 * 60_000
  assert.throws(() => rooms.resume('late', host.roomId, resumed.token))
  assert.equal(rooms.expireGuestReconnects(host.roomId), true)
  assert.equal(rooms.view('host')?.people.some(p => p.id === guest.selfId), false)
})
