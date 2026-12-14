import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { PoolClient } from 'pg'
import { db } from './facilitator.js'

export const managed = process.env.STAGE_MANAGED_STAFF === 'yes'
const scheduling = process.env.STAGE_ADMIN_SCHEDULING === 'yes'
const derive = promisify(scrypt)
const digest = (value: string) => createHash('sha256').update(value).digest()
// Limit parallel requests as well as failed attempts. No persistent source or identifier log.
const attemptSalt = randomBytes(32)
const attempts: { at: number; source: string; subject: string }[] = []
export function staffAttempt(source: string, kind: 'login' | 'change' | 'link', subject: unknown) {
  const now = Date.now()
  while (attempts.length && attempts[0].at <= now - 60000) attempts.shift()
  const fingerprint = (s: string) =>
    createHash('sha256').update(attemptSalt).update(kind).update(s).digest('hex')
  const attempt = {
    at: now,
    source: fingerprint(source),
    subject: fingerprint(
      typeof subject === 'string' ? subject.slice(0, 255).trim().normalize('NFKC').toLowerCase() : '',
    ),
  }
  check(
    attempts.length < 256 &&
      attempts.filter((a) => a.source === attempt.source).length < 30 &&
      attempts.filter((a) => a.subject === attempt.subject).length < 10,
    'יותר מדי ניסיונות. נסו שוב בעוד רגע',
  )
  attempts.push(attempt)
  return () => {
    const i = attempts.indexOf(attempt)
    if (i >= 0) attempts.splice(i, 1)
  }
}
type Params = Record<string, unknown>
type Account = {
  id: string
  name: string
  email: string
  role: 'admin' | 'therapist'
  address: string
  status: string
  epoch: number
  version: number
  salt: Buffer
  verifier: Buffer
}
export type Staff = Pick<Account, 'id' | 'role' | 'name' | 'address' | 'epoch'> & {
  expires: number
}
export function profile({ id, name, role, address }: Staff) {
  return { id, name, role, address, scheduling: role === 'therapist' || scheduling }
}
const denied = 'אין הרשאה לפעולה זו'
function check(condition: unknown, message = denied): asserts condition {
  if (!condition) throw Error(message)
}
function field(value: unknown, max: number) {
  check(
    typeof value === 'string' &&
      value.trim().length &&
      value.length <= max &&
      !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value),
    'יש לבדוק את השדות',
  )
  return value.trim()
}
function email(value: unknown) {
  const user = field(value, 254).normalize('NFKC').toLowerCase()
  check(/^[^\s@]{1,64}@[a-z0-9.-]+\.[a-z]{2,63}$/.test(user), 'כתובת הדוא״ל אינה תקינה')
  return user
}
function address(value: unknown) {
  check(['neutral', 'feminine', 'masculine'].includes(String(value)) && typeof value === 'string')
  return value
}
async function password(value: unknown) {
  check(
    typeof value === 'string' && value.length >= 12 && value.length <= 128,
    'נדרשים 12 עד 128 תווים לסיסמה',
  )
  const salt = randomBytes(16)
  return [salt, await derive(value, salt, 64)] as const
}
async function verify(user: Account | undefined, value: unknown) {
  const input = typeof value === 'string' && value.length <= 128 ? value : ''
  const hash = (await derive(input, user?.salt ?? Buffer.alloc(16), 64)) as Buffer
  return !!user?.verifier && timingSafeEqual(user.verifier, hash) && user.status === 'active'
}
export async function loginStaff(input: unknown): Promise<Staff | null> {
  if (!input || typeof input !== 'object') return null
  const c = input as Params
  const username =
    typeof c.username === 'string' ? c.username.slice(0, 255).trim().normalize('NFKC').toLowerCase() : ''
  const user = (await db().query<Account>('SELECT * FROM stage_ops.accounts WHERE email=$1', [username]))
    .rows[0]
  if (!(await verify(user, c.password))) return null
  const { id, role, name, address, epoch } = user
  return { id, role, name, address, epoch, expires: Date.now() + 8 * 3600000 }
}
export async function checkSession(user: Staff) {
  check(
    user?.expires > Date.now() &&
      (
        await db().query(
          "SELECT 1 FROM stage_ops.accounts WHERE id=$1 AND epoch=$2 AND role=$3 AND status='active'",
          [user.id, user.epoch, user.role],
        )
      ).rowCount === 1,
    'יש להתחבר מחדש',
  )
}
// A single writer per organisation also serializes two concurrent, overlapping bookings.
export async function transaction<T>(fn: (q: PoolClient) => Promise<T>) {
  const q = await db().connect()
  try {
    await q.query('BEGIN')
    await q.query("SET LOCAL lock_timeout='3s'")
    await q.query('SELECT pg_advisory_xact_lock(7413011)')
    const result = await fn(q)
    await q.query('COMMIT')
    return result
  } catch (e) {
    await q.query('ROLLBACK')
    if ((e as { code?: string }).code === '23505') throw Error('הפרטים כבר רשומים')
    throw e
  } finally {
    q.release()
  }
}
async function record(q: PoolClient, actor: string | null, action: string, target: string) {
  await q.query('INSERT INTO stage_ops.audit(actor,action,target) VALUES ($1,$2,$3)', [
    actor,
    action,
    target,
  ])
}
async function revokeLinks(q: PoolClient, id: string) {
  await q.query(
    'UPDATE stage_ops.links SET revoked_at=now() WHERE (account=$1 OR meeting=$1) AND used_at IS NULL AND revoked_at IS NULL',
    [id],
  )
}
async function issue(q: PoolClient, actor: string | null, id: string, purpose: 'activate' | 'reset') {
  await q.query(
    'UPDATE stage_ops.links SET revoked_at=now() WHERE account=$1 AND meeting IS NULL AND used_at IS NULL AND revoked_at IS NULL',
    [id],
  )
  const token = randomBytes(32).toString('base64url')
  const expires = new Date(Date.now() + (purpose === 'reset' ? 20 : 72 * 60) * 60000)
  await q.query('INSERT INTO stage_ops.links(digest,account,purpose,expires) VALUES ($1,$2,$3,$4)', [
    digest(token),
    id,
    purpose,
    expires,
  ])
  await record(q, actor, purpose, id)
  return { link: purpose + '=' + token, expires }
}
// A server restart never recreates a room from operations data. This registry
// supports one live server process; a second writer must not interrupt its rooms.
export async function startRegistry() {
  const owner = await db().connect()
  const acquired = (await owner.query('SELECT pg_try_advisory_lock(7413012) AS acquired')).rows[0]
    .acquired
  if (!acquired) {
    owner.release()
    throw Error('Another room process already owns this staff registry')
  }
  owner.on('error', () => {
    console.error('Lost staff registry lease')
    process.exit(1)
  })
  await transaction(async (q) => {
    const lost = await q.query(
      "UPDATE stage_ops.meetings SET status='interrupted',version=version+1 WHERE status='opened' RETURNING id",
    )
    for (const row of lost.rows) await revokeLinks(q, row.id)
    await q.query("DELETE FROM stage_ops.links WHERE expires<now()-interval '1 day'")
  })
}
export async function bootstrap(input: unknown) {
  return transaction(async (q) => {
    const admin = (await q.query("SELECT id,email,status FROM stage_ops.accounts WHERE role='admin'"))
      .rows[0]
    if (admin) {
      check(admin.email === email(input) && admin.status === 'invited', 'קיים כבר מנהל')
      return issue(q, null, admin.id, 'activate')
    }
    const { id } = (
      await q.query(
        `INSERT INTO stage_ops.accounts(email,name,full_name,address,role,status)
      VALUES ($1,'מנהל','מנהל','neutral','admin','invited') RETURNING id`,
        [email(input)],
      )
    ).rows[0]
    return issue(q, null, id, 'activate')
  })
}
export async function useLink(c: Params, revoke: (id: string) => void) {
  const invalid = 'הקישור אינו בתוקף. יש לפנות למנהל המערכת לקבלת קישור חדש'
  check(
    typeof c.token === 'string' &&
      /^[\w-]{43}$/.test(c.token) &&
      (c.purpose === 'activate' || c.purpose === 'reset'),
    invalid,
  )
  const h = digest(c.token),
    activation = c.purpose === 'activate'
  const find = async (q: Pick<PoolClient, 'query'>) => {
    const row = (
      await q.query<Account>(
        `SELECT a.* FROM stage_ops.accounts a JOIN stage_ops.links l ON l.account=a.id
      WHERE digest=$1 AND purpose=$2 AND used_at IS NULL AND revoked_at IS NULL AND expires>clock_timestamp()
      AND status=$3`,
        [h, c.purpose, activation ? 'invited' : 'active'],
      )
    ).rows[0]
    check(row, invalid)
    return row
  }
  if (c.op === 'inspectLink') {
    const row = await find(db())
    return activation ? { email: row.email, name: row.name, address: row.address } : { valid: true }
  }
  check(!('role' in c || 'email' in c || 'id' in c))
  await find(db())
  const [salt, hash] = await password(c.password)
  const id = await transaction(async (q) => {
    const row = await find(q)
    await q.query(
      `UPDATE stage_ops.accounts SET salt=$1,verifier=$2,status='active',name=$3,address=$4,
      activated_at=coalesce(activated_at,now()),epoch=epoch+1,version=version+1 WHERE id=$5`,
      [
        salt,
        hash,
        activation ? field(c.name, 32) : row.name,
        activation ? address(c.address) : row.address,
        row.id,
      ],
    )
    await q.query('UPDATE stage_ops.links SET used_at=now() WHERE digest=$1', [h])
    await record(q, row.id, activation ? 'activated' : 'password', row.id)
    return row.id
  })
  revoke(id)
  return { done: true }
}

export async function guestMeeting(token: unknown): Promise<string | undefined> {
  if (typeof token !== 'string' || token.length !== 36) return
  return (
    await db().query(
      `SELECT meeting FROM stage_ops.links WHERE digest=$1 AND purpose='guest'
    AND expires>now() AND revoked_at IS NULL`,
      [digest(token)],
    )
  ).rows[0]?.meeting
}
const permitted = (u: Staff) => u.role === 'therapist' || scheduling
const staffFields = `id,name,full_name,email,address,role,status,version,created_at,activated_at,
  (SELECT expires FROM stage_ops.links WHERE account=accounts.id AND meeting IS NULL AND used_at IS NULL AND revoked_at IS NULL) AS expires`
export async function operations(u: Staff, c: Params, revoke: (id: string) => void) {
  await checkSession(u)
  const admin = u.role === 'admin'
  const action = c.action
  if (action === 'calendar') {
    check(permitted(u))
    const team = (
      await db().query(
        "SELECT id,name FROM stage_ops.accounts WHERE role='therapist' AND status='active' ORDER BY name",
      )
    ).rows
    const meetings = (
      await db().query(
        `SELECT m.*,
      ARRAY(SELECT staff FROM stage_ops.assignments WHERE meeting=m.id ORDER BY seat) AS staff,
      (SELECT expires FROM stage_ops.links WHERE purpose='guest' AND meeting=m.id AND revoked_at IS NULL) AS expires,
      (SELECT expires FROM stage_ops.links WHERE purpose='cohost' AND meeting=m.id AND revoked_at IS NULL AND used_at IS NULL) AS secondary_expires
      FROM stage_ops.meetings m WHERE ($1 OR EXISTS (SELECT 1 FROM stage_ops.assignments WHERE meeting=m.id AND staff=$2))
      AND status=ANY($3::text[]) ORDER BY starts LIMIT 200`,
        [admin, u.id, c.past === true ? ['ended', 'cancelled', 'interrupted'] : ['planned', 'opened']],
      )
    ).rows
    return { meetings, team }
  }
  if (action === 'home') {
    check(admin)
    const counts = (
      await db().query(`SELECT count(*) FILTER(WHERE status='active')::int AS active,
      count(*) FILTER(WHERE status='invited')::int AS invited FROM stage_ops.accounts`)
    ).rows[0]
    if (scheduling)
      Object.assign(
        counts,
        (
          await db().query(`SELECT count(*)::int AS planned,
      count(*) FILTER(WHERE NOT EXISTS(SELECT 1 FROM stage_ops.links WHERE purpose='guest' AND meeting=m.id AND revoked_at IS NULL AND expires>now()))::int AS pending
      FROM stage_ops.meetings m WHERE status='planned'`)
        ).rows[0],
      )
    return counts
  }
  if (action === 'team') {
    check(admin)
    const page = Number(c.page ?? 0)
    check(Number.isInteger(page) && page >= 0 && page < 100000)
    const rows = (
      await db().query(
        `SELECT ${staffFields} FROM stage_ops.accounts
      WHERE ($1='' OR status=$1) AND ($2='' OR role=$2)
      AND strpos(lower(full_name||' '||name||' '||email),lower($3))>0
      ORDER BY full_name,id LIMIT 21 OFFSET $4`,
        [c.status ?? '', c.role ?? '', String(c.query ?? '').slice(0, 100), page * 20],
      )
    ).rows
    return { team: rows.slice(0, 20), more: rows.length > 20 }
  }
  if (action === 'audit') {
    check(admin)
    const rows = (
      await db().query(
        `SELECT occurred,actor,action,target FROM stage_ops.audit
      WHERE ($1='' OR action=$1) AND ($2='' OR (occurred AT TIME ZONE 'Asia/Jerusalem')::date::text=$2)
      ORDER BY id DESC LIMIT 100`,
        [c.filter ?? '', c.date ?? ''],
      )
    ).rows
    return { audit: rows }
  }
  let invalidate = ''
  const result = await transaction(async (q) => {
    const actor = (
      await q.query<Account>(
        "SELECT * FROM stage_ops.accounts WHERE id=$1 AND status='active' AND epoch=$2",
        [u.id, u.epoch],
      )
    ).rows[0]
    check(actor && actor.role === u.role && Date.now() < u.expires)
    if (action === 'profile') {
      const nextName = field(c.name, 32),
        nextAddress = address(c.address)
      await q.query('UPDATE stage_ops.accounts SET name=$1,address=$2,version=version+1 WHERE id=$3', [
        nextName,
        nextAddress,
        u.id,
      ])
      await record(q, u.id, 'profile', u.id)
      return { name: nextName, address: nextAddress }
    }
    if (action === 'password') {
      check(await verify(actor, c.oldPassword), 'הסיסמה הנוכחית אינה נכונה')
      const [salt, hash] = await password(c.password)
      await q.query(
        'UPDATE stage_ops.accounts SET salt=$1,verifier=$2,epoch=epoch+1,version=version+1 WHERE id=$3',
        [salt, hash, u.id],
      )
      await revokeLinks(q, u.id)
      await record(q, u.id, 'password', u.id)
      invalidate = u.id
      return {}
    }
    if (
      typeof action === 'string' &&
      ['plan', 'cancel', 'guest', 'cohost', 'revokeGuest', 'revokeCohost', 'open'].includes(action)
    ) {
      check(permitted(u))
      return calendar(q, u, c)
    }
    check(admin && (!('role' in c) || c.role === 'therapist'))
    if (action === 'create') {
      const row = (
        await q.query(
          `INSERT INTO stage_ops.accounts(email,name,full_name,address,role,status)
        VALUES ($1,$2,$3,$4,'therapist','invited') RETURNING id`,
          [email(c.email), field(c.name, 32), field(c.full_name, 80), address(c.address)],
        )
      ).rows[0]
      await record(q, u.id, 'create', row.id)
      return issue(q, u.id, row.id, 'activate')
    }
    const row = (
      await q.query<Account>("SELECT * FROM stage_ops.accounts WHERE id=$1 AND role='therapist'", [c.id])
    ).rows[0]
    check(row)
    check(row.version === c.version, 'פרטי החשבון השתנו. יש לרענן את הרשימה')
    if (action === 'renew' || action === 'reset') {
      check(
        action === 'renew' ? row.status === 'invited' : row.status === 'active' && c.verified === true,
      )
      await q.query('UPDATE stage_ops.accounts SET version=version+1 WHERE id=$1', [row.id])
      return issue(q, u.id, row.id, action === 'renew' ? 'activate' : 'reset')
    }
    if (action === 'edit') {
      const next = email(c.email)
      if (next !== row.email) {
        check(await verify(actor, c.oldPassword), 'נדרש אימות חוזר של סיסמת הניהול')
        await revokeLinks(q, row.id)
        invalidate = row.id
      }
      await q.query(
        `UPDATE stage_ops.accounts SET email=$1, name=$2,full_name=$3,address=$4,
        version=version+1,epoch=epoch+$5 WHERE id=$6`,
        [
          next,
          field(c.name, 32),
          field(c.full_name, 80),
          address(c.address),
          invalidate ? 1 : 0,
          row.id,
        ],
      )
    } else if (action === 'suspend' || action === 'enable') {
      check(row.status === (action === 'suspend' ? 'active' : 'suspended'))
      await q.query(
        'UPDATE stage_ops.accounts SET status=$1,version=version+1,epoch=epoch+1 WHERE id=$2',
        [action === 'suspend' ? 'suspended' : 'active', row.id],
      )
      await revokeLinks(q, row.id)
      invalidate = row.id
    } else {
      check(action === 'revoke')
      await revokeLinks(q, row.id)
      await q.query('UPDATE stage_ops.accounts SET version=version+1 WHERE id=$1', [row.id])
    }
    await record(q, u.id, action, row.id)
    return {}
  })
  if (invalidate) revoke(invalidate)
  return result
}

type Plan = {
  id: string
  staff: string[]
  title: string
  mode: string
  capacity: number
  duration: number
  starts: Date
  version: number
  status: string
}
// Reject gaps and ambiguous wall times at daylight saving transitions.
export function localInstant(v: unknown) {
  const input = field(v, 16)
  check(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(input), 'יש לבדוק את התאריך והשעה')
  const ms = Date.parse(input + ':00Z')
  const fmt = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Jerusalem',
    dateStyle: 'short',
    timeStyle: 'short',
  })
  const slots = [2, 3]
    .map((h) => new Date(ms - h * 3600000))
    .filter((d) => isFinite(+d) && fmt.format(d).replace(' ', 'T') === input)
  check(slots.length === 1, 'השעה אינה תקפה או משתמעת לשתי פנים. בחרו שעה אחרת')
  return slots[0]
}

async function calendar(q: PoolClient, u: Staff, c: Params) {
  const existing = c.id
    ? (
        await q.query<Plan>(
          `SELECT m.*, ARRAY(SELECT staff FROM stage_ops.assignments
    WHERE meeting=m.id ORDER BY seat) AS staff FROM stage_ops.meetings m WHERE id=$1`,
          [c.id],
        )
      ).rows[0]
    : undefined
  if (c.id || c.action !== 'plan') {
    check(existing && (u.role === 'admin' || existing.staff.includes(u.id)))
    check(
      u.role === 'admin' ||
        existing.staff[0] === u.id ||
        c.action === 'guest' ||
        c.action === 'revokeGuest',
    )
    check(
      existing.status === 'planned' && existing.version === c.version,
      'פרטי המפגש השתנו. יש לרענן את היומן',
    )
  }
  if (c.action === 'open' && existing) {
    check(u.role === 'therapist' && existing.staff[0] === u.id)
    check(+existing.starts + existing.duration * 60000 > Date.now(), 'מועד המפגש חלף')
    await q.query("UPDATE stage_ops.meetings SET status='opened',version=version+1 WHERE id=$1", [
      existing.id,
    ])
    await record(q, u.id, 'open', existing.id)
    return existing
  }
  if (existing && c.action !== 'plan') {
    if (c.action !== 'cancel') {
      const secondary = c.action === 'cohost' || c.action === 'revokeCohost'
      const purpose = secondary ? 'cohost' : 'guest'
      await q.query(
        'UPDATE stage_ops.links SET revoked_at=now() WHERE meeting=$1 AND purpose=$2 AND used_at IS NULL AND revoked_at IS NULL',
        [existing.id, purpose],
      )
      await record(q, u.id, String(c.action), existing.id)
      if (c.action !== purpose) return {}
      const expires = new Date(+existing.starts + existing.duration * 60000)
      check(+expires > Date.now(), 'מועד ההזמנה חלף')
      const recipient = secondary ? existing.staff[1] : null
      if (secondary)
        check(
          recipient &&
            (
              await q.query("SELECT id FROM stage_ops.accounts WHERE id=$1 AND status='active'", [
                recipient,
              ])
            ).rowCount,
        )
      const token = secondary ? randomBytes(32).toString('base64url') : randomUUID()
      await q.query(
        'INSERT INTO stage_ops.links(digest,account,meeting,purpose,expires) VALUES ($1,$2,$3,$4,$5)',
        [digest(token), recipient, existing.id, purpose, expires],
      )
      return {
        link: secondary ? 'joinHost=' + existing.id + '&invitation=' + token : 'join=' + token,
        expires,
      }
    }
    await q.query("UPDATE stage_ops.meetings SET status='cancelled',version=version+1 WHERE id=$1", [
      existing.id,
    ])
    await revokeLinks(q, existing.id)
    await record(q, u.id, 'cancel', existing.id)
    return {}
  }
  const staff = c.staff
  check(
    Array.isArray(staff) &&
      staff.length >= 1 &&
      staff.length <= 2 &&
      staff.every((x) => typeof x === 'string') &&
      (u.role === 'admin' || (staff[0] === u.id && (!existing || existing.staff[0] === u.id))),
  )
  const n = await q.query(
    "SELECT id FROM stage_ops.accounts WHERE id=ANY($1::uuid[]) AND role='therapist' AND status='active'",
    [staff],
  )
  check(n.rowCount === staff.length, 'יש לבחור צוות פעיל ללא כפילויות')
  const start = localInstant(c.starts),
    duration = Number(c.duration),
    capacity = Number(c.capacity)
  check(
    +start >= Date.now() - 60000 && Number.isInteger(duration) && duration >= 1 && duration <= 1440,
    'יש לבחור מועד עתידי ומשך תקין',
  )
  check(
    Number.isInteger(capacity) &&
      capacity <= 10 - staff.length &&
      (c.mode === 'group' ? capacity >= 2 : c.mode === 'individual' && capacity === 1),
    'הקיבולת אינה מתאימה לסוג המפגש',
  )
  const id = existing?.id ?? randomUUID()
  const overlap = await q.query(
    `SELECT 1 FROM stage_ops.meetings m JOIN stage_ops.assignments a ON m.id=a.meeting
    WHERE m.status IN ('planned','opened') AND m.id<>$1 AND a.staff=ANY($2::uuid[])
    AND m.starts<$3 AND m.starts+m.duration*interval '1 minute'>$4 LIMIT 1`,
    [id, staff, new Date(+start + duration * 60000), start],
  )
  check(!overlap.rowCount, 'אחד מאנשי הצוות משובץ במועד הזה')
  const fields = [id, field(c.title, 100), start, duration, capacity, c.mode]
  if (existing) {
    await q.query(
      'UPDATE stage_ops.meetings SET title=$2,starts=$3,duration=$4,capacity=$5,mode=$6,version=version+1 WHERE id=$1',
      fields,
    )
    await q.query('DELETE FROM stage_ops.assignments WHERE meeting=$1', [id])
    await revokeLinks(q, id)
  } else {
    await q.query(
      'INSERT INTO stage_ops.meetings (id,title,starts,duration,capacity,mode,creator) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [...fields, u.id],
    )
  }
  for (const [i, user] of staff.entries())
    await q.query('INSERT INTO stage_ops.assignments(meeting,staff,seat) VALUES ($1,$2,$3)', [
      id,
      user,
      i + 1,
    ])
  await record(q, u.id, 'plan', id)
  return { id }
}
export async function consumeCohost(plan: string, staff: string, token: unknown) {
  check(typeof token === 'string' && token.length === 43)
  check(
    (
      await db().query(
        `UPDATE stage_ops.links SET used_at=now() WHERE digest=$1 AND meeting=$2 AND account=$3
    AND purpose='cohost' AND revoked_at IS NULL AND used_at IS NULL AND expires>now()`,
        [digest(token), plan, staff],
      )
    ).rowCount === 1,
    'קישור ההנחיה אינו בתוקף',
  )
}
export async function claimMeeting(u: Staff, c: Params) {
  check(u.role === 'therapist')
  return (await operations(u, { action: 'open', id: c.id, version: c.version }, () => {})) as Plan
}
export async function releaseMeeting(id: string, aborted = false) {
  await transaction(async (q) => {
    await q.query(
      "UPDATE stage_ops.meetings SET status=$2,version=version+1 WHERE id=$1 AND status='opened'",
      [id, aborted ? 'planned' : 'ended'],
    )
    if (!aborted) await revokeLinks(q, id)
  })
}
