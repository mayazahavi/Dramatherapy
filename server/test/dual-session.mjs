// Self-contained socket-level integration check. Uses throwaway identities and no external services.
import { test } from 'node:test'
import { spawn } from 'node:child_process'
import { randomBytes, createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { io } from 'socket.io-client'

test(
  'distinct staff sign-in, co-host controls, consent data isolation and room lifecycle',
  { timeout: 14000 },
  async (t) => {
    const key = () => randomBytes(32).toString('base64url')
    const keys = [key(), key()]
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
        env: {
          PATH: process.env.PATH,
          STAGE_STAFF_KEY: keys[0],
          STAGE_STAFF_KEY_2: keys[1],
          STAGE_PORT: String(port),
        },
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
      const record = { s, view: undefined, history: [] }
      t.after(() => s.disconnect())
      s.on('state', (v) => {
        record.view = v
        record.history.push(v)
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
      return record
    }
    async function until(fn) {
      for (let i = 0; i < 100; i++) {
        if (fn()) return
        await sleep(15)
      }
      assert.fail('Client state did not update')
    }
    const [first, second, guest, pending, other] = await Promise.all(Array.from({ length: 5 }, client))
    const username = 'מנחה-בדיקה',
      password = key(),
      identity = { username, password }
    await first.cmd('registerStaff', { credential: { ...identity, invitation: keys[0] } })
    await first.cmd('signIn', { credential: identity })
    await first.cmd('signOut')
    await first.cmd('create', { name: 'א' }, false)
    await first.cmd('signIn', { credential: identity })
    const session = await first.cmd('create', { name: 'א' }),
      roomId = session.roomId
    const invite = first.view.hostInvite
    assert.equal(invite.length, 43)
    // In the trial login mode the same account can try independent rooms.
    // It cannot fill both supervisor seats in a single room.
    const parallel = await Promise.all([client(), client()])
    await Promise.all(parallel.map(c => c.cmd('signIn', { credential: identity })))
    await parallel[0].cmd('joinHost', { roomId, invitation: invite, name: 'בדיקה' }, false)
    const separate = await Promise.all(parallel.map((c, i) => c.cmd('create', { name: 'בדיקה' + i })))
    assert.equal(new Set([roomId, ...separate.map(r => r.roomId)]).size, 3)
    await Promise.all(parallel.map(c => c.cmd('start')))
    await parallel[0].cmd('end')
    await parallel[1].cmd('movement', { value: true })
    await parallel[1].cmd('end')
    assert.equal(first.s.connected, true)
    assert.equal(first.view.hostInvite, invite)
    assert.equal(first.view.people.length, 1)
    const actor = await guest.cmd('join', { roomId, name: 'אור' })
    await guest.cmd('signIn', { credential: keys[0] }, false)
    await guest.cmd(
      'joinHost',
      { roomId, invitation: invite, name: 'לא אושר', credential: keys[1] },
      false,
    )
    await pending.cmd('join', { roomId, name: 'ממתין' })
    await second.cmd('joinHost', { roomId, invitation: invite, name: 'ב', credential: keys[0] }, false)
    await second.cmd('signIn', { credential: keys[1] })
    await second.cmd('joinHost', { roomId, invitation: roomId, name: 'ב' }, false)
    const peer = await second.cmd('joinHost', { roomId, invitation: invite, name: 'ב' })
    await other.cmd('joinHost', { roomId, invitation: invite, name: 'ג', credential: keys[0] }, false)
    await second.cmd('approve', { id: actor.selfId })
    await second.cmd('start')
    const others = await Promise.all(Array.from({ length: 6 }, client))
    const members = [first, second, guest, ...others]
    const children = [guest, ...others]
    const othersIds = await Promise.all(
      others.map((c, i) => c.cmd('join', { roomId, name: 'שחקן ' + (i + 2) })),
    )
    for (const [i, id] of othersIds.entries())
      await (i % 2 ? first : second).cmd('approve', { id: id.selfId })
    await until(() => members.every((c) => c.view?.people.length === 9))
    assert.ok(members.every((c) => c.view.people.filter((p) => p.isHost).length === 2))
    assert.ok(children.every((c) => c.view.waiting.length === 0))
    assert.equal(pending.view.people.length, 0)
    await first.cmd('movement', { value: true })
    await second.cmd('director', { action: 'stageOpen', value: true })
    await guest.cmd('stage', { id: actor.selfId })
    await others[5].cmd('stage', { id: othersIds[5].selfId })
    await second.cmd('director', {
      action: 'launch',
      lead: actor.selfId,
      cast: [
        { id: actor.selfId, role: 'תפקיד א' },
        { id: othersIds[5].selfId, role: 'תפקיד ב' },
      ],
    })
    await guest.cmd('director', { action: 'swap', from: actor.selfId, to: othersIds[5].selfId })
    const ref = guest.view.director.swap.ref
    await second.cmd('director', { action: 'approveSwap', ref })
    assert.equal(second.view.director.cast[0].role, 'תפקיד א')
    await others[5].cmd('director', { action: 'acceptSwap', ref })
    await until(() =>
      members.every(
        (c) =>
          c.view.people.find((p) => p.id === actor.selfId)?.role === 'תפקיד ב' &&
          c.view.people.find((p) => p.id === othersIds[5].selfId)?.role === 'תפקיד א',
      ),
    )
    await first.cmd('director', { action: 'endActivity', value: 'stage' })
    await second.cmd('workshop', { action: 'enable', value: true })
    await first.cmd('workshop', { action: 'lead', id: actor.selfId }, false)
    await first.cmd('director', {
      action: 'launch',
      lead: actor.selfId,
      cast: [{ id: actor.selfId, role: 'תפקיד ראשי' }],
    })
    await first.cmd('scene', { value: 'garden' })
    await until(() =>
      members.every(
        (c) =>
          !c.view?.workshop?.enabled &&
          c.view?.director?.lead === actor.selfId &&
          c.view?.scene === 'garden',
      ),
    )
    await pending.cmd('workshop', { action: 'enable', value: true }, false)
    assert.equal(pending.view.workshop, undefined)
    for (const record of [...children, pending]) {
      const data = JSON.stringify(record.history)
      for (const secret of [
        invite,
        session.token,
        peer.token,
        password,
        ...keys,
        ...keys.map((k) => createHash('sha256').update(k).digest('hex')),
      ])
        assert.equal(data.includes(secret), false)
    }
    assert.ok(
      pending.history.every(
        (snapshot) =>
          !snapshot.workshop &&
          !snapshot.exercise &&
          !snapshot.director?.cast?.length &&
          snapshot.people.length === 0 &&
          snapshot.waiting.length === 0,
      ),
    )
    t.diagnostic(
      'Two independent facilitators and seven approved actors agreed on reversal, backdrop and lead actor. A tenth waiting client received none of the room contents.',
    )
    await second.cmd('pause')
    await first.cmd('continue')
    await first.cmd('leave')
    await until(
      () =>
        guest.view.status === 'active' &&
        guest.view.people.filter((p) => p.isHost && p.online).length === 1,
    )
    await second.cmd('movement', { value: true })
    second.s.disconnect()
    await until(() => children.every((c) => c.view.status === 'paused'))
    await guest.cmd('stage', { id: actor.selfId }, false)
    await first.cmd('resume', { roomId, token: session.token })
    await until(() => guest.view.status === 'active')
    await first.cmd('end')
    await until(() => children.every((c) => c.view.status === 'ended'))
    assert.equal(guest.view.workshop, undefined)
    await other.cmd('resume', { roomId, token: peer.token }, false)
    await other.cmd('join', { roomId, name: 'דמות' }, false)
    await first.cmd('signOut')
    await first.cmd('signIn', { credential: identity })
    await first.cmd('signOut')
  },
)
