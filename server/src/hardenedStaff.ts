// Optional isolated HTTPS trial: no writes to the existing read-only staff registry.
// Operator provisions a different RFC 6238 secret for every existing account.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

type Env = Record<string, string | undefined>
type Credential = Record<string, unknown>
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const period = 30_000
function digest(value: string) {
  return createHash('sha256').update(value).digest()
}
function normalized(value: unknown) {
  return typeof value === 'string' && value.length <= 254
    ? value.trim().normalize('NFKC').toLowerCase() : ''
}
function decodeSeed(seed: string) {
  if (!/^[A-Z2-7]{32}$/.test(seed)) throw Error('Invalid TOTP seed configuration')
  let bits = 0, value = 0
  const bytes: number[] = []
  for (const char of seed) {
    value = (value << 5) | alphabet.indexOf(char)
    bits += 5
    if (bits >= 8) {
      bits -= 8
      bytes.push((value >>> bits) & 255)
      value &= (1 << bits) - 1
    }
  }
  return Buffer.from(bytes)
}
export function totpCode(seed: Buffer, step: number) {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const mac = createHmac('sha1', seed).update(counter).digest()
  return String((mac.readUInt32BE(mac[mac.length - 1] & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

export class HardenedStaff {
  private readonly accessDigest: Buffer
  private readonly seeds = new Map<string, Buffer>()
  private readonly used = new Map<string, number>()
  private readonly attempts = new Map<string, number[]>()
  private readonly global: number[] = []
  private readonly startupStep: number
  constructor(key: string, seedsJson: string, private readonly now = Date.now) {
    // 32 random bytes encoded as unpadded base64url, not a memorable password.
    if (!/^[A-Za-z0-9_-]{43}$/.test(key) || Buffer.from(key, 'base64url').toString('base64url') !== key)
      throw Error('SITE_ACCESS_KEY must be a 32-byte base64url secret')
    this.accessDigest = digest(key)
    let values: unknown
    try { values = JSON.parse(seedsJson) } catch { throw Error('Invalid STAFF_TOTP_SEEDS JSON') }
    if (!values || typeof values !== 'object' || Array.isArray(values))
      throw Error('STAFF_TOTP_SEEDS must be a JSON object')
    const entries = Object.entries(values)
    if (!entries.length || entries.length > 128) throw Error('Invalid TOTP account count')
    const seen = new Set<string>()
    for (const [user, value] of entries) {
      const name = normalized(user)
      if (!name || name !== user || this.seeds.has(name) || typeof value !== 'string' || seen.has(value))
        throw Error('Use distinct TOTP seeds and canonical staff account names')
      this.seeds.set(name, decodeSeed(value))
      seen.add(value)
    }
    this.startupStep = Math.floor(now() / period)
  }
  private budget(user: string) {
    const now = this.now()
    const account = this.seeds.has(user) ? user : ''
    const times = this.attempts.get(account) ?? []
    while (times.length && times[0] <= now - 60_000) times.shift()
    while (this.global.length && this.global[0] <= now - 60_000) this.global.shift()
    if (times.length >= 5 || this.global.length >= 30) throw Error('יותר מדי ניסיונות. נסו שוב בעוד דקה')
    times.push(now)
    this.global.push(now)
    this.attempts.set(account, times)
  }
  async authenticate(input: unknown, verifyPassword: (input: unknown) => Promise<string | null>) {
    const c: Credential = input && typeof input === 'object' ? input as Credential : {}
    const user = normalized(c.username)
    this.budget(user) // bounded configured-account buckets; no trust in forwarded IP headers
    const key = typeof c.siteKey === 'string' && c.siteKey.length === 43 ? c.siteKey : ''
    if (!timingSafeEqual(this.accessDigest, digest(key))) return null
    if (typeof c.otp !== 'string' || !/^\d{6}$/.test(c.otp)) return null
    const seed = this.seeds.get(user)
    if (!seed) return null
    const staff = await verifyPassword({ username: user, password: c.password })
    if (!staff) return null
    const step = Math.floor(this.now() / period)
    // The startup floor prevents accepting any code from before a process restart.
    // Allow the current/previous interval only, never a future interval.
    for (const candidate of [step, step - 1]) {
      if (candidate <= this.startupStep || candidate <= (this.used.get(user) ?? -1)) continue
      if (timingSafeEqual(Buffer.from(c.otp), Buffer.from(totpCode(seed, candidate)))) {
        // Synchronous consume after password verification closes concurrent replay.
        this.used.set(user, candidate)
        return staff
      }
    }
    return null
  }
}
export function hardenedStaff(env: Env, secure: boolean, managed: boolean) {
  if (env.STAGE_HARDENED === undefined) {
    if (env.SITE_ACCESS_KEY !== undefined || env.STAFF_TOTP_SEEDS !== undefined)
      throw Error('Explicit STAGE_HARDENED=yes required for security settings')
    return null
  }
  if (env.STAGE_HARDENED !== 'yes' || !secure || managed)
    throw Error('Hardened mode requires the isolated HTTPS staff registry')
  return new HardenedStaff(env.SITE_ACCESS_KEY ?? '', env.STAFF_TOTP_SEEDS ?? '')
}
