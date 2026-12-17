// Full authentication/authorization path with disposable PostgreSQL and TLS.
// No cloud services, real staff accounts, or patient records are used.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { createHash, generateKeyPairSync, randomBytes, scryptSync, sign } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import pg from 'pg'
import { io } from 'socket.io-client'
import { isoCBOR } from '@simplewebauthn/server/helpers'

// A synthetic P-256 authenticator, for test only. The private key never enters
// the app server. Generates real signed WebAuthn responses without a real device.
function virtualPasskey(origin) {
  const rpID = new URL(origin).hostname
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const jwk = publicKey.export({ format: 'jwk' })
  const id = randomBytes(32)
  let handle, counter = 0
  const hash = value => createHash('sha256').update(value).digest()
  const cose = isoCBOR.encode(new Map([[1, 2], [3, -7], [-1, 1],
    [-2, Buffer.from(jwk.x, 'base64url')], [-3, Buffer.from(jwk.y, 'base64url')]]))
  const common = () => ({ id: id.toString('base64url'), rawId: id.toString('base64url'),
    type: 'public-key', clientExtensionResults: {}, authenticatorAttachment: 'platform' })
  const clientData = (type, challenge, suppliedOrigin = origin) =>
    Buffer.from(JSON.stringify({ type, challenge, origin: suppliedOrigin, crossOrigin: false }))
  return {
    register(options) {
      handle = options.user.id
      const header = Buffer.alloc(37)
      hash(rpID).copy(header)
      header[32] = 0x45 // presence, verification and attested credential
      const length = Buffer.alloc(2)
      length.writeUInt16BE(id.length)
      const authData = Buffer.concat([header, Buffer.alloc(16), length, id, cose])
      const attestation = isoCBOR.encode(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]))
      return { ...common(), response: {
        clientDataJSON: clientData('webauthn.create', options.challenge).toString('base64url'),
        attestationObject: Buffer.from(attestation).toString('base64url'), transports: ['internal'],
      } }
    },
    authenticate(options, { verifyUser = true, suppliedOrigin = origin } = {}) {
      const authData = Buffer.alloc(37)
      hash(rpID).copy(authData)
      authData[32] = verifyUser ? 5 : 1
      authData.writeUInt32BE(++counter, 33)
      const client = clientData('webauthn.get', options.challenge, suppliedOrigin)
      const signature = sign('sha256', Buffer.concat([authData, hash(client)]), privateKey)
      return { ...common(), response: { authenticatorData: authData.toString('base64url'),
        clientDataJSON: client.toString('base64url'), signature: signature.toString('base64url'), userHandle: handle } }
    },
  }
}

const freePort = () => new Promise((resolve, reject) => {
  const server = createServer().once('error', reject)
  server.listen(0, '127.0.0.1', () => {
    const port = server.address().port
    server.close(() => resolve(port))
  })
})
test('hardened HTTPS: persistent WebAuthn registration, signed authentication, replay block, invitations and credential revocation', { timeout: 100_000 }, async t => {
  const bin = process.env.STAGE_POSTGRES_BIN
  assert.ok(bin, 'Set STAGE_POSTGRES_BIN to installed PostgreSQL binaries')
  const dir = mkdtempSync(join(tmpdir(), 'stage-hardened-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const key = join(dir, 'test.key'), cert = join(dir, 'test.crt')
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost',
    '-keyout', key, '-out', cert], { stdio: 'ignore' })
  const ca = readFileSync(cert)
  const pgPort = await freePort(), port = await freePort()
  const data = join(dir, 'db'), password = randomBytes(32).toString('hex'), pass = join(dir, 'pwd')
  writeFileSync(pass, password, { mode: 0o600 })
  execFileSync(join(bin, 'initdb'), ['-D', data, '-U', 'fixture', '--auth=scram-sha-256',
    '--pwfile=' + pass, '--encoding=UTF8', '--no-locale'], { stdio: 'ignore' })
  const ctl = (...args) => execFileSync(join(bin, 'pg_ctl'), ['-D', data, ...args], { stdio: 'ignore' })
  ctl('-l', join(dir, 'server.log'), '-o', "-h 127.0.0.1 -k '' -p " + pgPort +
    ' -c ssl=on -c ssl_cert_file=' + cert + ' -c ssl_key_file=' + key, 'start')
  const pool = new pg.Pool({ host: '127.0.0.1', port: pgPort, user: 'fixture', password, database: 'postgres' })
  let app
  const clients = []
  try {
    await pool.query('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role')
    for (const file of ['003_shared_facilitators.sql', 'preview-reader.sql', '005_staff_passkeys.sql', '006_security_admin.sql'])
      await pool.query(readFileSync(new URL('../../database/' + file, import.meta.url), 'utf8'))
    const readerPass = randomBytes(32).toString('hex')
    await pool.query("ALTER ROLE stage_preview_reader LOGIN PASSWORD '" + readerPass + "'")
    const username = 'staff@example.test', staffPassword = randomBytes(24).toString('hex')
    const salt = randomBytes(16)
    await pool.query('INSERT INTO public.stage_facilitators (key_hash,username,password_salt,password_hash) VALUES ($1,$2,$3,$4)',
      [randomBytes(32), username, salt, scryptSync(staffPassword, salt, 64)])
    // Exercise the operator CLI against only this disposable database.
    const operator = args => execFileSync(process.execPath,
      [fileURLToPath(new URL('../../scripts/provision-security.mjs', import.meta.url)), ...args], {
        cwd: dir, env: { PATH: process.env.PATH, NODE_EXTRA_CA_CERTS: cert,
          STAGE_PASSKEY_ADMIN_DATABASE_URL: 'postgres://fixture:' + password + '@127.0.0.1:' + pgPort + '/postgres?sslmode=verify-full' },
        stdio: 'pipe',
      })
    operator(['site-key'])
    operator(['enroll', username])
    const siteKey = JSON.parse(readFileSync(join(dir, '.local/passkey-site-key.json'), 'utf8')).SITE_ACCESS_KEY
    const enrollmentFile = readdirSync(join(dir, '.local')).find(name => /^passkey-enrollment-/.test(name))
    const enrollmentCode = JSON.parse(readFileSync(join(dir, '.local', enrollmentFile), 'utf8')).enrollmentCode
    const origin = 'https://localhost:' + port
    const authenticator = virtualPasskey(origin)
    const reader = new pg.Pool({ host: '127.0.0.1', port: pgPort, user: 'stage_preview_reader',
      password: readerPass, database: 'postgres' })
    try {
      await assert.rejects(reader.query('UPDATE stage_security.staff_passkeys SET generation=gen_random_uuid()'), { code: '42501' })
      await assert.rejects(reader.query('DELETE FROM public.stage_facilitators'), { code: '42501' })
      await assert.rejects(reader.query('INSERT INTO stage_security.administrators VALUES ($1)',[randomBytes(32)]), { code: '42501' })
      await assert.rejects(reader.query('SELECT * FROM stage_security.admin_audit'), { code: '42501' })
      await assert.rejects(reader.query('SELECT * FROM stage_security.admin_list($1,$2)',[randomBytes(32),'00000000-0000-0000-0000-000000000000']))
    } finally { await reader.end() }
    app = spawn(process.execPath, [fileURLToPath(new URL('../dist/main.js', import.meta.url))], {
      env: {
        PATH: process.env.PATH, STAGE_PORT: String(port), PUBLIC_ORIGIN: origin,
        STAGE_TLS_CERT: cert, STAGE_TLS_KEY: key, STAGE_SHARED_DB: 'yes', STAGE_HARDENED: 'yes',
        SITE_ACCESS_KEY: siteKey,
        NODE_EXTRA_CA_CERTS: cert,
        DATABASE_URL: 'postgres://stage_preview_reader:' + readerPass + '@127.0.0.1:' + pgPort + '/postgres?sslmode=verify-full',
        LIVEKIT_URL: 'wss://127.0.0.1:1', LIVEKIT_API_KEY: 'test-only', LIVEKIT_API_SECRET: randomBytes(32).toString('hex'),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    await new Promise((ok, reject) => {
      app.once('exit', code => reject(Error('Hardened test server failed to start: ' + code)))
      app.stdout.on('data', bytes => { if (bytes.toString().includes('Stage server ready')) ok() })
      app.stderr.on('data', () => {}) // no credentials in logs
    })
    async function connect() {
      const socket = io(origin, { extraHeaders: { Origin: origin }, ca, rejectUnauthorized: true,
        transports: ['websocket'], forceNew: true, reconnection: false, autoConnect: false, timeout: 3000 })
      clients.push(socket)
      let state
      socket.on('state', value => { state = value })
      const enabled = new Promise(resolve => socket.once('staff:hardened', resolve))
      await new Promise((ok, reject) => {
        socket.once('connect', ok)
        socket.once('connect_error', reject)
        socket.connect()
      })
      assert.equal(await enabled, true)
      return { socket, state: () => state, command: input => socket.timeout(8000).emitWithAck('command', input) }
    }
    const host = await connect(), guest = await connect(), outsider = await connect()
    assert.equal((await outsider.command({ op: 'create', seed: true, name: 'test' })).ok, false)
    assert.equal((await outsider.command({ op: 'issueGuestInvite' })).ok, false)
    const credential = { username, password: staffPassword, siteKey }
    assert.equal((await host.command({ op: 'signIn', credential })).ok, false)
    assert.equal((await host.command({ op: 'passkeyBegin', credential: { ...credential, siteKey: 'wrong' } })).ok, false)
    const enrollment = await host.command({ op: 'passkeyBegin', credential: { ...credential, enrollmentCode } })
    const concurrent = await outsider.command({ op: 'passkeyBegin', credential: { ...credential, enrollmentCode } })
    assert.equal(enrollment.data?.kind, 'registration')
    assert.equal(concurrent.data?.kind, 'registration')
    const response = authenticator.register(enrollment.data.options)
    const competingDevice = virtualPasskey(origin)
    const competingResponse = competingDevice.register(concurrent.data.options)
    assert.equal((await guest.command({ op: 'passkeyFinish', response })).ok, false) // wrong socket/challenge
    // The first valid enrollment consumes its operator grant.
    assert.equal((await host.command({ op: 'passkeyFinish', response })).ok, true)
    assert.equal((await host.command({ op: 'passkeyFinish', response })).ok, false)
    assert.equal((await outsider.command({ op: 'passkeyFinish', response: competingResponse })).ok, false)
    const stored = (await pool.query('SELECT credential_id,enrollment_hash FROM stage_security.staff_passkeys')).rows[0]
    assert.equal(stored.credential_id, response.id)
    assert.equal(stored.enrollment_hash, null)
    assert.ok((await host.command({ op: 'signOut' })).ok)
    const wrong = await host.command({ op: 'passkeyBegin', credential })
    assert.equal(wrong.data?.kind, 'authentication')
    assert.equal((await host.command({ op: 'passkeyFinish',
      response: authenticator.authenticate(wrong.data.options, { verifyUser: false }) })).ok, false)
    const login = await host.command({ op: 'passkeyBegin', credential })
    const assertion = authenticator.authenticate(login.data.options)
    assert.equal((await outsider.command({ op: 'passkeyFinish', response: assertion })).ok, false)
    assert.equal((await host.command({ op: 'passkeyFinish', response: assertion })).ok, true)
    assert.equal((await host.command({ op: 'passkeyFinish', response: assertion })).ok, false)
    assert.equal((await pool.query('SELECT sign_count FROM stage_security.staff_passkeys')).rows[0].sign_count, '2')
    assert.equal((await host.command({op:'securityAdmin',action:'list'})).ok,false)
    assert.equal((await outsider.command({op:'securityAdmin',action:'create',username:'attack@example.test'})).ok,false)
    const room = await host.command({ op: 'create', name: 'מנחה', hosts: 1 })
    assert.equal(room.ok, true)
    assert.equal((await guest.command({ op: 'join', roomId: room.roomId, name: 'משתתף' })).ok, false)
    const canceled = await host.command({ op: 'issueGuestInvite' })
    assert.ok(canceled.ok)
    assert.ok((await host.command({ op: 'revokeGuestInvite', id: canceled.data.id })).ok)
    assert.equal((await guest.command({ op: 'checkInvite', roomId: canceled.data.token })).availability, 'invalid')
    const issued = await host.command({ op: 'issueGuestInvite' })
    assert.ok(issued.ok)
    const joined = await guest.command({ op: 'join', roomId: issued.data.token, name: 'משתתף' })
    assert.ok(joined.ok)
    assert.equal(guest.state().status, 'waiting')
    assert.deepEqual(guest.state().people, [])
    assert.equal(guest.state().personalInvites, undefined)
    assert.equal((await guest.command({ op: 'issueGuestInvite' })).ok, false)
    assert.equal((await outsider.command({ op: 'join', roomId: issued.data.token, name: 'לא מורשה' })).ok, false)
    assert.ok((await host.command({ op: 'approve', id: joined.selfId })).ok)
    assert.ok((await host.command({ op: 'end' })).ok)
    assert.equal((await outsider.command({ op: 'checkInvite', roomId: issued.data.token })).availability, 'invalid')
    // An operator reset revokes the old credential generation, including the signed-in socket.
    operator(['replace', username, '--confirm-revoke'])
    assert.equal((await pool.query('SELECT credential_id FROM stage_security.staff_passkeys')).rows[0].credential_id, null)
    const revoked = new Promise(resolve => host.socket.once('staff:revoked', resolve))
    void host.command({ op: 'create', name: 'מנחה' }).catch(() => {})
    await Promise.race([revoked, wait(8000).then(() => { throw Error('Staff was not revoked') })])

    // Explicit operator bootstrap; no web action can grant an administrator role.
    const adminUser='admin@example.test', adminPassword=randomBytes(24).toString('hex')
    const adminKey=randomBytes(32), adminSalt=randomBytes(16)
    await pool.query('INSERT INTO public.stage_facilitators (key_hash,username,password_salt,password_hash) VALUES ($1,$2,$3,$4)',
      [adminKey,adminUser,adminSalt,scryptSync(adminPassword,adminSalt,64)])
    operator(['bootstrap-admin',adminUser,'--confirm-admin'])
    assert.throws(()=>operator(['bootstrap-admin',username,'--confirm-admin']))
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM stage_security.administrators')).rows[0].n,1)
    const before = new Set(readdirSync(join(dir,'.local')))
    operator(['enroll',adminUser])
    const adminFile = readdirSync(join(dir,'.local')).find(name=>!before.has(name)&&/^passkey-enrollment-/.test(name))
    const adminCode = JSON.parse(readFileSync(join(dir,'.local',adminFile),'utf8')).enrollmentCode
    const admin = await connect(), adminDevice = virtualPasskey(origin)
    const adminStart = await admin.command({op:'passkeyBegin',credential:{username:adminUser,password:adminPassword,siteKey,enrollmentCode:adminCode}})
    assert.equal(adminStart.data?.kind,'registration')
    assert.equal((await admin.command({op:'passkeyFinish',response:adminDevice.register(adminStart.data.options)})).securityAdmin,true)
    assert.equal((await admin.command({op:'create',name:'Admin'})).ok,false)
    const list = await admin.command({op:'securityAdmin',action:'list'})
    assert.ok(list.ok)
    assert.equal(list.data.accounts.some(row=>row.username===adminUser),false)
    assert.equal((await admin.command({op:'securityAdmin',action:'disable',username:adminUser,confirm:true})).ok,false)
    const newUser = 'new-staff@example.test', newPassword=randomBytes(22).toString('hex')
    const created = await admin.command({op:'securityAdmin',action:'create',username:newUser})
    assert.ok(created.ok)
    assert.equal(created.data.choosePassword,true)
    assert.equal((await admin.command({op:'securityAdmin',action:'create',username:newUser})).ok,false)
    const newStaff=await connect(), newDevice=virtualPasskey(origin)
    const initial={username:newUser,password:newPassword,siteKey,enrollmentCode:created.data.enrollmentCode}
    assert.equal((await newStaff.command({op:'passkeyBegin',credential:{...initial,enrollmentCode:'wrong'}})).ok,false)
    const newStart=await newStaff.command({op:'passkeyBegin',credential:initial})
    assert.equal(newStart.data?.kind,'registration')
    assert.equal((await newStaff.command({op:'passkeyFinish',response:newDevice.register(newStart.data.options)})).ok,true)
    assert.equal((await newStaff.command({op:'securityAdmin',action:'list'})).ok,false)
    assert.equal((await newStaff.command({op:'signOut'})).ok,true)
    const newLogin=await newStaff.command({op:'passkeyBegin',credential:{username:newUser,password:newPassword,siteKey}})
    assert.equal(newLogin.data?.kind,'authentication')
    assert.equal((await newStaff.command({op:'passkeyFinish',response:newDevice.authenticate(newLogin.data.options)})).ok,true)
    assert.equal((await admin.command({op:'securityAdmin',action:'disable',username:newUser})).ok,false)
    const disabled = new Promise(resolve=>newStaff.socket.once('staff:revoked',resolve))
    assert.equal((await admin.command({op:'securityAdmin',action:'disable',username:newUser,confirm:true})).ok,true)
    await Promise.race([disabled,wait(8000).then(()=>{throw Error('Admin block did not revoke staff')})])
    const blocked=await connect()
    assert.equal((await blocked.command({op:'passkeyBegin',credential:{username:newUser,password:newPassword,siteKey}})).ok,false)
    const enabledAgain=await admin.command({op:'securityAdmin',action:'enable',username:newUser,confirm:true})
    assert.equal(enabledAgain.data?.choosePassword,true)
    assert.notEqual(enabledAgain.data.enrollmentCode,created.data.enrollmentCode)
    const replacement=await admin.command({op:'securityAdmin',action:'replace',username:newUser,confirm:true})
    assert.equal(replacement.data?.choosePassword,true)
    assert.notEqual(replacement.data.enrollmentCode,enabledAgain.data.enrollmentCode)
    assert.equal((await blocked.command({op:'passkeyBegin',credential:{...initial,enrollmentCode:enabledAgain.data.enrollmentCode}})).ok,false)
    const secondUser='second-staff@example.test', firstPassword=randomBytes(20).toString('hex')
    const second=await connect(), secondDevice=virtualPasskey(origin)
    const secondCreated=await admin.command({op:'securityAdmin',action:'create',username:secondUser})
    const secondBegin=await second.command({op:'passkeyBegin',credential:{username:secondUser,password:firstPassword,siteKey,enrollmentCode:secondCreated.data.enrollmentCode}})
    assert.equal((await second.command({op:'passkeyFinish',response:secondDevice.register(secondBegin.data.options)})).ok,true)
    const replaced=await admin.command({op:'securityAdmin',action:'replace',username:secondUser,confirm:true})
    assert.equal(replaced.data?.choosePassword,false)
    const secondAgain=await connect(), newSecondDevice=virtualPasskey(origin)
    const secondRe=await secondAgain.command({op:'passkeyBegin',credential:{username:secondUser,password:firstPassword,siteKey,enrollmentCode:replaced.data.enrollmentCode}})
    assert.equal(secondRe.data?.kind,'registration')
    assert.equal((await secondAgain.command({op:'passkeyFinish',response:newSecondDevice.register(secondRe.data.options)})).ok,true)
    const recovered=await admin.command({op:'securityAdmin',action:'recover',username:secondUser,confirm:true})
    assert.equal(recovered.data?.choosePassword,true)
    const secondRecovery=await connect(), recoveryDevice=virtualPasskey(origin)
    const finalPassword=randomBytes(20).toString('hex')
    const recovery=await secondRecovery.command({op:'passkeyBegin',credential:{username:secondUser,password:finalPassword,siteKey,enrollmentCode:recovered.data.enrollmentCode}})
    assert.equal(recovery.data?.kind,'registration')
    assert.equal((await secondRecovery.command({op:'passkeyFinish',response:recoveryDevice.register(recovery.data.options)})).ok,true)
    assert.equal((await secondRecovery.command({op:'signOut'})).ok,true)
    assert.equal((await secondRecovery.command({op:'passkeyBegin',credential:{username:secondUser,password:firstPassword,siteKey}})).ok,false)
    const relogin=await secondRecovery.command({op:'passkeyBegin',credential:{username:secondUser,password:finalPassword,siteKey}})
    assert.equal(relogin.data?.kind,'authentication')
    assert.equal((await secondRecovery.command({op:'passkeyFinish',response:recoveryDevice.authenticate(relogin.data.options)})).ok,true)
    const audit=(await pool.query('SELECT action FROM stage_security.admin_audit ORDER BY at')).rows.map(row=>row.action)
    assert.deepEqual(audit,['create','disable','enable','replace','create','replace','recover'])

  } finally {
    for (const socket of clients) socket.disconnect()
    if (app && app.exitCode === null) {
      app.kill('SIGTERM')
      await new Promise(resolve => app.once('exit', resolve))
    }
    await pool.end()
    ctl('-m', 'fast', 'stop')
  }
})
