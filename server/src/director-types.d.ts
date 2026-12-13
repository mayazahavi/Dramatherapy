export type Permission = [
  'move',
  'role',
  'swap',
  'double',
  'size',
  'props',
  'draw',
  'background',
  'warmup',
][number]
export type Permissions = Record<Permission, boolean>
export type Phase = 'open' | 'checkin' | 'warmup' | 'stage' | 'sharing'
export type Movement = 'guided' | 'free' | 'locked'
export type Warmup = 'ball' | 'object' | 'theatre' | 'motion'
export type Role = { id: string; role: string; slot?: number }
export type DrawStroke = {
  id?: string
  author?: string
  pivot?: [number, number]
  group?: string
  scale?: number
  rotation?: number
  tool: 'brush' | 'eraser' | 'rect' | 'oval' | 'line'
  color: string
  width: number
  points: [number, number][]
}
export type Drawing = { target: string; strokes: DrawStroke[] }
export type Prop = {
  target: string
  id: string
  kind: string
  x: number
  y: number
  scale: number
  color: string
  owner: string
  label: string
  rotation: number
}
export type Director = {
  title: string
  duration: number
  hosts: 1 | 2
  startsAt: string
  capacity: number
  startedAt: number | null
  primaryId: string
  canEnd: boolean
  permissions: Permissions
  original: Permissions
  overrides: Record<string, Partial<Permissions>>
  phase: Phase
  stageOpen: boolean
  centerId: string
  movement: Movement
  question: string
  hands: string[]
  handEnabled: boolean
  skipId: string
  expressionEnabled: boolean
  expressions: Record<string, string>
  object: string
  objectLook: {
    shape: 'auto' | 'ball' | 'star' | 'heart' | 'cube'
    color: string
    size: 0.75 | 1 | 1.25
  }
  passTargets: string[]
  turn: string
  warmup: Warmup
  instruction: string
  pass: 'guided' | 'free'
  warmupPaused: boolean
  poses: Record<string, string>
  motionFaces: Record<string, string>
  lead: string
  leadDirecting: boolean
  roleInvites: (Role & { ref: string; approved: boolean; accepted: boolean })[]
  sceneReady: boolean
  pausedBy: string[]
  artConsent: string[]
  cast: Role[]
  originalCast: Role[]
  activityPaused: boolean
  // View-only availability flags. Pending request identities are private.
  swapBusy?: boolean
  doubleBusy?: boolean
  swap: { ref: string; from: string; to: string; approved: boolean; accepted: boolean } | null
  double: {
    ref: string
    id: string
    target: string
    approved: boolean
    accepted: boolean
    body: boolean
  } | null
  chair: { visible: boolean; name: string; x: number; y: number; actor: string }
  chairRequest: { id: string; ref: string; kind: 'swap' | 'name' | 'return'; name: string } | null
  drawings: Drawing[]
  props: Prop[]
  positions: Record<string, [number, number]>
  avStops: { camera: number; mic: number }
  avRequest: { device: 'camera' | 'mic'; on: boolean; at: number } | null
}
