import type { Pool } from 'pg'

// Check effective privileges, including inherited grants, before accepting traffic.
export async function checkPreviewRegistry(pool: Pool) {
  const result = await pool.query(`
    SELECT 1 FROM public.stage_facilitators
    WHERE enabled AND username IS NOT NULL AND password_hash IS NOT NULL
      AND password_salt IS NOT NULL AND key_hash IS NOT NULL
      AND row_security_active('public.stage_facilitators')
      AND NOT has_table_privilege(current_user, 'public.stage_facilitators',
          'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
      AND NOT has_any_column_privilege(current_user, 'public.stage_facilitators',
          'INSERT,UPDATE,REFERENCES')
      AND NOT has_schema_privilege(current_user, 'public', 'CREATE')
    LIMIT 1
  `).catch(() => null)
  if (!result?.rowCount) throw Error('Check TLS, read-only staff permissions, RLS and activated accounts')
}
