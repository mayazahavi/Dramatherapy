import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { HardenedStaff, hardenedStaff } from '../src/hardenedStaff.js'
import type { PasskeyRepository, PasskeyEntry } from '../src/passkeyStore.js'
import { Rooms } from '../src/rooms.js'

const siteKey = randomBytes(32).toString('base64url')
const enrollmentCode = randomBytes(32).toString('base64url')
const staff = randomBytes(32).toString('hex')
const origin = 'https://trial.example.test'
const fixture = (entry: PasskeyEntry): PasskeyRepository => ({
  read: async () => entry, register: async () => false,
  use: async () => false, active: async () => false,
})
const validCredential = { username: 'staff@example.test', password: 'fixture-password', siteKey, enrollmentCode }
const verify = async (c: unknown) => {
  const input = c as Record<string, unknown>
  return input.username === validCredential.username && input.password === validCredential.password ? staff : null
}
test('hardened mode requires HTTPS, isolated store and strong site access key; obsolete TOTP config rejected', () => {
  const store = fixture({ generation: randomUUID(), credential: null, enrollmentHash: null, enrollmentUntil: 0 })
  const env = { STAGE_HARDENED: 'yes', SITE_ACCESS_KEY: siteKey }
  assert.equal(hardenedStaff({}, undefined, false), null)
  assert.throws(() => hardenedStaff({ SITE_ACCESS_KEY: siteKey }, origin, false, store))
  assert.throws(() => hardenedStaff(env, undefined, false, store))
  assert.throws(() => hardenedStaff(env, origin, true, store))
  assert.throws(() => hardenedStaff(env, 'http://trial.example.test', false, store))
  assert.throws(() => hardenedStaff({ ...env, SITE_ACCESS_KEY: 'weak' }, origin, false, store))
  assert.throws(() => hardenedStaff({ ...env, STAFF_TOTP_SEEDS: '{}' }, origin, false, store))
  assert.throws(() => hardenedStaff(env, origin, false))
  assert.ok(hardenedStaff(env, origin, false, store))
})
test('enrollment requires password, site key and private one-time enrollment code; failed challenge cannot replay or transfer sockets', async () => {
  let now = 100_000
  const entry = { generation: randomUUID(), credential: null, enrollmentHash: createHash('sha256').update(enrollmentCode).digest(),
    enrollmentUntil: now + 600_000 }
  const auth = new HardenedStaff(siteKey, origin, fixture(entry), () => now)
  await assert.rejects(auth.begin('staff', { ...validCredential, siteKey: 'wrong' }, verify))
  await assert.rejects(auth.begin('staff', { ...validCredential, password: 'wrong' }, verify))
  await assert.rejects(auth.begin('staff', { ...validCredential, enrollmentCode: '' }, verify))
  const one = await auth.begin('staff', validCredential, verify)
  assert.equal(one.kind, 'registration')
  if (one.kind !== 'registration') throw Error()
  assert.equal(one.options.rp.id, 'trial.example.test')
  assert.equal(one.options.authenticatorSelection?.userVerification, 'required')
  await assert.rejects(auth.finish('other-socket', {}), /פג תוקף/)
  await assert.rejects(auth.finish('staff', {}), /לא הצליח/)
  await assert.rejects(auth.finish('staff', {}), /פג תוקף/)
  const two = await auth.begin('staff', validCredential, verify)
  assert.notEqual(two.options.challenge, one.options.challenge)
  await assert.rejects(auth.begin('staff', validCredential, verify), /יותר מדי/)
  now += 120_001
  await assert.rejects(auth.finish('staff', {}), /פג תוקף/)
  const fresh = await auth.begin('staff', validCredential, verify)
  assert.notEqual(fresh.options.challenge, two.options.challenge)
  auth.cancel('staff')
  await assert.rejects(auth.finish('staff', {}), /פג תוקף/)
})
test('registered passkey requires verified device, rejects enrollment replacement and uses expected credential ID', async () => {
  const credential = { id: randomBytes(32).toString('base64url'), publicKey: new Uint8Array(64), counter: 0 }
  const entry = { generation: randomUUID(), credential, enrollmentHash: null, enrollmentUntil: 0 }
  const auth = new HardenedStaff(siteKey, origin, fixture(entry))
  await assert.rejects(auth.begin('host', validCredential, verify), /כבר רשום/)
  const begin = await auth.begin('host', { ...validCredential, enrollmentCode: undefined }, verify)
  assert.equal(begin.kind, 'authentication')
  if (begin.kind !== 'authentication') throw Error()
  assert.equal(begin.options.userVerification, 'required')
  assert.equal(begin.options.allowCredentials?.[0]?.id, credential.id)
  await assert.rejects(auth.finish('host', { id: 'other-credential' }), /לא הצליח/)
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
