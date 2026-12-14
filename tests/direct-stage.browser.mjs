import { chromium } from 'playwright'
import { existsSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'

const port = process.env.STAGE_TEST_WEB ?? '4310'
assert.match(port, /^(4310|4312|4420)$/)
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
})
const page = await browser.newPage({
  viewport: { width: 1366, height: 768 },
  locale: 'he-IL',
  reducedMotion: 'reduce',
})
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(5500)
const button = (root, name) => root.getByRole('button', { name, exact: true })
const click = (root, name) => button(root, name).click()
const side = page.locator('.dt-side')
const actor = (name) =>
  page
    .locator('.actor')
    .filter({ has: page.getByText(name, { exact: true }) })
    .first()
const face = (name) => actor(name).locator('.face').click()
const tools = page.locator('.stage-direct')
const capture = async (name) => {
  if (!process.env.STAGE_CAPTURE) return
  const dir = 'docs/preview/review'
  mkdirSync(dir, { recursive: true })
  await page.evaluate(() => document.fonts.ready)
  await page.mouse.move(2, 2)
  await page.screenshot({ path: dir + '/stage-' + name + '.jpg', quality: 88, animations: 'disabled' })
}
const menu = async (name) => {
  if (await button(side, 'חזרה לתפריט').isVisible()) await click(side, 'חזרה לתפריט')
  await click(side, name)
}
try {
  await page.goto('http://127.0.0.1:' + port)
  await click(page, 'פתיחת הדגמה')
  const quiet = button(page, 'הדגמה שקטה')
  await quiet.or(page.locator('.actor.facilitator')).first().waitFor()
  if (await quiet.isVisible()) await quiet.click()
  await page.locator('.actor.facilitator').waitFor()
  await click(page, 'פעולות מהירות עבור אור')
  await click(tools, 'בחירת כמה משתתפים')
  await face('גל')
  assert.equal(await page.locator('.actor[data-chosen]').count(), 2)
  await capture('selection')
  await tools.getByText('הרשאות לבחירה').click()
  await tools.getByLabel('ציור', { exact: true }).waitFor()
  await capture('permissions')
  const before = await tools.getByLabel('ציור', { exact: true }).isChecked()
  await tools.getByLabel('ציור', { exact: true }).click()
  await tools.waitFor({ state: 'hidden' })
  for (const name of ['גל', 'אור']) {
    await click(page, 'פעולות מהירות עבור ' + name)
    await tools.getByText('הרשאות לבחירה').click()
    assert.equal(await tools.getByLabel('ציור', { exact: true }).isChecked(), !before)
    await page.keyboard.press('Escape')
    await tools.waitFor({ state: 'hidden' })
  }
  await menu('פעילויות חימום')
  await click(side, 'העברת חפץ דמיוני')
  await click(page, 'ניסוי תנועת ראש')
  await page.getByText(/אפשר להמשיך בלחיצה או במקלדת/).waitFor()
  await capture('head')
  await click(page, 'חזרה ללחיצה')
  await click(page, 'עריכת החפץ המשותף')
  await click(tools, 'לב')
  await tools.locator('button[aria-pressed="true"]').filter({ hasText: 'לב' }).waitFor()
  await click(tools, 'כוכב')
  await click(tools, 'גדול')
  await tools.locator('button[aria-pressed="true"]').filter({ hasText: 'גדול' }).waitFor()
  await capture('object')
  await face('טל')
  await tools.waitFor({ state: 'hidden' })
  await side.getByText('עכשיו אצל טל', { exact: true }).waitFor()
  await click(side, 'משחק כדור')
  await side.getByText('עכשיו אצל אור', { exact: true }).waitFor()
  await face('טל')
  await side.getByText('עכשיו אצל טל', { exact: true }).waitFor()
  await capture('pass')
  await click(page, 'מסירה לבא בתור')
  await side.getByText('עכשיו אצל אור', { exact: true }).waitFor()
  await click(side, 'סיום החימום')
  await menu('סבב דופק')
  await click(side, 'התחלת סבב')
  await face('גל')
  await page.locator('.actor[data-turn]').getByText('גל', { exact: true }).waitFor()
  await click(side, 'הסתרת השאלה')
  await click(side, 'החזרת השאלה')
  await click(side, 'סיום הסבב')
  await menu('משחקי תפקידים')
  await side.getByLabel('תפקיד בסצנה 1').fill('ילד')
  await side.getByLabel('תפקיד בסצנה 2').fill('מורה')
  await click(side, 'התחלת משחק ופתיחת במה')
  await page.locator('.onstage .actor-body').first().waitFor()
  await click(page, 'פעולות מהירות עבור אור')
  const size = page.getByRole('slider', { name: 'שינוי גודל גוף של אור' })
  const rect = await actor('אור').locator('.face').boundingBox()
  await size.press('End')
  await tools.locator('.body-size[data-size="1.5"]').waitFor()
  assert.equal((await actor('אור').locator('.face').boundingBox()).width, rect.width)
  await capture('body')
  await page.keyboard.press('Escape')
  await click(side, 'כיסא ריק')
  const chair = page.locator('.physical-chair')
  if (!(await chair.count())) await side.locator('.creation-apply').click()
  await chair.click()
  await click(tools, 'הוספת דמות מופשטת')
  await chair.locator('.chair-figure').waitFor()
  await chair.press('Enter')
  await capture('chair')
  await click(tools, 'הסרת הדמות')
  await chair.locator('.chair-figure').waitFor({ state: 'hidden' })
  assert.equal(await chair.count(), 1)
  assert.deepEqual(errors, [])
  console.log(
    'PASS direct multi-select permissions, stage object, direct pass, body slider, chair and keyboard',
  )
} catch (e) {
  console.error(errors, (await page.locator('body').innerText()).slice(-800))
  throw e
} finally {
  await browser.close()
}
