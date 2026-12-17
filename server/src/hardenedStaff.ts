// Hardened HTTPS trial: passwords and the team access key are checked before a
// WebAuthn ceremony. No SMS, app installation, or shared TOTP seed required.
import { createHash, timingSafeEqual, randomBytes, scrypt } from 'node:crypto'
import { generateRegistrationOptions, generateAuthenticationOptions, verifyRegistrationResponse,
  verifyAuthenticationResponse, type RegistrationResponseJSON, type AuthenticationResponseJSON } from '@simplewebauthn/server'
import { promisify } from 'node:util'
import type { PasskeyRepository, SetupPassword } from './passkeyStore.js'

type Env = Record<string, string | undefined>
type Credential = Record<string, unknown>
type Pending = {
  staff: string
  generation: string
  challenge: string
  expiresAt: number
  enrollmentHash?: Buffer
  password?: SetupPassword
}
const derive = promisify(scrypt)
const digest = (value: string) => createHash('sha256').update(value).digest()
const secureKey = (value: unknown): value is string => typeof value === 'string' &&
  /^[A-Za-z0-9_-]{43}$/.test(value) && Buffer.from(value, 'base64url').toString('base64url') === value
const normalized = (value: unknown) => typeof value === 'string' && value.length <= 254
  ? value.trim().normalize('NFKC').toLowerCase() : ''
const fail = () => Error('פרטי הכניסה אינם תקינים או שהחשבון אינו פעיל')
export class HardenedStaff {
  private readonly accessDigest: Buffer
  private readonly pending = new Map<string, Pending>()
  private readonly attempts = new Map<string, number[]>()
  private readonly global: number[] = []
  private readonly rpID: string
  constructor(key: string, readonly origin: string, private readonly store: PasskeyRepository, private readonly now = Date.now) {
    if (!secureKey(key)) throw Error('SITE_ACCESS_KEY must be a 32-byte base64url secret')
    const url = new URL(origin)
    if (url.protocol !== 'https:' || url.origin !== origin) throw Error('HTTPS origin required for Passkeys')
    this.rpID = url.hostname
    this.accessDigest = digest(key)
  }
  private budget(user: string) {
    const now = this.now(), account = digest(user).toString('hex')
    for (const [key, times] of this.attempts) {
      while (times.length && times[0] <= now - 60_000) times.shift()
      if (!times.length) this.attempts.delete(key)
    }
    const times = this.attempts.get(account) ?? []
    while (this.global.length && this.global[0] <= now - 60_000) this.global.shift()
    if (times.length >= 5 || this.global.length >= 30) throw Error('יותר מדי ניסיונות. נסו שוב בעוד דקה')
    times.push(now)
    this.global.push(now)
    this.attempts.set(account, times)
  }
  cancel(socket: string) { this.pending.delete(socket) }
  async begin(socket: string, input: unknown, verifyPassword: (input: unknown) => Promise<string | null>) {
    this.cancel(socket)
    const now = this.now()
    for (const [id, pending] of this.pending) if (pending.expiresAt <= now) this.pending.delete(id)
    const c: Credential = input && typeof input === 'object' ? input as Credential : {}
    const user = normalized(c.username)
    this.budget(user)
    const key = secureKey(c.siteKey) ? c.siteKey : ''
    if (!timingSafeEqual(this.accessDigest, digest(key))) throw fail()
    // A newly created/recovered account has no usable password yet. Its
    // private enrollment grant allows choosing one, committed with the Passkey.
    let staff = await verifyPassword({ username: user, password: c.password })
    let password: SetupPassword | undefined
    if (!staff && this.store.setup && secureKey(c.enrollmentCode) &&
        typeof c.password === 'string' && c.password.length >= 12 && c.password.length <= 128) {
      staff = await this.store.setup(user, digest(c.enrollmentCode))
      if (staff) {
        const salt = randomBytes(16)
        password = { salt, hash: (await derive(c.password, salt, 64)) as Buffer }
      }
    }
    if (!staff) throw fail()
    const entry = await this.store.read(staff)
    if (!entry) throw Error('נדרש רישום Passkey על ידי מנהל המערכת')
    if (!!entry.setupPassword !== !!password) throw fail()
    const base = { staff, generation: entry.generation, expiresAt: this.now() + 120_000 }
    if (entry.credential) {
      if (c.enrollmentCode) throw Error('המכשיר כבר רשום. לכניסה בחרו אימות רגיל')
      const options = await generateAuthenticationOptions({
        rpID: this.rpID, allowCredentials: [{ id: entry.credential.id }],
        userVerification: 'required', timeout: 120_000,
      })
      this.pending.set(socket, { ...base, challenge: options.challenge })
      return { kind: 'authentication' as const, options }
    }
    if (!secureKey(c.enrollmentCode) || !entry.enrollmentHash ||
        entry.enrollmentUntil <= this.now() ||
        !timingSafeEqual(entry.enrollmentHash, digest(c.enrollmentCode)))
      throw Error('נדרש קוד רישום אישי בתוקף ממנהל המערכת')
    const options = await generateRegistrationOptions({
      rpName: 'Dramatherapy', rpID: this.rpID, userName: user,
      userID: new Uint8Array(Buffer.from(staff, 'hex')),
      attestationType: 'none', timeout: 120_000,
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    })
    this.pending.set(socket, { ...base, challenge: options.challenge, enrollmentHash: entry.enrollmentHash, password })
    return { kind: 'registration' as const, options }
  }
  async finish(socket: string, input: unknown) {
    const pending = this.pending.get(socket)
    this.cancel(socket) // one attempt, even on failure; challenges are socket-specific
    if (!pending || pending.expiresAt <= this.now()) throw Error('אימות ה-Passkey פג תוקף. יש להתחיל מחדש')
    try {
      if (!input || typeof input !== 'object') throw fail()
      const entry = await this.store.read(pending.staff)
      if (!entry || entry.generation !== pending.generation) throw fail()
      const expected = { expectedChallenge: pending.challenge, expectedOrigin: this.origin,
        expectedRPID: this.rpID, requireUserVerification: true }
      if (pending.enrollmentHash) {
        if (entry.credential) throw fail()
        const result = await verifyRegistrationResponse({
          ...expected, response: input as RegistrationResponseJSON, requireUserPresence: true,
        })
        if (!result.verified || !result.registrationInfo.userVerified || pending.expiresAt <= this.now() ||
            !(await this.store.register(pending.staff, pending.generation, pending.enrollmentHash,
              result.registrationInfo.credential, pending.password))) throw fail()
      } else {
        const response = input as AuthenticationResponseJSON
        if (!entry.credential || response.id !== entry.credential.id) throw fail()
        const handle = response.response?.userHandle
        if (handle !== undefined && handle !== null && handle !== Buffer.from(pending.staff, 'hex').toString('base64url')) throw fail()
        const result = await verifyAuthenticationResponse({
          ...expected, response, credential: entry.credential,
        })
        if (!result.verified || !result.authenticationInfo.userVerified || pending.expiresAt <= this.now() ||
            !(await this.store.use(pending.staff, pending.generation, entry.credential,
              result.authenticationInfo.newCounter))) throw fail()
      }
      return { staff: pending.staff, generation: pending.generation }
    } catch {
      // Do not expose authenticator errors, IDs or cryptographic material.
      throw Error('אימות ה-Passkey לא הצליח. יש להתחיל מחדש')
    }
  }
  active(staff: string, generation: unknown) {
    return typeof generation === 'string' && /^[0-9a-f-]{36}$/.test(generation)
      ? this.store.active(staff, generation) : Promise.resolve(false)
  }
}
export function hardenedStaff(env: Env, origin: string | undefined, managed: boolean, store?: PasskeyRepository) {
  if (env.STAFF_TOTP_SEEDS !== undefined)
    throw Error('Remove obsolete STAFF_TOTP_SEEDS before enabling Passkeys')
  if (env.STAGE_HARDENED === undefined) {
    if (env.SITE_ACCESS_KEY !== undefined) throw Error('Explicit STAGE_HARDENED=yes required for security settings')
    return null
  }
  if (env.STAGE_HARDENED !== 'yes' || !origin || managed || !store)
    throw Error('Hardened mode requires the isolated HTTPS staff registry and Passkey store')
  return new HardenedStaff(env.SITE_ACCESS_KEY ?? '', origin, store)
}
