// Explicit, one-time download for the isolated Hebrew summary experiment.
// Application startup and generation never download or update anything.
import { createHash } from 'node:crypto'
import {
  createReadStream,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
} from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

if (process.platform !== 'darwin' || process.arch !== 'arm64' || !existsSync('/usr/bin/sandbox-exec'))
  throw Error(
    'The isolated trial requires Apple Silicon and sandbox-exec. Template mode remains available.',
  )
const root = fileURLToPath(new URL('../.local', import.meta.url))
mkdirSync(root, { recursive: true, mode: 0o700 })
if (!lstatSync(root).isDirectory()) throw Error('Expected a local directory')
const dest = join(root, 'summary')
const archive = 'llama.tgz'
const engine = 'llama-b13267'
const assets = [
  [
    archive,
    'https://github.com/ggml-org/llama.cpp/releases/download/b13267/llama-b13267-bin-macos-arm64.tar.gz',
    '8823f4d9c70b8e69e51c86d361a7050bfa9a2b04d5ea2565f43e1757c8833a47',
  ],
  [
    'qwen.gguf',
    'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf',
    '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db',
  ],
]
async function sha256(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}
const present = existsSync(dest)
if (present && !lstatSync(dest).isDirectory()) throw Error('Unexpected local model path')
const work = present ? dest : mkdtempSync(join(root, 'summary-'))
try {
  for (const [name, url, digest] of assets) {
    const file = join(work, name)
    if (!present) {
      console.log('Downloading', name)
      execFileSync('/usr/bin/curl', [
        '-q',
        '--proto',
        '=https',
        '-fsSL',
        '--max-time',
        '600',
        '--retry',
        '2',
        url,
        '-o',
        file,
      ])
    }
    if (!lstatSync(file).isFile() || (await sha256(file)) !== digest)
      throw Error('Unexpected SHA-256 for ' + name)
  }
  if (!present) execFileSync('/usr/bin/tar', ['-xzf', archive], { cwd: work })
  if (!lstatSync(join(work, engine, 'llama-completion')).isFile()) throw Error('Missing local engine')
  if (!present) renameSync(work, dest)
  console.log('Verified model and archive. Enable with STAGE_TRIAL_LLAMA=yes npm run dev')
} finally {
  if (!present) rmSync(work, { recursive: true, force: true })
}
