// Disposable PostgreSQL only. Never use a shared DATABASE_URL or the team's credentials.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import pg from 'pg'
import { checkPreviewRegistry } from '../dist/previewRegistry.js'

test('hosting reader can see only enabled accounts and fails readiness with excessive grants', async t => {
  const bin = process.env.STAGE_POSTGRES_BIN
  assert.ok(bin, 'Set STAGE_POSTGRES_BIN to an installed PostgreSQL bin directory')
  const dir = mkdtempSync(join(tmpdir(), 'stage-reader-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const data = join(dir, 'db')
  const password = randomBytes(32).toString('hex')
  const pass = join(dir, 'pwd')
  writeFileSync(pass, password, { mode: 0o600 })
  const port = await new Promise((resolve, reject) => {
    const s = createServer().once('error', reject)
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port
      s.close(() => resolve(p))
    })
  })
  execFileSync(join(bin, 'initdb'), ['-D', data, '-U', 'fixture', '--auth=scram-sha-256',
    '--pwfile=' + pass, '--encoding=UTF8', '--no-locale'], { stdio: 'ignore' })
  const ctl = (...args) => execFileSync(join(bin, 'pg_ctl'), ['-D', data, ...args], { stdio: 'ignore' })
  ctl('-l', join(dir, 'server.log'), '-o', "-h 127.0.0.1 -k '' -p " + port, 'start')
  const pool = new pg.Pool({ host: '127.0.0.1', port, database: 'postgres', user: 'fixture', password, max: 1 })
  try {
    const sql = name => readFileSync(new URL('../../database/' + name, import.meta.url), 'utf8')
    await pool.query('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role')
    await pool.query(sql('003_shared_facilitators.sql'))
    await pool.query(sql('preview-reader.sql'))
    await pool.query('SET ROLE stage_preview_reader')
    await assert.rejects(checkPreviewRegistry(pool))
    await pool.query('RESET ROLE')
    for (const enabled of [true, false]) {
      await pool.query(`INSERT INTO public.stage_facilitators
        (key_hash, username, password_salt, password_hash, enabled) VALUES ($1, $2, $3, $4, $5)`,
        [randomBytes(32), enabled ? 'active' : 'disabled', randomBytes(16), randomBytes(64), enabled])
    }
    await pool.query('INSERT INTO public.stage_facilitators (key_hash) VALUES ($1)', [randomBytes(32)])
    await assert.rejects(checkPreviewRegistry(pool))
    await pool.query('SET ROLE stage_preview_reader')
    await checkPreviewRegistry(pool)
    assert.deepEqual((await pool.query('SELECT username FROM public.stage_facilitators')).rows,
      [{ username: 'active' }])
    await assert.rejects(pool.query('UPDATE public.stage_facilitators SET enabled=false'), { code: '42501' })
    // Permission errors discard the connection. Restore the restricted role on the new one.
    await pool.query('RESET ROLE; GRANT UPDATE (enabled) ON public.stage_facilitators TO stage_preview_reader')
    await pool.query('SET ROLE stage_preview_reader')
    await assert.rejects(checkPreviewRegistry(pool))
  } finally {
    await pool.end()
    ctl('-m', 'fast', 'stop')
  }
})
