import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Only counters enter the single-use model. Each terminal in the constrained
// grammar is derived from the same immutable snapshot as the validator.
export type Totals = { passes: number; turns: number; swaps: number; outages: number }
function alternatives({ passes, turns, swaps, outages }: Totals) {
  const choice = (noun: string, count: number, action: string) => [
    'מספר ' + noun + ' היה ' + count + '.',
    action + '.',
  ]
  return [
    choice(
      'המסירות',
      passes,
      passes === 0 ? 'לא נרשמו מסירות' : passes === 1 ? 'נרשמה מסירה אחת' : `נרשמו ${passes} מסירות`,
    ),
    choice(
      'העברות התור',
      turns,
      turns === 0 ? 'לא נרשמו העברות תור' : turns === 1 ? 'התור עבר פעם אחת' : `התור עבר ${turns} פעמים`,
    ),
    choice(
      'חילופי התפקידים',
      swaps,
      swaps === 0
        ? 'לא נרשמו חילופי תפקידים'
        : swaps === 1
          ? 'התפקידים הוחלפו פעם אחת'
          : `התפקידים הוחלפו ${swaps} פעמים`,
    ),
    choice(
      'הניתוקים',
      outages,
      outages === 0 ? 'לא נרשמו ניתוקים' : outages === 1 ? 'נרשם ניתוק אחד' : `נרשמו ${outages} ניתוקים`,
    ),
  ]
}
export function factualDraft(counts: Totals) {
  return alternatives(counts)
    .map((row) => row[0])
    .join(' ')
}
export function validateDraft(value: unknown, counts: Totals) {
  const choices = alternatives(counts)
  if (
    !Array.isArray(value) ||
    value.length !== choices.length ||
    !choices.every((row) => value.some((x) => row.includes(x)))
  )
    return null
  return value.join(' ')
}

const directory = fileURLToPath(new URL('../../.local/summary/', import.meta.url))
const binary = join(directory, 'llama-b13267/llama-completion')
const weights = join(directory, 'qwen.gguf')
const policy = [
  '(version 1)(allow default)',
  '(deny network-outbound)(deny network-bind (local ip "*:*"))',
  '(deny file-write* (subpath "/Users") (subpath "/private/tmp"))',
  '(deny file-read* (subpath "/Users"))',
  '(allow file-read* (subpath ' + JSON.stringify(directory.slice(0, -1)) + '))',
].join('\n')

// A single request cannot mix sessions. No socket, cache, prompt file, command
// line data or inherited server secrets. The model process exits after one draft.
function infer(options: string[][], signal: AbortSignal): Promise<string | null> {
  const instructions = [
    '<|im_start|>system',
    'Write a short factual Hebrew report as a JSON array. Pick one Hebrew sentence from each pair. Put the important actions first. Prefer active verbs. Do not add interpretations.<|im_end|>',
    '<|im_start|>user',
    JSON.stringify(options) + '<|im_end|>',
    '<|im_start|>assistant',
    '',
  ].join('\n')
  const rules = options.map(
    (row, i) => 'fact' + i + ' ::= ' + row.map((s) => JSON.stringify(JSON.stringify(s))).join(' | '),
  )
  // Permit different ordering while preventing repetition or omission by design.
  const orders = ['0123', '1023', '2013', '2103', '3012', '3210']
  const grammar = [
    'root ::= "[" (' +
      orders.map((s) => [...s].map((i) => 'fact' + i).join(' "," ')).join(' | ') +
      ') "]"',
    ...rules,
  ].join('\n')
  return new Promise((resolve) => {
    const child = spawn(
      '/usr/bin/sandbox-exec',
      [
        '-p',
        policy,
        binary,
        '--offline',
        '-m',
        weights,
        '--no-warmup',
        '--no-display-prompt',
        '--simple-io',
        '--no-conversation',
        '--device',
        'none',
        '-ngl',
        '0',
        '-t',
        '3',
        '-c',
        '1024',
        '--temp',
        '0',
        '--file',
        '/dev/stdin',
        '-n',
        '180',
        '--grammar-file',
        '/dev/fd/3',
      ],
      {
        cwd: directory,
        env: { PATH: '/usr/bin:/bin' },
        stdio: ['pipe', 'pipe', 'ignore', 'pipe'],
      },
    )
    let text = ''
    const stop = () => {
      child.kill('SIGKILL')
    }
    const timer = setTimeout(stop, 5000)
    signal.addEventListener('abort', stop, { once: true })
    child.on('error', () => {
      resolve(null)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      resolve(
        code === 0 && !signal.aborted && text.length <= 2048
          ? text.trim().replace(/\s*\[end of text\]$/, '')
          : null,
      )
    })
    child.stdout!.setEncoding('utf8').on('data', (chunk: string) => {
      text += chunk
      if (text.length > 2048) stop()
    })
    child.stdin!.on('error', stop).end(instructions)
    const rulesPipe = child.stdio[3] as NodeJS.WritableStream
    rulesPipe.on('error', stop).end(grammar)
  })
}

let occupied = false
export async function localDraft(counts: Totals, signal: AbortSignal) {
  if (
    process.env.STAGE_TRIAL_LLAMA !== 'yes' ||
    occupied ||
    signal.aborted ||
    process.platform !== 'darwin' ||
    process.arch !== 'arm64' ||
    !existsSync(binary) ||
    !existsSync(weights)
  )
    return null
  const { passes, turns, swaps, outages } = counts
  if (![passes, turns, swaps, outages].every((x) => Number.isSafeInteger(x) && x >= 0)) return null
  occupied = true
  try {
    const text = await infer(alternatives(counts), signal)
    return text && !signal.aborted ? validateDraft(JSON.parse(text), counts) : null
  } catch {
    return null
  } finally {
    occupied = false
  }
}
