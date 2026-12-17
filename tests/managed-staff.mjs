import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'
import { io } from 'socket.io-client'
import { setTimeout as delay } from 'node:timers/promises'
import pg from 'pg'
import { joinChild } from './join-child.mjs'
import { localTrial } from '../scripts/managed-local.mjs'
import { checkManagedRegistry, checkPreviewRegistry } from '../server/dist/previewRegistry.js'

const test = await localTrial()
const db = new pg.Client({ connectionString: test.dbUrl })
const sockets = []
const password = () => randomBytes(24).toString('base64url')
const adminPassword = password(),
  therapistPassword = password()
const therapistEmail = 'therapist@example.test'
const admin = { username: 'admin@example.test', password: adminPassword }
const person = { username: therapistEmail, password: therapistPassword }
let browser
async function client() {
  const s = io(test.api, { autoConnect: false, reconnection: false, transports: ['websocket'] })
  sockets.push(s)
  const result = { s, state: null, ticket: null }
  s.on('state', (v) => (result.state = v))
  s.on('media:ticket', (v) => (result.ticket = v))
  await new Promise((res, rej) => {
    s.once('connect', res)
    s.once('connect_error', rej)
    s.connect()
  })
  result.cmd = (op, data = {}) => s.timeout(8000).emitWithAck('command', { op, ...data })
  result.ok = async (op, data) => {
    const r = await result.cmd(op, data)
    assert.equal(r.ok, true, op + ' ' + (r.error || ''))
    return r
  }
  result.no = async (op, data) =>
    assert.equal((await result.cmd(op, data)).ok, false, op + ' should be refused')
  result.ops = async (action, data = {}) => (await result.ok('ops', { action, ...data })).data
  return result
}
const btn = (p, name) => p.getByRole('button', { name, exact: true })
async function click(p, name) {
  await btn(p, name).click()
}
async function screenshot(p, label) {
  await p.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations === 1)
        .map((a) => a.finished.catch(() => {})),
    )
  })
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false)
  await p.screenshot({
    path: 'test-results/managed-' + label + '.png',
    fullPage: true,
    animations: 'disabled',
  })
  if (process.env.STAGE_UPDATE_GALLERY === 'yes')
    await p.screenshot({
      path: 'docs/preview/review/admin-' + label + '.jpg',
      fullPage: true,
      animations: 'disabled',
      quality: 85,
    })
}
async function activate(p, link, name, pwd) {
  await p.goto(link)
  await p.getByLabel('שם תצוגה').fill(name)
  assert.equal(new URL(p.url()).hash, '')
  await p.getByLabel('סיסמה חדשה', { exact: true }).fill(pwd)
  await p.getByLabel('אימות הסיסמה').fill(pwd)
  await click(p, 'הפעלת החשבון')
  await p.getByText(/החשבון הופעל/).waitFor()
  await p.evaluate(() => {
    window.loginHashEvents = 0
    window.addEventListener('hashchange', () => window.loginHashEvents++)
  })
  await click(p, 'חזרה לכניסת צוות')
  await p.getByLabel('כתובת דוא״ל').waitFor()
  assert.equal(new URL(p.url()).hash, '#login')
  assert.equal(await p.evaluate(() => window.loginHashEvents), 0)
}
async function login(p, account) {
  await p.getByLabel('כתובת דוא״ל').fill(account.username)
  await p.getByLabel('סיסמה', { exact: true }).fill(account.password)
  await click(p, 'התחברות')
}
const errors = []
try {
  await db.connect()
  await checkManagedRegistry(db)
  await assert.rejects(checkPreviewRegistry(db), /read-only staff/)
  console.log('PASS managed registry accepts a dedicated runtime and refuses legacy login mode')
  browser = await chromium.launch({
    executablePath:
      process.env.STAGE_BROWSER_BIN ||
      (existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
        ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
        : undefined),
  })
  const page = async () => {
    const p = await browser.newPage({ viewport: { width: 1366, height: 768 } })
    p.setDefaultTimeout(15000)
    p.on('pageerror', (err) => errors.push(err.message))
    return p
  }
  const a = await page(),
    h = await page()
  await activate(a, test.activation, 'ניהול הדגמה', adminPassword)
  await login(a, admin)
  await click(a, 'ניהול הצוות')
  await click(a, 'חשבון חדש')
  await a.getByLabel('שם מלא').fill('דנה לדוגמה')
  await a.getByLabel('שם תצוגה').fill('דנה')
  await a.getByLabel('דוא״ל', { exact: true }).fill(therapistEmail)
  await click(a, 'יצירת חשבון והפקת קישור')
  const url = await a.getByLabel('קישור חדש').inputValue()
  await click(a, 'סגירה')
  await activate(h, url, 'דנה', therapistPassword)
  await login(h, person)
  await h.getByText('שלום, דנה').waitFor()
  await click(a, 'רענון')
  await btn(a, 'איפוס סיסמה').waitFor()
  await screenshot(a, 'team')
  await click(a, 'ניהול המערכת')
  await btn(a, 'ניהול הצוות').waitFor()
  await screenshot(a, 'home')
  console.log('PASS browser: administrator bootstrap, therapist issue/activate, two account dashboards')
  const [root, host, guest, other] = await Promise.all([client(), client(), client(), client()])
  assert.equal((await root.ok('signIn', { credential: admin })).staff.role, 'admin')
  const identity = (await host.ok('signIn', { credential: person })).staff
  assert.equal(identity.role, 'therapist')
  await other.no('consumeLink', {
    purpose: 'activate',
    token: new URL(url).hash.split('=')[1],
    password: password(),
    name: 'מנחה',
    address: 'neutral',
  })
  await host.no('ops', { action: 'team' })
  await host.no('ops', { action: 'create', role: 'admin' })
  await other.no('ops', { action: 'home' })
  await root.no('create', { seed: true })
  await other.no('create', { seed: true, credential: person })
  await host.no('create', { seed: true, plan: 'invalid' })
  const rehearsal = await client()
  await rehearsal.ok('signIn', { credential: person })
  await rehearsal.ok('create', { seed: true })
  assert.ok(rehearsal.state.seeded)
  assert.equal(rehearsal.state.people.filter(p => p.simulated).length, 3)
  await host.no('create', { seed: true })
  await rehearsal.ok('end')
  rehearsal.s.disconnect()
  console.log('PASS managed rehearsal restricted to a signed-in therapist and isolated from plans')
  await root.no('create', { name: 'מנחה', credential: person })
  await root.no('join', { roomId: identity.id, name: 'א' })
  await root.no('ops', { action: 'create', role: 'admin' })
  await root.no('ops', {
    action: 'create',
    email: therapistEmail.toUpperCase(),
    name: 'א',
    full_name: 'א',
    address: 'neutral',
  })
  const list = async () => (await root.ops('team', { role: 'therapist' })).team[0]
  const row = await list()
  assert.equal(row.id, identity.id)
  assert.equal(row.verifier, undefined)
  assert.equal(row.salt, undefined)
  await root.no('ops', {
    action: 'edit',
    id: row.id,
    version: row.version,
    email: 'new@example.test',
    name: 'א',
    full_name: 'א',
    address: 'neutral',
  })
  console.log('PASS role isolation, token replay, normalized email uniqueness, reauthentication')
  const date = new Intl.DateTimeFormat('sv-SE', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Asia/Jerusalem',
  })
    .format(new Date(Date.now() + 10 * 60000))
    .replace(' ', 'T')
  const partner = { username: 'partner@example.test', password: password() }
  const issued = await root.ops('create', {
    email: partner.username,
    name: 'יובל',
    full_name: 'יובל לדוגמה',
    address: 'neutral',
  })
  const unverified = issued.link.split('=')[1]
  await other.no('consumeLink', {
    purpose: 'activate',
    token: unverified,
    password: partner.password,
    name: 'יובל',
    role: 'admin',
    address: 'neutral',
  })
  await other.ok('consumeLink', {
    purpose: 'activate',
    token: unverified,
    password: partner.password,
    name: 'יובל',
    address: 'neutral',
  })
  const partnerId = (await root.ops('team', { query: partner.username })).team[0].id
  const booking = {
    title: 'קבוצת התנסות',
    mode: 'group',
    duration: 45,
    capacity: 7,
    starts: date,
    staff: [row.id, partnerId],
  }
  const pair = await Promise.all([root, host].map((x) => x.cmd('ops', { action: 'plan', ...booking })))
  assert.equal(pair.filter((r) => r.ok).length, 1)
  const p = (await host.ops('calendar')).meetings[0]
  const plan = { id: p.id, version: p.version }
  const secondary = await client()
  await secondary.ok('signIn', { credential: partner })
  for (const action of ['cohost', 'revokeCohost', 'open', 'cancel'])
    await secondary.no('ops', { action, ...plan })
  const invite = new URLSearchParams((await root.ops('cohost', plan)).link)
  const inviteArgs = { roomId: invite.get('joinHost'), invitation: invite.get('invitation') }
  const first = (await root.ops('guest', plan)).link.split('=')[1]
  const current = (await host.ops('guest', plan)).link.split('=')[1]
  assert.equal((await guest.ok('checkInvite', { roomId: first })).availability, 'invalid')
  assert.equal((await guest.ok('checkInvite', { roomId: current })).availability, 'early')
  await guest.no('join', { roomId: current, name: 'א' })
  await click(a, 'יומן')
  await a.getByText(booking.title).waitFor()
  await screenshot(a, 'calendar')
  await click(h, 'רענון')
  await h.getByText(booking.title).waitFor()
  await screenshot(h, 'my-meetings')
  console.log(
    'PASS concurrent overlapping booking, admin/therapist calendar sync, invitation replacement, early entry denied',
  )
  const room = await host.ok('create', { plan: p.id, version: p.version, name: 'spoof' })
  assert.equal(host.state.people[0].name, 'דנה')
  await root.no('ops', { action: 'cancel', ...plan })
  await other.no('joinHost', { ...inviteArgs, credential: admin })
  await other.no('joinHost', { ...inviteArgs, credential: person })
  const partnerSocket = await client()
  const seat = await partnerSocket.ok('joinHost', { ...inviteArgs, credential: partner })
  assert.equal(seat.roomId, room.roomId)
  assert.equal(host.state.people.length, 2)
  await other.no('joinHost', { ...inviteArgs, credential: partner })
  partnerSocket.s.disconnect()
  await delay(100)
  await other.no('joinHost', { ...inviteArgs, credential: partner })
  console.log('PASS prebooked cohost binding, concurrent admission guard and consumed invitation denied')
  // The same account cannot simultaneously supervise a new room and resume another one.
  await secondary.ok('create', { mode: 'group', title: 'בדיקת גישה' })
  const returning = await client()
  await returning.no('resume', { roomId: seat.roomId, token: seat.token })
  await secondary.ok('end')
  await returning.ok('resume', { roomId: seat.roomId, token: seat.token })
  returning.s.disconnect()
  await delay(150)
  console.log('PASS account cannot resume while supervising another room, resume available after end')
  const browserGuest = await page()
  await browserGuest.goto(test.url + '/#join=' + current)
  await joinChild(browserGuest, 'בדיקת אורח')
  const waiting = browserGuest.getByText('ממתינים לאישור', { exact: true })
  await waiting.waitFor()
  assert.equal(new URL(browserGuest.url()).hash, '')
  await browserGuest.reload()
  await waiting.waitFor()
  await click(browserGuest, 'ביטול בקשת הכניסה')
  await browserGuest.getByLabel('איך קוראים לך?', { exact: true }).waitFor()
  assert.equal(new URL(browserGuest.url()).hash, '#join=' + current)
  await browserGuest.close()
  console.log('PASS guest browser invitation removed from URL and waiting session restored after reload')
  await guest.no('join', { roomId: room.roomId, name: 'א' })
  await guest.ok('join', { roomId: current, name: 'א' })
  assert.equal(guest.state.status, 'waiting')
  assert.equal(guest.state.people.length, 0)
  assert.equal(guest.ticket, null)
  await host.ok('approve', { id: guest.state.selfId })
  await host.ok('start')
  await root.ops('suspend', { id: row.id, version: row.version })
  await delay(250)
  assert.equal(guest.state.status, 'paused')
  assert.equal(host.s.connected, false)
  await other.no('resume', { roomId: room.roomId, token: room.token })
  await other.no('signIn', { credential: person })
  assert.equal(root.state, null)
  console.log(
    'PASS managed room, waiting approval, suspension forces pause and blocks login/resume, admin receives no state',
  )
  const frozen = await list()
  await root.ops('enable', { id: row.id, version: frozen.version })
  await root.no('ops', { action: 'reset', id: row.id, version: row.version, verified: true })
  const fresh = await list()
  const reset = (
    await root.ops('reset', { id: row.id, version: fresh.version, verified: true })
  ).link.split('=')[1]
  const password2 = password()
  const value = { token: reset, password: password2, purpose: 'reset' }
  await other.no('inspectLink', { token: reset, purpose: 'activate' })
  const parallel = await Promise.all([other, await client()].map((s) => s.cmd('consumeLink', value)))
  assert.equal(parallel.filter((x) => x.ok).length, 1)
  await other.no('signIn', { credential: person })
  await other.ok('signIn', { credential: { username: person.username, password: password2 } })
  const audit = (await root.ops('audit')).audit
  assert(audit.length >= 9)
  assert(!JSON.stringify(audit).includes(reset))
  assert(!JSON.stringify((await db.query('SELECT * FROM stage_ops.links')).rows).includes(current))
  await click(a, 'ביקורת')
  await a
    .getByText(/שינוי סיסמה ·/)
    .first()
    .waitFor()
  await screenshot(a, 'audit')
  assert.deepEqual(errors, [])
  // Exercise the default-off administrative calendar with a second isolated module
  // instance against this temporary database, without starting a second room service.
  process.env.DATABASE_URL = test.dbUrl
  delete process.env.STAGE_ADMIN_SCHEDULING
  const { operations, loginStaff, localInstant, profile, staffAttempt } =
    await import('../server/dist/operations.js')
  const { db: opsDB } = await import('../server/dist/facilitator.js')
  try {
    const limited = await loginStaff(admin)
    assert.equal(profile(limited).scheduling, false)
    for (const action of ['calendar', 'plan', 'guest', 'open'])
      await assert.rejects(
        operations(limited, { action, ...plan }, () => {}),
        /אין הרשאה/,
      )
    assert.throws(() => localInstant('2026-03-27T02:30'))
    assert.throws(() => localInstant('2026-10-25T01:30'))
    assert.equal(localInstant('2026-12-14T10:30').toISOString(), '2026-12-14T08:30:00.000Z')
    assert.equal(
      (
        await db.query(
          `SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='stage_ops' AND rowsecurity`,
        )
      ).rows[0].n,
      5,
    )
    assert.equal((await db.query('SELECT current_user')).rows[0].current_user, 'stage_runtime')
    assert.equal(
      (await db.query("SELECT has_table_privilege('stage_ops.audit','DELETE') AS allowed")).rows[0]
        .allowed,
      false,
    )
    assert.equal(
      (await db.query("SELECT has_table_privilege('stage_ops.audit','UPDATE') AS allowed")).rows[0]
        .allowed,
      false,
    )
    for (let i = 0; i < 10; i++) staffAttempt('synthetic-' + i, 'login', 'test@example.test')
    assert.throws(() => staffAttempt('another', 'login', ' TEST@EXAMPLE.TEST '), /יותר מדי/)
    for (let i = 0; i < 30; i++) staffAttempt('local', 'link', 'sample-' + i)
    assert.throws(() => staffAttempt('local', 'link', 'sample-next'), /יותר מדי/)
    console.log('PASS admin scheduling disabled by default, Jerusalem DST, five restricted tables')
    console.log('PASS non-owner runtime, append-only audit and account/source request limits')
  } finally {
    await opsDB().end()
  }
  console.log(
    'PASS stale version guard, one-use concurrent reset, prior password denied, minimal audit and hashed invitations',
  )
} finally {
  sockets.forEach((x) => x.disconnect())
  if (browser) await browser.close()
  await db.end()
  test.close()
}
