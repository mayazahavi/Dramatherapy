import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { issueStaffResetCode } from './facilitator.js'

async function run() {
  if (!process.stdin.isTTY || !process.stdout.isTTY || !process.stderr.isTTY || process.argv.length !== 2) {
    process.stderr.write('Use an interactive terminal with no arguments or redirection.\n')
    process.exitCode = 1
    return
  }
  if (process.env.DATABASE_URL || process.env.STAGE_SHARED_DB === 'yes') throw Error()
  const terminal = createInterface({ input: process.stdin, output: process.stdout, historySize: 0 })
  try {
    const verified = await terminal.question(
      'Local accounts only. Have you verified the staff member’s identity independently? Type YES to proceed: ',
    )
    if (verified !== 'YES') throw Error()
    const username = await terminal.question('Verified account username: ')
    const password = readFileSync(new URL('../../.local/postgres-password', import.meta.url), 'utf8').trim()
    if (!/^[A-Za-z0-9_-]{43}$/.test(password)) throw Error()
    process.env.DATABASE_URL = 'postgres://stage_dev:' + password + '@127.0.0.1:55432/postgres'
    const code = await issueStaffResetCode(username)
    if (!code) throw Error()
    process.stdout.write('Single use, valid for 10 minutes. Give privately to verified staff only.\n' + code + '\n')
  } finally {
    terminal.close()
  }
}

run().catch(() => {
  process.stderr.write('Could not issue a local reset code.\n')
  process.exitCode = 1
})
