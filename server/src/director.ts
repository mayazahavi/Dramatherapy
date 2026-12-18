import { removeLine } from './ink.js'
import { isDeepStrictEqual } from 'node:util'
import { randomBytes, randomUUID } from 'node:crypto'
import type { Room, Persona } from './rooms.js'
import type { Director, Permission, Permissions, Role, Prop, DrawStroke } from './director-types.js'
type Cmd = Record<string, unknown>
const keys = ['move', 'role', 'swap', 'double', 'size', 'props', 'draw', 'background', 'warmup'] as const
const initial: Permissions = {
  move: false,
  role: true,
  swap: true,
  double: true,
  size: true,
  props: true,
  draw: false,
  background: false,
  warmup: true,
}
function check(ok: unknown, message = 'הפעולה אינה זמינה כרגע'): asserts ok {
  if (!ok) throw Error(message)
}
const obj = (v: unknown): v is Cmd => !!v && typeof v === 'object' && !Array.isArray(v)
const string = (v: unknown, n = 64, allowEmpty = false) => {
  check(typeof v === 'string' && v.length <= n, 'יש לבדוק את אורך הטקסט')
  const text = v.trim().replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '')
  check(allowEmpty || text, 'נדרש טקסט')
  return text
}
function choice<T extends string>(v: unknown, list: readonly T[]): T {
  check(typeof v === 'string' && list.includes(v as T))
  return v as T
}
function bool(v: unknown) {
  check(typeof v === 'boolean')
  return v
}
function num(v: unknown, min = 0, max = 100) {
  check(typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max, 'ערך מחוץ לטווח')
  return v
}
function count(v: unknown, min = 0, max = 100) {
  const x = num(v, min, max)
  check(Number.isInteger(x))
  return x
}
function color(v: unknown) {
  check(typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v))
  return v
}
const objectLook = (): Director['objectLook'] => ({ shape: 'auto', color: '#8b70c8', size: 1 })
const round = (d: Director) =>
  d.phase === 'checkin' || d.phase === 'sharing' || d.warmup === 'stick'
const passing = (d: Director) => d.phase !== 'stage' && (d.warmup === 'object' || d.warmup === 'ball')
const exercisePrompt = (d: Director) =>
  d.phase === 'warmup' && (d.warmup === 'motion' || d.warmup === 'theatre')
const bodyPoses = ['', 'neutral', 'wave', 'handsUp', 'sit', 'walk', 'bow', 'dance'] as const
const motionFaces = ['', 'joy', 'surprise', 'sad', 'calm'] as const
const defaults = (primaryId: string): Director => ({
  title: 'מפגש משותף',
  duration: 0,
  hosts: 1,
  startsAt: '',
  capacity: 30,
  startedAt: null,
  primaryId,
  canEnd: true,
  permissions: { ...initial },
  original: { ...initial },
  overrides: {},
  phase: 'open',
  stageOpen: false,
  stageHostIds: [],
  centerId: '',
  movement: 'guided',
  question: '',
  questionHidden: false,
  hands: [],
  handEnabled: true,
  skipId: '',
  speakerRequest: null,
  expressionEnabled: false,
  expressions: {},
  object: '',
  objectLook: objectLook(),
  passTargets: [],
  turn: '',
  warmup: 'choose',
  instruction: '',
  pass: 'free',
  turnSeq: 0,
  improvPartner: '',
  improvInvite: null,
  catchEnabled: false,
  catchUntil: 0,
  includeHosts: false,
  warmupPaused: false,
  poses: {},
  motionFaces: {},
  lead: '',
  leadDirecting: false,
  preapproveRoles: false,
  moveConsent: [],
  artConsent: [],
  roleInvites: [],
  sceneReady: false,
  pausedBy: [],
  cast: [],
  originalCast: [],
  activityPaused: false,
  swap: null,
  double: null,
  chair: { visible: false, name: '', x: 50, y: 55, actor: '' },
  chairRequest: null,
  drawings: [],
  artOffers: [],
  backdropRev: 0,
  backdropLocked: false,
  creationPaused: false,
  guestUploads: false,
  props: [],
  positions: {},
  avStops: { camera: 0, mic: 0 },
  avRequest: null,
})
const get = (r: Room, id: unknown, offline = false) => {
  const person = typeof id === 'string' ? r.members.get(id) : undefined
  check(person && person.membership === 'admitted' && (offline || person.online), 'המשתתף אינו זמין')
  return person
}
const child = (r: Room, id: unknown, offline = false) => {
  const q = get(r, id, offline)
  check(!q.isHost, 'יש לבחור משתתף')
  return q
}
const host = (p: Persona) => check(p.isHost, 'הפעולה זמינה למנחה בלבד')
export const permitted = (d: Director, id: string, key: Permission) =>
  d.overrides[id]?.[key] ?? d.permissions[key]
const requirePermission = (d: Director, p: Persona, key: Permission) =>
  check(
    p.isHost ||
      (permitted(d, p.id, key) && (!d.creationPaused || !['draw', 'props', 'background'].includes(key))),
    'נדרש אישור מהמנחה',
  )
const body = (d: Director, id: string) =>
  d.cast.some((a) => a.id === id) ||
  !!(d.double?.accepted && d.double.approved && d.double.body && d.double.id === id)
function removeDecor(d: Director, id: string) {
  d.props = d.props.filter((p) => p.target !== id)
  d.drawings = d.drawings.filter((p) => p.target !== id)
}
function leaveHostStage(r: Room, d: Director, p: Persona) {
  d.stageHostIds = d.stageHostIds.filter(id => id !== p.id)
  if (d.cast.some(a => a.id === p.id)) return seatActor(r, d, p.id)
  delete d.positions[p.id]
  delete d.poses[p.id]
  p.size = 1
  removeDecor(d, p.id)
}
// Resolve the whole permutation before changing any target. Otherwise, in
// a two-way swap an accessory or stroke can travel twice back to its origin.
function transferRoleArt(d: Director, targets: Map<string, string>) {
  for (const item of d.props) {
    const next = targets.get(item.target)
    if (item.scope === 'role' && next && next !== item.target) {
      item.target = next
      item.rev++
    }
  }
  const layers = new Map<string, DrawStroke[]>()
  for (const { target, strokes } of d.drawings) {
    const next = targets.get(target)
    for (const stroke of strokes) {
      const destination = stroke.followsRole && next ? next : target
      const lines = layers.get(destination) ?? []
      lines.push(stroke)
      layers.set(destination, lines)
    }
  }
  d.drawings = Array.from(layers, ([target, strokes]) => ({ target, strokes }))
}
// Snapshot every part first. A restore can be a cycle of three or more roles.
// Media, permissions, personal decorations and the story owner stay with the person.
export function transferRoleState(r: Room, targets: Map<string, string>) {
  const d = r.direction.data
  const parts = Array.from(targets, ([from, to]) => ({
    to,
    size: r.members.get(from)!.size,
    position: d.positions[from],
    pose: d.poses[from],
  }))
  for (const { to, size, position, pose } of parts) {
    r.members.get(to)!.size = size
    if (position) d.positions[to] = position
    else delete d.positions[to]
    if (pose) d.poses[to] = pose
    else delete d.poses[to]
  }
  transferRoleArt(d, targets)
}
function revokeDirection(d: Director) {
  if (d.double?.invitedByLead && !(d.double.approved && d.double.accepted)) clearDouble(d)
  d.leadDirecting = false
  d.preapproveRoles = false
  d.moveConsent = []
  d.sceneReady = false
  d.roleInvites = []
  d.artConsent = []
}
// The story owner's part follows the role on a swap. Entering the stage
// without choosing a character must not assign a therapeutic role.
function roleLabel(d: Director, entry: Role) {
  const origin = entry.slot == null ? entry.id : d.originalCast[entry.slot]?.id ?? entry.id
  return entry.role || (origin === d.lead ? 'בעל הסיפור' : '')
}
function changeLead(d: Director, id: string) {
  revokeDirection(d)
  d.swap = null
  d.lead = id
}
function releaseActor(d: Director, id: string) {
  d.sceneReady = false
  if (d.chair.actor === id) {
    d.chair.actor = ''
    d.chairRequest = null
  }
  d.pausedBy = d.pausedBy.filter((q) => q !== id)
  d.moveConsent = d.moveConsent.filter((q) => q !== id)
  d.artConsent = d.artConsent.filter((q) => q !== id)
  d.roleInvites = []
  delete d.poses[id]
  delete d.motionFaces[id]
  delete d.positions[id]
  removeDecor(d, id)
}
function seatActor(r: Room, d: Director, id: string) {
  const person = r.members.get(id)
  // Close the gap in the role permutation. If a facilitator steps down
  // mid-swap, the child recovers their part, including its name and body.
  const removed = d.originalCast.findIndex(a => a.id === id)
  const departing = d.cast.find(a => a.id === id)
  const roleSlot = departing?.slot
  if (departing && roleSlot != null && roleSlot !== removed) {
    const counterpart = d.cast.find(a => a.slot === removed)
    if (counterpart) {
      counterpart.role = departing.role
      if (person && r.members.has(counterpart.id))
        transferRoleState(r, new Map([[id, counterpart.id], [counterpart.id, id]]))
    }
  }
  if (person) {
    person.stage = false
    person.role = ''
    person.size = 1
  }
  d.cast = d.cast.filter((a) => a.id !== id)
  d.originalCast = d.originalCast.filter((a) => a.id !== id)
  for (const actor of d.cast) {
    if (roleSlot != null && actor.slot != null) {
      if (actor.slot === removed) actor.slot = roleSlot
      if (actor.slot > removed) actor.slot--
    }
    const member = r.members.get(actor.id)
    if (member) member.role = roleLabel(d, actor)
  }
  releaseActor(d, id)
  d.swap = null
  if (d.double?.target === id) clearDouble(d)
}
function directing(d: Director, id: string) {
  return d.leadDirecting && d.lead === id && d.stageOpen && !d.activityPaused && permitted(d, id, 'role')
}
function assistant(d: Director, id: string) {
  return id !== d.lead && d.cast.some((q) => q.id === id)
}
function clearDouble(d: Director) {
  // Declining an invitation must not clear a facilitator's current role or props.
  if (d.double && !d.cast.some(a => a.id === d.double?.id)) {
    removeDecor(d, d.double.id)
    delete d.positions[d.double.id]
    delete d.poses[d.double.id]
  }
  d.double = null
}
// Compute candidate order from the same roster as the shared circle.
// In free mode the host remains a manual target, never a default recipient.
function passTargets(r: Room, p: Persona, d: Director) {
  // A speaker may privately suggest a successor. Only the facilitator
  // can grant the floor (and, where applicable, microphone access).
  if (!passing(d) && !p.isHost && round(d) && d.turn === p.id &&
      !d.activityPaused && !d.warmupPaused && !d.skipId && !d.speakerRequest &&
      permitted(d, p.id, 'warmup')) {
    return [...r.members.values()].filter(q => q.online && q.membership === 'admitted' &&
      q.id !== p.id && (q.isHost || permitted(d, q.id, 'warmup'))).map(q => q.id)
  }
  if (
    !passing(d) ||
    d.warmupPaused ||
    d.catchUntil ||
    (!p.isHost && (d.turn !== p.id || d.pass === 'guided'))
  )
    return []
  const people = [...r.members.values()]
  const i = people.findIndex((q) => q.id === d.turn) + 1
  const ordered = people.slice(i).concat(people.slice(0, i))
  const targets = ordered.filter(
    (q) =>
      q.online &&
      q.membership === 'admitted' &&
      q.id !== d.turn &&
      (q.isHost ? d.includeHosts || d.pass !== 'clockwise' : permitted(d, q.id, 'warmup')),
  )
  if (d.pass === 'clockwise' && d.turn) return targets.slice(0, 1).map((q) => q.id)
  return targets.map((q) => q.id)
}
function changeTurn(d: Director, id: string) {
  d.turnSeq++
  d.catchUntil = 0
  d.improvPartner = ''
  d.improvInvite = null
  d.turn = id
  d.skipId = ''
  d.speakerRequest = null
}
function resetWarmup(d: Director) {
  d.warmup = 'choose'
  changeTurn(d, '')
  d.expressions = {}
  d.expressionEnabled = false
  d.questionHidden = false
  d.objectLook = objectLook()
  d.instruction = ''
  d.object = ''
  d.poses = {}
  d.motionFaces = {}
  d.warmupPaused = false
}
export function clearActivity(r: Room, close = false) {
  const d = r.direction.data
  revokeDirection(d)
  d.pausedBy = []
  d.lead = ''
  d.cast = []
  delete d.rehearsalOrder
  d.originalCast = []
  d.activityPaused = false
  d.swap = null
  d.double = null
  d.chair.actor = ''
  d.chairRequest = null
  for (const p of r.members.values()) {
    p.stage = false
    p.role = ''
    p.size = 1
  }
  d.props = d.props.filter((prop) => !prop.target)
  d.drawings = d.drawings.filter((drawing) => !drawing.target)
  r.exercise = false
  r.swap = null
  if (close) {
    d.artOffers = []
    d.guestUploads = false
    d.backdropLocked = false
    d.creationPaused = false
    d.backdropRev++
    r.scene = 'studio'
    delete r.backdrop
    d.stageOpen = false
    d.stageHostIds = []
    d.centerId = ''
    d.positions = {}
    d.props = []
    d.drawings = []
    d.chair = defaults(r.host).chair
    d.phase = 'open'
    d.question = ''
    resetWarmup(d)
  }
}
export class Direction {
  readonly data: Director
  private readonly stops = new Map<string, Director['avStops']>()
  private readonly prompts = new Map<string, NonNullable<Director['avRequest']>>()
  constructor(primary: string) {
    this.data = defaults(primary)
  }
  expire(now: number) {
    let changed = false
    if (this.data.catchUntil && now >= this.data.catchUntil) {
      this.data.catchUntil = 0
      changed = true
    }
    for (const [id, v] of this.prompts)
      if (now - v.at >= 30_000) {
        this.prompts.delete(id)
        changed = true
      }
    return changed
  }
  view(r: Room, p: Persona, now: number): Director {
    const d = this.data,
      v = this.prompts.get(p.id)
    if (v && now - v.at >= 30_000) this.prompts.delete(p.id)
    return {
      ...d,
      cast: d.cast.map((actor) => ({ ...actor, role: roleLabel(d, actor) })),
      originalCast: d.originalCast.map((actor) => ({ ...actor, role: roleLabel(d, actor) })),
      artOffers: p.isHost ? d.artOffers : d.artOffers.filter((q) => q.author === p.id),
      swapBusy: !!d.swap,
      doubleBusy: !!d.double,
      swap: p.isHost || d.swap?.from === p.id || d.swap?.to === p.id ? d.swap : null,
      double:
        p.isHost || d.double?.id === p.id || d.double?.target === p.id
          ? d.double
          : d.double?.approved && d.double.accepted
            ? { ...d.double, ref: '' }
            : null,
      hands: p.isHost ? d.hands : d.hands.filter((id) => id === p.id),
      skipId: p.isHost || d.skipId === p.id ? d.skipId : '',
      speakerRequest: p.isHost || d.turn === p.id ? d.speakerRequest : null,
      question: d.questionHidden && !p.isHost ? '' : d.question,
      instruction: d.questionHidden && !p.isHost ? '' : d.instruction,
      expressions: p.isHost ? d.expressions : d.expressions[p.id] ? { [p.id]: d.expressions[p.id] } : {},
      chairRequest: p.isHost || d.chairRequest?.id === p.id ? d.chairRequest : null,
      sceneReady: (p.isHost || d.lead === p.id) && d.sceneReady,
      passTargets: passTargets(r, p, d),
      improvInvite: p.isHost || d.improvInvite?.id === p.id ? d.improvInvite : null,
      roleInvites: p.isHost
        ? d.roleInvites
        : d.roleInvites.filter((q) => q.id === p.id || (p.id === d.lead && !q.byHost)),
      leadMayMove: d.leadDirecting && permitted(d, d.lead, 'move'),
      moveConsent:
        p.isHost || p.id === d.lead ? d.moveConsent : d.moveConsent.filter((id) => id === p.id),
      artConsent: p.isHost || p.id === d.lead ? d.artConsent : d.artConsent.filter((id) => id === p.id),
      pausedBy: p.isHost ? d.pausedBy : d.pausedBy.filter((id) => id === p.id),
      overrides: p.isHost
        ? d.overrides
        : d.creationPaused
          ? {
              [p.id]: { ...d.overrides[p.id], draw: false, props: false, background: false },
            }
          : d.overrides[p.id]
            ? { [p.id]: d.overrides[p.id] }
            : {},
      avStops: this.stops.get(p.id) ?? d.avStops,
      avRequest: this.prompts.get(p.id) ?? null,
    }
  }
  configure(r: Room, c: Cmd) {
    const d = this.data
    const mode = c.mode === undefined ? r.mode : choice(c.mode, ['group', 'individual'] as const)
    const settings = {
      title: c.title === undefined ? d.title : string(c.title, 100, true) || 'מפגש משותף',
      capacity: mode === 'individual' ? 1 : count(c.capacity ?? d.capacity, 1, 30),
      duration: count(c.duration ?? d.duration, 0, 1440),
      hosts: count(c.hosts ?? d.hosts, 1, 2) as 1 | 2,
      startsAt: c.startsAt === undefined ? d.startsAt : string(c.startsAt, 40, true),
      permissions: { ...d.permissions },
    }
    check(
      !settings.startsAt ||
        (/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(settings.startsAt) &&
          Number.isFinite(Date.parse(settings.startsAt))),
      'מועד לא תקין',
    )
    check(
      [...r.members.values()].filter((q) => q.membership === 'admitted' && !q.isHost).length <=
        settings.capacity,
      'כבר אושרו יותר משתתפים מהקיבולת שנבחרה',
    )
    if (c.permissions !== undefined) {
      check(obj(c.permissions))
      for (const [k, v] of Object.entries(c.permissions)) settings.permissions[choice(k, keys)] = bool(v)
    }
    const staff = [...r.members.values()].filter((person) => person.isHost)
    check(settings.hosts >= staff.length, 'כבר הצטרף מנחה נוסף לחדר')
    r.tools.configure(c)
    if (settings.hosts === 1) delete r.hostInvite
    else if (d.hosts === 1 && !r.seeded && staff[0]?.staff)
      r.hostInvite = randomBytes(32).toString('base64url')
    r.mode = mode
    Object.assign(d, settings)
    d.original = { ...settings.permissions }
    r.movement = d.permissions.move
  }
  lost(r: Room, p: Persona) {
    const d = this.data
    if (p.isHost && d.stageHostIds.includes(p.id)) leaveHostStage(r, d, p)
    this.prompts.delete(p.id)
    this.stops.delete(p.id)
    d.artOffers = d.artOffers.filter((q) => q.author !== p.id)
    d.hands = d.hands.filter((id) => id !== p.id)
    if (d.skipId === p.id) d.skipId = ''
    if (d.speakerRequest?.id === p.id) d.speakerRequest = null
    delete d.expressions[p.id]
    if (d.chair.actor === p.id) d.chairRequest = null
    if (d.cast.some((c) => c.id === p.id)) {
      d.activityPaused = true
      d.sceneReady = false
      d.roleInvites = []
    }
    if (d.lead === p.id) revokeDirection(d)
    d.artConsent = d.artConsent.filter((id) => id !== p.id)
    d.moveConsent = d.moveConsent.filter((id) => id !== p.id)
    d.roleInvites = d.roleInvites.filter((q) => q.id !== p.id)
    if (d.turn === p.id) changeTurn(d, '')
    if (d.improvPartner === p.id) d.improvPartner = ''
    if (d.improvInvite?.id === p.id) d.improvInvite = null
    if (d.centerId === p.id) d.centerId = ''
    if (d.double?.id === p.id || d.double?.target === p.id) {
      // A facilitator leaving a supporting part should not interrupt the other
      // facilitator. Loss of the final supervisor is handled at room level.
      if (!p.isHost && d.double.accepted && d.double.approved) d.activityPaused = true
      clearDouble(d)
    }
    if (d.swap && (d.swap.from === p.id || d.swap.to === p.id)) d.swap = null
  }
  openStage() {
    const d = this.data
    if (d.phase !== 'stage') {
      resetWarmup(d)
      d.question = ''
      d.centerId = ''
      d.positions = {}
    }
    d.phase = 'stage'
    d.stageOpen = true
  }
  seatManualActor(p: Persona) {
    check(!this.data.cast.length)
    delete this.data.rehearsalOrder
    p.stage = false
    p.role = ''
    p.size = 1
    releaseActor(this.data, p.id)
  }
  guardLegacy(p: Persona, c: Cmd) {
    const d = this.data
    const operation = String(c.op)
    const actions: Record<string, Permission> = {
      move: 'move',
      cast: 'role',
      volunteer: 'role',
      doubleRequest: 'double',
      turn: 'warmup',
      stroke: 'draw',
      undoStroke: 'draw',
      removeStroke: 'draw',
      transformDrawing: 'draw',
      cloth: 'props',
    }
    if (c.op === 'workshop' && typeof c.action === 'string' && Object.hasOwn(actions, c.action)) {
      const key = actions[c.action]
      requirePermission(d, p, key)
      if (key === 'draw') {
        if (c.action === 'removeStroke') check(d.stageOpen)
        check(!d.activityPaused, 'הפעילות מושהית')
        if (p.isHost && typeof c.artist === 'string') {
          if (c.artist === p.id) check(d.stageOpen && !d.creationPaused)
          else check(permitted(d, c.artist, 'draw'))
        }
      }
      if (!p.isHost && key === 'move') check(!d.warmupPaused && d.movement !== 'locked')
      if (!p.isHost && key === 'warmup') check(!d.warmupPaused)
    }
    if (operation === 'scene') {
      requirePermission(d, p, 'background')
      check(!d.activityPaused && (p.isHost || !d.backdropLocked), 'החלפת הרקע נעולה כרגע')
      if (!p.isHost)
        check(
          d.stageOpen && !d.activityPaused && (!d.cast.length || p.stage),
          'בחירת רקע זמינה לשחקנים כשהבמה פעילה',
        )
    }
    if (operation === 'size') requirePermission(d, p, 'size')
    if (operation === 'requestSwap') requirePermission(d, p, 'swap')
    if (!p.isHost && (operation === 'stage' || operation === 'seat')) {
      requirePermission(d, p, 'move')
      check(d.movement !== 'locked' && !d.warmupPaused)
      if (operation === 'stage') {
        requirePermission(d, p, 'role')
        check(d.stageOpen)
      }
    }
    if (d.cast.length) {
      if (operation === 'workshop')
        check(
          ['stroke', 'undoStroke', 'removeStroke', 'transformDrawing', 'clearDrawing'].includes(
            String(c.action),
          ),
          'יש לסיים את הפעילות תחילה',
        )
      check(
        !['exercise', 'requestSwap', 'approveSwap', 'cancelSwap', 'role', 'stage', 'seat'].includes(
          operation,
        ),
        'יש להשתמש בכלי הפעילות הפעילה',
      )
      if (d.activityPaused) check(!['size', 'workshop'].includes(operation), 'הפעילות מושהית')
    }
  }
  act(r: Room, p: Persona, c: Cmd, now: number) {
    const d = this.data,
      action = String(c.action),
      primary = () => check(p.id === r.host, 'נדרש המנחה הראשי')
    const privilege = (key: Permission) => requirePermission(d, p, key)
    if (action === 'settings') {
      host(p)
      check(!r.started)
      this.configure(r, c)
      return
    }
    if (action === 'alias') {
      host(p)
      check(!r.started)
      p.name = string(c.value, 32)
      return
    }
    if (action === 'invite') {
      primary()
      check(
        d.hosts === 2 &&
          !r.seeded &&
          p.staff &&
          [...r.members.values()].filter((m) => m.isHost).length === 1,
      )
      const policy = choice(c.value, ['revoke', 'regenerate'])
      r.hostInvite = policy === 'revoke' ? undefined : randomBytes(32).toString('base64url')
      return
    }
    if (action === 'transfer') {
      primary()
      const next = get(r, c.id)
      check(next.isHost && next.id !== r.host)
      d.primaryId = r.host = next.id
      return
    }
    if (action === 'canEnd') {
      primary()
      d.canEnd = bool(c.value)
      return
    }
    if (action === 'permissionGroup') {
      host(p)
      check(Array.isArray(c.ids) && c.ids.length > 0 && c.ids.length <= 30)
      const ids = c.ids.map((id) => child(r, id).id)
      check(new Set(ids).size === ids.length)
      const key = choice(c.key, keys)
      const value = bool(c.value)
      // Validate every target before changing any override. Reuse all revocation side effects.
      for (const id of ids) this.act(r, p, { action: 'permission', key, id, value }, now)
      return
    }
    if (['permission', 'all', 'restore'].includes(action)) {
      host(p)
      const id = c.id ? child(r, c.id, true).id : ''
      if (action === 'restore') {
        if (id) delete d.overrides[id]
        else {
          d.overrides = {}
          d.permissions = { ...d.original }
        }
      } else if (action === 'all') {
        const value = bool(c.value)
        if (id) {
          d.overrides[id] = {}
          for (const key of keys) d.overrides[id][key] = value
        } else {
          for (const key of keys) d.permissions[key] = value
          d.overrides = {}
        }
      } else {
        const key = choice(c.key, keys)
        if (id) {
          if (c.value === null) {
            delete d.overrides[id]?.[key]
          } else {
            const value = bool(c.value)
            ;(d.overrides[id] ??= {})[key] = value
          }
        } else d.permissions[key] = c.value === null ? d.original[key] : bool(c.value)
      }
      r.movement = d.permissions.move && d.movement !== 'locked'
      if (d.speakerRequest && (!permitted(d, d.turn, 'warmup') ||
          (!r.members.get(d.speakerRequest.id)?.isHost && !permitted(d, d.speakerRequest.id, 'warmup'))))
        d.speakerRequest = null
      if (d.swap && (!permitted(d, d.swap.from, 'swap') || !permitted(d, d.swap.to, 'swap')))
        d.swap = null
      if (d.double && (
        (!r.members.get(d.double.id)?.isHost && !permitted(d, d.double.id, 'double')) ||
        ((d.double.invitedByLead || d.double.requestedHost) && !permitted(d, d.double.target, 'double'))
      )) clearDouble(d)
      if (d.phase === 'warmup' || passing(d) || d.warmup === 'stick') {
        if (d.turn && !r.members.get(d.turn)?.isHost && !permitted(d, d.turn, 'warmup'))
          changeTurn(d, '')
        if (d.improvPartner && !permitted(d, d.improvPartner, 'warmup')) d.improvPartner = ''
        if (d.improvInvite && !permitted(d, d.improvInvite.id, 'warmup')) d.improvInvite = null
        for (const id of Object.keys(d.poses)) if (!permitted(d, id, 'warmup')) delete d.poses[id]
        for (const id of Object.keys(d.motionFaces))
          if (!permitted(d, id, 'warmup')) delete d.motionFaces[id]
      }
      if (d.chairRequest?.kind === 'swap' && !permitted(d, d.chair.actor, 'move')) d.chairRequest = null
      if (d.leadDirecting && !permitted(d, d.lead, 'role')) revokeDirection(d)
      d.roleInvites = d.roleInvites.filter((q) => permitted(d, q.id, 'role'))
      d.artConsent = d.artConsent.filter((id) => permitted(d, id, 'role'))
      d.moveConsent = permitted(d, d.lead, 'move')
        ? d.moveConsent.filter((id) => permitted(d, id, 'role'))
        : []
      d.artOffers = d.artOffers.filter((q) => permitted(d, q.author, 'draw'))
      return
    }
    if (action === 'requestAV') {
      host(p)
      const target = get(r, c.id)
      check(!target.simulated && target.id !== p.id)
      const device = choice(c.device, ['camera', 'mic'] as const)
      if (!bool(c.on)) {
        check(r.started && !target.isHost)
        // Keep independent counters so two quick stops survive batched snapshots.
        const stops = this.stops.get(target.id) ?? d.avStops
        this.stops.set(target.id, { ...stops, [device]: stops[device] + 1 })
        if (this.prompts.get(target.id)?.device === device) this.prompts.delete(target.id)
        return
      }
      if (device === 'mic') check(r.tools.speak(r, target), 'יש לאפשר דיבור לפני בקשת מיקרופון')
      this.prompts.set(target.id, { at: now, on: true, device })
      return
    }
    if (action === 'dismissAV') {
      this.prompts.delete(p.id)
      return
    }
    check(r.started, 'המפגש טרם התחיל')
    if (action === 'allowHand') {
      host(p)
      d.handEnabled = bool(c.value)
      if (!d.handEnabled) d.hands = []
      return
    }
    if (action === 'hand') {
      const value = bool(c.value)
      check(d.handEnabled && (!p.isHost || !value))
      const id = p.isHost ? child(r, c.id).id : p.id
      check(c.id === undefined || c.id === id)
      if (value && !d.hands.includes(id)) d.hands.push(id)
      if (!value) d.hands = d.hands.filter((q) => q !== id)
      return
    }
    if (action === 'requestSpeaker') {
      check(!p.isHost && round(d) && !passing(d) && c.turnSeq === d.turnSeq)
      const next = get(r, c.id)
      check(passTargets(r, p, d).includes(next.id))
      d.speakerRequest = { id: next.id, ref: randomUUID() }
      return
    }
    if (action === 'decideSpeaker') {
      const request = d.speakerRequest
      check(request && request.ref === c.ref && round(d) && !passing(d))
      if (bool(c.value)) {
        host(p)
        check(!d.activityPaused && !d.warmupPaused)
        changeTurn(d, get(r, request.id).id)
      } else {
        check(p.isHost || p.id === d.turn)
        d.speakerRequest = null
      }
      return
    }
    if (action === 'skip') {
      const improv = d.phase === 'warmup' && ['theatre', 'motion'].includes(d.warmup) && !d.warmupPaused
      check(!p.isHost && (round(d) || improv) && d.turn === p.id)
      d.skipId = bool(c.value) ? p.id : ''
      d.speakerRequest = null
      return
    }
    if (action === 'allowExpression') {
      host(p)
      check(round(d))
      d.expressionEnabled = bool(c.value)
      if (!d.expressionEnabled) d.expressions = {}
      return
    }
    if (action === 'expression') {
      check(!p.isHost && round(d) && d.expressionEnabled)
      if (c.value === '') delete d.expressions[p.id]
      else d.expressions[p.id] = color(c.value)
      return
    }
    if (action === 'sceneReady') {
      const value = bool(c.value)
      check(p.isHost ? !value : directing(d, p.id))
      if (value) check(!d.roleInvites.length && !d.swap, 'יש לסיים תחילה את בקשות התפקידים')
      d.sceneReady = value
      return
    }
    if (action === 'phase') {
      host(p)
      const phase = choice(c.value, ['open', 'checkin', 'warmup', 'stage', 'sharing'] as const)
      if (phase === 'stage') return this.openStage()
      const inRound = phase === 'checkin' || phase === 'sharing'
      const first = inRound && c.first !== undefined ? child(r, c.first).id : ''
      const question = inRound && c.question !== undefined ? string(c.question, 240, true) : undefined
      if (d.stageOpen || d.phase === 'stage') clearActivity(r, true)
      if (d.phase !== phase) {
        resetWarmup(d)
        d.question = ''
        d.centerId = ''
      }
      d.phase = phase
      if (first) changeTurn(d, first)
      if (question !== undefined) {
        d.question = question
        d.questionHidden = false
      }
      return
    }
    if (action === 'circle') {
      host(p)
      clearActivity(r, true)
      return
    }
    if (action === 'resetSizes') {
      host(p)
      for (const q of r.members.values()) q.size = 1
      return
    }
    if (action === 'stageOpen') {
      host(p)
      if (bool(c.value)) this.openStage()
      else clearActivity(r, true)
      return
    }
    if (action === 'center') {
      check(!d.stageOpen, 'המעבר למרכז זמין כשהקבוצה במעגל')
      if (!p.isHost) {
        privilege('move')
        check(
          !d.warmupPaused &&
            d.movement !== 'locked' &&
            ((c.id === p.id && (!d.centerId || d.centerId === p.id)) || (!c.id && d.centerId === p.id)),
        )
      }
      const target = c.id === '' ? '' : get(r, c.id).id
      check(!target || !body(d, target), 'דמות שנמצאת בפעילות אינה יכולה לעבור למרכז')
      d.centerId = target
      return
    }
    if (action === 'movement') {
      host(p)
      d.movement = choice(c.value, ['guided', 'free', 'locked'] as const)
      if (d.movement === 'locked' && d.chairRequest?.kind === 'swap') d.chairRequest = null
      if (d.movement !== 'free') d.positions = {}
      r.movement = d.permissions.move && d.movement !== 'locked'
      return
    }
    if (action === 'resetPositions') {
      host(p)
      d.positions = {}
      d.centerId = ''
      return
    }
    if (action === 'position') {
      const id = get(r, c.id).id
      if (!p.isHost) {
        privilege('move')
        check(!d.activityPaused && !d.warmupPaused && d.movement !== 'locked')
        if (p.id === id) check(d.movement === 'free' && (!d.cast.length || body(d, id)))
        else check(directing(d, p.id) && assistant(d, id) && d.moveConsent.includes(id))
      }
      d.positions[id] = [num(c.x), num(c.y)]
      if (d.centerId === id) d.centerId = ''
      return
    }
    if (action === 'questionHidden') {
      host(p)
      check(exercisePrompt(d) ? !!d.instruction : round(d) && !!d.question)
      d.questionHidden = bool(c.value)
      return
    }
    if (action === 'question' || action === 'instruction' || action === 'object') {
      host(p)
      check(
        action === 'question' ? round(d) : action === 'object' ? passing(d) : d.phase === 'warmup',
        'יש לבחור פעילות מתאימה',
      )
      if (action === 'object') check(d.warmup === 'object' && !d.warmupPaused && !d.catchUntil)
      d[action] = string(c.value, 240, true)
      if (action === 'instruction') d.questionHidden = false
      if (action === 'object') d.objectLook = objectLook()
      if (action === 'question') {
        d.questionHidden = false
        d.skipId = ''
        d.speakerRequest = null
        d.expressions = {}
      }
      return
    }
    if (['turn', 'objectLook', 'catch'].includes(action)) {
      check(c.turnSeq === undefined || c.turnSeq === d.turnSeq, 'התור כבר השתנה')
      check(!d.warmupPaused && !d.activityPaused)
      if (action === 'catch') {
        check(passing(d) && p.id === d.turn && d.catchUntil > now)
        d.catchUntil = 0
        return
      }
      check(now >= d.catchUntil, 'ממתינים לתפיסה')
      d.catchUntil = 0
    }
    if (action === 'objectLook') {
      check(passing(d) && d.warmup === 'object' && !d.warmupPaused)
      if (!p.isHost) {
        privilege('warmup')
        check(p.id === d.turn)
      }
      const size = c.size ?? d.objectLook.size
      check(size === 0.75 || size === 1 || size === 1.25)
      d.objectLook = {
        shape: choice(c.shape ?? d.objectLook.shape, ['auto', 'ball', 'star', 'cube', 'heart'] as const),
        color: color(c.color ?? d.objectLook.color),
        size,
      }
      return
    }
    if (action === 'warmup' || action === 'circleItem') {
      host(p)
      const kind = choice(c.value, ['ball', 'object', 'theatre', 'motion', 'stick'] as const)
      const inCircle = action === 'circleItem'
      if (inCircle) check(!d.stageOpen && d.phase !== 'stage' && ['ball','object','stick'].includes(kind))
      const first = c.first === undefined ? '' : get(r, c.first).id
      if (first && first !== p.id) check(permitted(d, child(r, first).id, 'warmup'))
      if (first === p.id) check(kind === 'ball' || kind === 'object' || kind === 'stick')
      const object = kind === 'object' && c.object !== undefined ? string(c.object, 240, true) : ''
      const question = kind === 'stick' && c.question !== undefined ? string(c.question, 240, true) : ''
      if (d.stageOpen || d.phase === 'stage') clearActivity(r, true)
      if (!inCircle || d.phase === 'warmup') {
        resetWarmup(d)
        d.phase = 'warmup'
        d.question = question
      } else {
        // A prop in an existing round must not replace or reveal its question.
        changeTurn(d, '')
        d.objectLook = objectLook()
        d.warmupPaused = false
      }
      d.warmup = kind
      d.centerId = ''
      if (first) changeTurn(d, first)
      d.object = object
      return
    }
    if (action === 'pass' || action === 'resetWarmup' || action === 'warmupPaused')
      check(d.phase === 'warmup' || passing(d))
    if (action === 'pass') {
      host(p)
      const pass = choice(c.value, ['guided', 'free', 'clockwise'] as const)
      const includeHosts = bool(c.includeHosts ?? d.includeHosts)
      const catchEnabled = bool(c.catchEnabled ?? d.catchEnabled)
      Object.assign(d, { pass, includeHosts, catchEnabled, catchUntil: 0, turnSeq: d.turnSeq + 1 })
      return
    }
    if (action === 'putAway') {
      host(p)
      if (d.phase === 'warmup') {
        resetWarmup(d)
        d.question = ''
      } else {
        check(passing(d) || d.warmup === 'stick')
        changeTurn(d, '')
        d.warmup = 'choose'
        d.object = ''
        d.objectLook = objectLook()
        d.warmupPaused = false
      }
      return
    }
    if (action === 'resetWarmup') {
      host(p)
      if (d.phase === 'warmup') {
        const kind = d.warmup
        resetWarmup(d)
        d.warmup = kind
      } else {
        changeTurn(d, '')
        d.objectLook = objectLook()
      }
      return
    }
    if (action === 'warmupPaused') {
      host(p)
      d.warmupPaused = bool(c.value)
      d.catchUntil = 0
      d.turnSeq++
      return
    }
    if (action === 'groupPose' || action === 'motionFace') {
      check(d.phase === 'warmup' && d.warmup === 'motion' && !d.warmupPaused)
      if (action === 'groupPose') {
        host(p)
        const value = choice(c.value, bodyPoses)
        for (const q of r.members.values()) {
          if (q.online && q.membership === 'admitted' && (q.isHost || permitted(d, q.id, 'warmup')))
            d.poses[q.id] = value
        }
        return
      }
      const value = choice(c.value, motionFaces)
      if (!p.isHost) {
        privilege('warmup')
        d.motionFaces[p.id] = value
      } else {
        for (const q of r.members.values()) {
          if (q.online && q.membership === 'admitted' && (q.isHost || permitted(d, q.id, 'warmup')))
            d.motionFaces[q.id] = value
        }
      }
      return
    }
    if (action === 'improvInvite' || action === 'improvReply' || action === 'improvStop') {
      check(d.phase === 'warmup' && d.warmup === 'theatre' && !!d.turn)
      if (action === 'improvStop') {
        check(p.isHost || p.id === d.improvPartner)
        d.improvInvite = null
        d.improvPartner = ''
        return
      }
      check(!d.warmupPaused)
      if (action === 'improvInvite') {
        host(p)
        const guest = child(r, c.id)
        check(
          guest.id !== d.turn &&
            c.lead === d.turn &&
            permitted(d, guest.id, 'warmup') &&
            !d.improvInvite &&
            !d.improvPartner,
        )
        if (guest.simulated) d.improvPartner = guest.id
        else d.improvInvite = { id: guest.id, ref: randomUUID() }
        return
      }
      check(d.improvInvite?.id === p.id && c.ref === d.improvInvite.ref && permitted(d, p.id, 'warmup'))
      d.improvPartner = bool(c.value) ? p.id : ''
      d.improvInvite = null
      return
    }
    if (action === 'turn') {
      check(d.phase !== 'warmup' || d.warmup !== 'choose')
      check((round(d) || passing(d) || d.phase === 'warmup') && !d.warmupPaused, 'אין כרגע סבב פעיל')
      if (!p.isHost) {
        privilege('warmup')
        check(passing(d) && p.id === d.turn && d.pass !== 'guided' && c.id !== p.id)
      }
      const next = c.id === '' && p.isHost ? null : get(r, c.id)
      if ((d.phase === 'warmup' || passing(d) || d.warmup === 'stick') && next && !next.isHost)
        check(permitted(d, next.id, 'warmup'))
      if (next && passing(d))
        check(passTargets(r, p, d).includes(next.id), 'יש לבחור יעד זמין לפי סדר המסירה')
      const transfer = !!d.turn && !!next && passing(d) && d.catchEnabled
      changeTurn(d, next?.id ?? '')
      if (transfer) d.catchUntil = now + 4000
      return
    }
    if (action === 'pose') {
      const actor = get(r, c.id)
      const motion = d.phase === 'warmup' && d.warmup === 'motion'
      const theatre = d.phase === 'warmup' && d.warmup === 'theatre'
      check(
        (motion && (actor.isHost || permitted(d, actor.id, 'warmup'))) ||
          (theatre &&
            (p.isHost || actor.id === d.turn || actor.id === d.improvPartner) &&
            (actor.isHost || permitted(d, actor.id, 'warmup'))) ||
          (d.stageOpen && !d.activityPaused && (actor.isHost
            ? actor.id === p.id && d.stageHostIds.includes(actor.id)
            : actor.stage || body(d, actor.id))),
        'תנוחה זמינה בחימום או לדמות על הבמה',
      )
      if (motion || theatre) check(!d.warmupPaused)
      if (!p.isHost) {
        privilege('warmup')
        check(!d.warmupPaused && !d.activityPaused && actor.id === p.id)
      }
      d.poses[actor.id] = choice(c.value, bodyPoses)
      if (motion && p.isHost) changeTurn(d, actor.id)
      return
    }
    if (action === 'chair') {
      check(d.stageOpen && !d.activityPaused)
      const chair = d.chair
      if (!p.isHost) {
        check(chair.visible && p.stage && p.id === chair.actor && d.movement !== 'locked')
        privilege('move')
        check(c.visible === undefined && c.actor === undefined && c.figure === undefined)
      }
      const visible = bool(c.visible ?? chair.visible)
      const actor = visible ? (c.actor ?? chair.actor) : ''
      check(typeof actor === 'string')
      if (actor) check(child(r, actor).stage, 'יש לבחור שחקן שנמצא על הבמה')
      d.chair = {
        visible,
        actor,
        figure: visible && bool(c.figure ?? chair.figure ?? false),
        name: string(c.name ?? chair.name, 48, true),
        x: num(c.x ?? chair.x),
        y: num(c.y ?? chair.y),
      }
      d.chairRequest = null
      return
    }
    if (action === 'chairNear') {
      check(
        !p.isHost &&
          d.stageOpen &&
          !d.activityPaused &&
          p.stage &&
          d.chair.visible &&
          d.chair.actor === p.id,
      )
      privilege('move')
      check(d.movement !== 'locked')
      d.positions[p.id] = [d.chair.x > 50 ? d.chair.x - 22 : d.chair.x + 22, d.chair.y]
      return
    }
    if (action === 'chairRequest') {
      check(
        !p.isHost &&
          d.stageOpen &&
          !d.activityPaused &&
          p.stage &&
          d.chair.visible &&
          d.chair.actor === p.id &&
          !d.chairRequest,
      )
      const kind = choice(c.kind, ['name', 'swap', 'return'] as const)
      if (kind === 'swap') check(d.movement !== 'locked' && permitted(d, p.id, 'move'))
      d.chairRequest = {
        kind,
        id: p.id,
        ref: randomUUID(),
        name: kind === 'name' ? string(c.name, 48) : '',
      }
      return
    }
    if (action === 'respondChair') {
      const request = d.chairRequest
      check(request && request.ref === c.ref && (p.isHost || p.id === request.id))
      if (!bool(c.value)) {
        d.chairRequest = null
        return
      }
      host(p)
      const actor = child(r, request.id)
      check(
        d.stageOpen && !d.activityPaused && d.chair.visible && actor.stage && actor.id === d.chair.actor,
      )
      if (request.kind === 'name') d.chair.name = request.name
      else if (request.kind === 'swap') {
        check(d.movement !== 'locked' && permitted(d, actor.id, 'move'))
        const [x, y] = d.positions[actor.id] ?? [d.chair.x > 50 ? 28 : 72, 60]
        d.positions[actor.id] = [d.chair.x, d.chair.y]
        d.chair.x = x
        d.chair.y = y
      } else if (d.lead === actor.id) {
        this.activity(r, actor, { action: 'roleBreak', value: true })
        d.chair.actor = ''
      } else {
        this.activity(r, actor, { action: 'declineRole' })
        if (d.cast.length) d.activityPaused = true
      }
      d.chairRequest = null
      return
    }
    if (
      [
        'prop',
        'editProp',
        'removeProp',
        'clearProps',
        'drawing',
        'removeMark',
        'appendInk',
        'undoInk',
        'offerInk',
        'dismissInk',
        'acceptInk',
        'transformInk',
        'backdropPolicy',
      ].includes(action)
    ) {
      this.creative(r, p, c)
      return
    }
    this.activity(r, p, c)
  }
  private activity(r: Room, p: Persona, c: Cmd) {
    const d = this.data,
      action = c.action
    const role = (value: unknown) => string(value, 48)
    const assigned = (id: unknown) => {
      const entry = d.cast.find((q) => q.id === id)
      check(entry, 'נדרש שחקן פעיל')
      return entry
    }
    const sync = () => {
      // Being on stage is voluntary for each facilitator. A supporting role exists
      // only while a participant owns the story. Staff never occupy a child seat.
      if (!d.cast.length) return
      for (const id of d.stageHostIds) {
        if (d.cast.some(a => a.id === id)) continue
        d.cast.push({ id, role: '' })
        d.originalCast.push({ id, role: '' })
      }
      for (const entry of d.cast) {
        const q = get(r, entry.id, true)
        q.role = roleLabel(d, entry)
        q.stage = !q.isHost
      }
    }
    if (action === 'stageLead') {
      host(p)
      check(d.stageOpen && !d.activityPaused)
      const id = child(r, assigned(c.id).id).id
      check(permitted(d, id, 'role'))
      if (d.lead !== id) {
        changeLead(d, id)
        sync()
      }
      return
    }
    if (action === 'stageActor') {
      const entering = bool(c.value)
      check(d.stageOpen && d.phase === 'stage' && (p.isHost || p.id === c.id))
      // Each facilitator can join independently of the children's roles.
      // Presence on stage never transfers supervision or story leadership.
      if (p.isHost && c.id === p.id) {
        check(!d.activityPaused)
        if (d.double?.id === p.id) {
          check(!entering, 'יש לסיים את הכפיל לפני הצטרפות לתפקיד')
          clearDouble(d)
        }
        if (!entering) return leaveHostStage(r, d, p)
        if (!d.stageHostIds.includes(p.id)) d.stageHostIds.push(p.id)
        delete d.positions[p.id]
        delete d.poses[p.id]
        sync()
        return
      }
      if (entering) {
        const actor = child(r, c.id)
        const id = actor.id
        if (!p.isHost) {
          requirePermission(d, p, 'move')
          check(d.movement !== 'locked')
        }
        check(permitted(d, id, 'role'), 'נדרשת הרשאת השתתפות בתפקידים')
        check(!d.activityPaused && !d.swap && !actor.stage && !body(d, id) && d.double?.id !== id)
        check(!d.roleInvites.some((offer) => offer.id === id), 'יש להשיב להצעת התפקיד תחילה')
        if (!d.cast.length) {
          check(![...r.members.values()].some((q) => q.stage), 'יש לסיים את התרגיל הקודם')
          changeLead(d, id)
          r.exercise = true
        }
        d.sceneReady = false
        d.cast.push({ id, role: '' })
        d.originalCast.push({ id, role: '' })
        delete d.positions[id]
        delete d.poses[id]
        sync()
        return
      }
      // A participant may always return to the audience, even after permission
      // to move was revoked. A change of lead must invalidate delegated access.
      const id = assigned(c.id).id
      check(!d.stageHostIds.includes(id))
      if (id === d.lead) {
        const next = d.cast.find((a) => {
          const member = r.members.get(a.id)
          return a.id !== id && member?.online && !member.isHost && member.membership === 'admitted' && permitted(d, a.id, 'role')
        })
        if (!next) {
          clearActivity(r)
          d.positions = {}
          d.poses = {}
          return
        }
        changeLead(d, next.id)
      }
      seatActor(r, d, id)
      return
    }
    if (action === 'launch') {
      host(p)
      check(!d.cast.length, 'יש לסיים את הפעילות הנוכחית')
      check(Array.isArray(c.cast) && c.cast.length >= 1 && c.cast.length <= 30, 'יש לבחור משתתפים')
      const cast: Role[] = c.cast.map((entry) => {
        check(obj(entry))
        const q = entry.id === p.id ? p : child(r, entry.id)
        check(q.isHost || permitted(d, q.id, 'role'), 'השתתפות בתפקידים חסומה עבור אחד המשתתפים')
        return { id: q.id, role: role(entry.role) }
      })
      const ids = new Set(cast.map((q) => q.id))
      check(
        ids.size === cast.length && typeof c.lead === 'string' && ids.has(c.lead) && c.lead !== p.id,
        'יש לבחור משתתף ראשי ותפקיד אחד בכל דמות',
      )
      clearActivity(r)
      resetWarmup(d)
      d.question = ''
      d.phase = 'stage'
      d.stageOpen = true
      d.centerId = ''
      d.lead = c.lead
      if (ids.has(p.id) && !d.stageHostIds.includes(p.id)) d.stageHostIds.push(p.id)
      d.cast = cast
      d.originalCast = cast.map((q) => ({ ...q }))
      d.poses = {}
      d.positions = {}
      d.turn = ''
      r.exercise = true
      sync()
      return
    }
    if (action === 'declineRole' && !d.cast.length) {
      check(!p.isHost && p.stage && (c.id === undefined || c.id === p.id))
      if (r.exercise) {
        clearActivity(r)
        d.positions = {}
        d.poses = {}
      } else this.seatManualActor(p)
      return
    }
    if (action === 'offerRole') {
      host(p)
      check(!d.activityPaused && !d.swap && d.stageOpen && d.cast.length)
      const q = child(r, c.id)
      check(
        permitted(d, q.id, 'role') && q.id !== d.double?.id && !d.roleInvites.some((a) => a.id === q.id),
      )
      const label = role(c.role)
      if (q.simulated) {
        this.activity(
          r,
          p,
          d.cast.some((a) => a.id === q.id)
            ? { action: 'role', id: q.id, value: label }
            : { action: 'addActor', id: q.id, role: label },
        )
      } else {
        d.roleInvites.push({
          id: q.id,
          role: label,
          ref: randomUUID(),
          approved: true,
          accepted: false,
          byHost: true,
        })
        d.sceneReady = false
      }
      return
    }
    check(d.cast.length, 'אין פעילות תפקידים פעילה')
    if (action === 'leadDirecting') {
      host(p)
      const enable = bool(c.value)
      if (!enable) revokeDirection(d)
      else {
        check(c.id === d.lead && !d.activityPaused && d.stageOpen && permitted(d, d.lead, 'role'))
        child(r, d.lead)
        d.leadDirecting = true
      }
      return
    }
    if (action === 'roleBreak') {
      assigned(p.id)
      check(c.id === undefined || c.id === p.id)
      const pause = bool(c.value)
      if (pause) {
        if (!d.pausedBy.includes(p.id)) d.pausedBy.push(p.id)
        d.activityPaused = true
        d.roleInvites = []
        d.swap = null
      } else d.pausedBy = d.pausedBy.filter((id) => id !== p.id)
      return
    }
    if (action === 'preapproveRoles') {
      host(p)
      check(directing(d, d.lead) && c.lead === d.lead)
      d.preapproveRoles = bool(c.value)
      if (!d.preapproveRoles) d.roleInvites = d.roleInvites.filter((q) => q.byHost)
      return
    }
    if (action === 'moveConsent') {
      check(assistant(d, p.id) && c.lead === d.lead && (c.id === undefined || c.id === p.id))
      if (bool(c.value)) {
        check(directing(d, d.lead) && permitted(d, p.id, 'role') && permitted(d, d.lead, 'move'))
        if (!d.moveConsent.includes(p.id)) d.moveConsent.push(p.id)
      } else d.moveConsent = d.moveConsent.filter((id) => id !== p.id)
      return
    }
    if (action === 'artConsent') {
      check(assistant(d, p.id) && (c.id === undefined || c.id === p.id))
      if (bool(c.value)) {
        check(
          directing(d, d.lead) &&
            permitted(d, p.id, 'role') &&
            (c.lead === undefined || c.lead === d.lead),
        )
        if (!d.artConsent.includes(p.id)) d.artConsent.push(p.id)
      } else d.artConsent = d.artConsent.filter((id) => id !== p.id)
      return
    }
    if (action === 'cancelRole') {
      check(p.isHost || p.id === d.lead)
      check(d.roleInvites.some((q) => q.id === c.id && q.ref === c.ref && (p.isHost || !q.byHost)))
      d.roleInvites = d.roleInvites.filter((q) => q.id !== c.id)
      return
    }
    if (action === 'respondRole' || action === 'approveRole') {
      const offer = d.roleInvites.find((q) => q.ref === c.ref)
      check(offer, 'ההצעה כבר אינה בתוקף')
      const actor = child(r, offer.id)
      if (action === 'respondRole') {
        check(p.id === offer.id)
        if (!bool(c.value)) {
          d.roleInvites = d.roleInvites.filter((q) => q.ref !== offer.ref)
          return
        }
        check(!offer.accepted)
      } else {
        host(p)
        check(!offer.approved)
      }
      check(
        !d.activityPaused &&
          (offer.byHost || directing(d, d.lead)) &&
          permitted(d, actor.id, 'role') &&
          !d.swap &&
          d.double?.id !== actor.id,
      )
      child(r, d.lead)
      if (action === 'approveRole') offer.approved = true
      else offer.accepted = true
      if (offer.accepted && offer.approved) {
        const current = d.cast.find((q) => q.id === actor.id)
        if (current) current.role = offer.role
        else {
          const slot = { id: actor.id, role: offer.role }
          d.cast.push(slot)
          d.originalCast.push({ ...slot })
          delete d.positions[actor.id]
          delete d.poses[actor.id]
        }
        actor.stage = true
        actor.role = offer.role
        d.roleInvites = d.roleInvites.filter((q) => q.ref !== offer.ref)
        d.sceneReady = false
      }
      return
    }
    if (action === 'inviteActor') {
      check(directing(d, p.id) && !d.swap)
      const id = child(r, c.id).id
      check(id !== d.lead && id !== d.double?.id && permitted(d, id, 'role'))
      check(!d.roleInvites.some((q) => q.id === id), 'כבר יש הצעה פתוחה למשתתף הזה')
      const simulated = child(r, id).simulated
      const offer = {
        id,
        role: role(c.role),
        ref: randomUUID(),
        approved: d.preapproveRoles,
        accepted: simulated && !d.preapproveRoles,
      }
      d.roleInvites.push(offer)
      if (offer.approved && simulated)
        this.activity(r, child(r, id), { action: 'respondRole', ref: offer.ref, value: true })
      d.sceneReady = false
      return
    }
    if (action === 'pauseActivity') {
      host(p)
      const paused = bool(c.value)
      if (!paused) check(!d.pausedBy.length, 'יש להמתין למשתתפים שביקשו הפסקה או להחליף אותם')
      if (!paused)
        check(
          d.cast.every((x) => {
            const actor = r.members.get(x.id)
            return actor?.membership === 'admitted' && actor.online
          }),
          'יש להחזיר או להסיר שחקן שהתנתק',
        )
      d.activityPaused = paused
      return
    }
    if (action === 'endActivity') {
      host(p)
      const close = choice(c.value, ['stage', 'circle']) === 'circle'
      clearActivity(r, close)
      d.positions = {}
      d.poses = {}
      return
    }
    if (action === 'replaceActor') {
      host(p)
      const slot = assigned(c.id),
        previous = slot.id,
        next = child(r, c.next)
      check(!d.stageHostIds.includes(previous))
      check(
        !d.cast.some((x) => x.id === next.id) &&
          next.id !== d.double?.id &&
          permitted(d, next.id, 'role'),
        'יש לבחור משתתף פנוי עם הרשאת תפקיד',
      )
      const old = r.members.get(previous)
      if (old) {
        old.stage = false
        old.role = ''
        old.size = 1
      }
      next.stage = true
      next.size = 1
      transferRoleArt(d, new Map([[previous, next.id]]))
      slot.id = next.id
      const original = d.originalCast.find((x) => x.id === previous)
      if (original) original.id = next.id
      if (d.lead === previous) {
        revokeDirection(d)
        d.lead = next.id
      }
      sync()
      d.swap = null
      clearDouble(d)
      releaseActor(d, previous)
      delete d.positions[next.id]
      delete d.poses[next.id]
      return
    }
    if (action === 'removeActor' || action === 'declineRole') {
      if (action === 'removeActor') host(p)
      else {
        check(c.id === undefined || c.id === p.id)
        if (p.id === d.lead) {
          clearActivity(r)
          d.positions = {}
          d.poses = {}
          return
        }
      }
      const q = assigned(action === 'removeActor' ? c.id : p.id)
      check(q.id !== d.lead, 'להחלפת מספר הסיפור יש לסיים את הפעילות')
      if (q.id === p.id && p.isHost) return leaveHostStage(r, d, p)
      check(!d.stageHostIds.includes(q.id))
      seatActor(r, d, q.id)
      return
    }
    if (['approveSwap', 'acceptSwap', 'cancelSwap'].includes(String(action)))
      check(d.swap && c.ref === d.swap.ref, 'בקשת ההחלפה כבר אינה בתוקף')
    if (['approveDouble', 'acceptDouble', 'stopDouble', 'doubleBody'].includes(String(action)))
      check(d.double && c.ref === d.double.ref, 'בקשת הכפיל כבר אינה בתוקף')
    if (action === 'cancelSwap') {
      check(d.swap && (p.isHost || [d.swap.from, d.swap.to].includes(p.id)))
      d.swap = null
      return
    }
    if (action === 'stopDouble') {
      check(d.double && (p.isHost || [d.double.id, d.double.target].includes(p.id)))
      clearDouble(d)
      return
    }
    check(!d.activityPaused, 'הפעילות מושהית')
    if (action === 'addActor') {
      host(p)
      const id = child(r, c.id).id
      check(!d.cast.some((a) => a.id === id) && d.double?.id !== id && permitted(d, id, 'role'))
      const actor = { id, role: role(c.role) }
      d.roleInvites = d.roleInvites.filter((q) => q.id !== id)
      delete d.positions[id]
      delete d.poses[id]
      d.cast.push(actor)
      d.originalCast.push({ ...actor })
      sync()
      return
    }
    if (action === 'role') {
      host(p)
      const q = assigned(c.id)
      if (q.id !== p.id) child(r, q.id, true)
      q.role = role(c.value)
      d.roleInvites = d.roleInvites.filter((a) => a.id !== q.id)
      d.swap = null
      sync()
      return
    }
    // Each slot identifies a character and its place, including unnamed roles.
    const roleOrder = () =>
      [...d.cast].sort(
        (a, b) => (a.slot ?? Number.MAX_SAFE_INTEGER) - (b.slot ?? Number.MAX_SAFE_INTEGER),
      )
    if (action === 'restoreRoles') {
      host(p)
      transferRoleState(r, new Map(roleOrder().map((actor, i) => [actor.id, d.originalCast[i]?.id ?? actor.id])))
      d.cast = d.originalCast.map((q) => ({ ...q }))
      d.roleInvites = []
      d.swap = null
      sync()
      return
    }
    // A facilitator directing the stage is a distinct action from proposing
    // a pairing. Participant proposals still require the other party's reply.
    const immediate = c.immediate === true
    if (immediate) {
      host(p)
      check((action === 'swap' || action === 'double') && c.asRequest !== true && d.stageOpen)
    }
    const pendingFor = (ids: string[]) => ids.filter((id) => {
      const actor = get(r, id)
      return id !== p.id && !actor.simulated && (!immediate || actor.isHost)
    })
    const accept = (offer: Director['swap'] | Director['double']) => {
      check(offer && offer.pendingIds.includes(p.id))
      offer.pendingIds = offer.pendingIds.filter((id) => id !== p.id)
      offer.accepted = offer.pendingIds.length === 0
    }
    // A facilitator may leave their own supporting part for a double. Do this
    // only once the invited facilitator agrees, never on the child's request.
    const activateHostDouble = () => {
      if (!d.double?.accepted || !d.double.approved) return
      const actor = get(r, d.double.id)
      if (actor.isHost && d.stageHostIds.includes(actor.id)) leaveHostStage(r, d, actor)
    }
    if (action === 'swap') {
      const from = assigned(c.from).id,
        to = assigned(c.to).id
      check(!d.swap && from !== to && (p.isHost || p.id === from))
      check(d.double?.id !== from && d.double?.id !== to, 'יש להשיב תחילה לבקשת הכפיל')
      check(permitted(d, from, 'swap') && permitted(d, to, 'swap'), 'חילוף תפקידים אינו מותר כרגע')
      const pendingIds = pendingFor([from, to])
      d.swap = {
        pendingIds,
        ref: randomUUID(),
        from,
        to,
        approved: p.isHost && c.asRequest !== true,
        accepted: !pendingIds.length,
      }
      d.roleInvites = []
    } else if (action === 'approveSwap') {
      host(p)
      check(d.swap && !d.swap.approved, 'בקשת ההחלפה כבר אושרה או שאינה פעילה')
      if (d.swap.pendingIds.includes(p.id)) accept(d.swap)
      d.swap.approved = true
    } else if (action === 'acceptSwap') {
      accept(d.swap)
    } else if (action === 'double') {
      const actor = get(r, c.id)
      const target = assigned(c.target).id
      const requestedHost = actor.isHost && !p.isHost
      const invitedByLead = !actor.isHost && !p.isHost && p.id !== actor.id
      if (actor.isHost) {
        check(d.stageOpen && d.phase === 'stage' && !d.swap && !d.double)
        child(r, target)
        check(p.isHost ? actor.id === p.id : target === p.id && permitted(d, p.id, 'double'))
      }
      if (invitedByLead) {
        // A delegated lead may invite someone to their own side only. The
        // invitation does not grant control over the other person's avatar.
        check(directing(d, p.id) && target === p.id && permitted(d, p.id, 'double'))
        check(d.phase === 'stage' && !d.swap && !actor.stage &&
          !d.roleInvites.some((q) => q.id === actor.id) && permitted(d, actor.id, 'double'),
          'כרגע אי אפשר להזמין את המשתתף הזה ככפיל')
      }
      check(
        !d.double && (actor.isHost || (!body(d, actor.id) && permitted(d, actor.id, 'double'))),
      )
      // The lead or movement permission may change while a pointer is held.
      if (c.atLead === true) {
        check(d.stageOpen && d.phase === 'stage' && d.lead === target && !d.swap && !actor.stage)
        check(!d.roleInvites.some((offer) => offer.id === actor.id))
        if (!p.isHost) {
          requirePermission(d, p, 'move')
          check(d.movement !== 'locked')
        }
      }
      const pendingIds = pendingFor([actor.id, target])
      d.double = {
        ...(invitedByLead && { invitedByLead: true }),
        ...(requestedHost && { requestedHost: true }),
        pendingIds,
        ref: randomUUID(),
        id: actor.id,
        target,
        approved: p.isHost && c.asRequest !== true,
        accepted: !pendingIds.length,
        body: invitedByLead || requestedHost || bool(c.body ?? true),
      }
      d.roleInvites = d.roleInvites.filter((q) => q.id !== actor.id)
      activateHostDouble()
      return
    } else if (action === 'approveDouble') {
      host(p)
      check(d.double && !d.double.approved, 'בקשת הכפיל כבר אושרה או שאינה פעילה')
      if (d.double.pendingIds.includes(p.id)) accept(d.double)
      d.double.approved = true
      activateHostDouble()
      return
    } else if (action === 'acceptDouble') {
      check(!(d.double?.invitedByLead || d.double?.requestedHost) || d.double.approved)
      accept(d.double)
      activateHostDouble()
      return
    } else if (action === 'doubleBody') {
      host(p)
      check(d.double)
      d.double.body = bool(c.value)
      if (!d.double.body) removeDecor(d, d.double.id)
      return
    } else check(false, 'פעולה לא מוכרת')
    if (d.swap?.accepted && d.swap.approved) {
      const a = assigned(d.swap.from),
        b = assigned(d.swap.to)
      const before = roleOrder()
      const after = before.map((actor) => (actor === a ? b : actor === b ? a : actor))
      transferRoleState(r, new Map([[a.id, b.id], [b.id, a.id]]))
      after.forEach((actor, i) => {
        actor.slot = i
      })
      ;[a.role, b.role] = [b.role, a.role]
      d.swap = null
      sync()
    }
  }
  private creative(r: Room, p: Persona, c: Cmd) {
    const d = this.data
    check(d.stageOpen && !d.activityPaused, 'הבמה סגורה או הפעילות מושהית')
    const shared = (id: string) => directing(d, p.id) && assistant(d, id) && d.artConsent.includes(id)
    // Manual rehearsal uses staged members instead of cast entries. A double
    // in a directed scene has no part to exchange.
    const hasPart = (id: string) => d.cast.length
      ? d.cast.some((q) => q.id === id)
      : !!r.members.get(id)?.stage
    const targetId = (v: unknown) => {
      if (v === '' || v === undefined) return ''
      if (p.isHost && v === p.id && d.stageHostIds.includes(p.id)) return p.id
      const id = child(r, v).id
      check(body(d, id) || (r.members.get(id)?.stage && !d.cast.length), 'נדרשת דמות גוף על הבמה')
      check(p.isHost || p.id === id || shared(id))
      return id
    }
    if (c.action === 'backdropPolicy') {
      host(p)
      const key = choice(c.key, ['backdropLocked', 'guestUploads', 'creationPaused'] as const)
      d[key] = bool(c.value)
      d.backdropRev++
      return
    }
    if (c.action === 'acceptInk' || c.action === 'dismissInk') {
      const offer = d.artOffers.find((q) => q.id === c.id)
      check(offer && (p.isHost || p.id === offer.author))
      if (c.action === 'acceptInk') {
        host(p)
        check(offer.mayPublish && permitted(d, offer.author, 'draw'), 'לא ניתן אישור לשילוב בבמה')
        const selected = offer.strokes.filter(
          (line) => c.group === undefined || (line.group ?? 'legacy') === c.group,
        )
        check(selected.length, 'הציור אינו זמין')
        const visible = d.drawings.find((q) => !q.target)?.strokes ?? []
        check(visible.length + selected.length <= 128, 'אין מספיק מקום על הבמה')
        d.drawings = [
          ...d.drawings.filter((q) => q.target),
          { target: '', strokes: [...visible, ...selected] },
        ]
        // Consume only the approved subset. A second facilitator cannot merge
        // a previous selection twice, even from a still-visible preview.
        if (selected.length !== offer.strokes.length) {
          offer.strokes = offer.strokes.filter((line) => !selected.includes(line))
          offer.id = randomUUID()
          return
        }
      }
      d.artOffers = d.artOffers.filter((q) => q !== offer)
      return
    }
    if (c.action === 'removeMark' || c.action === 'undoInk' || c.action === 'transformInk') {
      requirePermission(d, p, 'draw')
      const target = c.action === 'removeMark' ? '' : targetId(c.target)
      const drawing = d.drawings.find((q) => q.target === target)
      check(drawing)
      const mine = drawing.strokes.filter((line) => line.author === p.id)
      if (c.action === 'transformInk') {
        const group = mine.filter((line) => (line.group ?? 'legacy') === c.group)
        check(
          group.length &&
            isDeepStrictEqual(
              c.base,
              group.map((line) => line.id),
            ),
          'הציור השתנה',
        )
        const scale = num(c.scale, 0.25, 3)
        const rotation = num(c.rotation, -180, 180)
        for (const line of group) Object.assign(line, { scale, rotation, id: randomUUID() })
        return
      }
      const mark = drawing.strokes.find((line) => line.id === c.id)
      // A legacy scenery draft needs background permission. An independent
      // contribution stays removable by its artist even with the backdrop locked.
      if (c.action === 'removeMark' && !mark?.independent) requirePermission(d, p, 'background')
      check(
        mark &&
          (c.action === 'undoInk'
            ? mark === mine.at(-1)
            : mark.tool !== 'eraser' && (p.isHost || mark.author === p.id)),
      )
      drawing.strokes = removeLine(drawing.strokes, mark)
      if (!drawing.strokes.length) d.drawings = d.drawings.filter((q) => q !== drawing)
      return
    }
    if (c.action === 'drawing' || c.action === 'appendInk' || c.action === 'offerInk') {
      requirePermission(d, p, 'draw')
      const target = targetId(c.target)
      const append = c.action !== 'drawing'
      check(typeof c.target === 'string')
      // Legacy full drafts still need backdrop permission; independent lines do not.
      if (!append && !target) requirePermission(d, p, 'background')
      check(Array.isArray(c.strokes) && c.strokes.length <= 32, 'ניתן לצייר עד 32 קווים בטיוטה')
      const previous = d.drawings.find((q) => q.target === target)?.strokes ?? []
      const remaining = new Map(previous.map((line) => [line.id, line]))
      if (!append && c.base !== undefined)
        check(
          isDeepStrictEqual(
            c.base,
            previous.map((line) => line.id),
          ),
          'הציור השתנה. יש לטעון את הגרסה העדכנית.',
        )
      if (append) check(c.strokes.length > 0)
      const roleTarget = hasPart(target)
      let points = 0
      const strokes: DrawStroke[] = c.strokes.map((entry) => {
        check(
          obj(entry) &&
            Array.isArray(entry.points) &&
            entry.points.length >= 1 &&
            entry.points.length <= 36,
        )
        points += entry.points.length
        check(points <= 900, 'הציור מפורט מדי')
        if (entry.group !== undefined)
          check(typeof entry.group === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(entry.group))
        if (entry.followsRole !== undefined)
          check(roleTarget && typeof entry.followsRole === 'boolean')
        const line: DrawStroke = {
          ...(roleTarget ? { followsRole: entry.followsRole !== false } : {}),
          ...(typeof entry.group === 'string' ? { group: entry.group } : {}),
          ...(entry.scale !== undefined ? { scale: num(entry.scale, 0.25, 3) } : {}),
          ...(entry.rotation !== undefined ? { rotation: num(entry.rotation, -180, 180) } : {}),
          tool: choice(entry.tool, ['brush', 'eraser', 'rect', 'oval', 'line'] as const),
          color: color(entry.color),
          width: num(entry.width, 1, 14),
          points: entry.points.map((pt: unknown): [number, number] => {
            check(Array.isArray(pt) && pt.length === 2)
            return [num(pt[0]), num(pt[1])]
          }),
        }
        const old = !append && typeof entry.id === 'string' ? remaining.get(entry.id) : undefined
        check(entry.id === undefined || old, 'הציור השתנה. יש לטעון את הגרסה העדכנית.')
        if (old) remaining.delete(old.id)
        const next = {
          ...line,
          id: old?.id ?? randomUUID(),
          author: old?.author ?? p.id,
          ...(append || old?.independent ? { independent: true as const } : {}),
          ...(old?.pivot ? { pivot: old.pivot } : {}),
        }
        if (old && !isDeepStrictEqual(next, old)) {
          check((p.isHost || old.author === p.id) && c.base !== undefined)
          next.id = randomUUID()
        }
        return next
      })
      if (c.action === 'offerInk') {
        check(!target && !p.isHost)
        const mayPublish = c.mayPublish === undefined ? false : bool(c.mayPublish)
        d.artOffers = [
          ...d.artOffers.filter((q) => q.author !== p.id),
          { id: randomUUID(), author: p.id, strokes, mayPublish },
        ]
        return
      }
      if (!append && (!p.isHost || c.base === undefined)) {
        check(
          [...remaining.values()].every((s) => s.author === p.id),
          'אפשר להסיר רק ציורים שלך',
        )
        const others = (lines: DrawStroke[]) =>
          lines.filter((line) => line.author !== p.id).map((line) => line.id)
        check(isDeepStrictEqual(others(previous), others(strokes)), 'אין לשנות את הסדר של ציורים אחרים')
      }
      const next = append ? [...previous, ...strokes] : strokes
      check(next.length <= 128, 'אין מספיק מקום לציור נוסף')
      d.drawings = d.drawings.filter((v) => v.target !== target)
      if (next.length) d.drawings.push({ target, strokes: next })
      return
    }
    requirePermission(d, p, 'props')
    if (c.action === 'clearProps') {
      host(p)
      check(
        isDeepStrictEqual(
          c.base,
          d.props.map((item) => [item.id, item.rev]),
        ),
        'רשימת האביזרים השתנתה. בדקו אותה לפני הניקוי.',
      )
      d.props = []
      return
    }
    const prev = d.props.find((q) => q.id === c.id)
    if (c.action !== 'prop') {
      check(
        prev &&
          (!d.stageHostIds.includes(prev.target) || prev.target === p.id) &&
          (p.isHost ||
            prev.target === p.id ||
            (prev.owner === p.id && (!prev.target || shared(prev.target)))),
      )
      check((c.rev ?? 0) === prev.rev, 'האביזר השתנה. בחרו בו שוב.')
      check(!prev.locked || p.isHost, 'האביזר נעול')
      if (c.action === 'removeProp') {
        d.props = d.props.filter((q) => q.id !== c.id)
        return
      }
    } else check(!prev && d.props.length < 64, 'אין אפשרות להוסיף אביזר')
    const target = targetId(c.target ?? prev?.target)
    if (!p.isHost && target !== p.id && target && prev) check(prev.owner === p.id)
    if (c.locked !== undefined) host(p)
    const inCast = hasPart(target)
    const scope = target
      ? choice(c.scope ?? (inCast && prev?.scope !== 'personal' ? 'role' : 'personal'), ['role', 'personal'] as const)
      : 'scene'
    if (scope === 'role') check(inCast)
    const next: Prop = {
      scope,
      rev: prev ? prev.rev + 1 : 0,
      locked: c.locked === undefined ? (prev?.locked ?? false) : bool(c.locked),
      id: prev?.id ?? randomUUID(),
      owner: prev?.owner ?? p.id,
      target,
      kind: choice(c.kind ?? prev?.kind, [
        'cloth',
        'crown',
        'hat',
        'wand',
        'balloon',
        'ball',
        'star',
        'scarf',
        'flower',
        'bag',
        'book',
        'umbrella',
        'heart',
        'cube',
        'seat',
      ]),
      x: num(c.x ?? prev?.x ?? 50),
      y: num(c.y ?? prev?.y ?? 50),
      rotation: num(c.rotation ?? prev?.rotation ?? 0, -180, 180),
      scale: num(c.scale ?? prev?.scale ?? 1, 0.5, 2),
      opacity: num(c.opacity ?? prev?.opacity ?? 1, 0.4, 1),
      color: color(c.color ?? prev?.color ?? '#365e66'),
      label: string(c.label ?? prev?.label ?? '', 36, true),
    }
    if (prev) Object.assign(prev, next)
    else d.props.push(next)
  }
}
