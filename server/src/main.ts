import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import {
  managed,
  staffAttempt,
  consumeCohost,
  startRegistry,
  checkSession,
  claimMeeting,
  releaseMeeting,
  guestMeeting,
  loginStaff,
  profile,
  operations,
  useLink,
  type Staff,
} from './operations.js'
import { Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { Server, type Socket } from 'socket.io'
import { StageMedia } from '@stage/media/server'
import { Rooms } from './rooms.js'
import {
  authenticateFacilitator,
  db,
  prepareLocalTestAccount,
  registerFacilitator,
  resetFacilitatorPassword,
} from './facilitator.js'
import { readFileSync } from 'node:fs'
import { allowSocket, previewHandler, previewSettings } from './secure.js'
import { hardenedStaff } from './hardenedStaff.js'
import { PgPasskeyStore } from './passkeyStore.js'
import { SecurityAdmin } from './securityAdmin.js'
import { checkPreviewRegistry } from './previewRegistry.js'

@Module({})
class StageModule {}
const preview = previewSettings(process.env)
const passkeyStore = process.env.STAGE_HARDENED === 'yes' && preview ? new PgPasskeyStore(db()) : undefined
const securityAdmin = passkeyStore ? new SecurityAdmin(db()) : undefined
const hardened = hardenedStaff(process.env, preview?.origin, managed, passkeyStore)
if (managed && !process.env.DATABASE_URL) throw Error('Managed access requires PostgreSQL')
if (managed) await startRegistry()
if (preview?.render || hardened) {
  // This deployment accepts only pre-activated test accounts. No migration,
  // sign-up, invitation key or database owner privileges on this path.
  await checkPreviewRegistry(db())
}
if (hardened) await passkeyStore!.check()
const localTestEmail = preview || managed ? undefined : await prepareLocalTestAccount()
const httpsOptions = preview && !preview.render
  ? {
      key: readFileSync(preview.keyPath),
      cert: readFileSync(preview.certPath),
      minVersion: 'TLSv1.2' as const,
    }
  : undefined
const app = await NestFactory.create(StageModule, { logger: ['warn', 'error'], httpsOptions })
let draining = false
if (preview) {
  app.use(previewHandler(preview, () => !draining))
  // Drain the single room owner before maintenance. Existing rooms stay alive.
  process.on('SIGUSR2', () => {
    draining = true
  })
}
const port = preview?.render ? preview.port : Number(process.env.STAGE_PORT ?? 4311)
const bindHost = preview?.render ? '0.0.0.0' : '127.0.0.1'
const devWebPort = Number(process.env.STAGE_DEV_WEB_PORT)
const io = new Server(app.getHttpServer(), {
  serveClient: false,
  ...(preview ? { transports: ['websocket' as const] } : {}),
  maxHttpBufferSize: 362_000,
  pingInterval: 2000,
  pingTimeout: 3000,
  allowRequest(req, done) {
    done(null, allowSocket(preview, port, req.headers.host, req.headers.origin, devWebPort))
  },
})
const media = new StageMedia()
const demoMediaAvailable =
  media.enabled && (!!preview || (Number.isInteger(devWebPort) && devWebPort >= 1024 && devWebPort <= 65534))
const rooms = new Rooms(Date.now, media.enabled, !!hardened)
const current = new Map<string, string>()
const activeMedia = new Set<string>()
const checking = new Set<string>()
const tickets = new Map<string, symbol>()
const shutdown = new Map<string, Promise<void>>()
const removing = new Map<string, Promise<void>>()
const online = (id: string) => io.sockets.sockets.get(id)

// Each ticket starts with no publication rights. Serialize changes so an older
// grant cannot race a newer restriction, including while joining the SFU.
const grants = new Map<string, { nonce: symbol; mic?: boolean; busy: boolean }>()
async function syncGrant(s: string, id: string, person: string, generation: string, nonce: symbol) {
  const valid = () =>
    tickets.get(s) === nonce &&
    rooms.roomOf(s) === id &&
    rooms.identity(s) === person &&
    rooms.authorized(s) &&
    media.isCurrent(id, generation)
  if (!valid()) return
  let grant = grants.get(s)
  if (grant?.nonce !== nonce) {
    grant = { nonce, busy: false }
    grants.set(s, grant)
  }
  if (grant.busy || grant.mic === rooms.canSpeak(s)) return
  grant.busy = true
  try {
    while (valid() && grant.mic !== rooms.canSpeak(s)) {
      const mic = rooms.canSpeak(s)
      const updated = await media.confirm(id, person, generation, valid, mic)
      if (!valid()) return
      if (!updated) throw Error('Media permission change failed')
      grant.mic = mic
    }
    if (!valid()) return
    if (rooms.isSupervisor(s)) rooms.confirmMedia(s)
    publish(id)
  } catch {
    if (valid()) {
      if (rooms.isSupervisor(s)) mediaLost(s, id)
      else pause(id)
    }
  } finally {
    grant.busy = false
  }
}
const generations = new Map<string, string>()
function dropTicket(s: string) {
  grants.delete(s)
  generations.delete(s)
  tickets.delete(s)
  online(s)?.emit('media:ticket', null)
}
function stop(id: string) {
  activeMedia.delete(id)
  const retire = media.suspend(id)
  shutdown.set(id, retire)
  void retire.then(
    () => {
      if (shutdown.get(id) === retire) shutdown.delete(id)
    },
    () => {
      console.warn('Unable to verify media shutdown. New tickets for this room remain blocked.')
    },
  )
}
function rotateMedia(id: string) {
  if (!activeMedia.has(id) || rooms.roomStatus(id) !== 'active') return
  stop(id)
  rooms.resetMediaForRotation(id)
  for (const peer of rooms.roomSockets(id)) dropTicket(peer)
}
function revoke(roomId: string, personId: string) {
  if (!activeMedia.has(roomId)) return
  const action = media.remove(roomId, personId)
  removing.set(personId, action)
  void action.then(
    () => {
      if (removing.get(personId) === action) removing.delete(personId)
    },
    () => {
      // Fall back to closing the entire generation if one member could not be revoked.
      if (activeMedia.has(roomId)) {
        pause(roomId)
      }
    },
  )
}
function pause(id: string) {
  rooms.pauseForSafety(id)
  publish(id)
}
// Independently check the media provider as an otherwise healthy browser socket
// is not evidence that the facilitator is still connected to the media room.
function mediaLost(s: string, id: string) {
  if (!rooms.isSupervisor(s) || rooms.roomOf(s) !== id || !tickets.has(s)) return
  rooms.loseMedia(s)
  publish(id)
}
async function verifySupervisor(id: string, host: string) {
  if (checking.has(host) || !rooms.verifiedMedia(host)) return
  const identity = host && rooms.identity(host)
  const attempt = host && tickets.get(host)
  if (!host || !identity || !attempt) return mediaLost(host, id)
  checking.add(host)
  try {
    const present = await media.present(id, identity).catch(() => false)
    if (!present && tickets.get(host) === attempt) mediaLost(host, id)
  } finally {
    checking.delete(host)
  }
}
async function grant(s: string, id: string) {
  const person = rooms.identity(s)
  if (!person) return
  const attempt = Symbol()
  tickets.set(s, attempt)
  const valid = () =>
    tickets.get(s) === attempt &&
    rooms.roomOf(s) === id &&
    rooms.identity(s) === person &&
    rooms.authorized(s) &&
    !!online(s)
  try {
    await shutdown.get(id)
    await removing.get(person)
    if (!valid()) return
    if (!activeMedia.has(id)) {
      media.activate(id)
      activeMedia.add(id)
    }
    const value = await media.ticket(id, person, valid)
    if (valid()) {
      // One facilitator generates the secret in their browser. Other peers, including
      // a second facilitator, request it through the authenticated relay below.
      const first = value && rooms.isSupervisor(s) &&
        !rooms.roomSockets(id).some(peer => generations.get(peer) === value.generation)
      if (value) generations.set(s, value.generation)
      online(s)?.emit('media:ticket', value && { ...value, first })
      if (rooms.isSupervisor(s)) {
        if (!value) {
          mediaLost(s, id)
          return
        }
        setTimeout(() => {
          if (valid() && !rooms.verifiedMedia(s)) mediaLost(s, id)
        // Concurrent co-hosts may first need to wait for the initial supervisor.
        }, first ? 20_000 : 40_000).unref()
      }
    }
  } catch {
    if (valid()) {
      online(s)?.emit('media:ticket', null)
      if (rooms.isSupervisor(s)) mediaLost(s, id)
    }
  }
}
// These mappings live exactly as long as their room. No room IDs, participants,
// activity or media credentials are persisted in the scheduling database.
const liveLinks = new Map<string, { guest: string; plan?: string; secondary?: string; until: number }>()
function revokeAccount(staff: string) {
  for (const peer of io.sockets.sockets.values()) {
    if (peer.data.account?.id !== staff && peer.data.staff !== staff && rooms.staffOf(peer.id) !== staff) continue
    peer.emit('staff:revoked')
    peer.disconnect(true)
  }
  for (const id of rooms.revokeStaff(staff)) publish(id)
}
async function guestDestination(code: unknown) {
  if (!managed) return code
  for (const [id, link] of liveLinks) if (code === link.guest && link.until > Date.now()) return id
  const plan = await guestMeeting(code)
  if (plan) {
    for (const [id, link] of liveLinks) if (plan === link.plan) return id
    return null
  }
  return undefined
}
function excludeParallel(staff: string) {
  for (const peer of io.sockets.sockets.values()) {
    const room = rooms.roomOf(peer.id)
    if (room && rooms.roomStatus(room) !== 'ended' && rooms.staffOf(peer.id) === staff)
      throw Error('יש לסיים את המפגש הפעיל לפני פתיחת מפגש נוסף')
  }
}
function publish(id: string) {
  const state = rooms.roomStatus(id)
  current.set(id, state)
  if (state === 'ended') {
    const plan = liveLinks.get(id)?.plan
    liveLinks.delete(id)
    if (plan) void releaseMeeting(plan).catch(() => console.warn('Could not update meeting status'))
  }
  if (state !== 'active' && activeMedia.has(id)) stop(id)
  if (hardened && state === 'active' && activeMedia.has(id) &&
      rooms.roomSockets(id).some(peer => tickets.has(peer) && !rooms.authorized(peer))) rotateMedia(id)
  for (const s of rooms.roomSockets(id)) {
    const sock = online(s)
    if (!sock) continue
    const guestInvite = rooms.isSupervisor(s) ? liveLinks.get(id)?.guest : undefined
    sock.emit('state', guestInvite ? { ...rooms.view(s), guestInvite } : rooms.view(s))
    if (!media.enabled || !rooms.mediaRoom(s) || !rooms.authorized(s)) {
      if (tickets.has(s) && state === 'active') revoke(id, rooms.identity(s)!)
      dropTicket(s)
    } else if (!tickets.has(s)) void grant(s, id)
    else if (grants.has(s) && generations.has(s)) {
      void syncGrant(s, id, rooms.identity(s)!, generations.get(s)!, tickets.get(s)!)
    }
  }
}
const badLogins: number[] = []
const resetAttempts: number[] = []
function requireBudget(times: number[], limit: number, windowMs: number) {
  const now = Date.now()
  while (times.length && times[0] < now - windowMs) times.shift()
  if (times.length >= limit) throw Error('יותר מדי ניסיונות. נסו שוב בעוד רגע')
  times.push(now)
}
async function processCommand(socket: Socket, c: Record<string, unknown>) {
  const s = socket.id,
    previous = rooms.roomOf(s)
  if (preview && (c.op === 'registerStaff' || c.op === 'resetPassword' ||
      typeof c.credential === 'string')) throw Error('נדרש חשבון פעיל עם שם משתמש וסיסמה')
  const prevPerson = rooms.identity(s)
  if (
    previous &&
    rooms.roomStatus(previous) === 'ended' &&
    ['signIn', 'signOut', 'registerStaff', 'resetPassword', 'passkeyBegin', 'passkeyFinish'].includes(String(c.op))
  ) {
    rooms.disconnect(s)
  }
  if (socket.data.securityAdminUntil && !['securityAdmin','signOut','passkeyBegin','passkeyFinish','passkeyCancel'].includes(String(c.op)))
    throw Error('חשבון מנהל מיועד לניהול אבטחה בלבד')
  if (c.op === 'securityAdmin') {
    if (!securityAdmin || !hardened || rooms.roomOf(s) || !socket.data.securityAdminUntil ||
        typeof socket.data.staff !== 'string' || !socket.data.passkeyGeneration)
      throw Error('אין הרשאה לניהול חשבונות')
    if (socket.data.securityAdminUntil <= Date.now() ||
        !await hardened.active(socket.data.staff, socket.data.passkeyGeneration)) {
      revokeAccount(socket.data.staff)
      throw Error('פג תוקף הכניסה. יש להתחבר מחדש')
    }
    const attempts = socket.data.securityAdminAttempts ??= []
    requireBudget(attempts, 30, 60_000)
    const result = await securityAdmin.run(socket.data.staff, socket.data.passkeyGeneration, c)
    if ('revokedStaff' in result && result.revokedStaff) revokeAccount(result.revokedStaff)
    return { data: 'accounts' in result ? result : result.data }
  }
  const user = socket.data.account as Staff | undefined
  if (managed) {
    if (
      previous &&
      rooms.roomStatus(previous) !== 'ended' &&
      ['join', 'joinHost', 'create', 'resume'].includes(String(c.op))
    )
      throw Error('חיבור זה כבר נמצא בחדר')
    if (user?.role === 'admin' && !['ops', 'signOut'].includes(String(c.op)))
      throw Error('אין הרשאה לפעולה זו')
    if (
      ['registerStaff', 'resetPassword'].includes(String(c.op)) ||
      (c.op === 'create' && c.seed === true)
    )
      throw Error('הפעולה אינה זמינה כאן')
    if (c.op === 'ops') {
      if (
        !user ||
        c.action === 'open' ||
        (rooms.roomOf(s) && rooms.roomStatus(rooms.roomOf(s)!) !== 'ended')
      )
        throw Error('אין הרשאה לפעולה זו')
      if (['edit', 'password', 'reset', 'renew', 'create'].includes(String(c.action)))
        staffAttempt(
          socket.handshake.address,
          'change',
          c.action === 'password' ? user.id : (c.id ?? user.id),
        )
      const data = await operations(user, c, revokeAccount)
      if (c.action === 'profile' && 'name' in data && 'address' in data) {
        if (typeof data.name === 'string' && typeof data.address === 'string') {
          user.name = data.name
          user.address = data.address
          socket.emit('staff:profile', profile(user))
        }
      }
      return { data }
    }
    if (c.op === 'inspectLink' || c.op === 'consumeLink') {
      if (rooms.roomOf(s) || user) throw Error('יש לצאת מהחשבון לפני המשך הפעולה')
      staffAttempt(socket.handshake.address, 'link', c.token)
      return { data: await useLink(c, revokeAccount) }
    }
  }
  const login = async () => {
    if (managed) {
      let identity = user
      if (c.op === 'signIn' || c.credential !== undefined) {
        delete socket.data.account
        const username = (c.credential as { username?: unknown } | undefined)?.username
        const counted = staffAttempt(socket.handshake.address, 'login', username)
        identity = (await loginStaff(c.credential)) ?? undefined
        if (identity) counted()
      }
      if (!identity || (identity.role !== 'therapist' && c.op !== 'signIn'))
        throw Error('פרטי הכניסה אינם תקינים או שהחשבון אינו פעיל')
      await checkSession(identity)
      socket.data.account = identity
      return identity.id
    }
    if (c.credential === undefined && typeof socket.data.staff === 'string' && c.op !== 'signIn') {
      if (hardened && !(await hardened.active(socket.data.staff, socket.data.passkeyGeneration))) {
        revokeAccount(socket.data.staff)
        throw Error('הגישה לחשבון השתנתה. יש להתחבר מחדש')
      }
      if (securityAdmin && await securityAdmin.isAdmin(socket.data.staff, socket.data.passkeyGeneration))
        throw Error('חשבון מנהל אינו מורשה להנחות מפגש')
      return socket.data.staff as string
    }
    delete socket.data.staff
    delete socket.data.passkeyGeneration
    if (hardened) throw Error('נדרש אימות Passkey לפני הכניסה')
    requireBudget(badLogins, 12, 60_000)
    const staff = await authenticateFacilitator(c.credential)
    if (!staff) throw Error('פרטי הכניסה אינם תקינים או שהחשבון אינו פעיל')
    badLogins.pop()
    return staff
  }
  let session
  switch (c.op) {
    case 'draft':
      // Keep the socket free for stop, consent withdrawal or end while inference runs.
      if (!previous) throw Error('הסיכום אינו זמין')
      void rooms.draft(s, c).then(
        () => {
          if (rooms.roomOf(s) === previous) publish(previous)
        },
        () => socket.emit('draft:error'),
      )
      return
    case 'getBackdrop':
      return { image: rooms.backdrop(s, c.id) }
    case 'checkInvite': {
      if (hardened) return { availability: rooms.checkGuestInvite(c.roomId) }
      const destination = await guestDestination(c.roomId)
      return { availability: destination === null ? 'early' : rooms.checkInvite(destination) }
    }
    case 'issueGuestInvite': {
      const invite = rooms.issueGuestInvite(s)
      if (previous) publish(previous)
      return { data: invite }
    }
    case 'revokeGuestInvite': {
      rooms.revokeGuestInvite(s, c.id)
      if (previous) publish(previous)
      return
    }
    case 'withdraw':
      if (rooms.roomOf(s)) throw Error('חיבור זה כבר נמצא בחדר')
      publish(rooms.withdraw(c.roomId, c.token))
      return
    case 'resetPassword':
      if (rooms.roomOf(s)) throw Error('חיבור זה כבר נמצא בחדר')
      requireBudget(resetAttempts, 8, 60_000)
      if (!(await resetFacilitatorPassword(c.credential)))
        throw Error('האיפוס לא הושלם. יש לבדוק את הפרטים ואת תוקף הקוד')
      delete socket.data.staff
      return
    case 'registerStaff':
      if (rooms.roomOf(s)) throw Error('חיבור זה כבר נמצא בחדר')
      requireBudget(badLogins, 12, 60_000)
      if (!(await registerFacilitator(c.credential)))
        throw Error('לא ניתן להפעיל את החשבון. יש לבדוק את פרטי ההזמנה וההרשמה')
      badLogins.pop()
      return
    case 'passkeyBegin': {
      if (!hardened || rooms.roomOf(s)) throw Error('הפעולה אינה זמינה כאן')
      delete socket.data.staff
      delete socket.data.passkeyGeneration
      delete socket.data.securityAdminUntil
      const data = await hardened.begin(s, c.credential, authenticateFacilitator)
      if (!socket.connected) { hardened.cancel(s); return }
      return { data }
    }
    case 'passkeyCancel':
      hardened?.cancel(s)
      return
    case 'passkeyFinish': {
      if (!hardened || rooms.roomOf(s)) throw Error('הפעולה אינה זמינה כאן')
      const identity = await hardened.finish(s, c.response)
      if (!await hardened.active(identity.staff, identity.generation)) throw Error('החשבון אינו פעיל')
      const admin = await securityAdmin!.isAdmin(identity.staff, identity.generation)
      if (!socket.connected) return
      if (admin && c.joinHost) throw Error('חשבון מנהל אינו מורשה להנחות מפגש')
      socket.data.staff = identity.staff
      socket.data.passkeyGeneration = identity.generation
      if (admin) {
        socket.data.securityAdminUntil = Date.now() + 15 * 60_000
        return { securityAdmin: true }
      }
      // Optional co-facilitator invitation is handled by the existing authorized join path.
      if (c.joinHost && typeof c.joinHost === 'object') {
        const invitation = c.joinHost as Record<string, unknown>
        try {
          return await processCommand(socket, {
            op: 'joinHost', roomId: invitation.roomId, invitation: invitation.invitation, name: invitation.name,
          })
        } catch (error) {
          delete socket.data.staff
          delete socket.data.passkeyGeneration
          throw error
        }
      }
      return
    }
    case 'signIn':
      if (rooms.roomOf(s)) throw Error('חיבור זה כבר נמצא בחדר')
      if (managed) {
        await login()
        return { staff: profile(socket.data.account) }
      }
      socket.data.staff = await login()
      return
    case 'signOut':
      if (previous && rooms.roomStatus(previous) !== 'ended') throw Error('יש לצאת מהמפגש לפני ההתנתקות')
      delete socket.data.staff
      delete socket.data.passkeyGeneration
      delete socket.data.securityAdminUntil
      hardened?.cancel(s)
      delete socket.data.account
      return
    case 'create': {
      if (draining) throw Error('תחזוקה מתוכננת. לא ניתן לפתוח מפגש חדש כעת')
      if (preview && c.seed === true && typeof socket.data.staff !== 'string')
        throw Error('יש להתחבר כמנחה לפני פתיחת הדגמה')
      if (c.seed === true && c.demoMedia === true && !demoMediaAvailable)
        throw Error('הדגמה עם שמע ווידאו אינה זמינה בשרת הזה')
      const staff = c.seed === true && !preview ? undefined : await login()
      if (!socket.connected) return
      if (draining) throw Error('תחזוקה מתוכננת. לא ניתן לפתוח מפגש חדש כעת')
      if (managed && staff) {
        excludeParallel(staff)
        const plan = c.plan
          ? await claimMeeting(socket.data.account, { id: c.plan, version: c.version })
          : undefined
        try {
          if (!socket.connected || draining) throw Error('לא ניתן לפתוח מפגש חדש כעת')
          excludeParallel(staff)
          if (!plan && c.startsAt) throw Error('לתכנון מפגש עתידי יש להשתמש ביומן')
          const settings = plan
            ? {
                title: plan.title,
                capacity: plan.capacity,
                hosts: plan.staff.length,
                duration: plan.duration,
                startsAt: plan.starts.toISOString(),
              }
            : c
          session = rooms.create(
            s,
            socket.data.account.name,
            false,
            plan?.mode ?? c.mode,
            staff,
            settings,
          )
          liveLinks.set(session.roomId, {
            guest: randomUUID(),
            plan: plan?.id,
            secondary: plan?.staff[1],
            until: Date.now() + 24 * 3600000,
          })
        } catch (error) {
          if (plan) await releaseMeeting(plan.id, true)
          throw error
        }
      } else session = rooms.create(s, String(c.name ?? ''), c.seed === true, c.mode, staff, c)
      break
    }
    case 'joinHost': {
      const staff = await login()
      if (!socket.connected) return
      let roomId = c.roomId,
        invite = c.invitation
      if (managed && typeof roomId === 'string' && !liveLinks.has(roomId)) {
        const mapping = [...liveLinks].find(
          ([, link]) => link.plan === roomId && link.secondary === staff,
        )
        if (!mapping) throw Error('המפגש עוד לא נפתח או שהקישור אינו בתוקף')
        const host = rooms.roomSockets(mapping[0]).find((id) => rooms.isSupervisor(id))
        invite = host ? rooms.view(host)?.hostInvite : undefined
        if (!invite) throw Error('לא ניתן להצטרף כרגע להנחיה')
        excludeParallel(staff)
        await consumeCohost(roomId, staff, c.invitation)
        if (!socket.connected) return
        roomId = mapping[0]
      }
      const target = liveLinks.get(String(roomId))
      if (managed) {
        excludeParallel(staff)
        if (!target || target.until <= Date.now() || (target.plan && target.secondary !== staff))
          throw Error('אין הרשאה להצטרף למפגש')
      }
      session = rooms.joinHost(
        s,
        roomId,
        invite,
        managed ? socket.data.account.name : String(c.name ?? ''),
        staff,
      )
      break
    }
    case 'join': {
      const destination = await guestDestination(c.roomId)
      if (!socket.connected) return
      session = hardened ? rooms.joinGuest(s, c.roomId, String(c.name ?? ''))
        : rooms.join(s, destination, String(c.name ?? ''))
      delete socket.data.staff
      delete socket.data.passkeyGeneration
      hardened?.cancel(s)
      delete socket.data.account
      break
    }
    case 'resume': {
      if (hardened) {
        const staff = rooms.staffForResume(c.roomId, c.token)
        if (staff && (!(await hardened.active(staff.id, staff.generation)) ||
            await securityAdmin!.isAdmin(staff.id, staff.generation!))) {
          revokeAccount(staff.id)
          throw Error('הגישה לחשבון השתנתה. יש להתחבר מחדש')
        }
        if (!socket.connected) return
      }
      session = rooms.resume(s, c.roomId, c.token, managed ? excludeParallel : undefined)
      if (!rooms.isSupervisor(s)) {
        delete socket.data.staff
        delete socket.data.passkeyGeneration
      }
      break
    }
    default:
      rooms.act(s, c)
  }
  if (hardened && session && (c.op === 'create' || c.op === 'joinHost'))
    rooms.setPasskeyGeneration(s, socket.data.passkeyGeneration)
  const id = session?.roomId ?? previous
  if (previous && !rooms.roomOf(s) && prevPerson) {
    const joined = tickets.has(s)
    dropTicket(s)
    if (hardened && joined) rotateMedia(previous)
    else revoke(previous, prevPerson)
  }
  if (id) publish(id)
  return session
}
io.on('connection', (socket) => {
  if (managed) socket.emit('staff:managed', true)
  socket.emit('staff:hardened', !!hardened)
  if (localTestEmail) socket.emit('staff:testEmail', localTestEmail)
  socket.emit(
    'staff:localRecovery',
    !managed &&
      !preview &&
      process.env.STAGE_SHARED_DB !== 'yes' &&
      (!process.env.DATABASE_URL || new URL(process.env.DATABASE_URL).hostname === '127.0.0.1'),
  )
  const endpoint = process.env.LIVEKIT_URL
  socket.emit(
    'media:profile',
    !endpoint ? 'off' : new URL(endpoint).hostname.endsWith('.livekit.cloud') ? 'cloud' : 'self-hosted',
    demoMediaAvailable,
    4, // Browser-to-browser media encryption is required before granting publication.
  )
  const times: number[] = []
  let busy = false
  socket.on('command', async (input, cb) => {
    if (typeof cb !== 'function') return
    if (busy) return cb({ ok: false, error: 'פעולה קודמת עדיין מתבצעת' })
    busy = true
    try {
      requireBudget(times, 60, 5000)
      if (!input || typeof input !== 'object' || typeof input.op !== 'string')
        throw Error('הפעולה לא תקינה')
      if (input.op !== 'uploadBackdrop' && Buffer.byteLength(JSON.stringify(input)) > 48_000)
        throw Error('הפעולה גדולה מדי')
      const session = await processCommand(socket, input)
      cb({
        ok: true,
        ...session,
        ...(typeof input.actionId === 'string' && input.actionId.length <= 80
          ? { actionId: input.actionId, revision: rooms.view(socket.id)?.tools?.revision }
          : {}),
      })
    } catch (e) {
      cb({
        ok: false,
        error: e instanceof Error && /^[א-ת]/.test(e.message) ? e.message : 'הפעולה לא התבצעה',
      })
    } finally {
      busy = false
    }
  })
  const keyRequests: number[] = []
  let wrapping = false
  let lastHost: string | undefined
  socket.on('media:key', async (request, reply) => {
    if (typeof reply !== 'function') return
    const s = socket.id, id = rooms.roomOf(s), generation = generations.get(s)
    if (wrapping || !id || !generation || request?.generation !== generation ||
        !Buffer.isBuffer(request.publicKey) || request.publicKey.length !== 294) return reply(null)
    const valid = (peer: string) => rooms.roomOf(peer) === id && rooms.authorized(peer) &&
      generations.get(peer) === generation && media.isCurrent(id, generation)
    if (!valid(s)) return reply(null)
    const candidates = rooms.roomSockets(id).filter(peer =>
      peer !== s && rooms.isSupervisor(peer) && rooms.verifiedMedia(peer) && valid(peer))
    const host = candidates.find(peer => peer !== lastHost) ?? candidates[0]
    if (!host) return reply('pending')
    try {
      requireBudget(keyRequests, 5, 5000)
    } catch {
      return reply(null)
    }
    lastHost = host
    wrapping = true
    try {
      const result = await online(host)?.timeout(2400).emitWithAck('media:wrap', {
        generation, publicKey: request.publicKey,
      })
      // Membership and supervision can change while the other browser is working.
      if (!valid(s)) return reply(null)
      if (!valid(host) || !rooms.verifiedMedia(host)) return reply('pending')
      reply(Buffer.isBuffer(result) && result.length === 256 ? result : null)
    } catch {
      reply(valid(s) ? 'pending' : null)
    } finally {
      wrapping = false
    }
  })
  socket.on('media:connected', async (v) => {
    if (v?.protection !== 'e2ee-v1') return
    const s = socket.id,
      id = rooms.roomOf(s),
      person = rooms.identity(s),
      nonce = tickets.get(s)
    if (!nonce || !id || !person || typeof v?.generation !== 'string') return
    if (generations.get(s) === v.generation) await syncGrant(s, id, person, v.generation, nonce)
  })
  socket.on('media:lost', (v) => {
    const s = socket.id,
      id = rooms.roomOf(s)
    if (
      id &&
      rooms.isSupervisor(s) &&
      typeof v?.generation === 'string' &&
      media.isCurrent(id, v.generation)
    )
      mediaLost(s, id)
  })
  socket.on('disconnect', () => {
    hardened?.cancel(socket.id)
    const s = socket.id,
      id = rooms.roomOf(s),
      person = rooms.identity(s)
    grants.delete(s)
    generations.delete(s)
    const joined = tickets.delete(s)
    rooms.disconnect(s)
    if (!id) return
    if (hardened && joined) rotateMedia(id)
    publish(id)
    if (!hardened && joined && person && rooms.roomStatus(id) === 'active') revoke(id, person)
  })
})
setInterval(() => {
  for (const id of activeMedia)
    for (const host of rooms.roomSockets(id))
      if (rooms.isSupervisor(host)) void verifySupervisor(id, host)
}, 3000).unref()
if (hardened) {
  let checkingStaff = false
  setInterval(async () => {
    if (checkingStaff) return
    checkingStaff = true
    try {
      const accounts = new Map(rooms.staffPasskeys().map(entry => [entry.id + ':' + entry.generation, entry]))
      for (const socket of io.sockets.sockets.values())
        if (typeof socket.data.staff === 'string') {
          if (socket.data.securityAdminUntil && (socket.data.securityAdminUntil <= Date.now() ||
              !await securityAdmin!.isAdmin(socket.data.staff, socket.data.passkeyGeneration).catch(() => false))) {
            revokeAccount(socket.data.staff)
            continue
          }
          const entry = { id: socket.data.staff as string, generation: socket.data.passkeyGeneration as string | undefined }
          accounts.set(entry.id + ':' + entry.generation, entry)
        }
      // Batch up to 3 checks, matching the pool size. No identifier logs.
      const ids = [...accounts.values()]
      for (let i = 0; i < ids.length; i += 3) await Promise.all(ids.slice(i, i + 3).map(async entry => {
        if (!(await hardened.active(entry.id, entry.generation))) revokeAccount(entry.id)
      }))
    } finally {
      checkingStaff = false
    }
  }, 30_000).unref()
}
if (managed)
  setInterval(() => {
    for (const socket of io.sockets.sockets.values()) {
      const account = socket.data.account as Staff | undefined
      if (account && account.expires <= Date.now()) revokeAccount(account.id)
    }
  }, 10000).unref()
setInterval(() => {
  rooms.sweep()
  for (const [id, last] of current) {
    const expiredReconnects = rooms.expireGuestReconnects(id)
    if (rooms.roomStatus(id) !== last || rooms.expirePrompts(id) || expiredReconnects) publish(id)
    rooms.refreshLiveSummary(id)?.then((updated) => {
      if (updated) publish(id)
    })
    if (rooms.roomStatus(id) === 'ended' && !rooms.roomSockets(id).length) current.delete(id)
  }
}, 1000).unref()
await app.listen(port, bindHost)
console.log('Stage server ready on ' + (preview?.origin ?? 'http://' + bindHost + ':' + port))
