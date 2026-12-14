// Only these aggregates may enter the optional, separately operated local model.
// A model may select wording and order. The numbers and every allowed sentence
// come from the same snapshot, never from free-form model output.
export type Totals = { passes: number; turns: number; swaps: number; outages: number }
function alternatives({ passes, turns, swaps, outages }: Totals) {
  return [
    [`מספר המסירות היה ${passes}.`, `נרשמו ${passes} מסירות.`],
    [`מספר העברות התור היה ${turns}.`, `נרשמו ${turns} העברות תור.`],
    [`מספר חילופי התפקידים היה ${swaps}.`, `נרשמו ${swaps} חילופי תפקידים.`],
    [`מספר הניתוקים היה ${outages}.`, `נרשמו ${outages} ניתוקים.`],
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
let occupied = false
export async function localDraft(counts: Totals, signal: AbortSignal) {
  if (process.env.STAGE_TRIAL_LLAMA !== 'yes' || occupied || signal.aborted) return null
  occupied = true
  const options = alternatives(counts)
  try {
    const response = await fetch('http://127.0.0.1:8087/completion', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        prompt:
          'בחרו משפט אחד מכל זוג וכתבו אותם לפי סדר קריא במערך JSON בלבד. ' + JSON.stringify(options),
        n_predict: 220,
        cache_prompt: false,
        temperature: 0,
        stream: false,
        json_schema: {
          type: 'array',
          minItems: 4,
          maxItems: 4,
          items: { type: 'string', enum: options.flat() },
        },
      }),
    })
    if (!response.ok || !response.body) return null
    let raw = ''
    const decoder = new TextDecoder()
    const reader = response.body.getReader()
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      raw += decoder.decode(value, { stream: true })
      if (raw.length > 16384 || signal.aborted) {
        await reader.cancel()
        return null
      }
    }
    return validateDraft(JSON.parse(JSON.parse(raw + decoder.decode()).content), counts)
  } catch {
    return null
  } finally {
    occupied = false
  }
}
