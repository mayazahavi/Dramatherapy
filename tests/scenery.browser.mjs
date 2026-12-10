import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
})
const click = (page, name) => page.getByRole('button', { name, exact: true }).click()
const origin = 'http://127.0.0.1:' + (process.env.STAGE_TEST_WEB === '4312' ? '4312' : '4310')
const errors = []
const sceneCanvas = '.scene-inset > canvas'
const onScene = async (page) => page.locator(sceneCanvas).evaluate((c) => c.toDataURL())
try {
  const host = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    locale: 'he-IL',
    reducedMotion: 'reduce',
  })
  const guest = await browser.newPage({
    locale: 'he-IL',
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  })
  for (const page of [host, guest]) {
    page.setDefaultTimeout(8000)
    page.on('pageerror', (e) => errors.push(e.message))
  }
  const side = host.locator('.dt-side')
  const menu = async (name) => {
    await click(side, 'חזרה לתפריט')
    await click(side, name)
  }
  await host.goto(origin)
  await click(host, 'פתיחת הדגמה')
  await click(host, 'הזמנה למפגש')
  const href = await host.getByRole('link', { name: /פתיחת חלון משתתף/ }).getAttribute('href')
  assert.equal(new URL(href).origin, origin)
  await guest.goto(href)
  await guest.getByLabel('כינוי').fill('צופה')
  await click(guest, 'בקשת כניסה')
  await click(host, 'משתתפים במפגש')
  await click(side, 'אישור כניסה')
  await guest.locator('.shared-studio.circle').waitFor()
  assert.equal(
    await guest.locator('.dt-dock').getByRole('button', { name: 'ציור', exact: true }).count(),
    0,
  )
  await menu('עבודה על הבמה')
  await click(side, 'פתיחת במה ללא משחק')
  await click(side, 'צופה · העלאה לבמה')
  await menu('ציור ויצירה')
  const grant = side.getByLabel('לאפשר ציור למשתתפים')
  if (!(await grant.isChecked())) await grant.click()
  await side.locator('.creation-access input:checked').waitFor()
  await guest.locator('.dt-dock').getByRole('button', { name: 'ציור', exact: true }).tap()
  await guest.getByRole('button', { name: 'סגול', exact: true }).tap()
  const childPage = guest.getByLabel('ציור ישירות על הבמה')
  await childPage.waitFor()
  const box = await childPage.boundingBox()
  await guest.touchscreen.tap(box.x + box.width * 0.5, box.y + box.height * 0.4)
  const dot = host.locator('.floor .workshop-scenery circle')
  await dot.waitFor()
  assert.equal(await dot.getAttribute('fill'), '#7378a4')
  await click(guest, 'ביטול קו')
  await dot.waitFor({ state: 'detached' })
  await menu('אביזרים ותחפושות')
  await click(side, 'כתר')
  await side.getByLabel('יעד האביזר').selectOption({ index: 1 })
  await click(side, 'הצמדה לגוף')
  await guest.locator('.onstage .attached-prop').waitFor()
  await click(side, 'עריכת כתר')
  const hat = guest.locator('.attached-prop')
  const oldHat = await hat.evaluate((node) => node.style.left)
  await click(side, 'הזזת האביזר שמאלה')
  await guest.waitForFunction(
    (oldHat) => document.querySelector('.attached-prop')?.style.left !== oldHat,
    oldHat,
  )
  await side.getByLabel('גודל האביזר').press('ArrowRight')
  await side.getByLabel('זווית האביזר').press('ArrowLeft')
  await click(side, 'שמירת האביזר')
  await guest.locator('.attached-prop > div[style*="-5deg"]').waitFor()
  await click(side, 'ניקוי כל האביזרים')
  await guest.locator('.attached-prop').waitFor({ state: 'detached' })
  await menu('הכיסא הריק')
  await side.getByLabel('מי יושב בכיסא?').fill('דמות מהסיפור')
  await click(side, 'הוספת כיסא')
  await guest.locator('.physical-chair').getByText('דמות מהסיפור').waitFor()
  const childChair = guest.locator('.physical-chair')
  const originalHeight = await childChair.evaluate((node) => node.style.top)
  await click(side, 'הזזת הכיסא למעלה')
  await guest.waitForFunction(
    (previous) => document.querySelector('.physical-chair')?.style.top !== previous,
    originalHeight,
  )
  const old = await childChair.evaluate((node) => node.style.left)
  await host.locator('.physical-chair').press('ArrowRight')
  await guest.waitForFunction(
    (old) => document.querySelector('.physical-chair')?.style.left !== old,
    old,
  )
  await click(side, 'הסרת הכיסא')
  await childChair.waitFor({ state: 'detached' })
  await menu('עבודה על הבמה')
  await click(side, 'צופה · החזרה לקהל')
  await childPage.waitFor({ state: 'detached' })
  await menu('רקעים ותפאורה')
  await click(side, 'פארק')
  await click(side, 'החלת הרקע')
  await guest.locator('.backdrop.garden').waitFor()
  await menu('ציור ויצירה')
  const pad = side.getByLabel('משטח יצירה')
  await pad.scrollIntoViewIfNeeded()
  const rect = await pad.boundingBox()
  // Draw a bench using freehand input, then compare the two clients' rendered pixels.
  for (const line of [
    [
      [0.33, 0.6],
      [0.68, 0.6],
      [0.68, 0.67],
      [0.33, 0.67],
      [0.33, 0.6],
    ],
    [
      [0.36, 0.67],
      [0.34, 0.8],
    ],
    [
      [0.65, 0.67],
      [0.67, 0.8],
    ],
  ]) {
    for (const [i, [x, y]] of line.entries()) {
      await host.mouse.move(rect.x + rect.width * x, rect.y + rect.height * y, { steps: i ? 3 : 1 })
      if (!i) await host.mouse.down()
    }
    await host.mouse.up()
  }
  assert.equal(await guest.locator(sceneCanvas).count(), 0)
  await click(side, 'החלה על הבמה')
  const expected = await onScene(host)
  assert.ok(
    await host.locator(sceneCanvas).evaluate((c) =>
      c
        .getContext('2d')
        .getImageData(0, 0, c.width, c.height)
        .data.some((x) => x > 0),
    ),
  )
  assert.equal(await onScene(guest), expected)
  if (process.env.STAGE_SCENERY_SCREENSHOT)
    await host.screenshot({ path: process.env.STAGE_SCENERY_SCREENSHOT, animations: 'disabled' })
  await menu('רקעים ותפאורה')
  await click(side, 'כיתה')
  await click(side, 'החלת הרקע')
  await guest.locator('.backdrop.classroom').waitFor()
  assert.equal(await onScene(guest), expected)
  await click(side, 'איפוס רקע')
  await guest.locator('.backdrop.classroom').waitFor({ state: 'detached' })
  assert.equal(await onScene(guest), expected)
  await menu('ציור ויצירה')
  await click(side, 'ניקוי')
  await click(side, 'החלה על הבמה')
  await guest.locator(sceneCanvas).waitFor({ state: 'detached' })
  // A seated guest needs both permissions to paint a shared backdrop.
  await menu('רקעים ותפאורה')
  const backgrounds = side.getByLabel('לאפשר החלפת רקע למשתתפים')
  if (!(await backgrounds.isChecked())) await backgrounds.click()
  await click(guest, 'כלי השתתפות')
  const guestPanel = guest.locator('.dt-side')
  await click(guestPanel, 'רקע')
  await click(guestPanel, 'יצירת רקע')
  const guestPad = guestPanel.getByLabel('משטח יצירה')
  await guestPad.tap()
  await click(guestPanel, 'החלה על הבמה')
  await host.locator(sceneCanvas).waitFor()
  assert.equal(await onScene(guest), await onScene(host))
  await menu('ציור ויצירה')
  await grant.click()
  await guestPad.waitFor({ state: 'detached' })
  await click(host, 'סיום המפגש')
  await click(host, 'סיום לכולם')
  await guest.getByRole('heading', { name: 'המפגש הסתיים' }).waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'PASS two-client drawing with permission, touch and undo, shared scene pixels, hat fitting and rotation, chair naming/movement, garden/classroom/neutral changes and clearing.',
  )
} finally {
  await browser.close()
}
