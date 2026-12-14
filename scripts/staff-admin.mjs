import { readFileSync } from 'node:fs'
import { db } from '../server/dist/facilitator.js'
import { bootstrap } from '../server/dist/operations.js'

try {
  if (!process.env.DATABASE_URL) throw Error()
  const [action, email] = process.argv.slice(2)
  if (action === 'migrate') {
    const migration = readFileSync(
      new URL('../database/004_staff_operations.sql', import.meta.url),
      'utf8',
    )
    await db().query('BEGIN;\n' + migration + '\nCOMMIT;')
    console.log('Staff operations schema ready')
  } else if (action === 'bootstrap' && email) {
    const origin = new URL(
      process.env.PUBLIC_ORIGIN || 'http://127.0.0.1:' + Number(process.env.STAGE_DEV_WEB_PORT || 4310),
    )
    if (origin.protocol !== 'https:' && origin.hostname !== '127.0.0.1') throw Error()
    const { link } = await bootstrap(email)
    process.stdout.write(origin.origin + '/#' + link + '\n')
  } else throw Error()
} catch {
  console.error('Could not complete setup. Check DATABASE_URL, schema and initial administrator status.')
  process.exitCode = 1
} finally {
  await db().end()
}
