import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import config from '../../web/vite.config.ts'

const root = fileURLToPath(new URL('../../', import.meta.url))

test('development server is loopback-only and never exposes private workspace paths', () => {
  const server = config.server
  assert.equal(server?.host, '127.0.0.1')
  assert.equal(server?.fs?.strict, true)
  const allowed = server?.fs?.allow?.map((p) => resolve(p)).sort()
  assert.deepEqual(allowed, ['web', 'media', 'node_modules'].map((p) => resolve(root, p)).sort())
  for (const pattern of [
    '**/.local/**',
    '**/server/**',
    '**/.env*',
    '**/.git/**',
    '**/database/**',
    '**/media/server.*',
  ]) {
    assert.ok(server?.fs?.deny?.includes(pattern), 'Expected deny rule ' + pattern)
  }
})

test('live browser origin and filesystem boundaries block a harmless test fixture', async (t) => {
  if (process.env.STAGE_TEST_RUNNING !== 'yes') {
    t.skip('Set STAGE_TEST_RUNNING=yes to probe a running local demo')
    return
  }
  const fixture = fileURLToPath(import.meta.url)
  for (const suffix of ['', '?raw', '?import']) {
    const result = await fetch('http://127.0.0.1:4310/@fs' + fixture + suffix)
    assert.equal(result.status, 403)
    await result.body?.cancel()
  }
  const result = await fetch('http://127.0.0.1:4311/socket.io/?EIO=4&transport=polling', {
    headers: { Origin: 'https://example.invalid' },
  })
  assert.equal(result.status, 403)
  await result.body?.cancel()
})
