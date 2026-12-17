import type { Pool } from 'pg'
import type { WebAuthnCredential } from '@simplewebauthn/server'

export type SetupPassword = { salt: Buffer; hash: Buffer }
export type PasskeyEntry = {
  generation: string
  credential: WebAuthnCredential | null
  enrollmentHash: Buffer | null
  enrollmentUntil: number
  setupPassword?: boolean
}
export interface PasskeyRepository {
  read(staff: string): Promise<PasskeyEntry | null>
  register(staff: string, generation: string, hash: Buffer, credential: WebAuthnCredential, password?: SetupPassword): Promise<boolean>
  use(staff: string, generation: string, credential: WebAuthnCredential, counter: number): Promise<boolean>
  active(staff: string, generation: string): Promise<boolean>
  setup?(username: string, hash: Buffer): Promise<string | null>
}
const activeAccount = `EXISTS (SELECT 1 FROM public.stage_facilitators f
  WHERE f.key_hash = p.staff_key AND f.enabled AND f.username IS NOT NULL AND f.password_hash IS NOT NULL)`
const staffKey = (staff: string) => {
  if (!/^[a-f0-9]{64}$/.test(staff)) throw Error('Invalid staff identity')
  return Buffer.from(staff, 'hex')
}
export class PgPasskeyStore implements PasskeyRepository {
  constructor(private readonly pool: Pool) {}
  async check() {
    const result = await this.pool.query(`SELECT
      row_security_active('stage_security.staff_passkeys') AND
      has_table_privilege(current_user,'stage_security.staff_passkeys','SELECT') AND
      has_column_privilege(current_user,'stage_security.staff_passkeys','credential_id','UPDATE') AND
      NOT has_table_privilege(current_user,'stage_security.staff_passkeys','INSERT,DELETE,TRUNCATE,TRIGGER,REFERENCES') AND
      NOT has_column_privilege(current_user,'stage_security.staff_passkeys','staff_key','UPDATE') AND
      NOT has_column_privilege(current_user,'stage_security.staff_passkeys','generation','UPDATE') AND
      NOT has_column_privilege(current_user,'stage_security.staff_passkeys','setup_password','UPDATE') AND
      NOT has_table_privilege(current_user,'stage_security.administrators','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES') AND
      NOT has_table_privilege(current_user,'stage_security.admin_audit','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES') AND
      NOT has_any_column_privilege(current_user,'stage_security.administrators','SELECT,INSERT,UPDATE,REFERENCES') AND
      NOT has_any_column_privilege(current_user,'stage_security.admin_audit','SELECT,INSERT,UPDATE,REFERENCES') AND
      has_function_privilege(current_user,'stage_security.is_admin(bytea,uuid)','EXECUTE') AND
      has_function_privilege(current_user,'stage_security.admin_list(bytea,uuid)','EXECUTE') AND
      has_function_privilege(current_user,'stage_security.admin_change(bytea,uuid,text,text,bytea,uuid,bytea,bytea,bytea)','EXECUTE') AND
      has_function_privilege(current_user,'stage_security.complete_setup(bytea,uuid,bytea,text,bytea,bigint,bytea,bytea)','EXECUTE') AND
      NOT has_schema_privilege(current_user,'stage_security','CREATE') AS permitted`).catch(() => null)
    if (result?.rows[0]?.permitted !== true) throw Error('Check isolated passkey schema and restricted runtime permissions')
  }
  async read(staff: string) {
    const result = await this.pool.query(`SELECT generation, credential_id, credential_public_key, sign_count,
      enrollment_hash, enrollment_until, setup_password FROM stage_security.staff_passkeys p
      WHERE staff_key=$1 AND ${activeAccount}`, [staffKey(staff)])
    const row = result.rows[0]
    if (!row) return null
    return {
      generation: row.generation,
      credential: row.credential_id ? {
        id: row.credential_id, publicKey: new Uint8Array(row.credential_public_key), counter: Number(row.sign_count),
      } : null,
      enrollmentHash: row.enrollment_hash,
      setupPassword: row.setup_password,
      enrollmentUntil: row.enrollment_until ? new Date(row.enrollment_until).getTime() : 0,
    }
  }
  async setup(username: string, hash: Buffer) {
    const row = (await this.pool.query(`SELECT f.key_hash FROM public.stage_facilitators f
      JOIN stage_security.staff_passkeys p ON f.key_hash=p.staff_key
      WHERE f.username=$1 AND f.enabled AND p.setup_password AND p.credential_id IS NULL
      AND p.enrollment_hash=$2 AND p.enrollment_until>clock_timestamp()`, [username, hash])).rows[0]
    return row ? row.key_hash.toString('hex') : null
  }
  async register(staff: string, generation: string, hash: Buffer, credential: WebAuthnCredential, password?: SetupPassword) {
    if (password) {
      const result = await this.pool.query('SELECT stage_security.complete_setup($1,$2,$3,$4,$5,$6,$7,$8) AS ok',
        [staffKey(staff),generation,hash,credential.id,Buffer.from(credential.publicKey),credential.counter,password.salt,password.hash])
      return result.rows[0]?.ok === true
    }
    // Atomic one-time enrollment; a concurrent registration or an operator reset invalidates the challenge.
    const result = await this.pool.query(`UPDATE stage_security.staff_passkeys p SET
      credential_id=$4, credential_public_key=$5, sign_count=$6, enrollment_hash=NULL,
      enrollment_until=NULL, registered_at=clock_timestamp(), last_used=clock_timestamp()
      WHERE staff_key=$1 AND generation=$2 AND enrollment_hash=$3
      AND enrollment_until > clock_timestamp() AND credential_id IS NULL AND NOT setup_password AND ${activeAccount}`,
      [staffKey(staff), generation, hash, credential.id, Buffer.from(credential.publicKey), credential.counter])
    return result.rowCount === 1
  }
  async use(staff: string, generation: string, credential: WebAuthnCredential, counter: number) {
    const result = await this.pool.query(`UPDATE stage_security.staff_passkeys p SET sign_count=$5, last_used=clock_timestamp()
      WHERE staff_key=$1 AND generation=$2 AND credential_id=$3 AND sign_count=$4 AND ${activeAccount}`,
      [staffKey(staff), generation, credential.id, credential.counter, counter])
    return result.rowCount === 1
  }
  async active(staff: string, generation: string) {
    try {
      return (await this.pool.query(`SELECT 1 FROM stage_security.staff_passkeys p WHERE staff_key=$1
        AND generation=$2 AND credential_id IS NOT NULL AND ${activeAccount}`, [staffKey(staff), generation])).rowCount === 1
    } catch {
      return false
    }
  }
}
