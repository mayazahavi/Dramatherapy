// Synthetic participants and disposable identity only. No connection to a registry or to LiveKit.
import { test } from 'node:test'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { io } from 'socket.io-client'

test(
  'independent clients agree on permissions, explicit consents, reconnect, replacement and closure',
  { timeout: 18000 },
  async (t) => {
    const key = () => randomBytes(32).toString('base64url')
    const code = key()
    const port = await new Promise((ok, fail) => {
      const socket = createServer().once('error', fail)
      socket.listen(0, '127.0.0.1', () => {
        const port = socket.address().port
        socket.close(() => ok(port))
      })
    })
    const child = spawn(
      process.execPath,
      [fileURLToPath(new URL('../dist/main.js', import.meta.url))],
      {
        env: { PATH: process.env.PATH, STAGE_STAFF_KEY: code, STAGE_PORT: String(port) },
        stdio: ['ignore', 'pipe', 'inherit'],
      },
    )
    t.after(() => child.kill('SIGTERM'))
    await new Promise((ok, fail) => {
      child.once('exit', () => fail(Error('Test server unavailable')))
      child.stdout.on('data', (v) => {
        if (v.toString().includes('Stage server ready')) ok()
      })
    })
    async function client() {
      const s = io('http://127.0.0.1:' + port, {
        autoConnect: false,
        transports: ['websocket'],
        reconnection: false,
        forceNew: true,
      })
      const record = { s, view: undefined }
      t.after(() => s.disconnect())
      s.on('state', (v) => {
        record.view = v
      })
      await new Promise((ok, fail) => {
        s.once('connect', ok)
        s.once('connect_error', fail)
        s.connect()
      })
      record.cmd = async (op, p = {}, success = true) => {
        const r = await s.timeout(2500).emitWithAck('command', { op, ...p })
        assert.equal(r.ok, success, op + ': ' + (r.error ?? ''))
        return r
      }
      record.direct = (action, p = {}, ok = true) => record.cmd('director', { action, ...p }, ok)
      return record
    }
    async function until(fn) {
      for (let i = 0; i < 120; i++) {
        if (fn()) return
        await sleep(15)
      }
      assert.fail('Client update timed out')
    }
    const [host, a, b, c, w] = await Promise.all(Array.from({ length: 5 }, client))
    const username = 'Facilitator+test@example.invalid',
      password = key()
    await host.cmd('registerStaff', { credential: { username, password, invitation: code } })
    await host.cmd('signIn', { credential: { username: username.toLowerCase(), password } })
    const room = await host.cmd('create', {
      name: 'מנחה',
      capacity: 3,
      title: 'בדיקה',
      permissions: { draw: false },
    })
    const { roomId } = room
    assert.deepEqual(await a.cmd('checkInvite', { roomId: 'invalid' }), {
      ok: true,
      availability: 'invalid',
    })
    assert.deepEqual(await a.cmd('checkInvite', { roomId }), { ok: true, availability: 'ready' })
    assert.equal(a.view, undefined)
    const offline = await client()
    const withdrawn = await offline.cmd('join', { roomId, name: 'offline' })
    offline.s.disconnect()
    const withdrawing = await client()
    await withdrawing.cmd('withdraw', { roomId, token: withdrawn.token })
    await withdrawing.cmd('resume', { roomId, token: withdrawn.token }, false)
    const [A, B, C] = await Promise.all(
      [a, b, c, w].map((client, i) => client.cmd('join', { roomId, name: 'דמות ' + i })),
    )
    for (const id of [A, B, C]) await host.cmd('approve', { id: id.selfId })
    await host.cmd('start')
    await host.direct('phase', { value: 'checkin' })
    await a.direct('hand', { value: true })
    await until(() => host.view.director.hands.includes(A.selfId))
    assert.deepEqual(b.view.director.hands, [])
    await host.direct('turn', { id: A.selfId })
    await a.direct('skip', { value: true })
    await until(() => host.view.director.skipId === A.selfId)
    assert.equal(c.view.director.skipId, '')
    await a.direct('turn', { id: B.selfId }, false)
    await host.direct('question', { value: 'איך הגעתם?' })
    await host.direct('warmup', { value: 'ball' })
    await host.direct('pass', { value: 'free' })
    await host.direct('turn', { id: A.selfId })
    await a.direct('turn', { id: B.selfId })
    await until(() => c.view.director.turn === B.selfId)
    await host.direct('launch', {
      lead: A.selfId,
      cast: [
        { id: A.selfId, role: 'א' },
        { id: B.selfId, role: 'ב' },
      ],
    })
    await a.direct('inviteActor', { id: C.selfId, role: 'ג' }, false)
    await host.direct('leadDirecting', { id: A.selfId, value: true })
    await a.direct('inviteActor', { id: C.selfId, role: 'ג' })
    await until(() => c.view.director.roleInvites.length === 1)
    const ref = c.view.director.roleInvites[0].ref
    assert.deepEqual(b.view.director.roleInvites, [])
    assert.equal(w.view.director, undefined)
    await b.direct('respondRole', { ref, value: true }, false)
    await c.direct('respondRole', { ref, value: true })
    assert.equal(c.view.director.cast.length, 2)
    await host.direct('approveRole', { ref })
    await until(() => host.view.director.cast.length === 3)
    await c.direct('artConsent', { value: true })
    await a.direct('prop', { target: C.selfId, kind: 'hat' })
    await c.direct('artConsent', { value: false })
    await a.direct('prop', { target: C.selfId, kind: 'hat' }, false)
    await c.direct('roleBreak', { value: true })
    await host.direct('pauseActivity', { value: false }, false)
    await c.direct('declineRole')
    await host.direct('pauseActivity', { value: false })
    await until(() => a.view.director.cast.length === 2 && !a.view.director.activityPaused)
    assert.deepEqual(host.view.director.props, [])
    assert.equal(c.view.status, 'active')
    await host.direct('permission', { id: A.selfId, key: 'swap', value: false })
    await a.direct('swap', { from: A.selfId, to: B.selfId }, false)
    await host.direct('restore', { id: A.selfId })
    await a.direct('swap', { from: A.selfId, to: B.selfId })
    const previousSwap = a.view.director.swap.ref
    await a.direct('cancelSwap', { ref: previousSwap })
    await a.direct('swap', { from: A.selfId, to: B.selfId })
    const swap = { ref: a.view.director.swap.ref }
    await host.direct('approveSwap', { ref: previousSwap }, false)
    await host.direct('approveSwap', swap)
    await a.direct('acceptSwap', swap, false)
    await b.direct('acceptSwap', { ref: previousSwap }, false)
    assert.equal(host.view.director.cast[0].role, 'א')
    await b.direct('acceptSwap', swap)
    await until(() => [a, b, c, host].every((client) => client.view.director.cast[0].role === 'ב'))
    await c.direct('double', { id: C.selfId, target: B.selfId, body: true })
    const previousDouble = c.view.director.double.ref
    await c.direct('stopDouble', { ref: previousDouble })
    await c.direct('double', { id: C.selfId, target: B.selfId, body: true })
    const double = { ref: c.view.director.double.ref }
    await host.direct('approveDouble', { ref: previousDouble }, false)
    await host.direct('approveDouble', double)
    await a.direct('acceptDouble', double, false)
    await b.direct('acceptDouble', { ref: previousDouble }, false)
    await b.direct('acceptDouble', double)
    await until(() => host.view.director.double.accepted)
    await host.direct('requestAV', { id: A.selfId, device: 'camera', on: true })
    await until(() => a.view.director.avRequest?.device === 'camera')
    assert.equal(c.view.director.avRequest, null)
    assert.equal(w.view.director, undefined)
    await a.direct('dismissAV')
    const drawing = {
      target: A.selfId,
      strokes: [
        {
          tool: 'line',
          color: '#aaccee',
          points: [
            [0, 0],
            [99, 99],
          ],
          width: 2,
        },
      ],
    }
    await a.direct('drawing', drawing, false)
    await host.direct('permission', { key: 'draw', id: A.selfId, value: true })
    await a.direct('drawing', drawing)
    await until(() => c.view.director.drawings.length === 1)
    b.s.disconnect()
    await until(() => host.view.director.activityPaused)
    await c.direct('editProp', { id: 'unknown', x: 1 }, false)
    const reconnect = await client()
    await reconnect.cmd('resume', { roomId, token: B.token })
    await host.direct('pauseActivity', { value: false })
    assert.equal(host.view.director.double, null)
    await host.direct('stopDouble', double, false)
    await host.direct('remove', { id: B.selfId })
    await until(() => reconnect.view.status === 'removed')
    const retry = await client()
    await retry.cmd('resume', { roomId, token: B.token }, false)
    await host.direct('replaceActor', { id: B.selfId, next: C.selfId })
    await host.direct('pauseActivity', { value: false })
    await until(() => c.view.director.cast[1].id === C.selfId)
    host.s.disconnect()
    await until(() => a.view.status === 'paused')
    const resume = await client()
    await resume.cmd('resume', { roomId, token: room.token })
    await resume.direct('phase', { value: 'sharing' })
    await until(
      () =>
        a.view.status === 'active' &&
        a.view.director.phase === 'sharing' &&
        !a.view.director.drawings.length &&
        !a.view.exercise,
    )
    await resume.cmd('end')
    assert.deepEqual(await withdrawing.cmd('checkInvite', { roomId }), {
      ok: true,
      availability: 'ended',
    })
    await until(() => c.view.status === 'ended')
    assert.equal(w.view.director, undefined)
    const recovery = await client()
    const attempt = (name) =>
      recovery.cmd(
        'resetPassword',
        { credential: { username: name, code: key(), password: key() } },
        false,
      )
    const denied = await attempt(username)
    assert.match(denied.error, /איפוס/)
    assert.deepEqual(await attempt('absent@example.invalid'), denied)
    for (let i = 0; i < 6; i++) assert.deepEqual(await attempt(username), denied)
    assert.match((await attempt(username)).error, /יותר מדי/)
    await recovery.cmd('signIn', { credential: { username, password } })
  },
)
