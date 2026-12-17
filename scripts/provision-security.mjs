// Operator-only provisioning. No remote changes unless the operator explicitly
// supplies an admin connection string and chooses enrollment, replacement, or administrator bootstrap.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import pg from 'pg'

const [action = 'site-key', account, confirmation] = process.argv.slice(2)
const writePrivate = (path, value) => {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
}
if (action === 'site-key' && !account) {
  const output = resolve('.local/passkey-site-key.json')
  try {
    writePrivate(output, { SITE_ACCESS_KEY: randomBytes(32).toString('base64url') })
    console.log('Created .local/passkey-site-key.json. Do not share or commit this file.')
  } catch {
    console.error('Unable to write private site-key file. Refusing to overwrite it.')
    process.exitCode = 1
  }
} else if ((action === 'enroll' && !confirmation) || (action === 'replace' && confirmation === '--confirm-revoke') ||
    (action === 'bootstrap-admin' && confirmation === '--confirm-admin')) {
  const user = String(account ?? '').trim().normalize('NFKC').toLowerCase()
  if (!/^[^\s@]{1,64}@[a-z0-9.-]+\.[a-z]{2,63}$/i.test(user) || user.length > 254)
    throw Error('Supply the verified staff email')
  let config
  try { config = new URL(process.env.STAGE_PASSKEY_ADMIN_DATABASE_URL ?? '') } catch { throw Error('Explicit operator database URL required') }
  if (!['postgres:', 'postgresql:'].includes(config.protocol) || config.search !== '?sslmode=verify-full' ||
      !config.hostname || !config.username || !config.password || process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0')
    throw Error('Operator database requires verified TLS')
  const client = new pg.Client({ connectionString: config.toString(), connectionTimeoutMillis: 5000 })
  const enrollmentCode = randomBytes(32).toString('base64url')
  const hash = createHash('sha256').update(enrollmentCode).digest()
  const output = resolve('.local/passkey-enrollment-' + randomUUID() + '.json')
  let wrote = false
  try {
    await client.connect()
    await client.query('BEGIN')
    // Bootstrap exactly the first administrator. Additional administrators
    // and removal are owner-only maintenance, never available from the web.
    if (action === 'bootstrap-admin') {
      await client.query('LOCK TABLE stage_security.administrators IN EXCLUSIVE MODE')
      if ((await client.query('SELECT 1 FROM stage_security.administrators LIMIT 1')).rowCount)
        throw Error('Administrator already provisioned')
    }
    const row = (await client.query(
      'SELECT key_hash FROM public.stage_facilitators WHERE username=$1 AND enabled AND password_hash IS NOT NULL FOR UPDATE',
      [user])).rows[0]
    if (!row) throw Error('Account unavailable')
    if (action === 'bootstrap-admin') {
      await client.query('INSERT INTO stage_security.administrators(staff_key) VALUES($1)',[row.key_hash])
      await client.query('COMMIT')
      console.log('Initial administrator designated. Enroll its Passkey privately before signing in.')
    } else {
      const generation = randomUUID()
      const result = action === 'enroll'
        ? await client.query(`INSERT INTO stage_security.staff_passkeys
            (staff_key,generation,enrollment_hash,enrollment_until) VALUES ($1,$2,$3,clock_timestamp()+interval '30 minutes')
            RETURNING enrollment_until`, [row.key_hash, generation, hash])
        : await client.query(`UPDATE stage_security.staff_passkeys SET generation=$2, credential_id=NULL,
            credential_public_key=NULL,sign_count=0,enrollment_hash=$3,
            enrollment_until=clock_timestamp()+interval '30 minutes',registered_at=NULL,last_used=NULL
            WHERE staff_key=$1 RETURNING enrollment_until`, [row.key_hash, generation, hash])
      if (result.rowCount !== 1) throw Error('Account not provisioned')
      writePrivate(output, { username: user, enrollmentCode, expiresAt: result.rows[0].enrollment_until })
      wrote = true
      await client.query('COMMIT')
      console.log('Enrollment file: ' + output + '. Deliver only to the verified recipient through an approved channel.')
    }
  } catch {
    try { await client.query('ROLLBACK') } catch {}
    if (wrote) rmSync(output, { force: true })
    console.error('Provisioning failed. Check operator role, active account, schema and whether an enrollment already exists.')
    process.exitCode = 1
  } finally {
    await client.end().catch(() => {})
  }
} else {
  console.error('Usage: node scripts/provision-security.mjs site-key | enroll staff@example.test | replace staff@example.test --confirm-revoke | bootstrap-admin admin@example.test --confirm-admin')
  process.exitCode = 1
}
