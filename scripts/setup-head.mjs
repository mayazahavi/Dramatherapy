// Development only. Run before starting Vite, never during a session.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile, mkdtemp, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'

const target = fileURLToPath(new URL('../web/public/gesture-trial/', import.meta.url))
const model =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'
const hashes = {
  'face_landmarker.task': '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',
  'vision_bundle.mjs': 'de83c48ff329717a27aeb528d5ef5f47f077c628a5302dc483aca5b513e7464b',
  'wasm/vision_wasm_internal.js': '6f6b86509cf9e163ea1cfec7edc8cf53732699c04781e4c21c557c1ba402310e',
  'wasm/vision_wasm_internal.wasm': 'cb3ec20026a9aecc2a81a93c25630ceb5389297ddb7a5f0bd61dd09cde606b9b',
  'wasm/vision_wasm_nosimd_internal.js':
    '9f8fc960e363f0fb2f42f7937b97ae9cf9a5630490f71031fa90caa9bb121938',
  'wasm/vision_wasm_nosimd_internal.wasm':
    '924274fcd5ac8985f6570a8573e7971b7bd2d580ba1b8f3beb0ba8f95db6347c',
}
function verify(name, data) {
  if (createHash('sha256').update(data).digest('hex') !== hashes[name])
    throw Error('Unexpected local asset or download: ' + name)
}
const cache = await mkdtemp(join(tmpdir(), 'head-vision-'))
try {
  let unpacked = false
  for (const name of Object.keys(hashes)) {
    const file = join(target, name)
    try {
      verify(name, await readFile(file))
      continue
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
    }
    let data
    if (name === 'face_landmarker.task') {
      const response = await fetch(model, { redirect: 'error', signal: AbortSignal.timeout(60000) })
      if (!response.ok) throw Error('Face landmark model unavailable')
      data = Buffer.from(await response.arrayBuffer())
    } else {
      if (!unpacked) {
        const args = [
          'install',
          '--prefix',
          '.',
          '--no-save',
          '--ignore-scripts',
          '--no-fund',
          '--no-audit',
          '@mediapipe/tasks-vision@0.10.32',
        ]
        const cli = process.env.npm_execpath
        if (cli) execFileSync(process.execPath, [cli, ...args], { cwd: cache })
        else execFileSync('npm', args, { cwd: cache, shell: process.platform === 'win32' })
        unpacked = true
      }
      data = await readFile(join(cache, 'node_modules/@mediapipe/tasks-vision', name))
    }
    verify(name, data)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, data, { flag: 'wx' })
    verify(name, await readFile(file))
  }
  console.log('Verified six local MediaPipe Face Landmarker assets for Vite development.')
} finally {
  await rm(cache, { recursive: true, force: true })
}
