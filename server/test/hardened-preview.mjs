// Full authentication/authorization path with disposable PostgreSQL and TLS.
// No cloud services, real staff accounts, or patient records are used.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { randomBytes, scryptSync } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import pg from 'pg'
import { io } from 'socket.io-client'
import { totpCode } from '../dist/hardenedStaff.js'

const freePort = () => new Promise((resolve, reject) => {
  const server = createServer().once('error', reject)
  server.listen(0, '127.0.0.1', () => {
    const port = server.address().port
    server.close(() => resolve(port))
  })
})
test('hardened HTTPS: real read-only staff login, replay block, invitation isolation and account revocation', { timeout: 100_000 }, async t => {
  const bin = process.env.STAGE_POSTGRES_BIN
  assert.ok(bin, 'Set STAGE_POSTGRES_BIN to installed PostgreSQL binaries')
  const dir = mkdtempSync(join(tmpdir(), 'stage-hardened-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const key = join(dir, 'test.key'), cert = join(dir, 'test.crt')
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost',
    '-keyout', key, '-out', cert], { stdio: 'ignore' })
  const ca = readFileSync(cert)
  const pgPort = await freePort(), port = await freePort()
  const data = join(dir, 'db'), password = randomBytes(32).toString('hex'), pass = join(dir, 'pwd')
  writeFileSync(pass, password, { mode: 0o600 })
  execFileSync(join(bin, 'initdb'), ['-D', data, '-U', 'fixture', '--auth=scram-sha-256',
    '--pwfile=' + pass, '--encoding=UTF8', '--no-locale'], { stdio: 'ignore' })
  const ctl = (...args) => execFileSync(join(bin, 'pg_ctl'), ['-D', data, ...args], { stdio: 'ignore' })
  ctl('-l', join(dir, 'server.log'), '-o', "-h 127.0.0.1 -k '' -p " + pgPort +
    ' -c ssl=on -c ssl_cert_file=' + cert + ' -c ssl_key_file=' + key, 'start')
  const pool = new pg.Pool({ host: '127.0.0.1', port: pgPort, user: 'fixture', password, database: 'postgres' })
  let app
  const clients = []
  try {
    await pool.query('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role')
    for (const file of ['003_shared_facilitators.sql', 'preview-reader.sql'])
      await pool.query(readFileSync(new URL('../../database/' + file, import.meta.url), 'utf8'))
    const readerPass = randomBytes(32).toString('hex')
    await pool.query("ALTER ROLE stage_preview_reader LOGIN PASSWORD '" + readerPass + "'")
    const username = 'staff@example.test', staffPassword = randomBytes(24).toString('hex')
    const salt = randomBytes(16)
    await pool.query('INSERT INTO public.stage_facilitators (key_hash,username,password_salt,password_hash) VALUES ($1,$2,$3,$4)',
      [randomBytes(32), username, salt, scryptSync(staffPassword, salt, 64)])
    const siteKey = randomBytes(32).toString('base64url')
    const secret = Buffer.from('12345678901234567890')
    const origin = 'https://127.0.0.1:' + port
    app = spawn(process.execPath, [fileURLToPath(new URL('../dist/main.js', import.meta.url))], {
      env: {
        PATH: process.env.PATH, STAGE_PORT: String(port), PUBLIC_ORIGIN: origin,
        STAGE_TLS_CERT: cert, STAGE_TLS_KEY: key, STAGE_SHARED_DB: 'yes', STAGE_HARDENED: 'yes',
        SITE_ACCESS_KEY: siteKey, STAFF_TOTP_SEEDS: JSON.stringify({ [username]: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ' }),
        NODE_EXTRA_CA_CERTS: cert,
        DATABASE_URL: 'postgres://stage_preview_reader:' + readerPass + '@127.0.0.1:' + pgPort + '/postgres?sslmode=verify-full',
        LIVEKIT_URL: 'wss://127.0.0.1:1', LIVEKIT_API_KEY: 'test-only', LIVEKIT_API_SECRET: randomBytes(32).toString('hex'),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    await new Promise((ok, reject) => {
      app.once('exit', code => reject(Error('Hardened test server failed to start: ' + code)))
      app.stdout.on('data', bytes => { if (bytes.toString().includes('Stage server ready')) ok() })
      app.stderr.on('data', () => {}) // no credentials in logs
    })
    async function connect() {
      const socket = io(origin, { extraHeaders: { Origin: origin }, ca, rejectUnauthorized: true,
        transports: ['websocket'], forceNew: true, reconnection: false, autoConnect: false, timeout: 3000 })
      clients.push(socket)
      let state
      socket.on('state', value => { state = value })
      const enabled = new Promise(resolve => socket.once('staff:hardened', resolve))
      await new Promise((ok, reject) => {
        socket.once('connect', ok)
        socket.once('connect_error', reject)
        socket.connect()
      })
      assert.equal(await enabled, true)
      return { socket, state: () => state, command: input => socket.timeout(8000).emitWithAck('command', input) }
    }
    const host = await connect(), guest = await connect(), outsider = await connect()
    assert.equal((await outsider.command({ op: 'create', seed: true, name: 'test' })).ok, false)
    assert.equal((await outsider.command({ op: 'issueGuestInvite' })).ok, false)
    const credential = () => ({ username, password: staffPassword, siteKey, otp: totpCode(secret, Math.floor(Date.now() / 30_000)) })
    assert.equal((await host.command({ op: 'signIn', credential: { ...credential(), siteKey: 'wrong' } })).ok, false)
    // The startup counter cannot be used after a restart. Wait for a fresh code.
    await wait(30_000 - Date.now() % 30_000 + 1200)
    const current = credential()
    assert.equal((await host.command({ op: 'signIn', credential: current })).ok, true)
    assert.equal((await outsider.command({ op: 'signIn', credential: current })).ok, false)
    const room = await host.command({ op: 'create', name: 'מנחה', hosts: 1 })
    assert.equal(room.ok, true)
    assert.equal((await guest.command({ op: 'join', roomId: room.roomId, name: 'משתתף' })).ok, false)
    const canceled = await host.command({ op: 'issueGuestInvite' })
    assert.ok(canceled.ok)
    assert.ok((await host.command({ op: 'revokeGuestInvite', id: canceled.data.id })).ok)
    assert.equal((await guest.command({ op: 'checkInvite', roomId: canceled.data.token })).availability, 'invalid')
    const issued = await host.command({ op: 'issueGuestInvite' })
    assert.ok(issued.ok)
    const joined = await guest.command({ op: 'join', roomId: issued.data.token, name: 'משתתף' })
    assert.ok(joined.ok)
    assert.equal(guest.state().status, 'waiting')
    assert.deepEqual(guest.state().people, [])
    assert.equal(guest.state().personalInvites, undefined)
    assert.equal((await guest.command({ op: 'issueGuestInvite' })).ok, false)
    assert.equal((await outsider.command({ op: 'join', roomId: issued.data.token, name: 'לא מורשה' })).ok, false)
    assert.ok((await host.command({ op: 'approve', id: joined.selfId })).ok)
    assert.ok((await host.command({ op: 'end' })).ok)
    assert.equal((await outsider.command({ op: 'checkInvite', roomId: issued.data.token })).availability, 'invalid')
    await pool.query('UPDATE public.stage_facilitators SET enabled=false WHERE username=$1', [username])
    const revoked = new Promise(resolve => host.socket.once('staff:revoked', resolve))
    void host.command({ op: 'create', name: 'מנחה' }).catch(() => {})
    await Promise.race([revoked, wait(8000).then(() => { throw Error('Staff was not revoked') })])
  } finally {
    for (const socket of clients) socket.disconnect()
    if (app && app.exitCode === null) {
      app.kill('SIGTERM')
      await new Promise(resolve => app.once('exit', resolve))
    }
    await pool.end()
    ctl('-m', 'fast', 'stop')
  }
})
