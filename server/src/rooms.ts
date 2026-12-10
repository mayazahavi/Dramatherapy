import { randomBytes, randomUUID } from 'node:crypto'
import { Workshops } from './workshop.js'

type Op = Record<string, unknown>
type Membership = 'waiting' | 'admitted' | 'removed'
type Status = 'active' | 'paused' | 'ended' | 'waiting' | 'removed'
type Persona = {
  id: string
  name: string
  isHost: boolean
  staff?: string
  media: 'pending' | 'ready' | 'lost'
  online: boolean
  stage: boolean
  size: number
  role: string
  simulated: boolean
  membership: Membership
  token: string
  socket?: string
}
type Room = {
  id: string
  host: string
  hostInvite?: string
  recovering: boolean
  seeded: boolean
  mode: 'group' | 'individual'
  started: boolean
  exercise: boolean
  members: Map<string, Persona>
  movement: boolean
  scene: 'studio' | 'classroom' | 'garden'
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
  constructor(
    now: () => number = Date.now,
    private readonly useMedia = false,
  ) {
    this.now = now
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
    return this.useMedia && !r.seeded && r.started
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
    for (const q of r.members.values()) {
      q.stage = false
      q.role = ''
      q.size = 1
    }
    r.exercise = false
    r.swap = null
  }
  private finish(r: Room) {
    this.workshops.close(r.id)
    delete r.hostInvite
    r.endedAt = this.now()
    r.swap = null
    for (const p of r.members.values()) {
      p.token = ''
      delete p.staff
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
  create(s: string, name: string, seeded: boolean, mode: unknown = 'group', staff?: string) {
    this.free(s)
    this.sweep()
    if (this.rooms.size >= 128) fail('הגעתם למגבלת חדרי ההדגמה')
    const h = this.make(name, true)
    h.staff = staff
    const r: Room = {
      id: randomUUID(),
      host: h.id,
      hostInvite: !seeded && staff ? token() : undefined,
      recovering: false,
      seeded,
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
    if (seeded)
      for (const n of ['אור', 'גל', 'טל']) {
        const p = this.make(n, false, true)
        r.members.set(p.id, p)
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
    r.members.set(host.id, host)
    this.returning(r, host)
    return this.bind(s, r, host)
  }
  join(s: string, roomId: unknown, name: string) {
    this.free(s)
    const r = this.live(roomId)
    for (const [id, p] of r.members) if (p.membership === 'removed' && !p.socket) r.members.delete(id)
    if (r.members.size >= 32) fail('החדר מלא')
    const p = this.make(name)
    r.members.set(p.id, p)
    return this.bind(s, r, p)
  }
  resume(s: string, roomId: unknown, credential: unknown) {
    this.free(s)
    const r = this.live(roomId)
    if (typeof credential !== 'string' || credential.length < 32) fail('לא ניתן לחדש את החיבור')
    const p = [...r.members.values()].find(
      (p) => !p.simulated && p.membership !== 'removed' && p.token === credential,
    )
    if (!p || p.online) return fail('לא ניתן לחדש את החיבור')
    if (p.isHost) this.returning(r, p)
    return this.bind(s, r, p)
  }
  disconnect(s: string) {
    const ref = this.sockets.get(s)
    if (!ref) return
    const { room: r, person: p } = ref
    p.online = false
    delete p.socket
    this.sockets.delete(s)
    if (p.isHost) this.checkDeparture(r)
  }
  roomOf(s: string) {
    return this.sockets.get(s)?.room.id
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
    return !!r && !r.seeded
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
  roomSockets(id: string) {
    return [...this.sockets].filter(([, v]) => v.room.id === id).map(([s]) => s)
  }
  ids() {
    return [...this.rooms.keys()]
  }
  sweep() {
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
      hostInvite: visible && p.isHost ? r.hostInvite : undefined,
      mode: visible ? r.mode : 'group',
      started: visible && r.started,
      exercise: visible && r.exercise,
      workshop: visible && r.started ? this.workshops.view(r.id) : undefined,
      selfId: p.id,
      isHost: p.isHost,
      status,
      people: !visible
        ? []
        : [...r.members.values()]
            .filter((v) => v.membership === 'admitted')
            .map(({ id, name, isHost, online, stage, size, role, simulated, media }) => ({
              id,
              name,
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
      swap: visible ? r.swap : null,
    }
  }
  act(s: string, c: Op) {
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
        if (p.stage) this.resetCast(r)
        p.membership = 'removed'
        p.token = ''
        p.stage = false
      }
      return
    }
    if (p.membership !== 'admitted') fail('נדרש אישור מהמנחה')
    if (op === 'end') {
      host()
      this.finish(r)
      return
    }
    if (op === 'start') {
      host()
      if (st !== 'active' || r.started) fail('לא ניתן להתחיל מפגש')
      r.started = true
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
    if (op === 'workshop') {
      if (!r.started) fail('המפגש טרם התחיל')
      const people = [...r.members.values()]
        .filter((member) => member.membership === 'admitted')
        .map(({ id, isHost, simulated, online, stage }) => ({ id, isHost, simulated, online, stage }))
      this.workshops.act(r.id, { id: p.id, isHost: p.isHost, simulated: p.simulated }, people, c)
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
        r.mode === 'individual' &&
        [...r.members.values()].some((v) => !v.isHost && v.membership === 'admitted')
      )
        fail('למפגש פרטני ניתן לאשר משתתף אחד בלבד')
      q.membership = op === 'approve' ? 'admitted' : 'removed'
      if (op === 'reject') q.token = ''
      return
    }
    if (op === 'movement') {
      host()
      if (typeof c.value !== 'boolean') return fail('בחירה לא תקינה')
      r.movement = c.value
      return
    }
    if (op === 'scene') {
      host()
      if (c.value !== 'studio' && c.value !== 'classroom' && c.value !== 'garden')
        return fail('רקע לא מוכר')
      r.scene = c.value
      return
    }
    if (op === 'reset') {
      host()
      this.resetCast(r)
      r.scene = 'studio'
      r.movement = false
      return
    }
    const staged = () => [...r.members.values()].filter((q) => q.membership === 'admitted' && q.stage)
    if (op === 'exercise') {
      host()
      if (c.value === true) {
        if (r.mode !== 'group' || staged().length !== 2 || !staged().every((q) => q.online))
          fail('נדרשים שני משתתפים על הבמה')
        r.exercise = true
      } else if (c.value === false) {
        this.resetCast(r)
      } else fail('בחירה לא תקינה')
      return
    }
    if (
      ['requestSwap', 'approveSwap', 'cancelSwap', 'size', 'role'].includes(String(op)) &&
      !r.exercise
    )
      fail('יש להתחיל את התרגיל')
    if (op === 'requestSwap') {
      const q = p.isHost ? target() : p
      if (p.isHost && !q.simulated) fail('רק משתתף הדגמה יכול לבקש באמצעות המנחה')
      if (!q.stage || staged().length !== 2 || r.swap)
        fail('נדרשים שני משתתפים על הבמה ובקשה אחת בכל פעם')
      r.swap = q.id
      return
    }
    if (op === 'approveSwap' || op === 'cancelSwap') {
      host()
      if (!r.swap || staged().length !== 2) fail('אין בקשת החלפה פעילה')
      if (op === 'approveSwap') {
        const [a, b] = staged()
        ;[a.role, b.role] = [b.role, a.role]
      }
      r.swap = null
      return
    }
    if (!['stage', 'seat', 'size', 'role'].includes(String(op))) fail('פעולה לא מוכרת')
    const q = target()
    if (q.membership !== 'admitted') fail('המשתתף עדיין לא אושר')
    if (op === 'stage' || op === 'seat') {
      if (r.exercise) fail('יש לסיים את התרגיל לפני מעבר במרחב')
      if (!p.isHost && (p !== q || !r.movement)) fail('התנועה דורשת אישור מהמנחה')
      if (op === 'stage' && !q.stage) {
        if (staged().length >= 2) fail('כבר נמצאים שני משתתפים על הבמה')
        q.stage = true
        q.role = staged()
          .filter((a) => a !== q)
          .some((a) => a.role === 'תפקיד ראשון')
          ? 'תפקיד שני'
          : 'תפקיד ראשון'
      }
      if (op === 'seat') {
        q.stage = false
        q.role = ''
        q.size = 1
        r.swap = null
      }
      return
    }
    if (!q.stage) fail('המשתתף צריך להיות על הבמה')
    if (op === 'size') {
      if (p !== q && (!p.isHost || !q.simulated)) fail('כל משתתף משנה רק את הגודל של עצמו')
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
