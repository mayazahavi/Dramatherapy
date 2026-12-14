import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'

const port = process.env.STAGE_TEST_WEB || '4310'
assert.ok(Number.isInteger(Number(port)) && Number(port) >= 1024 && Number(port) < 65535)
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
})
const p = await browser.newPage({ viewport: { width: 1366, height: 768 }, locale: 'he-IL', reducedMotion: 'reduce' })
p.setDefaultTimeout(4500)
const errors = []
p.on('pageerror', e => errors.push(e.message))
const side = p.locator('.dt-side')
const button = (root, name) => root.getByRole('button', { name, exact: true })
const click = name => button(side, name).click()
const stageAction = async (name, action) => {
  await button(p, 'פעולות מהירות עבור ' + name).click()
  await button(p.locator('.stage-direct'), action).click()
}
async function check(n) {
  await p.evaluate(() => document.fonts.ready)
  await p.waitForFunction(count => document.querySelectorAll('.actor.seated').length === count, n)
  await p.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
  const result = await p.evaluate(() => {
    const field = document.querySelector('.studio-field').getBoundingClientRect()
    const cushions = [...document.querySelectorAll('.audience-cushion')]
    const seats = [...document.querySelectorAll('.actor.seated')].map(person => {
      const seat = person.querySelector('.audience-cushion')?.getBoundingClientRect()
      const face = person.querySelector('.face').getBoundingClientRect()
      return seat && { centered: Math.abs(seat.x + seat.width / 2 - face.x - face.width / 2) < 1,
        inside: seat.left >= field.left - 1 && seat.right <= field.right + 1 && seat.bottom <= field.bottom + 1 }
    })
    return { total: cushions.length, seats }
  })
  assert.equal(result.total, n)
  assert.ok(result.seats.every(s => s?.centered && s.inside), JSON.stringify(result))
}
try {
  await p.goto('http://127.0.0.1:' + port)
  await button(p, 'פתיחת הדגמה').click()
  const quiet = button(p, 'הדגמה שקטה')
  await quiet.or(p.locator('.actor.facilitator')).first().waitFor()
  if (await quiet.isVisible()) await quiet.click()
  await p.locator('.shared-studio.circle').waitFor()
  assert.equal(await p.locator('.audience-cushion').count(), 0)
  await click('מעבר לבמה')
  await p.locator('.shared-studio.performing').waitFor()
  await check(4)
  for (const [width, height] of [[1080,1920], [390,844], [1366,768]]) {
    await p.setViewportSize({ width, height })
    await check(4)
  }
  if (!(await side.isVisible())) await p.locator('.dt-reveal').click()
  for (const [i, name] of ['אור','גל'].entries()) {
    await stageAction(name, 'העלאה לבמה')
    await check(3 - i)
  }
  for (const [i, name] of ['גל','אור'].entries()) {
    await stageAction(name, 'חזרה לקהל')
    await check(i + 3)
  }
  await click('פתיחה במעגל')
  await p.locator('.shared-studio.circle').waitFor()
  assert.equal(await p.locator('.audience-cushion').count(), 0)
  // The participant list and direct stage actions must operate on the same cast.
  for (const [i, name] of ['גל', 'טל', 'אור'].entries()) {
    await button(p, 'משתתפים במפגש').click()
    await click('פעולות עבור ' + name)
    await click('העברה לבמה')
    await check(3 - i)
  }
  await click('חזרה לתפריט')
  assert.ok((await p.locator('.lead-player').innerText()).includes('גל'))
  await stageAction('גל', 'חזרה לקהל')
  await check(2)
  assert.ok((await p.locator('.lead-player').innerText()).includes('טל'))
  assert.deepEqual(errors, [])
  console.log('PASS audience 4,3,2,3,4, circle and compatible roster actions at ' + port)
} finally { await browser.close() }
