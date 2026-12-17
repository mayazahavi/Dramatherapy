import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { Pool } from 'pg'

const key = (value: unknown) => {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) throw Error('אין הרשאה לפעולה')
  return Buffer.from(value, 'hex')
}
const generation = (value: unknown) => {
  if (typeof value !== 'string' || !/^[0-9a-f-]{36}$/.test(value)) throw Error('אין הרשאה לפעולה')
  return value
}
const userName = (value: unknown) => {
  const user = typeof value === 'string' ? value.trim().normalize('NFKC').toLowerCase() : ''
  // The existing shared registry constrains email addresses to 48 characters.
  if (user.length > 48 || !/^[^\s@]{1,64}@[a-z0-9.-]+\.[a-z]{2,63}$/.test(user))
    throw Error('יש להזין כתובת מייל תקינה, עד 48 תווים')
  return user
}
export class SecurityAdmin {
  constructor(private readonly pool: Pool) {}
  async isAdmin(staff: string, gen: string) {
    const result = await this.pool.query('SELECT stage_security.is_admin($1,$2) AS ok', [key(staff),generation(gen)])
    return result.rows[0]?.ok === true
  }
  async run(staff: string, gen: string, input: Record<string, unknown>) {
    try {
      if (!await this.isAdmin(staff,gen)) throw Error('אין הרשאה לניהול חשבונות')
      if (input.action === 'list') {
        const result = await this.pool.query('SELECT * FROM stage_security.admin_list($1,$2)', [key(staff),generation(gen)])
        return { accounts: result.rows.slice(0,200).map(row => ({
          username: row.username, enabled: row.enabled, status: row.status, expiresAt: row.expires_at, needsPassword: row.needs_password,
        })), truncated: result.rows.length > 200 }
      }
      const action = String(input.action)
      if (!['create','enroll','replace','recover','disable','enable'].includes(action)) throw Error('פעולה לא מוכרת')
      if (action !== 'create' && action !== 'enroll' && input.confirm !== true) throw Error('נדרש אישור מפורש לביצוע הפעולה')
      const user = userName(input.username)
      const code = randomBytes(32).toString('base64url')
      const result = await this.pool.query('SELECT * FROM stage_security.admin_change($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [key(staff),generation(gen),action,user,randomBytes(32),randomUUID(),
          createHash('sha256').update(code).digest(),randomBytes(16),randomBytes(64)])
      const row = result.rows[0]
      if (!row) throw Error('הפעולה לא התבצעה')
      return { revokedStaff: action === 'create' || action === 'enroll' ? undefined : row.target_key.toString('hex'),
        data: action === 'disable' ? { username: user } : { username: user, enrollmentCode: code, expiresAt: row.expires_at,
          choosePassword: row.needs_password === true } }
    } catch (error) {
      // Never return SQL error text, hashes, actor identifiers or credentials.
      if (error instanceof Error && /^[א-ת]/.test(error.message)) throw error
      throw Error('לא ניתן להשלים את פעולת הניהול. יש לבדוק את מצב החשבון ולרענן')
    }
  }
}
