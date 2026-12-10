import { test } from 'node:test'
import assert from 'node:assert/strict'
import { previewSettings, allowSocket } from '../src/secure.js'

const base = {
  PUBLIC_ORIGIN: 'https://127.0.0.1:4342',
  STAGE_TLS_CERT: '/test/cert.pem',
  STAGE_TLS_KEY: '/test/key.pem',
  LIVEKIT_URL: 'wss://video.example.invalid',
  LIVEKIT_API_KEY: 'test',
  LIVEKIT_API_SECRET: 'test',
  DATABASE_URL: 'postgres://db:testing@postgres.example.invalid/test?sslmode=verify-full',
}
test('no partial TLS, mixed content, fallback staff key, ambiguous URL or database downgrade', () => {
  assert.equal(previewSettings({}), null)
  for (const setting of [
    { PUBLIC_ORIGIN: '' },
    { PUBLIC_ORIGIN: 'http://local' },
    { PUBLIC_ORIGIN: 'https://local/path' },
    { PUBLIC_ORIGIN: 'https://user@local' },
    { STAGE_TLS_KEY: '' },
    { STAGE_TLS_CERT: '' },
    { LIVEKIT_URL: 'ws://127.0.0.1:7880' },
    { LIVEKIT_API_KEY: '' },
    { LIVEKIT_API_SECRET: '' },
    { DATABASE_URL: '' },
    { DATABASE_URL: 'postgres://localhost/unsafe' },
    { DATABASE_URL: base.DATABASE_URL + '&ssl=false' },
    { DATABASE_URL: base.DATABASE_URL + '&sslmode=disable' },
    { NODE_TLS_REJECT_UNAUTHORIZED: '0' },
  ])
    assert.throws(() => previewSettings({ ...base, ...setting }))
})
test('secure sockets require the exact public origin and host', () => {
  const config = previewSettings(base)!
  assert.ok(config)
  assert.equal(allowSocket(config, 4311, '127.0.0.1:4342', base.PUBLIC_ORIGIN), true)
  assert.equal(allowSocket(config, 4311, '127.0.0.1:4342', 'https://127.0.0.1:4343'), false)
  assert.equal(allowSocket(config, 4311, '127.0.0.1:4342', undefined), false)
  assert.equal(allowSocket(config, 4311, 'evil.example.invalid', base.PUBLIC_ORIGIN), false)
  assert.equal(allowSocket(null, 4311, 'localhost:4310', undefined), true)
  assert.equal(allowSocket(null, 4311, 'localhost:4310', 'http://localhost.invalid:4310'), false)
})
