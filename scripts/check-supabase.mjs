import pg from 'pg';
import {sharedSettings} from './supabase.mjs';
const {client,port}=sharedSettings();
for(const endpoint of [port,5432]){
  const c=new pg.Client({...client,port:endpoint});
  try{
    await c.connect();
    await c.query('BEGIN READ ONLY');
    const r=await c.query(`SELECT current_setting('transaction_read_only') AS readonly,
      to_regclass('public.stage_facilitators') IS NOT NULL AS registry,
      (SELECT count(*)::int FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE') AS public_tables,
      (SELECT count(*)::int FROM information_schema.columns WHERE table_schema='public' AND table_name='stage_facilitators' AND column_name IN ('key_hash','enabled','registered_at','username','password_salt','password_hash')) AS compatible_columns`);
    if (r.rows[0].registry && r.rows[0].compatible_columns === 6) {
      const counts = await c.query(`SELECT
        count(*) FILTER (WHERE enabled AND username IS NOT NULL AND password_hash IS NOT NULL AND password_salt IS NOT NULL)::int AS active,
        count(*) FILTER (WHERE enabled AND username IS NULL)::int AS pending,
        (SELECT relrowsecurity FROM pg_class WHERE oid='public.stage_facilitators'::regclass) AS rls
        FROM public.stage_facilitators`);
      Object.assign(r.rows[0], counts.rows[0]);
    }
    await c.query('ROLLBACK');
    console.log('Verified TLS and authentication on',endpoint,r.rows[0]);
  }catch(e){
    console.log('Connection check failed', endpoint,/^[A-Z_0-9]+$/.test(e.code)?e.code:'unknown',/password authentication failed/i.test(e.message)?'password rejected':'');
    process.exitCode=1;
  }finally {await c.end().catch(()=>{});}
}
