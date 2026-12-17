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

// Mirror the five runtime grants in managed-local.mjs. Column-level grants
// must not allow partial updates to the audit trail or assignments either.
export async function checkManagedRegistry(pool: Pool) {
  const result = await pool.query(`
    WITH expected(rel, can_update, can_delete) AS (VALUES
      ('stage_ops.accounts', true, false),
      ('stage_ops.meetings', true, false),
      ('stage_ops.assignments', false, true),
      ('stage_ops.links', true, true),
      ('stage_ops.audit', false, false)
    )
    SELECT 1 FROM pg_roles
    WHERE rolname=current_user AND current_user='stage_runtime'
      AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
      AND NOT has_database_privilege(current_database(), 'CREATE')
      AND has_schema_privilege('stage_ops', 'USAGE')
      AND NOT has_schema_privilege('stage_ops', 'CREATE')
      AND NOT has_schema_privilege('public', 'CREATE')
      AND NOT EXISTS (
        SELECT FROM pg_class WHERE oid=to_regclass('public.stage_facilitators')
          AND (has_any_column_privilege(oid, 'SELECT,INSERT,UPDATE,REFERENCES')
            OR has_table_privilege(oid, 'DELETE,TRUNCATE,TRIGGER'))
      )
      AND (SELECT count(*) FROM expected
        WHERE row_security_active(rel)
          AND has_table_privilege(rel, 'SELECT')
          AND has_table_privilege(rel, 'INSERT')
          AND has_table_privilege(rel, 'UPDATE')=can_update
          AND has_any_column_privilege(rel, 'UPDATE')=can_update
          AND has_table_privilege(rel, 'DELETE')=can_delete
          AND NOT has_any_column_privilege(rel, 'REFERENCES')
          AND NOT has_table_privilege(rel, 'TRUNCATE,TRIGGER')
      )=5
      AND EXISTS (SELECT FROM stage_ops.accounts WHERE role='admin' AND status IN ('invited','active'))
  `).catch(() => null)
  if (!result?.rowCount) throw Error('Check managed registry role, grants, row security and first admin')
}
