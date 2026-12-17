// Build both server and web before running. All certificates and credentials are disposable.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request } from 'node:https'
import { createServer } from 'node:net'
import { randomBytes } from 'node:crypto'
import { io } from 'socket.io-client'
import { fileURLToPath } from 'node:url'

test(
  'TLS serves only the client build, checks Host and Origin, authenticates WebSockets and rejects anonymous rehearsal',
  { timeout: 18000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'stage-test-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const key = join(dir, 'key.pem'),
      cert = join(dir, 'cert.pem')
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-subj',
        '/CN=127.0.0.1',
        '-addext',
        'subjectAltName=IP:127.0.0.1,DNS:localhost',
        '-keyout',
        key,
        '-out',
        cert,
      ],
      { stdio: 'ignore' },
    )
    const ca = readFileSync(cert)
    const port = await new Promise((ok, fail) => {
      const server = createServer().once('error', fail)
      server.listen(0, '127.0.0.1', () => {
        const port = server.address().port
        server.close(() => ok(port))
      })
    })
    const origin = 'https://127.0.0.1:' + port
    const app = spawn(process.execPath, [fileURLToPath(new URL('../dist/main.js', import.meta.url))], {
      env: {
        PATH: process.env.PATH,
        STAGE_PORT: String(port),
        PUBLIC_ORIGIN: origin,
        STAGE_TLS_CERT: cert,
        STAGE_TLS_KEY: key,
        LIVEKIT_URL: 'wss://127.0.0.1:1',
        LIVEKIT_API_KEY: 'preview-test',
        LIVEKIT_API_SECRET: randomBytes(30).toString('hex'),
        DATABASE_URL: 'postgres://test:test@127.0.0.1:1/test?sslmode=verify-full',
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    t.after(() => app.kill('SIGTERM'))
    await new Promise((ok, fail) => {
      app.once('exit', () => fail(Error('Unable to start HTTPS server')))
      app.stdout.on('data', (v) => {
        if (v.toString().includes('Stage server ready')) ok()
      })
    })
    const get = (path, headers = {}) =>
      new Promise((ok, fail) => {
        const req = request(
          { hostname: '127.0.0.1', servername: 'localhost', port, path, ca, headers },
          (res) => {
            let text = ''
            res.setEncoding('utf8')
            res.on('data', (v) => {
              if (path === '/' && res.statusCode === 200) text += v
            })
            res.once('end', () =>
              ok({
                status: res.statusCode,
                text,
                headers: res.headers,
                protocol: res.socket?.getProtocol(),
              }),
            )
          },
        )
        req.once('error', fail)
        req.end()
      })
    const index = await get('/')
    assert.equal(index.status, 200)
    assert.equal(index.headers['strict-transport-security'], 'max-age=31536000')
    assert.match(index.headers['content-security-policy'], /worker-src 'self'/)
    const workers = readdirSync(new URL('../../web/dist/assets/', import.meta.url))
      .filter(name => /^cryptor-[a-zA-Z0-9_-]+[.]js$/.test(name))
    assert.equal(workers.length, 1)
    const worker = await get('/assets/' + workers[0])
    assert.equal(worker.status, 200)
    assert.match(worker.headers['content-type'], /javascript/)
    assert.match(index.headers['content-security-policy'], /frame-ancestors 'none'/)
    const script = index.text.match(/src="(\/assets\/[^"]+\.js)"/)?.[1]
    assert.ok(script)
    assert.equal((await get(script)).status, 200)
    assert.equal((await get('/socket.io/socket.io.js')).status, 400) // Engine.IO rejects non-WebSocket requests.
    for (const path of [
      '/.local/probe',
      '/server/src/main.ts',
      '/assets/../index.html',
      '/%2e%2e/fixture',
      '/@fs/test',
      script + '.map',
    ]) {
      assert.equal((await get(path)).status, 404, path)
    }
    assert.equal((await get('/', { host: 'invalid.example' })).status, 403)
    assert.equal((await get('/', { origin: 'https://invalid.example' })).status, 403)
    async function connect(target) {
      const socket = io(origin, {
        extraHeaders: { Origin: target },
        ca,
        rejectUnauthorized: true,
        transports: ['websocket'],
        forceNew: true,
        reconnection: false,
        timeout: 3000,
      })
      t.after(() => socket.disconnect())
      await new Promise((ok, fail) => {
        socket.once('connect', ok)
        socket.once('connect_error', fail)
      })
      return socket
    }
    await assert.rejects(connect('https://invalid.example'))
    const client = await connect(origin)
    for (const op of ['registerStaff', 'resetPassword', 'signIn', 'create', 'joinHost']) {
      const denied = await client.timeout(2000).emitWithAck('command', {
        op, credential: op === 'registerStaff' || op === 'resetPassword' ? {} : 'fixture',
      })
      assert.equal(denied.ok, false)
      assert.match(denied.error, /נדרש חשבון פעיל/)
    }
    const result = await client
      .timeout(2000)
      .emitWithAck('command', { op: 'create', seed: true, name: 'fixture' })
    assert.equal(result.ok, false)
    assert.match(result.error, /להתחבר כמנחה/)
    const video = await client.timeout(2000).emitWithAck('command', {
      op: 'create', seed: true, demoMedia: true, staff: 'fixture', name: 'fixture',
    })
    assert.equal(video.ok, false)
    assert.match(video.error, /להתחבר כמנחה/)
    for (const path of ['/healthz','/readyz']) {
      const probe = await get(path)
      assert.equal(probe.status, 204)
      assert.equal(probe.headers['cache-control'], 'no-store')
      assert.equal((await get(path, {host:'invalid.example'})).status,403)
    }
    if (process.platform !== 'win32') {
      app.kill('SIGUSR2')
      for (let i=0;i<20 && (await get('/readyz')).status === 204;i++)
        await new Promise(resolve=>setTimeout(resolve, 20))
      assert.equal((await get('/readyz')).status,503)
      assert.equal((await get('/healthz')).status,204)
      const reply=await client.timeout(2000).emitWithAck('command',{op:'create'})
      assert.equal(reply.ok,false)
      assert.match(reply.error,/תחזוקה/)
    }
  },
)
