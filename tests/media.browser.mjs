// Full transport test. No external endpoint, real camera, microphone or patient information.
import { installEncryptedPeer } from './encrypted-peer.mjs'
import { chromium } from 'playwright'
import { readFileSync, existsSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { performance } from 'node:perf_hooks'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { localTrial } from '../scripts/managed-local.mjs'
import { root, local } from '../scripts/local.mjs'

const seconds = Number(process.env.STAGE_SOAK_SECONDS || 1800)
assert.ok(Number.isInteger(seconds) && seconds >= 5 && seconds <= 3600)
const managed = process.argv.includes('--managed')
const apiPort = managed ? 4313 : Number(process.env.STAGE_PORT || 4311)
const rtcPort = managed ? 7890 : Number(process.env.STAGE_TEST_RTC_PORT || 7880)
assert.ok([4311, 4313].includes(apiPort) && [7880, 7890].includes(rtcPort))
const key = managed ? undefined : readFileSync(local + 'staff-key', 'utf8').trim()
const browser = await chromium.launch({
  ...(existsSync('/Applications/Google Chrome.app') ? { channel: 'chrome' } : {}),
  headless: true,
  args: [
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
  ],
})
const log = (...args) => console.log(new Date().toISOString(), ...args)
async function participant() {
  const context = await browser.newContext({ permissions: ['camera', 'microphone'] })
  const page = await context.newPage()
  // Load a real loopback document before starting local WebSockets. Do not
  // launch the React client, which would open an extra room connection.
  await page.goto(managed ? 'http://127.0.0.1:4312/@vite/client' : 'http://127.0.0.1:4311/')
  await page.setContent('<!doctype html><title>Loopback WebRTC check</title><body></body>')
  for (const asset of [
    'socket.io-client/dist/socket.io.min.js',
    'livekit-client/dist/livekit-client.umd.js',
  ])
    await page.addScriptTag({ path: root + 'node_modules/' + asset })
  await installEncryptedPeer(page)
  await page.evaluate(
    ({ apiPort, rtcPort }) => {
      const { Room, RoomEvent } = window.LivekitClient
      const socket = (window.socket = window.io('http://127.0.0.1:' + apiPort, {
        transports: ['websocket'],
        reconnection: false,
      }))
      window.count = 0
      window.fault = ''
      window.published = false
      socket.on('state', (v) => (window.snapshot = v))
      window.command = (c) => socket.timeout(5000).emitWithAck('command', c)
      const encrypted = window.encryptedPeer(socket)
      socket.on('media:ticket', async (ticket) => {
        // Do not voluntarily disconnect when the stage pauses. This tests server enforcement.
        if (!ticket) return
        if (ticket.url !== 'ws://127.0.0.1:' + rtcPort) {
          window.fault = 'not-loopback'
          return
        }
        window.lastTicket = ticket
        try {
          window.count++
          const room = (window.room = await encrypted(ticket, {
            videoCaptureDefaults: { resolution: { width: 320, height: 180, frameRate: 10 } },
            publishDefaults: { simulcast: false },
          }))
          window.published = false
          room.on(RoomEvent.TrackSubscribed, (track) => {
            const el = track.attach()
            document.body.appendChild(el)
            void el.play().catch(() => {})
          })
          room.on(RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((el) => el.remove()))
          room.on(RoomEvent.Disconnected, () => {
            if (window.room === room) window.published = false
          })
          await room.connect(ticket.url, ticket.token)
          const canPublish = () => room.localParticipant.permissions?.canPublish
          if (canPublish()) {
            window.fault = 'pre-grant'
            return
          }
          window.confirmEncrypted(socket, room, ticket)
          for (let i = 0; i < 150 && !canPublish(); i++) await new Promise((ok) => setTimeout(ok, 75))
          if (!canPublish()) {
            window.fault = 'no-publish-permission'
            return
          }
          await room.localParticipant.setCameraEnabled(true)
          await room.localParticipant.setMicrophoneEnabled(true)
          window.published = true
        } catch (e) {
          window.fault = 'connection-' + e.name
        }
      })
      window.sample = async () => {
        const room = window.room,
          result = {
            connected: socket.connected,
            stage: window.snapshot?.status,
            rtc: room?.state,
            published: window.published,
            grants: window.count,
            fault: window.fault,
            streams: [],
          }
        if (room?.state !== 'connected') return result
        for (const remote of room.remoteParticipants.values())
          for (const pub of remote.trackPublications.values()) {
            if (!pub.isEncrypted) throw Error('Unencrypted publication')
            if (!pub.track) continue
            const report = await pub.track.getRTCStatsReport()
            const stats = Array.from(report?.values() ?? []).find(
              (row) => row.type === 'inbound-rtp' && row.kind === pub.kind,
            )
            if (stats)
              result.streams.push({
                id: pub.trackSid,
                kind: pub.kind,
                bytes: stats.bytesReceived,
                frames: stats.framesDecoded ?? 0,
              })
          }
        return result
      }
    },
    { apiPort, rtcPort },
  )
  await page.waitForFunction(() => window.socket.connected, null, { timeout: 10000 })
  return page
}
const cmd = (page, c) => page.evaluate((c) => window.command(c), c)
async function ok(page, c) {
  const result = await cmd(page, c)
  assert.equal(result?.ok, true, c.op + ' failed: ' + (result?.error || 'unknown'))
  return result
}
const sample = (pages) => Promise.all(pages.map((p) => p.evaluate(() => window.sample())))
const compact = (samples) =>
  samples.map(({ stage, rtc, published, grants, fault, streams }) => ({
    stage,
    rtc,
    published,
    grants,
    fault,
    tracks: streams.length,
  }))
function ready(s) {
  return receives(s, 3)
}
function receives(s, expected) {
  return (
    s.connected &&
    s.stage === 'active' &&
    s.rtc === 'connected' &&
    s.published &&
    !s.fault &&
    ['audio', 'video'].every(
      (kind) =>
        s.streams.filter((t) => t.kind === kind && t.bytes > 0 && (kind === 'audio' || t.frames > 0))
          .length === expected,
    )
  )
}
async function until(pages, condition, limit) {
  const start = performance.now()
  while (true) {
    const result = await sample(pages)
    if (result.every(condition)) return result
    if (performance.now() - start > limit || result.some((v) => v.fault))
      throw Error('Media condition failed ' + JSON.stringify(compact(result)))
    await delay(100)
  }
}
function totals(samples) {
  const tracks = samples.flatMap((s) => s.streams)
  const sum = (kind, key) => tracks.filter((t) => t.kind === kind).reduce((n, t) => n + t[key], 0)
  return {
    audioBytes: sum('audio', 'bytes'),
    videoBytes: sum('video', 'bytes'),
    decodedFrames: sum('video', 'frames'),
  }
}
async function plannedRoom(trial, host) {
  const admin = await participant()
  const issue = async (page, link, username, name) => {
    const credential = { username, password: randomBytes(24).toString('hex') }
    await ok(page, {
      op: 'consumeLink',
      purpose: 'activate',
      token: link.split('=').at(-1),
      name,
      address: 'neutral',
      password: credential.password,
    })
    return (await ok(page, { op: 'signIn', credential })).staff
  }
  await issue(admin, trial.activation, 'admin@example.test', 'ניהול')
  const issued = await ok(admin, {
    op: 'ops',
    action: 'create',
    email: 'demo@example.test',
    name: 'צוות',
    full_name: 'צוות לדוגמה',
    address: 'neutral',
  })
  const staff = await issue(host, issued.data.link, 'demo@example.test', 'צוות')
  const starts = new Intl.DateTimeFormat('sv-SE', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Asia/Jerusalem',
  })
    .format(new Date(Date.now() + 600000))
    .replace(' ', 'T')
  await ok(admin, {
    op: 'ops',
    action: 'plan',
    title: 'התנסות',
    starts,
    staff: [staff.id],
    duration: 45,
    capacity: 7,
    mode: 'group',
  })
  const plan = (await ok(host, { op: 'ops', action: 'calendar' })).data.meetings[0]
  const invite = await ok(host, { op: 'ops', action: 'guest', id: plan.id, version: plan.version })
  const session = await ok(host, { op: 'create', plan: plan.id, version: plan.version })
  assert.equal(await admin.evaluate(() => !!window.snapshot || !!window.count), false)
  await admin.close()
  return { ...session, guest: invite.data.link.split('=').at(-1) }
}
async function singleHost(trial) {
  const peers = await Promise.all(Array.from({ length: 4 }, participant))
  const [host, ...guests] = peers
  const session = trial
    ? await plannedRoom(trial, host)
    : await ok(host, { op: 'create', name: 'host-test', credential: key })
  const { roomId } = session
  const joins = await Promise.all(
    guests.map((p, i) => ok(p, { op: 'join', name: 'actor-' + i, roomId: session.guest ?? roomId })),
  )
  const pending = await sample(guests)
  assert.ok(
    pending.every((s) => s.stage === 'waiting' && !s.grants),
    'unexpected pre-approval ticket',
  )
  const started = await host.evaluate(() => window.snapshot?.started)
  if (started === false) await ok(host, { op: 'start' })
  await host.waitForFunction(() => window.published)
  const generation = await host.evaluate(() => window.lastTicket.generation)
  const blockedKey = (peer, id) => peer.evaluate(async generation =>
    (await window.socket.timeout(3000).emitWithAck('media:key', {
      generation, publicKey: new ArrayBuffer(294),
    })) === null, id)
  assert.ok(await blockedKey(guests[0], generation), 'waiting guest received key relay access')
  for (const member of joins) await ok(host, { op: 'approve', id: member.selfId })
  let previous = await until(peers, ready, 30000)
  assert.ok(await blockedKey(guests[0], 'unrelated'), 'key relay crossed a generation boundary')
  assert.ok(await blockedKey(guests[0], generation), 'invalid public key accepted')
  log('PASS waiting guest, unrelated generation and malformed public key refused')
  const start = performance.now(),
    initialTotals = totals(previous)
  log('SOAK START', seconds, compact(previous))
  let n = 0
  do {
    await delay(Math.min(10000, Math.max(1200, start + seconds * 1000 - performance.now())))
    const samples = await sample(peers)
    assert.ok(
      samples.every((s) => ready(s) && s.grants === 1),
      'Unexpected disconnect or missing media ' + JSON.stringify(compact(samples)),
    )
    for (const [i, peer] of samples.entries())
      for (const track of peer.streams) {
        const old = previous[i].streams.find((t) => t.id === track.id)
        assert.ok(
          old && track.bytes > old.bytes && (track.kind === 'audio' || track.frames > old.frames),
          'An inbound media track stalled: ' + track.kind,
        )
      }
    previous = samples
    if (++n % 6 === 0)
      log('Elapsed seconds', Math.floor((performance.now() - start) / 1000), totals(samples))
  } while (performance.now() - start < seconds * 1000)
  const delta = Object.fromEntries(
    Object.entries(totals(previous)).map(([k, v]) => [k, v - initialTotals[k]]),
  )
  log('SOAK COMPLETE', { elapsedMs: Math.round(performance.now() - start), samples: n, ...delta })
  if (process.argv.includes('--speech')) {
    // Guests keep publishing. A client-side mute alone cannot pass this test.
    await ok(host, { op: 'session', action: 'speech', mode: 'staff' })
    await until(
      [host],
      (s) =>
        s.rtc === 'connected' &&
        s.streams.length === 3 &&
        s.streams.every((t) => t.kind === 'video' && t.frames > 0),
      10000,
    )
    await ok(host, { op: 'session', action: 'speech', mode: 'selected', ids: [joins[0].selfId] })
    await guests[0].waitForFunction(() => window.snapshot.tools.canSpeak)
    await guests[0].waitForFunction(
      () => window.room.localParticipant.permissions.canPublishSources.length === 2,
    )
    await guests[0].evaluate(() =>
      window.room.localParticipant.setMicrophoneEnabled(true).then(() => true),
    )
    await until(
      [host],
      (s) =>
        s.streams.length === 4 &&
        s.streams.filter((t) => t.kind === 'audio' && t.bytes > 0).length === 1,
      10000,
    )
    // A pass must move publication rights as well as the visual turn.
    await ok(host, { op: 'director', action: 'warmup', value: 'ball', first: joins[0].selfId })
    await ok(host, { op: 'session', action: 'speech', mode: 'turn' })
    await ok(host, { op: 'director', action: 'turn', id: joins[1].selfId })
    await guests[0].waitForFunction(() => !window.snapshot.tools.canSpeak &&
      window.room.localParticipant.permissions.canPublishSources.length === 1)
    await guests[1].waitForFunction(() => window.snapshot.tools.canSpeak &&
      window.room.localParticipant.permissions.canPublishSources.length === 2)
    await until([host], s => s.streams.length === 3 &&
      s.streams.every(t => t.kind === 'video' && t.frames > 0), 10000)
    await guests[1].evaluate(() =>
      window.room.localParticipant.setMicrophoneEnabled(true).then(() => true),
    )
    await until([host], s => s.streams.length === 4 &&
      s.streams.filter(t => t.kind === 'audio' && t.bytes > 0).length === 1, 10000)
    log('PASS ball pass moves microphone permission without automatic unmute')
    await ok(host, { op: 'session', action: 'speech', mode: 'free' })
    log('PASS selective SFU microphone revocation with cameras preserved')
  }
  const lost = performance.now()
  await host.evaluate(() => window.socket.disconnect())
  await until(guests, (s) => s.stage === 'paused' && s.rtc === 'disconnected' && !s.published, 10000)
  log(
    'ALL THREE REMOTE ROOMS DISCONNECTED after host control socket departure (ms)',
    Math.round(performance.now() - lost),
  )
  await host.evaluate(() => {
    window.socket.connect()
  })
  await host.waitForFunction(() => window.socket.connected)
  await ok(host, { op: 'resume', roomId, token: session.token })
  if (await host.evaluate(() => window.snapshot.status === 'paused')) await ok(host, { op: 'continue' })
  await until(peers, (s) => ready(s) && s.grants === 2, 30000)
  const mediaLost = performance.now()
  // Deliberately skip the browser's media:lost notification. The backend should notice.
  await host.evaluate(() => window.room.disconnect())
  await until(guests, (s) => s.stage === 'paused' && s.rtc === 'disconnected' && !s.published, 12000)
  log(
    'Backend detected loss of supervisor media with control socket still open (ms)',
    Math.round(performance.now() - mediaLost),
  )
  await ok(host, { op: 'continue' })
  await until(peers, (s) => ready(s) && s.grants === 3, 30000)
  const end = performance.now()
  await ok(host, { op: 'end' })
  await until(peers, (s) => s.rtc === 'disconnected' && s.stage === 'ended', 5000)
  const endedMs = Math.round(performance.now() - end)
  assert.ok(endedMs <= 5000)
  assert.equal((await cmd(guests[0], { op: 'resume', roomId, token: joins[0].token })).ok, false)
  assert.equal((await cmd(guests[1], { op: 'join', roomId, name: 'retry' })).ok, false)
  await checkRetired(guests[0])
  log(
    'PASS single-host media, pause, resume, old link and session. End to all disconnected (ms)',
    endedMs,
  )
}
async function checkRetired(page) {
  const probe = await page.evaluate(async () => {
    const { url, token } = window.lastTicket
    const expiry =
      JSON.parse(atob(token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/'))).exp * 1000
    const test = new window.LivekitClient.Room()
    try {
      await test.connect(url, token, { maxRetries: 0 })
      return { rejected: false }
    } catch (error) {
      return {
        rejected: true,
        unexpired: expiry > Date.now(),
        status: error.status,
        name: error.name,
      }
    } finally {
      await test.disconnect()
    }
  })
  assert.ok(
    probe.rejected && probe.unexpired,
    'Pre-close LiveKit grant was reusable or expired before the test',
  )
  assert.equal(probe.status, 404, 'Expected a missing room, not a generic connection failure')
  const health = await fetch('http://127.0.0.1:' + rtcPort + '/')
  assert.ok(health.ok, 'SFU went offline during test')
  log('Unexpired LiveKit ticket rejected on retired room', probe)
}

async function dualHost() {
  const key2 = readFileSync(local + 'staff-key-2', 'utf8').trim()
  assert.ok(key !== key2, 'Independent facilitator keys required')
  const size = process.argv.includes('--ten') ? 10 : process.argv.includes('--large') ? 9 : 4
  const peers = await Promise.all(Array.from({ length: size }, participant))
  const complete = (s) => receives(s, size - 1)
  const stillSupervised = (s) => receives(s, size - 2)
  const [first, second, ...guests] = peers
  const { roomId, selfId } = await ok(first, {
    op: 'create',
    name: 'facilitator-a',
    credential: key,
  })
  const invitation = await first.evaluate(() => window.snapshot.hostInvite)
  assert.ok(invitation, 'Missing private co-host invitation')
  const co = { op: 'joinHost', roomId, invitation, name: 'facilitator-b' }
  assert.equal((await cmd(second, { ...co, credential: key })).ok, false, 'same identity used twice')
  const coSession = await ok(second, { ...co, credential: key2 })
  assert.equal(await first.evaluate(() => Boolean(window.snapshot.hostInvite)), false)
  const joins = await Promise.all(
    guests.map((p, i) => ok(p, { op: 'join', roomId, name: 'actor-' + i })),
  )
  for (const [i, m] of joins.entries()) await ok(peers[i % 2], { op: 'approve', id: m.selfId })
  await ok(second, { op: 'start' })
  const all = await until(peers, complete, 30000)
  for (const guest of guests)
    assert.equal(
      await guest.evaluate(() => window.snapshot.people.filter((p) => p.supervising).length),
      2,
    )
  const sampleStart = performance.now()
  await delay(size >= 9 ? 5000 : 1500)
  const full = await sample(peers)
  assert.ok(full.every(complete))
  for (const [i, peer] of full.entries())
    for (const t of peer.streams) {
      const prev = all[i].streams.find((q) => q.id === t.id)
      assert.ok(
        prev && t.bytes > prev.bytes && (t.kind === 'audio' || t.frames > prev.frames),
        'missing progress while both hosts connected',
      )
    }
  log('Two independently authenticated supervisors and children connected', {
    children: guests.length,
    tracks: size * (size - 1) * 2,
    elapsedMs: Math.round(performance.now() - sampleStart),
    ...Object.fromEntries(Object.entries(totals(full)).map(([k, v]) => [k, v - totals(all)[k]])),
  })

  // Media-only failure without any browser notification must also be detected.
  await first.evaluate(() => window.room.disconnect())
  await second.waitForFunction(
    (id) => window.snapshot.people.some((p) => p.id === id && p.mediaLost && !p.supervising),
    selfId,
    { timeout: 12000 },
  )
  const survivors = [second, ...guests]
  const before = await until(survivors, (s) => stillSupervised(s) && s.grants === 1, 10000)
  await delay(1200)
  const after = await sample(survivors)
  for (const [i, peer] of after.entries()) {
    assert.ok(
      stillSupervised(peer) && peer.grants === 1,
      'a co-host should keep the remaining room alive',
    )
    for (const track of peer.streams) {
      const prev = before[i].streams.find((t) => t.id === track.id)
      assert.ok(
        prev && track.bytes > prev.bytes && (track.kind === 'audio' || track.frames > prev.frames),
      )
    }
  }
  log('First supervisor media lost, continuing A/V to all children with the second supervisor')
  await ok(first, { op: 'recoverMedia' })
  await until(peers, complete, 30000)
  assert.ok(
    (await sample(guests)).every((v) => v.grants === 1),
    'recovery must not rotate still-supervised children',
  )
  // This time use intentional departure while the other supervisor controls the room.
  await ok(first, { op: 'leave' })
  await until(survivors, (s) => stillSupervised(s) && s.grants === 1, 10000)
  await ok(second, { op: 'movement', value: true })
  const lost = performance.now()
  await ok(second, { op: 'leave' })
  await until(guests, (s) => s.stage === 'paused' && s.rtc === 'disconnected' && !s.published, 10000)
  log('Last supervisor left, children disconnected (ms)', Math.round(performance.now() - lost))
  await checkRetired(guests[0])
  await ok(second, { op: 'resume', roomId, token: coSession.token })
  await until(survivors, (s) => stillSupervised(s) && s.grants === 2, 30000)
  await ok(second, { op: 'end' })
  await until(survivors, (s) => s.stage === 'ended' && s.rtc === 'disconnected', 5000)
  await checkRetired(guests[0])
  assert.equal((await cmd(first, { ...co, credential: key })).ok, false)
  assert.equal((await cmd(guests[1], { op: 'join', roomId, name: 'retry' })).ok, false)
  log('PASS dual-host supervision, recovery, retirement and final closure')
}
try {
  if (
    process.argv.includes('--dual') ||
    process.argv.includes('--large') ||
    process.argv.includes('--ten')
  )
    await dualHost()
  else if (managed) {
    process.env.STAGE_TRIAL_PORT = '4312'
    const trial = await localTrial({ media: true })
    try {
      await singleHost(trial)
    } finally {
      trial.close()
    }
  } else await singleHost()
} finally {
  await browser.close()
}
