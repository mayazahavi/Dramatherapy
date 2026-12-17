import { randomBytes, randomUUID } from 'node:crypto'
import { GuestInvites } from './guestInvites.js'
import { SessionTools } from './sessionTools.js'
import { Workshops } from './workshop.js'
import { validBackdrop } from './backdrop.js'
import { Direction, clearActivity, permitted, transferRoleState } from './director.js'

type Op = Record<string, unknown>
type Membership = 'waiting' | 'admitted' | 'removed'
type Status = 'active' | 'paused' | 'ended' | 'waiting' | 'removed'
export type Persona = {
  id: string
  name: string
  isHost: boolean
  staff?: string
  passkeyGeneration?: string
  media: 'pending' | 'ready' | 'lost'
  online: boolean
  stage: boolean
  size: number
  role: string
  simulated: boolean
  membership: Membership
  token: string
  socket?: string
  disconnectedAt?: number
}
export type Room = {
  tools: SessionTools
  direction: Direction
  id: string
  host: string
  hostInvite?: string
  recovering: boolean
  seeded: boolean
  demoMedia: boolean
  mode: 'group' | 'individual'
  started: boolean
  exercise: boolean
  members: Map<string, Persona>
  movement: boolean
  scene: 'studio' | 'classroom' | 'garden' | 'home'
  backdrop?: { id: string; image: string }
  swap: string | null
  manualPause: boolean
  lostAt: number | null
  endedAt: number | null
}
type Ref = { room: Room; person: Persona }
const fail = (s: string): never => {
  throw new Error(s)
}
const clean = (v: unknown, max: number) =>
  typeof v === 'string'
    ? v
        .trim()
        .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '')
        .slice(0, max)
    : ''
const token = () => randomBytes(32).toString('base64url')
const GRACE = 5 * 60 * 1000
export class Rooms {
  private readonly workshops = new Workshops()
  private readonly rooms = new Map<string, Room>()
  private readonly sockets = new Map<string, Ref>()
  private readonly now: () => number
  private readonly invites: GuestInvites
  constructor(
    now: () => number = Date.now,
    private readonly useMedia = false,
    private readonly hardened = false,
  ) {
    this.now = now
    this.invites = new GuestInvites(now)
  }
  private status(r: Room): Status {
    if (r.endedAt === null && r.lostAt !== null && this.now() - r.lostAt >= GRACE) this.finish(r)
    return r.endedAt !== null
      ? 'ended'
      : r.manualPause || (r.lostAt !== null && !r.recovering)
        ? 'paused'
        : 'active'
  }
  private needsMedia(r: Room) {
    return this.useMedia && (!r.seeded || r.demoMedia) && r.started
  }
  private supervising(r: Room, p: Persona) {
    return p.isHost && p.online && (!this.needsMedia(r) || p.media === 'ready')
  }
  private hasSupervisor(r: Room) {
    return [...r.members.values()].some((p) => this.supervising(r, p))
  }
  private checkDeparture(r: Room) {
    if (r.endedAt !== null || this.hasSupervisor(r)) return
    r.lostAt ??= this.now()
    r.recovering = false
  }
  private returning(r: Room, p: Persona) {
    p.media = 'pending'
    if (r.lostAt === null) return
    if (this.needsMedia(r) && !r.manualPause) r.recovering = true
    else r.lostAt = null
  }
  confirmMedia(s: string) {
    const ref = this.sockets.get(s)
    if (!ref?.person.isHost || !this.authorized(s)) return
    ref.person.media = 'ready'
    ref.room.lostAt = null
    ref.room.recovering = false
  }
  loseMedia(s: string) {
    const ref = this.sockets.get(s)
    if (!ref?.person.isHost || ref.room.endedAt !== null) return
    ref.person.media = 'lost'
    this.checkDeparture(ref.room)
  }
  verifiedMedia(s: string) {
    return this.sockets.get(s)?.person.media === 'ready'
  }
  private resetCast(r: Room) {
    clearActivity(r)
  }
  private finish(r: Room) {
    this.workshops.close(r.id)
    this.invites.end(r.id)
    r.tools.clear()
    r.tools = new SessionTools()
    r.direction = new Direction(r.host)
    delete r.hostInvite
    delete r.backdrop
    r.endedAt = this.now()
    r.swap = null
    for (const p of r.members.values()) {
      p.token = ''
      p.name = ''
      delete p.staff
      delete p.passkeyGeneration
      p.stage = false
      p.role = ''
      p.size = 1
    }
  }
  private make(name: string, isHost = false, simulated = false): Persona {
    const n = clean(name, 32)
    if (!n) fail('יש להזין כינוי לחדר')
    return {
      id: randomUUID(),
      name: n,
      isHost,
      media: 'pending',
      simulated,
      online: true,
      stage: false,
      size: 1,
      role: '',
      token: simulated ? '' : token(),
      membership: isHost || simulated ? 'admitted' : 'waiting',
    }
  }
  private bind(s: string, r: Room, p: Persona) {
    p.socket = s
    delete p.disconnectedAt
    p.online = true
    this.sockets.set(s, { room: r, person: p })
    return { roomId: r.id, selfId: p.id, token: p.token }
  }
  private free(s: string) {
    const ref = this.sockets.get(s)
    if (!ref) return
    if (this.status(ref.room) === 'ended' || ref.person.membership === 'removed') {
      this.disconnect(s)
      return
    }
    fail('חיבור זה כבר נמצא בחדר')
  }
  private live(id: unknown): Room {
    const r = typeof id === 'string' ? this.rooms.get(id) : undefined
    if (!r || this.status(r) === 'ended') return fail('החדר סגור או שהקישור אינו תקף')
    return r
  }
  create(
    s: string,
    name: string,
    seeded: boolean,
    mode: unknown = 'group',
    staff?: string,
    config: Op = {},
  ) {
    this.free(s)
    this.sweep()
    if (this.rooms.size >= 128) fail('הגעתם למגבלת חדרי ההדגמה')
    const h = this.make(name, true)
    h.staff = staff
    const r: Room = {
      tools: new SessionTools(),
      direction: new Direction(h.id),
      id: randomUUID(),
      host: h.id,
      recovering: false,
      seeded,
      demoMedia: seeded && this.useMedia && config.demoMedia === true,
      started: seeded,
      exercise: false,
      mode: !seeded && mode === 'individual' ? 'individual' : 'group',
      members: new Map([[h.id, h]]),
      movement: false,
      scene: 'studio',
      swap: null,
      manualPause: false,
      lostAt: null,
      endedAt: null,
    }
    if (seeded) {
      // Standalone demo participants can move themselves. Explicit permissions still win.
      r.direction.data.movement = 'free'
      r.direction.data.permissions.move = true
    }
    if (seeded)
      for (const n of ['אור', 'גל', 'טל']) {
        const p = this.make(n, false, true)
        r.members.set(p.id, p)
      }
    r.direction.configure(r, { hosts: !seeded && staff ? 2 : 1, ...config })
    if (seeded) {
      r.direction.data.startedAt = this.now()
      // This hook runs only on creation. A real admission clears the demo
      // summary, and neither reconnecting nor viewing a room can restart it.
      r.tools.startDemo(r, r.direction.data.startedAt)
    }
    this.rooms.set(r.id, r)
    return this.bind(s, r, h)
  }
  joinHost(s: string, roomId: unknown, invitation: unknown, name: string, staff: string) {
    this.free(s)
    const r = this.live(roomId)
    const hosts = [...r.members.values()].filter((p) => p.isHost)
    if (
      !staff ||
      r.direction.data.hosts !== 2 ||
      !r.hostInvite ||
      invitation !== r.hostInvite ||
      r.seeded ||
      hosts.length !== 1 ||
      hosts[0].staff === staff
    )
      fail('נדרשים קישור מנחה תקף ומפתח של מנחה אחר')
    const host = this.make(name, true)
    host.staff = staff
    delete r.hostInvite
    r.direction.data.hosts = 2
    r.members.set(host.id, host)
    this.returning(r, host)
    return this.bind(s, r, host)
  }
  checkInvite(roomId: unknown): 'ready' | 'early' | 'ended' | 'invalid' {
    const r = typeof roomId === 'string' && roomId.length === 36 ? this.rooms.get(roomId) : undefined
    if (!r) return 'invalid'
    const status = this.status(r)
    if (status === 'ended') return 'ended'
    return status === 'active' && !r.recovering ? 'ready' : 'early'
  }
  join(s: string, roomId: unknown, name: string) {
    this.free(s)
    if (this.checkInvite(roomId) !== 'ready') fail('המפגש אינו זמין להצטרפות כרגע')
    const r = this.live(roomId)
    for (const [id, p] of r.members) if (p.membership === 'removed' && !p.socket) r.members.delete(id)
    if (r.members.size >= 32) fail('החדר מלא')
    const p = this.make(name)
    r.members.set(p.id, p)
    return this.bind(s, r, p)
  }
  private inviteOwner(s: string) {
    const ref = this.sockets.get(s)
    if (!this.hardened || !ref?.person.isHost || !ref.person.online ||
        ref.person.membership !== 'admitted' || this.status(ref.room) !== 'active')
      return fail('רק מטפלת בחדר פעיל יכולה לנהל הזמנות')
    return ref.room.id
  }
  issueGuestInvite(s: string) {
    return this.invites.issue(this.inviteOwner(s))
  }
  revokeGuestInvite(s: string, id: unknown) {
    if (!this.invites.revoke(this.inviteOwner(s), id)) fail('ההזמנה אינה בתוקף')
  }
  checkGuestInvite(token: unknown) {
    return this.checkInvite(this.invites.resolve(token))
  }
  joinGuest(s: string, token: unknown, name: string) {
    const id = this.invites.resolve(token)
    // join and consume are synchronous, so competing sockets cannot use one link.
    if (!id) return fail('קישור ההזמנה אינו בתוקף')
    const result = this.join(s, id, name)
    this.invites.consume(token)
    return result
  }
  resetMediaForRotation(id: string) {
    const room = this.rooms.get(id)
    if (!room || this.status(room) !== 'active') return
    // The next generation must again establish a verified supervisor before
    // guests can obtain media tickets.
    for (const person of room.members.values()) if (person.isHost) person.media = 'pending'
  }
  withdraw(roomId: unknown, credential: unknown) {
    const r = this.live(roomId)
    if (typeof credential !== 'string' || credential.length !== 43) return fail('הבקשה אינה בתוקף')
    const p = [...r.members.values()].find(
      (q) =>
        !q.isHost &&
        !q.simulated &&
        !q.online &&
        !q.socket &&
        q.membership !== 'removed' &&
        q.token === credential,
    )
    if (!p) return fail('הבקשה אינה בתוקף')
    this.removeParticipant(r, p)
    return r.id
  }
  private removeParticipant(r: Room, p: Persona) {
    r.direction.lost(p)
    if (p.stage && !r.direction.data.cast.length) this.resetCast(r)
    r.tools.remove(p)
    p.membership = 'removed'
    p.online = false
    p.token = ''
    p.stage = false
    this.reconcileWorkshop(r)
  }
  resume(s: string, roomId: unknown, credential: unknown, checkStaff?: (staff: string) => void) {
    this.free(s)
    const r = this.live(roomId)
    if (typeof credential !== 'string' || credential.length < 32) fail('לא ניתן לחדש את החיבור')
    const p = [...r.members.values()].find(
      (p) => !p.simulated && p.membership !== 'removed' && p.token === credential,
    )
    if (!p || p.online || (this.hardened && (p.disconnectedAt === undefined || this.now() - p.disconnectedAt >= GRACE))) return fail('לא ניתן לחדש את החיבור')
    if (p.staff) checkStaff?.(p.staff)
    if (p.isHost) this.returning(r, p)
    p.token = token()
    return this.bind(s, r, p)
  }
  disconnect(s: string) {
    const ref = this.sockets.get(s)
    if (!ref) return
    const { room: r, person: p } = ref
    p.online = false
    p.disconnectedAt = this.now()
    this.reconcileWorkshop(r)
    if (p.stage) r.swap = null
    r.direction.lost(p)
    delete p.socket
    this.sockets.delete(s)
    if (p.isHost) this.checkDeparture(r)
    r.tools.departure(p, r, this.now())
  }
  private reconcileWorkshop(r: Room) {
    this.workshops.reconcile(r.id, (id, key) => {
      const q = r.members.get(id)
      return q?.membership === 'admitted' && q.online && permitted(r.direction.data, id, key)
    })
  }
  staffOf(s: string) {
    return this.sockets.get(s)?.person.staff
  }
  setPasskeyGeneration(s: string, generation: unknown) {
    const person = this.sockets.get(s)?.person
    if (!person?.isHost || typeof generation !== 'string') return fail('נדרש אימות Passkey')
    person.passkeyGeneration = generation
  }
  staffPasskeys() {
    const accounts: { id: string; generation?: string }[] = []
    for (const r of this.rooms.values()) {
      if (this.status(r) === 'ended') continue
      for (const p of r.members.values()) if (p.isHost && p.staff && p.token)
        accounts.push({ id: p.staff, generation: p.passkeyGeneration })
    }
    return accounts
  }
  staffForResume(roomId: unknown, credential: unknown) {
    if (typeof roomId !== 'string' || typeof credential !== 'string' || credential.length !== 43) return
    const room = this.rooms.get(roomId)
    if (!room || this.status(room) === 'ended') return
    const person = [...room.members.values()].find(p => p.isHost && !p.online && p.token === credential)
    return person?.staff ? { id: person.staff, generation: person.passkeyGeneration } : undefined
  }
  revokeStaff(staff: string) {
    const changed = new Set<string>()
    if (!staff) return []
    for (const r of this.rooms.values()) {
      for (const p of r.members.values()) {
        if (!p.isHost || p.staff !== staff) continue
        p.token = ''
        if (p.socket) this.disconnect(p.socket)
        delete r.hostInvite
        changed.add(r.id)
      }
    }
    return [...changed]
  }
  roomOf(s: string) {
    return this.sockets.get(s)?.room.id
  }
  refreshLiveSummary(id: string) {
    const room = this.rooms.get(id)
    if (!room || this.status(room) !== 'active' || room.recovering) return
    return room.tools.refreshLive(this.now())
  }
  expireGuestReconnects(id: string) {
    const room = this.rooms.get(id)
    if (!this.hardened || !room || this.status(room) === 'ended') return false
    let removed = false
    for (const person of room.members.values()) {
      if (person.isHost || person.simulated || person.online || person.membership === 'removed' ||
          person.disconnectedAt === undefined || this.now() - person.disconnectedAt < GRACE) continue
      this.removeParticipant(room, person)
      removed = true
    }
    return removed
  }
  expirePrompts(id: string) {
    return this.rooms.get(id)?.direction.expire(this.now()) ?? false
  }
  isSupervisor(s: string) {
    return this.sockets.get(s)?.person.isHost === true
  }
  pauseForSafety(id: string) {
    const r = this.rooms.get(id)
    if (r && this.status(r) === 'active') {
      r.manualPause = true
      for (const host of r.members.values()) if (host.isHost) host.media = 'pending'
    }
  }
  identity(s: string) {
    return this.sockets.get(s)?.person.id
  }
  mediaRoom(s: string) {
    const r = this.sockets.get(s)?.room
    return !!r && (!r.seeded || r.demoMedia)
  }
  canSpeak(s: string) {
    const ref = this.sockets.get(s)
    return !!ref && ref.room.tools.speak(ref.room, ref.person)
  }
  authorized(s: string) {
    const ref = this.sockets.get(s)
    return (
      !!ref &&
      ref.room.started &&
      ref.person.membership === 'admitted' &&
      ref.person.online &&
      (!this.needsMedia(ref.room) ||
        (ref.person.isHost ? ref.person.media !== 'lost' : this.hasSupervisor(ref.room))) &&
      this.status(ref.room) === 'active'
    )
  }
  roomStatus(id: string) {
    const r = this.rooms.get(id)
    return r ? this.status(r) : 'ended'
  }
  backdrop(s: string, id: unknown) {
    const ref = this.sockets.get(s)
    if (!ref || !this.authorized(s) || !ref.room.direction.data.stageOpen) return
    const backdrop = ref.room.backdrop
    return backdrop?.id === id ? backdrop?.image : undefined
  }
  roomSockets(id: string) {
    return [...this.sockets].filter(([, v]) => v.room.id === id).map(([s]) => s)
  }
  ids() {
    return [...this.rooms.keys()]
  }
  sweep() {
    this.invites.sweep()
    for (const [id, r] of this.rooms) {
      this.status(r)
      if (r.endedAt !== null && this.now() - r.endedAt > 60_000) {
        for (const p of r.members.values()) if (p.socket) this.sockets.delete(p.socket)
        this.rooms.delete(id)
      }
    }
  }
  view(s: string) {
    const ref = this.sockets.get(s)
    if (!ref) return
    const { room: r, person: p } = ref
    const lifecycle = this.status(r)
    const status: Status =
      lifecycle === 'ended'
        ? 'ended'
        : p.membership === 'removed'
          ? 'removed'
          : p.membership === 'waiting'
            ? 'waiting'
            : lifecycle === 'active' && r.recovering && !p.isHost
              ? 'paused'
              : lifecycle
    const visible = status === 'active' || status === 'paused'
    return {
      roomId: r.id,
      seeded: visible && r.seeded,
      demoMedia: visible && r.demoMedia,
      tools: visible && (r.started || p.isHost) ? r.tools.view(r, p, this.now()) : undefined,
      director: visible ? r.direction.view(r, p, this.now()) : undefined,
      hostInvite: visible && p.isHost ? r.hostInvite : undefined,
      personalInvites: this.hardened && visible && p.isHost ? this.invites.list(r.id) : undefined,
      mode: visible ? r.mode : 'group',
      started: visible && r.started,
      exercise: visible && r.exercise,
      workshop: visible && r.started ? this.workshops.view(r.id, p) : undefined,
      selfId: p.id,
      isHost: p.isHost,
      status,
      people: !visible
        ? []
        : [...r.members.values()]
            .filter((v) => v.membership === 'admitted')
            .map(({ id, isHost, online, stage, size, role, simulated, media }) => ({
              id,
              name: r.tools.displayName(r, p, r.members.get(id)!),
              summaryAlias: r.tools.summaryAlias(p, r.members.get(id)!),
              isHost,
              isCoHost: isHost && id !== r.host,
              supervising: isHost && online && (!this.needsMedia(r) || media === 'ready'),
              mediaLost: isHost && media === 'lost',
              online,
              stage,
              size,
              role,
              simulated,
            })),
      waiting:
        visible && p.isHost
          ? [...r.members.values()]
              .filter((v) => v.membership === 'waiting')
              .map(({ id, name }) => ({ id, name }))
          : [],
      movement: visible && r.movement,
      scene: visible ? r.scene : 'studio',
      backdropId: visible && lifecycle === 'active' ? r.backdrop?.id : undefined,
      swap: visible ? r.swap : null,
    }
  }
  draft(s: string, c: Op) {
    const ref = this.sockets.get(s)
    if (!ref?.person.isHost || !this.authorized(s)) return fail('הסיכום אינו זמין')
    ref.room.tools.check(ref.person, c, ref.room.id)
    return ref.room.tools.generate(ref.room, ref.person, c)
  }
  act(s: string, c: Op) {
    const ref = this.sockets.get(s)
    if (!ref) return fail('יש להתחבר לחדר')
    const { room: r, person: p } = ref
    r.tools.check(p, c, r.id)
    const d = r.direction.data
    const turn = d.turn
    const swap = d.swap
    this.apply(s, c)
    if (r.endedAt !== null) return
    const swapped =
      c.op === 'director' &&
      ['swap', 'acceptSwap', 'approveSwap'].includes(String(c.action)) &&
      !d.swap &&
      (c.action === 'swap' || !!swap)
    r.tools.after(r, c, this.now(), turn, swapped)
  }
  private apply(s: string, c: Op) {
    const ref = this.sockets.get(s)
    if (!ref) return fail('יש להתחבר לחדר')
    const { room: r, person: p } = ref
    const op = c.op
    const st = this.status(r)
    if (st === 'ended' || p.membership === 'removed') fail('החדר או החיבור כבר נסגרו')
    const host = () => {
      if (!p.isHost) fail('הפעולה זמינה למנחה בלבד')
    }
    if (op === 'leave') {
      if (p.isHost) {
        this.disconnect(s)
      } else {
        this.removeParticipant(r, p)
      }
      return
    }
    if (p.membership !== 'admitted') fail('נדרש אישור מהמנחה')
    if (op === 'session' && c.action === 'stopSummary') return r.tools.apply(r, p, c, this.now())
    if (!p.isHost && r.started && !this.hasSupervisor(r)) fail('ממתינים לחיבור של המנחה')
    if (op === 'end') {
      host()
      if (p.id !== r.host && !r.direction.data.canEnd) fail('רק המנחה הראשי יכול לסיים את המפגש')
      this.finish(r)
      return
    }
    if (op === 'start') {
      host()
      if (st !== 'active' || r.started) fail('לא ניתן להתחיל מפגש')
      r.started = true
      r.direction.data.startedAt = this.now()
      return
    }
    if (op === 'session') {
      if (!r.started || st !== 'active' || r.recovering) fail('המפגש אינו פעיל')
      return r.tools.apply(r, p, c, this.now())
    }
    if (op === 'director') {
      if (st !== 'active' || r.recovering) fail('המפגש מושהה')
      if (c.action === 'remove') {
        host()
        const q = typeof c.id === 'string' ? r.members.get(c.id) : undefined
        if (!q || q.isHost || q.membership !== 'admitted') return fail('לא ניתן להסיר את המשתתף')
        this.removeParticipant(r, q)
        return
      }
      const leavingStage = r.direction.data.stageOpen || r.direction.data.phase === 'stage'
      const hadCast = r.direction.data.cast.length > 0
      if (c.action === 'stageActor' && this.workshops.view(r.id).enabled)
        fail('יש לסיים את הסדנה הפעילה לפני מעבר לבמה')
      r.direction.act(r, p, c, this.now())
      if (['permission', 'permissionGroup', 'restore', 'all'].includes(String(c.action)))
        this.reconcileWorkshop(r)
      if (
        c.action === 'launch' ||
        (hadCast && !r.direction.data.cast.length) ||
        c.action === 'circle' ||
        (c.action === 'endActivity' && c.value === 'circle') ||
        (c.action === 'stageOpen' && c.value === false) ||
        (leavingStage && !r.direction.data.stageOpen)
      )
        this.workshops.close(r.id)
      return
    }
    if (!r.started && op !== 'approve' && op !== 'reject') fail('המפגש טרם התחיל')
    if (op === 'recoverMedia') {
      host()
      if (!this.needsMedia(r) || p.media !== 'lost' || r.manualPause) fail('לא נדרש חיבור מדיה מחדש')
      this.returning(r, p)
      return
    }
    if (op === 'pause' || op === 'continue') {
      host()
      r.manualPause = op === 'pause'
      if (r.manualPause) {
        for (const q of r.members.values()) if (q.isHost) q.media = 'pending'
      } else if (r.lostAt !== null || p.media === 'lost') this.returning(r, p)
      return
    }
    if (st !== 'active' || r.recovering) fail('המפגש מושהה')
    r.direction.guardLegacy(p, c)
    if (op === 'workshop') {
      if (!r.started) fail('המפגש טרם התחיל')
      const people = [...r.members.values()]
        .filter((member) => member.membership === 'admitted')
        .map(({ id, isHost, simulated, online, stage }) => ({ id, isHost, simulated, online, stage }))
      this.workshops.act(
        r.id,
        { id: p.id, isHost: p.isHost, simulated: p.simulated },
        people,
        c,
        (id, key) => permitted(r.direction.data, id, key),
      )
      return
    }
    const target = () => {
      const q = typeof c.id === 'string' ? r.members.get(c.id) : undefined
      if (!q || q.isHost) return fail('המשתתף לא נמצא')
      return q
    }
    if (op === 'approve' || op === 'reject') {
      host()
      const q = target()
      if (q.membership !== 'waiting') fail('הבקשה כבר טופלה')
      if (
        op === 'approve' &&
        [...r.members.values()].filter((v) => !v.isHost && v.membership === 'admitted').length >=
          r.direction.data.capacity
      )
        fail(
          r.mode === 'individual'
            ? 'למפגש פרטני ניתן לאשר משתתף אחד בלבד'
            : 'החדר הגיע למספר המשתתפים שהוגדר',
        )
      q.membership = op === 'approve' ? 'admitted' : 'removed'
      if (op === 'reject') q.token = ''
      return
    }
    if (op === 'movement') {
      host()
      if (typeof c.value !== 'boolean') return fail('בחירה לא תקינה')
      r.movement = c.value
      r.direction.data.permissions.move = c.value
      if (c.value && r.direction.data.movement === 'locked') r.direction.data.movement = 'guided'
      return
    }
    if (op === 'scene' || op === 'uploadBackdrop') {
      if (c.rev !== undefined && c.rev !== r.direction.data.backdropRev)
        fail('הרקע השתנה. אפשר לבחור אותו שוב')
    }
    if (op === 'scene') {
      if (c.value !== 'studio' && c.value !== 'classroom' && c.value !== 'garden' && c.value !== 'home')
        return fail('רקע לא מוכר')
      r.direction.data.backdropRev++
      r.scene = c.value
      delete r.backdrop
      return
    }
    if (op === 'uploadBackdrop') {
      const d = r.direction.data
      if (
        !p.isHost &&
        (d.creationPaused ||
          !d.guestUploads ||
          d.backdropLocked ||
          !permitted(d, p.id, 'background') ||
          !p.stage ||
          c.rev === undefined)
      )
        fail('נדרשת הרשאת העלאה מהמנחה')
      if (!r.started || !r.direction.data.stageOpen || r.direction.data.activityPaused)
        fail('העלאת רקע זמינה כשהבמה פעילה')
      if (!validBackdrop(c.image)) return fail('לא ניתן להחיל את התמונה. כדאי לנסות קובץ אחר')
      r.scene = 'studio'
      d.backdropRev++
      r.backdrop = { id: randomUUID(), image: c.image }
      return
    }
    if (op === 'reset') {
      host()
      clearActivity(r, true)
      this.workshops.close(r.id)
      r.scene = 'studio'
      r.movement = false
      r.direction.data.permissions.move = false
      return
    }
    const staged = () => [...r.members.values()].filter((q) => q.membership === 'admitted' && q.stage)
    const readyPair = () => {
      const pair = staged()
      return pair.length === 2 && pair.every((q) => q.online)
    }
    if (op === 'exercise') {
      host()
      if (c.value === true) {
        if (r.mode !== 'group' || !readyPair()) fail('נדרשים שני משתתפים על הבמה')
        r.exercise = true
      } else if (c.value === false) {
        this.resetCast(r)
      } else fail('בחירה לא תקינה')
      return
    }
    if (['requestSwap', 'approveSwap', 'cancelSwap', 'size', 'role'].includes(String(op)) && !r.exercise)
      fail('יש להתחיל את התרגיל')
    if (op === 'requestSwap' || op === 'approveSwap' || op === 'cancelSwap') {
      host()
      if (!r.seeded || !staged().every((q) => q.simulated && permitted(r.direction.data, q.id, 'swap')))
        fail('החלפת תפקידים עם משתתפים דורשת פעילות ואישור אישי')
    }
    if (op === 'requestSwap') {
      const q = p.isHost ? target() : p
      if (p.isHost && !q.simulated) fail('רק משתתף הדגמה יכול לבקש באמצעות המנחה')
      if (!q.stage || !readyPair() || r.swap) fail('נדרשים שני משתתפים על הבמה ובקשה אחת בכל פעם')
      r.swap = q.id
      return
    }
    if (op === 'approveSwap' || op === 'cancelSwap') {
      host()
      if (!r.swap || !readyPair()) fail('אין בקשת החלפה פעילה')
      if (op === 'approveSwap') {
        const [a, b] = staged()
        ;[a.role, b.role] = [b.role, a.role]
        transferRoleState(r, new Map([[a.id, b.id], [b.id, a.id]]))
        const d = r.direction.data
        d.rehearsalOrder = (d.rehearsalOrder ?? [a.id, b.id]).slice().reverse()
      }
      r.swap = null
      return
    }
    if (!['stage', 'seat', 'size', 'role'].includes(String(op))) fail('פעולה לא מוכרת')
    const q = target()
    if (q.membership !== 'admitted') fail('המשתתף עדיין לא אושר')
    if (op === 'stage' || op === 'seat') {
      if (r.exercise) fail('יש לסיים את התרגיל לפני מעבר במרחב')
      if (!p.isHost && p !== q) fail('התנועה דורשת אישור מהמנחה')
      if (op === 'stage' && !q.stage) {
        if (!q.online) fail('המשתתף אינו מחובר')
        if (staged().length >= 2) fail('כבר נמצאים שני משתתפים על הבמה')
        q.stage = true
        r.direction.openStage()
        q.role = staged()
          .filter((a) => a !== q)
          .some((a) => a.role === 'תפקיד ראשון')
          ? 'תפקיד שני'
          : 'תפקיד ראשון'
      }
      if (op === 'seat') {
        r.direction.seatManualActor(q)
        r.swap = null
      }
      return
    }
    if (!q.stage) fail('המשתתף צריך להיות על הבמה')
    if (op === 'size') {
      if (p !== q && (!p.isHost || !q.online || !permitted(r.direction.data, q.id, 'size')))
        fail('אפשר לשנות את הגודל רק לשחקן מורשה')
      if (typeof c.value !== 'number' || ![0.75, 1, 1.25, 1.5].includes(c.value))
        return fail('גודל לא תקין')
      q.size = c.value
      return
    }
    host()
    const role = clean(c.value, 28)
    if (!role) fail('נדרש שם לתפקיד')
    q.role = role
  }
}
