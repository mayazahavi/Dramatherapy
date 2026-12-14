import test from 'node:test'
import assert from 'node:assert/strict'
import { StageMedia } from '../server.js'

const env = {
  LIVEKIT_URL: 'ws://127.0.0.1:7880',
  LIVEKIT_API_KEY: 'local-test',
  LIVEKIT_API_SECRET: 'test-secret-used-only-in-the-unit-suite',
}
function make(overrides = {}) {
  const calls = []
  const service = { createRoom: async () => {} }
  for (const name of ['removeParticipant', 'updateParticipant', 'deleteRoom'])
    service[name] = async (...args) => {
      calls.push([name, ...args])
    }
  return { calls, service, media: new StageMedia(env, Object.assign(service, overrides)) }
}
test('no credentials disable media; partial or plaintext external config rejected', async () => {
  const m = new StageMedia({})
  assert.equal(m.enabled, false)
  m.activate('r')
  assert.equal(await m.ticket('r', 'p', () => true), null)
  await m.suspend('r')
  assert.throws(() => new StageMedia({ LIVEKIT_URL: env.LIVEKIT_URL }))
  assert.throws(() => new StageMedia({ ...env, LIVEKIT_URL: 'ws://invalid.example' }))
})
test('room requires active generation and admission, tokens have opaque rooms and no initial A/V or data grants', async () => {
  const { media } = make()
  assert.equal(await media.ticket('r', 'p', () => true), null)
  media.activate('r')
  assert.equal(await media.ticket('r', 'p', () => false), null)
  const a = await media.ticket('r', 'p', () => true)
  const jwt = JSON.parse(Buffer.from(a.token.split('.')[1], 'base64url'))
  assert.equal(jwt.sub, 'p')
  assert.notEqual(jwt.video.room, 'r')
  assert.equal(jwt.video.roomJoin, true)
  for (const key of ['canSubscribe', 'canPublish', 'canPublishData', 'canUpdateOwnMetadata'])
    assert.equal(jwt.video[key], false)
  assert.ok(jwt.exp - (jwt.nbf ?? Math.floor(Date.now() / 1000)) <= 60)
  assert.equal(await media.ticket('r', 'p', () => false), null)
})
test('cannot confirm another generation or a participant lacking admission', async () => {
  const { media, calls } = make()
  media.activate('r')
  const a = await media.ticket('r', 'p', () => true)
  assert.equal(await media.confirm('r', 'p', 'bad', () => true), false)
  assert.equal(await media.confirm('r', 'p', a.generation, () => false), false)
  assert.equal(calls.length, 0)
  assert.equal(await media.confirm('r', 'p', a.generation, () => true), true)
  assert.equal(calls[0][0], 'updateParticipant')
  assert.equal(calls[0][2], 'p')
  assert.equal(calls[0][3].permission.canPublishData, false)
  assert.equal(calls[0][3].permission.canPublish, true)
})
test('suspension blocks tickets before provider responds and resumption rotates room', async () => {
  let release
  const { media } = make({
    deleteRoom: () =>
      new Promise((ok) => {
        release = ok
      }),
  })
  media.activate('r')
  const a = await media.ticket('r', 'p', () => true)
  const closing = media.suspend('r')
  assert.equal(await media.ticket('r', 'p', () => true), null)
  assert.equal(await media.confirm('r', 'p', a.generation, () => true), false)
  release()
  await closing
  media.activate('r')
  const b = await media.ticket('r', 'p', () => true)
  assert.notEqual(a.generation, b.generation)
})
test('admission revoked during permission upgrade removes participant', async () => {
  let authorized = true
  const { media, calls } = make({
    updateParticipant: async () => {
      authorized = false
    },
  })
  media.activate('r')
  const a = await media.ticket('r', 'p', () => true)
  assert.equal(await media.confirm('r', 'p', a.generation, () => authorized), false)
  assert.equal(calls.at(-1)[0], 'removeParticipant')
})
test('failed media shutdown blocks a new generation until cleanup succeeds', async () => {
  let fail = true
  const { media } = make({
    deleteRoom: async () => {
      if (fail) throw Error('offline')
    },
  })
  media.activate('r')
  await assert.rejects(media.suspend('r'))
  assert.throws(() => media.activate('r'))
  fail = false
  await media.suspend('r')
  media.activate('r')
  assert.ok(await media.ticket('r', 'p', () => true))
})
test('presence checks fail closed for stale generation or unreachable SFU', async () => {
  let cb = async () => ({ state: 2, identity: 'host' })
  const { media } = make({ getParticipant: (...args) => cb(...args) })
  media.activate('r')
  assert.equal(await media.present('r', 'host'), true)
  assert.equal(await media.present('r', 'impostor'), false)
  cb = async () => {
    throw Error('offline')
  }
  assert.equal(await media.present('r', 'host'), false)
  cb = async () => {
    await media.suspend('r')
    return { state: 2, identity: 'host' }
  }
  assert.equal(await media.present('r', 'host'), false)
})
test('explicitly creates one SFU room before any token and closes it if supervision is lost during creation', async () => {
  let released
  const made = []
  const { media, calls } = make({
    createRoom: (opts) => {
      made.push(opts)
      return new Promise((done) => {
        released = done
      })
    },
  })
  media.activate('r')
  const one = media.ticket('r', 'p1', () => true)
  const two = media.ticket('r', 'p2', () => true)
  assert.equal(made.length, 1)
  const closing = media.suspend('r')
  assert.equal(calls.length, 0)
  released()
  assert.deepEqual(await Promise.all([one, two]), [null, null])
  await closing
  assert.deepEqual(calls, [['deleteRoom', made[0].name]])
})

test('X-09 restricting speech removes microphone permission but preserves camera', async () => {
  const { TrackSource } = await import('livekit-server-sdk')
  const { media, calls } = make()
  media.activate('room')
  const ticket = await media.ticket('room', 'person', () => true)
  for (const mic of [true, false, true]) {
    assert.ok(await media.confirm('room', 'person', ticket.generation, () => true, mic))
    const { permission } = calls.at(-1)[3]
    assert.deepEqual(permission.canPublishSources, mic
      ? [TrackSource.CAMERA, TrackSource.MICROPHONE] : [TrackSource.CAMERA])
    assert.equal(permission.canPublishData, false)
  }
})
