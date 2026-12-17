// Operator-only offline bootstrap; never paste output into chat or commit it.
import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
function seed() {
  let output = '', count = 0, value = 0
  for (const byte of randomBytes(20)) {
    value = (value << 8) | byte
    count += 8
    while (count >= 5) {
      count -= 5
      output += alphabet[(value >>> count) & 31]
    }
    value &= (1 << count) - 1
  }
  return output
}
const accounts = process.argv.slice(2).map(value => value.trim().normalize('NFKC').toLowerCase())
if (accounts.length < 1 || accounts.length > 128 || new Set(accounts).size !== accounts.length ||
    accounts.some(value => !/^[^\s@]{1,64}@[a-z0-9.-]+\.[a-z]{2,63}$/i.test(value) || value.length > 254)) {
  console.error('Usage: node scripts/provision-security.mjs staff1@example.test [staff2@example.test ...]')
  process.exit(1)
}
const seeds = Object.fromEntries(accounts.map(account => [account, seed()]))
const config = {
  SITE_ACCESS_KEY: randomBytes(32).toString('base64url'),
  STAFF_TOTP_SEEDS: JSON.stringify(seeds),
  authenticatorSetup: accounts.map(account => ({
    account,
    secret: seeds[account],
    uri: 'otpauth://totp/' + encodeURIComponent('Dramatherapy:' + account) + '?' +
      new URLSearchParams({ secret: seeds[account], issuer: 'Dramatherapy', algorithm: 'SHA1', digits: '6', period: '30' }),
  })),
}
const output = resolve('.local/security-setup.json')
mkdirSync(dirname(output), { recursive: true, mode: 0o700 })
try {
  writeFileSync(output, JSON.stringify(config, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
} catch {
  console.error('Unable to write private setup file; it may already exist. Refusing to overwrite it.')
  process.exit(1)
}
console.log('Created .local/security-setup.json. Open only in a private operator session. Do not share or commit this file.')
