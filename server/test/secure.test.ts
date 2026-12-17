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
test('Render requires an explicit trusted origin, isolated registry mode and platform port', () => {
  const env = {
    ...base, STAGE_TLS_CERT: undefined, STAGE_TLS_KEY: undefined,
    RENDER: 'true', STAGE_RENDER: 'yes', STAGE_SHARED_DB: 'yes', PORT: '10000',
    RENDER_EXTERNAL_HOSTNAME: 'stage-test.onrender.com', PUBLIC_ORIGIN: 'https://stage-test.onrender.com',
  }
  const cfg = previewSettings(env)
  assert.ok(cfg?.render)
  const runtime = {
    ...env, STAGE_MANAGED_STAFF: 'yes', STAGE_ADMIN_SCHEDULING: 'yes',
    DATABASE_URL: 'postgres://stage_runtime.project:test@db.invalid:5432/test?sslmode=verify-full',
  }
  assert.deepEqual(previewSettings(runtime), cfg)
  assert.deepEqual(previewSettings({
    ...runtime, DATABASE_URL: runtime.DATABASE_URL.replace('.project:', ':'),
  }), cfg)
  for (const invalid of [
    { STAGE_MANAGED_STAFF: undefined }, { STAGE_MANAGED_STAFF: 'true' },
    { STAGE_ADMIN_SCHEDULING: undefined }, { STAGE_ADMIN_SCHEDULING: 'no' },
    { STAGE_MANAGED_STAFF: 'no', STAGE_ADMIN_SCHEDULING: 'no' },
    { DATABASE_URL: runtime.DATABASE_URL.replace(':5432', ':6543') },
    { DATABASE_URL: runtime.DATABASE_URL.replace(':5432', '') },
    { DATABASE_URL: runtime.DATABASE_URL.replace('stage_runtime', 'stage_preview_reader') },
    { DATABASE_URL: runtime.DATABASE_URL.replace('stage_runtime', 'postgres') },
    { DATABASE_URL: runtime.DATABASE_URL.replace('verify-full', 'require') },
    { STAGE_STAFF_KEY: 'fixture' },
  ]) assert.throws(() => previewSettings({ ...runtime, ...invalid }))
  const platform = { ...env, PUBLIC_ORIGIN: undefined, RENDER_EXTERNAL_URL: env.PUBLIC_ORIGIN }
  assert.deepEqual(previewSettings(platform), cfg)
  assert.throws(() => previewSettings({ ...platform, RENDER_EXTERNAL_URL: undefined }))
  assert.throws(() => previewSettings({ ...platform, RENDER_EXTERNAL_URL: 'https://other.onrender.com' }))
  assert.equal(cfg.port, 10000)
  assert.ok(allowSocket(cfg, cfg.port, cfg.host, cfg.origin))
  assert.equal(allowSocket(cfg, cfg.port, cfg.host, 'http://' + cfg.host), false)
  for (const invalid of [
    { RENDER_EXTERNAL_URL: 'https://other.onrender.com' },
    { DATABASE_URL: 'postgres://postgres.project:test@db.invalid/test?sslmode=verify-full' },
    { DATABASE_URL: 'postgres://%70ostgres:test@db.invalid/test?sslmode=verify-full' },
    { RENDER: undefined }, { STAGE_RENDER: undefined }, { STAGE_SHARED_DB: undefined },
    { PORT: '0' }, { PORT: '' }, { PORT: '65536' }, { STAGE_TLS_KEY: '/tmp/key' },
    { RENDER_EXTERNAL_HOSTNAME: 'other.onrender.com' }, { PUBLIC_ORIGIN: 'https://other.onrender.com' },
    { PUBLIC_ORIGIN: 'https://example.com', RENDER_EXTERNAL_HOSTNAME: 'example.com' },
    { LIVEKIT_URL: 'ws://localhost' }, { DATABASE_URL: '' }, { STAGE_LOOPBACK_MEDIA: 'yes' },
    { STAGE_MANAGED_STAFF: 'yes' }, { STAGE_STAFF_KEY: 'fixture' }, { NODE_TLS_REJECT_UNAUTHORIZED: '0' },
  ]) assert.throws(() => previewSettings({ ...env, ...invalid }))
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
