import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import pg from 'pg';
import { privateValue } from './local.mjs';
import { sharedSettings } from './supabase.mjs';
const cfg = sharedSettings();
const apply = process.argv.includes('--apply');
const db = new pg.Client({...cfg.client, port:5432});
try {
  await db.connect();
  await db.query('BEGIN');
  const exists = await db.query("SELECT to_regclass('public.stage_facilitators') IS NOT NULL AS present");
  if (exists.rows[0].present) throw Error('Registry exists');
  await db.query(readFileSync(new URL('../database/003_shared_facilitators.sql',import.meta.url),'utf8'));
  for (const file of ['shared-staff-key','shared-staff-key-2']) {
    const key = privateValue(file,32);
    const hash = createHash('sha256').update(key).digest();
    await db.query('INSERT INTO public.stage_facilitators(key_hash) VALUES ($1)',[hash]);
  }
  const result = await db.query(`SELECT relrowsecurity AS rls, 
    (SELECT count(*)::int FROM public.stage_facilitators WHERE enabled AND username IS NULL) AS invitations,
    NOT EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) v(role_name)
      WHERE has_table_privilege(role_name,'public.stage_facilitators','SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')) AS restricted
    FROM pg_class WHERE oid='public.stage_facilitators'::regclass`);
  const {rls,restricted,invitations}=result.rows[0];
  if (!rls || !restricted || invitations!==2) throw Error('Registry check failed');
  await db.query(apply?'COMMIT':'ROLLBACK');
  console.log(apply?'COMMITTED':'Rolled back dry run', {rls,restricted,invitations});
} catch(e) {
  await db.query('ROLLBACK').catch(()=>{});
  console.error('Shared registry setup aborted',/^[A-Z0-9_]+$/.test(e.code)?e.code:'precondition failed');
  process.exitCode=1;
} finally {await db.end().catch(()=>{});}
