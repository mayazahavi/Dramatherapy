import 'reflect-metadata'
import { Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { Server, type Socket } from 'socket.io'
import { StageMedia } from '@stage/media/server'
import { Rooms } from './rooms.js'
import {
  authenticateFacilitator,
  prepareLocalTestAccount,
  registerFacilitator,
  resetFacilitatorPassword,
} from './facilitator.js'
import { readFileSync } from 'node:fs'
import { allowSocket, previewHandler, previewSettings } from './secure.js'

@Module({})
class StageModule {}
const preview = previewSettings(process.env)
const localTestEmail = preview ? undefined : await prepareLocalTestAccount()
const httpsOptions = preview
  ? {
      key: readFileSync(preview.keyPath),
      cert: readFileSync(preview.certPath),
      minVersion: 'TLSv1.2' as const,
    }
  : undefined
const app = await NestFactory.create(StageModule, { logger: ['warn', 'error'], httpsOptions })
if (preview) app.use(previewHandler(preview))
const port = Number(process.env.STAGE_PORT ?? 4311)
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
const demoMediaAvailable = !preview && media.enabled && Number.isInteger(devWebPort) && devWebPort >= 1024 && devWebPort <= 65534
const rooms = new Rooms(Date.now, media.enabled)
const current = new Map<string, string>()
const activeMedia = new Set<string>()
const checking = new Set<string>()
const tickets = new Map<string, symbol>()
const shutdown = new Map<string, Promise<void>>()
const removing = new Map<string, Promise<void>>()
const online = (id: string) => io.sockets.sockets.get(id)

function dropTicket(s: string) {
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
      online(s)?.emit('media:ticket', value)
      if (rooms.isSupervisor(s)) {
        if (!value) {
          mediaLost(s, id)
          return
        }
        setTimeout(() => {
          if (valid() && !rooms.verifiedMedia(s)) mediaLost(s, id)
        }, 20_000).unref()
      }
    }
  } catch {
    if (valid()) {
      online(s)?.emit('media:ticket', null)
      if (rooms.isSupervisor(s)) mediaLost(s, id)
    }
  }
}
function publish(id: string) {
  const state = rooms.roomStatus(id)
  current.set(id, state)
  if (state !== 'active' && activeMedia.has(id)) stop(id)
  for (const s of rooms.roomSockets(id)) {
    const sock = online(s)
    if (!sock) continue
    sock.emit('state', rooms.view(s))
    if (!media.enabled || !rooms.mediaRoom(s) || !rooms.authorized(s)) {
      if (tickets.has(s) && state === 'active') revoke(id, rooms.identity(s)!)
      dropTicket(s)
    } else if (!tickets.has(s)) void grant(s, id)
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
  const prevPerson = rooms.identity(s)
  if (
    previous &&
    rooms.roomStatus(previous) === 'ended' &&
    ['signIn', 'signOut', 'registerStaff', 'resetPassword'].includes(String(c.op))
  ) {
    rooms.disconnect(s)
  }
  const login = async () => {
    if (c.credential === undefined && typeof socket.data.staff === 'string' && c.op !== 'signIn')
      return socket.data.staff as string
    delete socket.data.staff
    requireBudget(badLogins, 12, 60_000)
    const staff = await authenticateFacilitator(c.credential)
    if (!staff) throw Error('פרטי הכניסה אינם תקינים או שהחשבון אינו פעיל')
    badLogins.pop()
    return staff
  }
  let session
  switch (c.op) {
    case 'getBackdrop':
      return { image: rooms.backdrop(s, c.id) }
    case 'checkInvite':
      return { availability: rooms.checkInvite(c.roomId) }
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
    case 'signIn':
      if (rooms.roomOf(s)) throw Error('חיבור זה כבר נמצא בחדר')
      socket.data.staff = await login()
      return
    case 'signOut':
      if (previous && rooms.roomStatus(previous) !== 'ended')
        throw Error('יש לצאת מהמפגש לפני ההתנתקות')
      delete socket.data.staff
      return
    case 'create': {
      if (preview && c.seed === true) throw Error('חדר הדגמה זמין בפיתוח מקומי בלבד')
      if (c.seed === true && c.demoMedia === true && !demoMediaAvailable)
        throw Error('הדגמה עם שמע ווידאו אינה זמינה בשרת הזה')
      const staff = c.seed === true ? undefined : await login()
      if (!socket.connected) return
      session = rooms.create(s, String(c.name ?? ''), c.seed === true, c.mode, staff, c)
      break
    }
    case 'joinHost': {
      const staff = await login()
      if (!socket.connected) return
      session = rooms.joinHost(s, c.roomId, c.invitation, String(c.name ?? ''), staff)
      break
    }
    case 'join':
      session = rooms.join(s, c.roomId, String(c.name ?? ''))
      delete socket.data.staff
      break
    case 'resume':
      session = rooms.resume(s, c.roomId, c.token)
      if (!rooms.isSupervisor(s)) delete socket.data.staff
      break
    default:
      rooms.act(s, c)
  }
  const id = session?.roomId ?? previous
  if (previous && !rooms.roomOf(s) && prevPerson) {
    dropTicket(s)
    revoke(previous, prevPerson)
  }
  if (id) publish(id)
  return session
}
io.on('connection', (socket) => {
  if (localTestEmail) socket.emit('staff:testEmail', localTestEmail)
  socket.emit(
    'staff:localRecovery',
    !preview &&
      process.env.STAGE_SHARED_DB !== 'yes' &&
      (!process.env.DATABASE_URL || new URL(process.env.DATABASE_URL).hostname === '127.0.0.1'),
  )
  const endpoint = process.env.LIVEKIT_URL
  socket.emit(
    'media:profile',
    !endpoint ? 'off' : new URL(endpoint).hostname.endsWith('.livekit.cloud') ? 'cloud' : 'self-hosted',
    demoMediaAvailable,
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
      cb({ ok: true, ...session })
    } catch (e) {
      cb({
        ok: false,
        error: e instanceof Error && /^[א-ת]/.test(e.message) ? e.message : 'הפעולה לא התבצעה',
      })
    } finally {
      busy = false
    }
  })
  socket.on('media:connected', async (v) => {
    const s = socket.id,
      id = rooms.roomOf(s),
      person = rooms.identity(s),
      nonce = tickets.get(s)
    if (!nonce || !id || !person || typeof v?.generation !== 'string') return
    const valid = () =>
      tickets.get(s) === nonce &&
      rooms.authorized(s) &&
      rooms.identity(s) === person &&
      rooms.roomOf(s) === id
    if (!valid()) return
    if (!media.isCurrent(id, v.generation)) return
    try {
      const confirmed = await media.confirm(id, person, v.generation, valid)
      if (!valid()) return
      if (!confirmed) {
        if (rooms.isSupervisor(s)) mediaLost(s, id)
        else dropTicket(s)
        return
      }
      if (rooms.isSupervisor(s)) {
        rooms.confirmMedia(s)
        publish(id)
      }
    } catch {
      if (valid()) {
        if (rooms.isSupervisor(s)) mediaLost(s, id)
        else {
          dropTicket(s)
          revoke(id, person)
        }
      }
    }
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
    const s = socket.id,
      id = rooms.roomOf(s),
      person = rooms.identity(s)
    const joined = tickets.delete(s)
    rooms.disconnect(s)
    if (!id) return
    publish(id)
    if (joined && person && rooms.roomStatus(id) === 'active') revoke(id, person)
  })
})
setInterval(() => {
  for (const id of activeMedia)
    for (const host of rooms.roomSockets(id))
      if (rooms.isSupervisor(host)) void verifySupervisor(id, host)
}, 3000).unref()
setInterval(() => {
  rooms.sweep()
  for (const [id, last] of current) {
    if (rooms.roomStatus(id) !== last || rooms.expirePrompts(id)) publish(id)
    if (rooms.roomStatus(id) === 'ended' && !rooms.roomSockets(id).length) current.delete(id)
  }
}, 1000).unref()
await app.listen(port, '127.0.0.1')
console.log('Stage server ready on ' + (preview ? 'https' : 'http') + '://127.0.0.1:' + port)
