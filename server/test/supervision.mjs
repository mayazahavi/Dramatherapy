// Run after building the server and starting the loopback LiveKit development stack.
// An isolated backend uses separate, random room IDs. Does not touch any other rooms.
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { installEncryptedPeer } from '../../tests/encrypted-peer.mjs'
import { chromium } from 'playwright'
import { root, local } from '../../scripts/local.mjs'

const get = (k) => readFileSync(local + k, 'utf8').trim()
const key = get('staff-key')
const backend = spawn(process.execPath, [root + 'server/dist/main.js'], {
  env: {
    ...process.env,
    STAGE_PORT: '4337',
    DATABASE_URL: '',
    STAGE_STAFF_KEY: key,
    LIVEKIT_URL: 'ws://127.0.0.1:7880',
    LIVEKIT_API_KEY: get('media-key'),
    LIVEKIT_API_SECRET: get('media-secret'),
  },
  stdio: ['ignore', 'pipe', 'inherit'],
})
let browser
try {
  await Promise.race([
    new Promise((ok, fail) => {
      backend.stdout.on('data', (v) => {
        if (v.toString().includes('Stage server ready')) ok()
      })
      backend.once('exit', () => fail(Error('Test server unavailable')))
    }),
    delay(8000, null, { ref: false }).then(() => {
      throw Error('Backend timed out')
    }),
  ])
  browser = await chromium.launch({
    ...(existsSync('/Applications/Google Chrome.app') ? { channel: 'chrome' } : {}),
    headless: true,
  })
  const make = async () => {
    const page = await browser.newPage()
    await page.goto('http://127.0.0.1:4311/isolated-presence')
    for (const asset of [
      'socket.io-client/dist/socket.io.min.js',
      'livekit-client/dist/livekit-client.umd.js',
    ])
      await page.addScriptTag({ path: root + 'node_modules/' + asset })
    await installEncryptedPeer(page)
    await page.evaluate(() => {
      window.s = io('http://127.0.0.1:4337', { transports: ['websocket'], reconnection: false })
      s.on('state', (v) => (window.state = v))
      const encrypted = window.encryptedPeer(s)
      s.on('media:ticket', async (ticket) => {
        if (!ticket) return
        const rtc = (window.rtc = await encrypted(ticket))
        await rtc.connect(ticket.url, ticket.token)
        window.confirmEncrypted(s, rtc, ticket)
      })
    })
    await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          if (window.s.connected) return resolve()
          window.s.once('connect', () => resolve())
          window.s.once('connect_error', (err) => reject(new Error(err.message)))
          setTimeout(() => reject(Error('local socket timeout ' + window.s.io.readyState)), 5000)
        }),
    )
    return page
  }
  const [h, a, b] = await Promise.all([make(), make(), make()])
  async function send(page, payload) {
    const reply = await page.evaluate((input) => s.timeout(5000).emitWithAck('command', input), payload)
    assert.ok(reply.ok, reply.error)
    return reply
  }
  const { roomId } = await send(h, { op: 'create', name: 'host', credential: key })
  await send(h, { op: 'start' })
  for (const [index, page] of [a, b].entries()) {
    const { selfId } = await send(page, { op: 'join', roomId, name: 'actor' + index })
    await send(h, { op: 'approve', id: selfId })
  }
  for (const page of [h, a, b])
    await page.waitForFunction(
      () => window.rtc?.localParticipant.permissions?.canSubscribe === true,
      undefined,
      { timeout: 10000 },
    )
  // Ensure a healthy room survives a complete poll cycle, then sever only the host's media.
  await delay(3700)
  assert.equal(await a.evaluate(() => window.state.status), 'active')
  const start = performance.now()
  await h.evaluate(() => window.rtc.disconnect())
  for (const page of [a, b])
    await page.waitForFunction(
      () => window.state.status === 'paused' && rtc.state === 'disconnected',
      undefined,
      { timeout: 8500 },
    )
  assert.equal(await h.evaluate(() => window.s.connected), true)
  console.log(
    'Pass: provider-side supervisor absence detected without a client loss report. Both guests disconnected in',
    Math.round(performance.now() - start),
    'ms',
  )
  await send(h, { op: 'end' })
} finally {
  await browser?.close()
  backend.kill('SIGTERM')
}
