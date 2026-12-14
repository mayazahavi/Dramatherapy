// Disposable single-organisation PostgreSQL instance for synthetic data only.
// This launcher never reads an existing DATABASE_URL or writes into an existing data directory.
import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:net'
import { configureLoopback } from './loopback.mjs'
import postgresDriver from 'pg'
const root = fileURLToPath(new URL('../', import.meta.url))
const bin =
  process.env.STAGE_POSTGRES_BIN ||
  join(
    root,
    '.local/tools/node_modules/@embedded-postgres',
    process.platform + '-' + process.arch,
    'native/bin',
  )
const run = (program, args, opts = {}) =>
  execFileSync(program, args, { cwd: root, encoding: 'utf8', ...opts })
async function requireFree(port) {
  await new Promise((ok, fail) => {
    const server = createServer()
    server.once('error', fail)
    server.listen(port, '127.0.0.1', () => server.close(ok))
  })
}
export async function localTrial({ media = false } = {}) {
  if (!existsSync(join(bin, 'initdb')) || !existsSync(join(bin, 'pg_ctl')))
    throw Error('Set STAGE_POSTGRES_BIN to the PostgreSQL bin directory')
  const web = Number(process.env.STAGE_TRIAL_PORT || 4598),
    postgres = Number(process.env.STAGE_TRIAL_DB_PORT || 55717)
  if (![web, web + 1, postgres].every((n) => Number.isInteger(n) && n >= 1024 && n < 65536))
    throw Error('Invalid ports')
  await Promise.all([web, web + 1, postgres].map(requireFree))
  const temp = mkdtempSync(join(tmpdir(), 'stage-trial-'))
  const pwd = randomBytes(32).toString('base64url')
  const data = join(temp, 'data')
  const pg = join(bin, 'pg_ctl')
  const url = 'http://127.0.0.1:' + web
  const api = 'http://127.0.0.1:' + (web + 1)
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    STAGE_PORT: String(web + 1),
    STAGE_DEV_WEB_PORT: String(web),
    STAGE_MANAGED_STAFF: 'yes',
    STAGE_ADMIN_SCHEDULING: 'yes',
    DATABASE_URL: 'postgres://trial:' + pwd + '@127.0.0.1:' + postgres + '/postgres',
  }
  const children = []
  let started = false,
    closed = false
  function close() {
    if (closed) return
    closed = true
    for (const child of children) if (child.exitCode === null) child.kill('SIGTERM')
    if (started) run(pg, ['-D', data, '-m', 'fast', 'stop'])
    rmSync(temp, { recursive: true, force: true })
  }
  try {
    writeFileSync(join(temp, 'pwd'), pwd, { mode: 0o600 })
    run(join(bin, 'initdb'), [
      '-D',
      data,
      '-U',
      'trial',
      '--auth=scram-sha-256',
      '--pwfile=' + join(temp, 'pwd'),
      '--encoding=UTF8',
      '--no-locale',
    ])
    run(pg, [
      '-D',
      data,
      '-l',
      join(temp, 'server.log'),
      '-o',
      '-h 127.0.0.1 -p ' + postgres + " -k '' -c log_statement=none -c log_min_error_statement=panic",
      'start',
    ])
    started = true
    run(process.execPath, ['scripts/staff-admin.mjs', 'migrate'], { env })
    const activation = run(
      process.execPath,
      ['scripts/staff-admin.mjs', 'bootstrap', 'admin@example.test'],
      { env },
    ).trim()
    // Only this disposable database is provisioned here. The application does
    // not inherit ownership or permission to rewrite its own audit history.
    const owner = new postgresDriver.Client({ connectionString: env.DATABASE_URL })
    await owner.connect()
    try {
      const appPassword = randomBytes(32).toString('hex')
      await owner.query(`
        CREATE ROLE stage_runtime LOGIN PASSWORD '${appPassword}';
        GRANT USAGE ON SCHEMA stage_ops TO stage_runtime;
        GRANT SELECT, INSERT, UPDATE ON stage_ops.accounts, stage_ops.meetings TO stage_runtime;
        GRANT SELECT, INSERT, DELETE ON stage_ops.assignments TO stage_runtime;
        GRANT SELECT, INSERT, UPDATE, DELETE ON stage_ops.links TO stage_runtime;
        GRANT SELECT, INSERT ON stage_ops.audit TO stage_runtime;
        CREATE POLICY server ON stage_ops.accounts TO stage_runtime USING(true) WITH CHECK(true);
        CREATE POLICY server ON stage_ops.meetings TO stage_runtime USING(true) WITH CHECK(true);
        CREATE POLICY server ON stage_ops.assignments TO stage_runtime USING(true) WITH CHECK(true);
        CREATE POLICY server ON stage_ops.links TO stage_runtime USING(true) WITH CHECK(true);
        CREATE POLICY server ON stage_ops.audit TO stage_runtime USING(true) WITH CHECK(true);
      `)
      env.DATABASE_URL =
        'postgres://stage_runtime:' + appPassword + '@127.0.0.1:' + postgres + '/postgres'
    } finally {
      await owner.end()
    }
    if (media) {
      const bin =
        process.env.STAGE_LIVEKIT_BIN ||
        join(root, '.local', process.platform === 'win32' ? 'livekit-server.exe' : 'livekit-server')
      if (!existsSync(bin)) throw Error('Set STAGE_LIVEKIT_BIN to the local LiveKit executable')
      await requireFree(7890)
      env.LIVEKIT_URL = 'ws://127.0.0.1:7890'
      env.LIVEKIT_API_KEY = randomBytes(18).toString('hex')
      env.LIVEKIT_API_SECRET = randomBytes(36).toString('hex')
      const conf = join(temp, 'livekit.yaml')
      configureLoopback(conf, env, 7890)
      const rtc = spawn(bin, ['--config', conf], {
        cwd: temp,
        env: { PATH: env.PATH, HOME: env.HOME },
        stdio: 'ignore',
      })
      children.push(rtc)
      let failed = false
      rtc.once('error', () => {
        failed = true
      })
      for (let n = 0; n < 100; n++) {
        if (failed || rtc.exitCode !== null || n === 99) throw Error('Local LiveKit did not start')
        if (
          await fetch('http://127.0.0.1:7890/').then(
            (r) => r.ok,
            () => false,
          )
        )
          break
        await delay(100)
      }
    }
    env.STAGE_TRIAL_SUMMARY = process.env.STAGE_TRIAL_SUMMARY === 'yes' ? 'yes' : 'no'
    env.STAGE_TRIAL_LLAMA = process.env.STAGE_TRIAL_LLAMA === 'yes' ? 'yes' : 'no'
    children.push(
      spawn(process.execPath, ['server/dist/main.js'], {
        cwd: root,
        env,
        stdio: ['ignore', 'ignore', 'inherit'],
      }),
    )
    children.push(
      spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), '--port', String(web)], {
        cwd: join(root, 'web'),
        env: {
          PATH: env.PATH,
          HOME: env.HOME,
          STAGE_DEV_API_PORT: env.STAGE_PORT,
          STAGE_TRIAL: 'yes',
        },
        stdio: ['ignore', 'ignore', 'inherit'],
      }),
    )
    for (let n = 0; n < 120; n++) {
      if (children.some((c) => c.exitCode !== null)) throw Error('Trial process failed')
      const ready = await Promise.all(
        [url, api].map((u) =>
          fetch(u)
            .then((r) => r.text())
            .then(
              () => true,
              () => false,
            ),
        ),
      )
      if (ready.every(Boolean)) return { url, api, activation, close, dbUrl: env.DATABASE_URL }
      await delay(150)
    }
    throw Error('Server failed to start')
  } catch (e) {
    close()
    throw e
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const trial = await localTrial({ media: process.argv.includes('--media') })
  process.on('SIGINT', trial.close)
  process.on('SIGTERM', trial.close)
  console.log('Local staff trial. Synthetic data only. All trial accounts are removed on exit.')
  console.log('Private one-time administrator link (do not forward or log):', trial.activation)
}
