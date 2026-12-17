// Local synthetic host + independent participant, never a shared server.
import { chromium } from 'playwright'
import { existsSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { joinChild } from './join-child.mjs'
const port = process.env.STAGE_TEST_WEB || '4312'
assert.match(port, /^(4310|4312|4370|4420)$/)
const base = 'http://127.0.0.1:' + port
const browser = await chromium.launch({
  ...(existsSync('/Applications/Google Chrome.app') ? { channel: 'chrome' } : {}),
  ...(process.env.STAGE_BROWSER_BIN ? { executablePath: process.env.STAGE_BROWSER_BIN } : {}),
})
const errors = []
async function make() {
  const page = await browser.newPage({
    locale: 'he-IL',
    viewport: { width: 1366, height: 768 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(e.name))
  return page
}
const button = (page, name) => page.getByRole('button', { name, exact: true })
const click = (page, name) => button(page, name).click()
const capture = async (page, name) => {
  if (!process.env.STAGE_CAPTURE) return
  const folder = 'docs/preview/review'
  mkdirSync(folder, { recursive: true })
  await page.evaluate(() => document.fonts.ready)
  assert.equal(await page.locator('input[type=password],video,input[value*="join="]').count(), 0)
  assert.doesNotMatch(
    await page.locator('body').innerText(),
    /https?:\/\/|#join=|[0-9a-f]{8}-[0-9a-f]{4}-/i,
  )
  await page.screenshot({
    path: folder + '/' + name + '.jpg',
    type: 'jpeg',
    quality: 88,
    animations: 'disabled',
  })
}
try {
  const host = await make(),
    guest = await make(),
    side = host.locator('.dt-side')
  const menu = async (name) => {
    if (await button(side, 'חזרה לתפריט').isVisible()) await click(side, 'חזרה לתפריט')
    await click(side, name)
  }
  await host.goto(base)
  await click(host, 'פתיחת הדגמה')
  const quiet = button(host, 'הדגמה שקטה')
  await quiet.or(host.locator('.actor.facilitator')).first().waitFor()
  if (await quiet.isVisible()) await quiet.click()
  await button(host, 'סיכום פעיל').waitFor()
  await click(host, 'סיכום פעיל')
  assert.equal(await side.locator('.session-roster li').count(), 4)
  const roster = side.locator('.session-roster')
  await roster.getByText('אור', {exact:true}).waitFor()
  const names = side.getByLabel('הצגת שמות החדר ברשימה')
  await names.uncheck()
  assert.equal(await roster.locator('bdi').count(), 0)
  await names.check()
  await roster.getByText('אור', {exact:true}).waitFor()
  for (const width of [320, 390, 1366]) {
    await host.setViewportSize({width, height:768})
    for (const selector of ['.dt-top', '.session-report']) {
      assert.ok(await host.locator(selector).evaluate(el =>
        el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().left >= -1 &&
        el.getBoundingClientRect().right <= innerWidth + 1), selector + ' at ' + width)
    }
  }
  await side.getByText('מעגל פתיחה', {exact:true}).first().waitFor()
  await side.getByText(/מתחילת ההדגמה/).waitFor()
  await click(host, 'סיכום פעיל')
  await click(host, 'הזמנה למפגש')
  const href = await host.getByRole('link', { name: /פתיחת חלון משתתף/ }).getAttribute('href')
  assert.equal(new URL(href).origin, base)
  await guest.goto(href)
  await joinChild(guest, 'דנה')
  await click(host, 'משתתפים במפגש')
  await click(side, 'אישור כניסה')
  await guest.locator('.shared-studio.circle').waitFor()
  await click(host,'הגדרות שיחה')
  await click(side,'דיבור ותגובות')
  await click(side, 'צוות בלבד')
  await guest.getByText(/כרגע מקשיבים/).waitFor()
  await side.getByLabel('החלפת שמות', { exact: false }).click()
  await guest.getByText('משתתף 1', { exact: true }).first().waitFor()
  await side.getByLabel('לאפשר תגובות', { exact: true }).click()
  await click(guest, 'תגובות')
  await click(guest, 'לב')
  await host.locator('.session-feedback [role=status]').getByText('💜').waitFor()
  await click(side, 'בחירת דוברים')
  await side.getByLabel('דנה', { exact: true }).click()
  await guest.getByText(/אפשר לפתוח מיקרופון/).waitFor()
  await capture(host, 'speech')
  await host.setViewportSize({width:320, height:768})
  await click(host.locator('.dt-top'),'סיכום')
  assert.equal(await guest.locator('.session-toggle').count(), 0)
  await side.getByLabel(/המפגש מיועד לבדיקה/).check()
  await click(side, 'בקשת הסכמה מהקבוצה')
  await side.getByText(/האיסוף עוד לא התחיל/).waitFor()
  assert.equal(await roster.count(), 0)
  await button(host, 'סיכום · ממתינים').waitFor()
  assert.ok(await host.locator('.dt-top').evaluate(el => el.scrollWidth <= el.clientWidth))
  const consent = guest.locator('.session-notice')
  await consent.getByText(/השם שבחרת לחדר/).waitFor()
  await button(consent, 'כן').waitFor()
  await capture(guest, 'summary-permission')
  await guest.setViewportSize({ width: 390, height: 844 })
  assert.equal(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await click(consent, 'כן')
  await button(host, 'סיכום פעיל').waitFor()
  assert.equal(await button(side, 'הכנת טיוטה').count(),0)
  await side.getByText('סיכום חי לצוות').waitFor()
  await side.locator('.session-roster').getByText('משתתף 4', { exact: true }).waitFor()
  assert.equal(await names.isChecked(), false)
  await names.check()
  await roster.locator('li').filter({hasText:'משתתף 4'}).getByText('דנה',{exact:true}).waitFor()
  assert.ok(await side.locator('.session-report').evaluate(el => el.scrollWidth <= el.clientWidth))
  await host.setViewportSize({width:1366,height:768})
  assert.equal(await side.locator('.session-roster li').count(), 5)
  assert.equal(await guest.locator('.session-roster').count(), 0)
  assert.equal(await guest.locator('.session-history').count(), 0)
  await menu('פעילויות חימום')
  await click(host, 'משחק כדור')
  for (const name of ['אור', 'גל']) {
    await host.locator('.actor').filter({hasText:name}).first().locator('.face').click()
    await host.locator('.actor[data-turn]').getByText(name,{exact:true}).waitFor()
  }
  await menu('פתיחה במעגל')
  await click(host, 'סיכום פעיל')
  const live = side.locator('.session-live-summary')
  const expectModel = process.env.STAGE_TEST_LLAMA === 'yes'
  await live.getByText(expectModel ? /ניסוח חי בעזרת מודל מקומי/ : /נתוני המפגש בתבנית קבועה/).waitFor({ timeout: 25000 })
  assert.match(await live.innerText(), /מספר המסירות היה 2|נרשמו 2 מסירות/)
  assert.doesNotMatch(await live.innerText(), /דנה|משתתף 4/)
  assert.equal(await guest.locator('.session-live-summary').count(), 0)
  console.log('PASS live summary source:', expectModel ? 'local model' : 'template')
  await click(host, 'סיום המפגש')
  await click(host,'לעיון בסיכום')
  const history = side.locator('.session-history')
  await history.getByText('משחק כדור', {exact: true}).waitFor()
  assert.deepEqual(await history.locator('strong').allTextContents(), ['מעגל פתיחה', 'בחירת פעילות חימום', 'משחק כדור', 'מעגל פתיחה'])
  assert.equal(await history.locator('li[aria-current=step]').count(), 1)
  assert.equal(await history.locator('time').first().innerText(), '0:00')
  assert.doesNotMatch(await history.innerText(), /(?:^|[^א-ת])(?:דנה|אור|גל|טל)(?![א-ת])/)
  await history.getByText(/קיבלו תור/).first().waitFor()
  await click(side, 'הכנת טיוטה')
  const source = expectModel ? /ניסוח מוגבל בעזרת מודל מקומי/ : /תבנית עובדתית ללא מודל/
  await side.getByText(source).waitFor({ timeout: 25000 })
  await side.getByText(/מספר המסירות היה 2|נרשמו 2 מסירות/).waitFor()
  assert.equal(await guest.getByText(source).count(), 0)
  console.log('PASS draft source:', expectModel ? 'local model' : 'template')
  await capture(host, expectModel ? 'summary-model' : 'summary')
  await click(side, 'עריכת הטיוטה')
  await side.locator('textarea').fill('טקסט זמני לבדיקה')
  await click(side, 'עדכון זמני')
  const edit = side.getByText('טקסט זמני לבדיקה')
  await edit.waitFor()
  assert.equal(await guest.getByText('טקסט זמני לבדיקה').count(), 0)
  await click(guest, 'הפסקת הסיכום')
  await edit.waitFor({ state: 'hidden' })
  assert.equal(await roster.count(), 0)
  assert.equal(await host.locator('.session-history').count(), 0)
  await button(side, 'בקשת הסכמה מהקבוצה').waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS: speech, alias, reaction, opt-in, editable facilitator draft and withdrawal')
} finally {
  await browser.close()
}
