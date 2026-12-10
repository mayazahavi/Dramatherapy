// Run only on the two reserved, unused development invitations. No account is committed.
// Bind the real auth module's queries to one transaction on the session endpoint.
import pg from 'pg';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomBytes, createHash} from 'node:crypto';
import {sharedSettings} from '../scripts/supabase.mjs';
import {local} from '../scripts/local.mjs';
const cfg=sharedSettings();
const client=new pg.Client({...cfg.client,port:5432});
const invitations=['shared-staff-key','shared-staff-key-2'].map(k=>readFileSync(local+k,'utf8').trim());
const digests=invitations.map(k=>createHash('sha256').update(k).digest());
const remaining=async()=> (await client.query('SELECT count(*)::int AS n FROM public.stage_facilitators WHERE key_hash = ANY($1::bytea[]) AND enabled AND username IS NULL AND password_hash IS NULL AND password_salt IS NULL',[digests])).rows[0].n;
let step='connect';
try {
  await client.connect();
  await client.query('BEGIN');
  await client.query("SET LOCAL lock_timeout='1s'");
  step='verify unused invitations';
  assert.equal(await remaining(),2);
  const perms=(await client.query(`SELECT relrowsecurity AND NOT EXISTS (
    SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) v(role_name)
    WHERE has_table_privilege(role_name,'public.stage_facilitators','SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
  ) AS protected FROM pg_class WHERE oid='public.stage_facilitators'::regclass`)).rows[0];
  assert.equal(perms.protected,true);
  process.env.STAGE_SHARED_DB='yes';
  process.env.DATABASE_URL=cfg.connectionString;
  const original=pg.Pool.prototype.query;
  pg.Pool.prototype.query=client.query.bind(client);
  try {
    const {registerFacilitator,authenticateFacilitator}=await import('../server/dist/facilitator.js');
    const username='test_'+randomBytes(8).toString('hex'),password=randomBytes(24).toString('hex');
    step='activate new random test identity';
    assert.equal(await registerFacilitator({username,password,invitation:invitations[0]}),true);
    step='reject reused invitation and duplicate account';
    assert.equal(await registerFacilitator({username:username+'2',password,invitation:invitations[0]}),false);
    assert.equal(await authenticateFacilitator(invitations[0]),null);
    assert.equal(await authenticateFacilitator({username,password:password+'x'}),null);
    assert.equal(await authenticateFacilitator({username,password}),digests[0].toString('hex'));
    await client.query('SAVEPOINT duplicate');
    assert.equal(await registerFacilitator({username,password,invitation:invitations[1]}),false);
    await client.query('ROLLBACK TO SAVEPOINT duplicate');
    assert.equal(await remaining(),1);
  } finally {pg.Pool.prototype.query=original;}
  await client.query('ROLLBACK');
  step='confirm both original invitations intact';
  assert.equal(await remaining(),2);
  console.log('PASS: protected table, app authentication functions on shared DB, activation, password validation, duplicate/reuse denial. Rolled back; both codes unused.');
} catch {
  await client.query('ROLLBACK').catch(()=>{});
  console.error('Activation check stopped at',step);
  process.exitCode=1;
} finally {await client.end().catch(()=>{});}
