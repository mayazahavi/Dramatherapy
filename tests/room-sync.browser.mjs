// One invitation and three isolated profiles. Exercise rendered state, not just socket ACKs.
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { joinChild } from './join-child.mjs'

const port = process.env.STAGE_TEST_WEB || '4310'
assert.match(port, /^(4310|4312|4420)$/)
const base = 'http://127.0.0.1:' + port
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
})
const errors = []
const profiles = []
const open = async (width, height) => {
  const page = await browser.newPage({
    viewport: { width, height },
    reducedMotion: 'reduce',
    locale: 'he-IL',
  })
  page.setDefaultTimeout(5500)
  page.on('pageerror', (err) => errors.push(err.message))
  profiles.push(page)
  return page
}
const button = (page, name) => page.getByRole('button', { name, exact: true })
const click = (page, name) => button(page, name).click()
const every = (fn) => Promise.all(profiles.map(fn))
const actor = (page, name) => page.locator('.actor').filter({ hasText: name })
const turn = (name, pages = profiles) =>
  Promise.all(
    pages.map(async (page) => {
      await page.locator('.actor[data-turn]').filter({ hasText: name }).waitFor()
      assert.equal(await page.locator('.actor[data-turn]').count(), 1)
    }),
  )
const times = []
async function measure(action, verify) {
  const start = performance.now()
  await action()
  await verify()
  times.push(Math.round(performance.now() - start))
}
try {
  const host = await open(1366, 768)
  await host.goto(base)
  await click(host, 'פתיחת הדגמה')
  const quiet = button(host, 'הדגמה שקטה')
  await quiet.or(host.locator('.actor.facilitator')).first().waitFor()
  if (await quiet.isVisible()) await quiet.click()
  await click(host, 'הזמנה למפגש')
  const href = await host.getByRole('link', { name: /פתיחת חלון משתתף/ }).getAttribute('href')
  assert.equal(new URL(href).origin, base)
  await click(host, 'משתתפים במפגש')
  const first = await open(1280, 800)
  const second = await open(390, 844)
  for (const [page, name] of [
    [first, 'דנה'],
    [second, 'יובל'],
  ]) {
    await page.goto(href)
    await joinChild(page, name)
    await click(host, 'אישור כניסה')
    await actor(page, name).waitFor()
  }
  await every((page) => page.locator('.actor').nth(5).waitFor())
  if (await button(host, 'חזרה לתפריט').isVisible()) await click(host, 'חזרה לתפריט')
  const select = (name) => actor(host, name).locator('.face').click()
  await click(host, 'סבב דופק')
  await every((page) => page.getByText('איך הגעתי היום למפגש?', { exact: true }).waitFor())
  await every(async (page) => assert.equal(await page.locator('.actor[data-turn]').count(), 0))
  await click(host, 'עריכת שאלת הסבב')
  await host.getByLabel('שאלת הסבב', { exact: true }).fill('איך עבר היום?')
  await measure(
    () => click(host, 'הצגת השאלה לכולם'),
    () =>
      every((page) => page.locator('.circle-mid').getByText('איך עבר היום?', { exact: true }).waitFor()),
  )
  await measure(
    () => select('יובל'),
    () => turn('יובל'),
  )
  console.log('PASS shared question and turn')
  await click(host, 'פעילויות חימום')
  await click(host, 'משחק כדור')
  await every((page) => page.locator('.passing-item').waitFor())
  if (!(await actor(host, 'דנה').and(host.locator('[data-turn]')).count())) await select('דנה')
  await turn('דנה')
  for (let i = 0; i < 20; i++) {
    const [sender, name] = i % 2 ? [second, 'דנה'] : [first, 'יובל']
    await measure(
      () => click(sender, 'בחירה למסירה אל ' + name),
      () => turn(name),
    )
  }
  console.log('PASS 20 alternating passes')
  await second.context().setOffline(true)
  await actor(host, 'יובל').waitFor({ state: 'detached' })
  await click(host, 'מעבר לבמה')
  await select('דנה')
  await click(host.locator('.stage-direct'), 'העלאה לבמה')
  await first.locator('.actor.onstage').filter({ hasText: 'דנה' }).waitFor()
  await second.context().setOffline(false)
  await every((page) => page.locator('.actor.onstage').filter({ hasText: 'דנה' }).waitFor())
  await every((page) => actor(page, 'יובל').waitFor())
  console.log('PASS rejoin after phase change')
  await click(host, 'שיתוף וסגירה')
  await every((page) => page.locator('.shared-studio.circle').waitFor())
  await every(async (page) => assert.equal(await page.locator('.actor[data-turn]').count(), 0))
  await second.reload()
  await second.getByText('מה אני לוקח מהמפגש?', { exact: true }).waitFor()
  assert.equal(await second.locator('.actor[data-turn]').count(), 0)
  await select('יובל')
  await turn('יובל')
  await first.reload()
  await turn('יובל')
  await click(host, 'פתיחה במעגל')
  await every((page) => page.locator('.actor[data-turn]').waitFor({ state: 'detached' }))
  assert.deepEqual(errors, [])
  times.sort((a, b) => a - b)
  const p95 = times[Math.ceil(times.length * 0.95) - 1]
  console.log(
    'PASS return to circle and reload. Local input to all views, n=%s p95=%sms max=%sms',
    times.length,
    p95,
    times.at(-1),
  )
  assert.ok(p95 <= 3000)
} finally {
  await browser.close()
}
