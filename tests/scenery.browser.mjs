import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { joinChild } from './join-child.mjs'
import { openStageTool } from './stage-tools.mjs'
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
})
const click = (page, name) => page.getByRole('button', { name, exact: true }).click()
const origin = 'http://127.0.0.1:' + (Number(process.env.STAGE_TEST_WEB) || 4310)
const errors = []
const sceneCanvas = '.scene-inset > canvas'
const onScene = async (page) => page.locator(sceneCanvas).evaluate((c) => c.toDataURL())
async function drawTool(page, pad, name, x, y, endX, endY) {
  await click(page.locator('.pencil-shapes'), name)
  const box = await pad.boundingBox()
  await page.mouse.move(box.x + box.width * x, box.y + box.height * y)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * endX, box.y + box.height * endY, {steps:8})
  await page.mouse.up()
}
// Rasterize the actual receiving client's SVG so a broken mask cannot pass.
const sampleInk = page => page.locator('.workshop-scenery > svg').evaluate(async svg => {
  const copy = svg.cloneNode(true)
  copy.setAttribute('width','600')
  copy.setAttribute('height','300')
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy))
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = 600
  canvas.height = 300
  const ctx = canvas.getContext('2d')
  ctx.drawImage(img,0,0)
  return [180,270,300,330,420].map(x => ctx.getImageData(x,150,1,1).data[3] > 0)
})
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
    if (await side.getByRole('button', { name: 'חזרה לתפריט' }).isVisible()) await click(side, 'חזרה לתפריט')
    await click(side, name)
  }
  const castAction = async (name) => {
    await click(host, 'פעולות מהירות עבור צופה')
    await click(host.locator('.stage-direct'), name)
  }
  await host.goto(origin)
  await click(host, 'פתיחת הדגמה')
  const quiet = host.getByRole('button', { name:'הדגמה שקטה', exact:true })
  await quiet.or(host.locator('.actor.facilitator')).first().waitFor()
  if (await quiet.isVisible()) await quiet.click()
  await click(host, 'הזמנה למפגש')
  const href = await host.getByRole('link', { name: /פתיחת חלון משתתף/ }).getAttribute('href')
  assert.equal(new URL(href).origin, origin)
  await guest.goto(href)
  await joinChild(guest, 'צופה')
  await click(host, 'משתתפים במפגש')
  await click(side, 'אישור כניסה')
  await guest.locator('.shared-studio.circle').waitFor()
  assert.equal(await guest.locator('.actor[data-self] .self-suffix').textContent(), '(אני)')
  await menu('מעבר לבמה')
  await side.getByRole('group', { name: 'כלים על הבמה' }).waitFor()
  const guestSeat = guest.locator('.actor[data-self] .audience-cushion')
  await guestSeat.waitFor()
  assert.equal(await guest.locator('.audience-cushion').count(), 5)
  await castAction('העלאה לבמה')
  await guestSeat.waitFor({ state: 'detached' })
  assert.equal(await guest.locator('.audience-cushion').count(), 4)
  await castAction('ציור על הדמות')
  const hostBrush = host.locator('.actor-body .live-pad')
  for (const name of ['טוש','מחק','קו','מלבן','אליפסה'])
    await host.locator('.direct-art').getByRole('button',{ name, exact:true }).waitFor()
  await hostBrush.click()
  const guestBody = guest.locator('.actor[data-self] .actor-body > .applied-drawing')
  await guestBody.waitFor()
  await click(host, 'החזרת הקו האחרון שלי')
  await guestBody.waitFor({state:'detached'})
  await click(host, 'סיימתי')
  assert.equal(await host.locator('.direct-art, .live-pad').count(), 0)
  const fullWidth = (await host.locator('.shared-studio').boundingBox()).width
  assert.equal(await host.locator('.actor-name svg').count(), 0)
  await menu('רקעים ותפאורה')
  assert.equal((await host.locator('.shared-studio').boundingBox()).width, fullWidth)
  assert.equal(await side.locator('.scene-sample').count(), 4)
  assert.equal(await side.locator('.creation-upload b').innerText(), '+')
  await click(side, 'יצירת רקע')
  await host.locator('.scene-inset .live-pad').click({position:{x:16,y:16}})
  await guest.locator(sceneCanvas).waitFor()
  await click(host, 'החזרת הקו האחרון שלי')
  await guest.locator(sceneCanvas).waitFor({state:'detached'})
  await click(host, 'סיימתי')
  assert.equal(await host.locator('.direct-art, .live-pad').count(), 0)
  // A pending removal cannot leave an idle layer over the stage after Done.
  await click(host, 'ציור על הבמה')
  const hostPaper = host.locator('.draw-paper')
  const pickLine = host.locator('.pencil-hits path')
  const box = await hostPaper.boundingBox()
  await host.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4)
  await host.mouse.down()
  await host.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.55, { steps: 8 })
  await host.mouse.up()
  const guestLine = guest.locator('.workshop-scenery polyline')
  await guestLine.waitFor()
  await host.locator('.shared-studio.performing[aria-keyshortcuts="Delete"]').waitFor()
  assert.equal(await host.locator('.stage-removal').count(), 0)
  await hostPaper.click({button:'right',position:{x:24,y:24}})
  await pickLine.waitFor()
  await click(host, 'סיימתי')
  assert.equal(await host.locator('.dt-pen, .draw-paper, .removal-hits, .confirm-removal, [data-removing]').count(), 0)
  assert.equal(await guestLine.count(), 1)
  await click(host, 'ציור על הבמה')
  await hostPaper.waitFor()
  await click(host, 'גודל וסיבוב')
  await host.locator('.ink-controls').waitFor()
  await click(host, 'סיימתי')
  assert.equal(await host.locator('.dt-pen, .draw-paper, .ink-controls').count(), 0)
  await click(host, 'ציור על הבמה')
  await hostPaper.waitFor()
  await click(host, 'ביטול קו')
  await guestLine.waitFor({state:'detached'})
  await click(host, 'סיימתי')
  await openStageTool(host, 'יצירה על דמות או רקע')
  const grant = side.getByLabel('לאפשר ציור למשתתפים')
  if (!(await grant.isChecked())) await grant.click()
  await side.locator('.creation-access input:checked').waitFor()
  // A shared word stays together across multiple strokes. Its author can reopen
  // the pencil, select the same word, and restore the exact original geometry.
  await click(guest, 'עיפרון משותף')
  const pencil = guest.getByLabel('ציור ישירות על הבמה')
  const shared = host.locator('.workshop-scenery polyline')
  assert.ok(await guest.locator('.child-cue').evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  for (const [name, count] of [['מלבן',5], ['אליפסה',49]]) {
    await drawTool(guest,pencil,name,.2,.25,.8,.75)
    await shared.waitFor()
    assert.equal(await shared.evaluate(node => node.points.numberOfItems), count)
    await click(guest,'ביטול הקו שלי')
    await shared.waitFor({state:'detached'})
  }
  await drawTool(guest,pencil,'קו',.2,.5,.8,.5)
  await shared.waitFor({state:'attached'})
  await click(host,'ציור על הבמה')
  await drawTool(host,hostPaper,'קו',.5,.2,.5,.8)
  await shared.nth(1).waitFor({state:'attached'})
  assert.deepEqual(await sampleInk(host), [true,true,true,true,true])
  await drawTool(guest,pencil,'מחק',.4,.5,.6,.5)
  const mask = host.locator('.workshop-scenery mask')
  await mask.waitFor({state:'attached'})
  assert.deepEqual(await sampleInk(host), [true,false,true,false,true], 'Erase a segment without touching the host line')
  await click(guest,'ביטול הקו שלי')
  await mask.waitFor({state:'detached'})
  assert.deepEqual(await sampleInk(host), [true,true,true,true,true])
  await click(host,'ביטול קו')
  await shared.nth(1).waitFor({state:'detached'})
  await click(host,'סיימתי')
  await click(guest,'ביטול הקו שלי')
  await shared.waitFor({state:'detached'})
  await click(guest,'טוש')
  await guest.getByLabel('עובי העיפרון').press('Home')
  const area = await pencil.boundingBox()
  for (const n of [0, 1]) {
    const x = area.x + 38 + n * 30, y = area.y + 50
    await guest.mouse.move(x, y)
    await guest.mouse.down()
    await guest.mouse.move(x + 14, y + 30, {steps: 5})
    await guest.mouse.up()
  }
  await shared.nth(1).waitFor({state:'attached'})
  const original = await shared.evaluateAll(lines => lines.map(s => s.getAttribute('points')))
  assert.equal(await shared.first().getAttribute('stroke-width'), '1')
  await click(guest, 'סיימתי')
  await click(guest, 'עיפרון משותף')
  await click(guest, 'גודל וסיבוב')
  await click(guest, 'הקטנת הציור')
  await guest.getByText('75%', {exact:true}).waitFor()
  await click(guest, 'סיבוב הציור ימינה')
  await guest.getByText('15°', {exact:true}).waitFor()
  await host.waitForFunction(() => document.querySelector('.workshop-scenery polyline')?.transform.baseVal.getItem(0)?.matrix.b > 0)
  const matrix = await shared.first().getAttribute('transform')
  assert.equal(await shared.nth(1).getAttribute('transform'), matrix)
  assert.equal(await guest.locator('.workshop-scenery polyline').first().getAttribute('transform'), matrix)
  if (process.env.STAGE_INK_SCREENSHOT) await guest.screenshot({path:process.env.STAGE_INK_SCREENSHOT})
  await click(guest, 'איפוס גודל וסיבוב')
  await host.waitForFunction(() => document.querySelectorAll('.workshop-scenery polyline[transform]').length === 0)
  assert.deepEqual(await shared.evaluateAll(lines => lines.map(s => s.getAttribute('points'))), original)
  await click(guest, 'חזרה לעיפרון')
  await click(guest, 'ביטול הקו שלי')
  await shared.nth(1).waitFor({state:'detached'})
  await click(guest, 'ביטול הקו שלי')
  await shared.waitFor({state:'detached'})
  // Select the first line, not the most recent one, on a touch screen.
  for (const n of [0, 1]) {
    const x = area.x + 50 + n * 60, y = area.y + 98
    await guest.mouse.move(x, y)
    await guest.mouse.down()
    await guest.mouse.move(x + 12, y + 30, { steps: 5 })
    await guest.mouse.up()
  }
  await shared.nth(1).waitFor({state:'attached'})
  const remaining = await shared.nth(1).getAttribute('points')
  await guest.locator('.shared-studio.performing[aria-keyshortcuts="Delete"]').press('Delete')
  await pencil.waitFor({state:'detached'})
  const path = guest.locator('.pencil-hits path').first()
  await path.tap()
  await shared.nth(1).waitFor({state:'detached'})
  assert.equal(await shared.first().getAttribute('points'), remaining)
  await pencil.waitFor()
  await click(guest, 'סיימתי')
  await host.locator('.shared-studio.performing[aria-keyshortcuts="Delete"]').press('Delete')
  await host.locator('.pencil-hits path').click()
  await shared.waitFor({state:'detached'})
  await click(guest, 'הכלים שלי')
  const guestPanel = guest.locator('.dt-side')
  await click(guestPanel, 'ציור על הגוף')
  await click(guest, 'סגול כהה')
  const childPage = guest.getByLabel('ציור ישיר על הגוף')
  await childPage.waitFor()
  assert.equal(await guestPanel.count(), 0)
  assert.equal(await guest.getByRole('button', {name:'החלה על הדמות'}).count(), 0)
  await guest.getByRole('button', {name:'מחק', exact:true}).waitFor()
  await guest.getByRole('button', {name:'טוש', exact:true}).waitFor()
  await childPage.tap()
  const dot = host.locator('.onstage .actor-body .applied-drawing')
  await dot.waitFor()
  assert.equal(
    await dot.evaluate((c) =>
      c
        .getContext('2d')
        .getImageData(c.width / 2, c.height / 2, 1, 1)
        .data.join(','),
    ),
    '116,62,178,255',
  )
  await click(guest, 'החזרת הקו האחרון שלי')
  await dot.waitFor({ state: 'detached' })
  await click(guest, 'סיימתי')
  await openStageTool(host, 'עריכת אביזרים ותחפושות')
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
  await click(side, 'כוכב')
  await side.getByLabel('יעד האביזר').selectOption({ index: 0 })
  await click(side, 'הוספה למרחב')
  await guest.locator('.scene-inset .stage-prop').waitFor()
  await click(side, 'חזרה לתפריט')
  await click(host, 'הסתרת התפריט')
  await side.waitFor({state:'hidden'})
  await host.locator('.shared-studio.performing[aria-keyshortcuts="Delete"]').press('Delete')
  await host.locator('.scene-inset .pick-object').waitFor()
  await host.keyboard.press('Escape')
  await host.locator('.scene-inset .pick-object').waitFor({state:'detached'})
  await host.locator('.shared-studio.performing[aria-keyshortcuts="Delete"]').press('Delete')
  await host.locator('.scene-inset .pick-object').click()
  await guest.locator('.scene-inset .stage-prop').waitFor({state:'detached'})
  await click(host, 'הצגת התפריט')
  await openStageTool(host, 'הגדרות הכיסא הריק')
  await side.getByLabel('מי עובד מול הכיסא?').selectOption({ label: 'צופה' })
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
  await host.locator('.shared-studio.performing[aria-keyshortcuts="Delete"]').press('Delete')
  await host.locator('.physical-chair .pick-object').click()
  await childChair.waitFor({ state: 'detached' })
  assert.equal(await host.locator('.stage-removal .confirm-removal').count(), 0)
  await click(side, 'חזרה לתפריט')
  await castAction('חזרה לקהל')
  await childPage.waitFor({ state: 'detached' })
  await menu('רקעים ותפאורה')
  await click(side, 'בית')
  await guest.locator('.backdrop.home').waitFor()
  await host.locator('.backdrop.home').waitFor()
  assert.equal(await side.getByRole('button', {name:'החלת הרקע'}).count(), 0)
  assert.equal(await side.getByRole('button', {name:'ביטול', exact:true}).count(), 0)
  assert.equal(await side.getByRole('button', {name:'בית', exact:true}).getAttribute('aria-pressed'), 'true')
  await click(side, 'פארק')
  await guest.locator('.backdrop.garden').waitFor()
  await guestSeat.waitFor()
  for (const page of [host, guest]) assert.equal(await page.locator('.audience-cushion').count(), 5)
  await openStageTool(host, 'יצירה על דמות או רקע')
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
  await side.locator('.ink-adjust summary').click()
  const before = await pad.locator('canvas').evaluate(c => c.toDataURL())
  await click(side, 'הקטנת הציור')
  await click(side, 'סיבוב הציור שמאלה')
  assert.notEqual(await pad.locator('canvas').evaluate(c => c.toDataURL()), before)
  await click(side, 'ביטול פעולה')
  await click(side, 'ביטול פעולה')
  assert.equal(await pad.locator('canvas').evaluate(c => c.toDataURL()), before)
  await click(side, 'ביצוע מחדש')
  await click(side, 'ביצוע מחדש')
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
  await guest.locator('.backdrop.classroom').waitFor()
  assert.equal(await onScene(guest), expected)
  await click(side, 'איפוס רקע')
  await guest.locator('.backdrop.classroom').waitFor({ state: 'detached' })
  assert.equal(await onScene(guest), expected)
  // Remove a rotated brush stroke without opening the drawing panel.
  await host.locator('.shared-studio.performing[aria-keyshortcuts="Delete"]').press('Delete')
  const leg = host.locator('.scene-inset .removal-hits path').last()
  const firstMark = host.locator('.scene-inset .removal-hits path').first()
  const firstBefore = await firstMark.boundingBox()
  await leg.click()
  await guest.waitForFunction(old => document.querySelector('.scene-inset > canvas').toDataURL() !== old, expected)
  assert.equal(await onScene(guest), await onScene(host))
  await host.locator('.shared-studio.performing[aria-keyshortcuts="Delete"]').press('Delete')
  const firstAfter = await firstMark.boundingBox()
  assert.ok(Math.hypot(firstAfter.x - firstBefore.x, firstAfter.y - firstBefore.y) < 1)
  await click(host, 'ביטול מחיקה')
  await openStageTool(host, 'יצירה על דמות או רקע')
  await click(side, 'ניקוי')
  await click(side, 'החלה על הבמה')
  await guest.locator(sceneCanvas).waitFor({ state: 'detached' })
  await click(side, 'מלבן')
  await pad.scrollIntoViewIfNeeded()
  const padBounds = await pad.boundingBox()
  await host.mouse.move(padBounds.x + 24, padBounds.y + 52)
  await host.mouse.down()
  await host.mouse.move(padBounds.x + 42, padBounds.y + 62)
  await host.mouse.up()
  await click(side, 'החלה על הבמה')
  await guest.locator(sceneCanvas).waitFor()
  assert.equal(await side.getByRole('button', { name: 'החלה על הבמה' }).isEnabled(), true)
  assert.equal(await guest.locator('.shared-studio[aria-keyshortcuts=Delete]').count(), 0)
  await host.locator('.shared-studio.performing[aria-keyshortcuts="Delete"]').press('Delete')
  await host.locator('.scene-inset .removal-hits path').click()
  if (process.env.STAGE_REMOVAL_SCREENSHOT)
    await host.screenshot({ path: process.env.STAGE_REMOVAL_SCREENSHOT })
  await guest.locator(sceneCanvas).waitFor({state:'detached'})
  await host.waitForFunction(() => {
    const c = document.querySelector('.dt-side .creation-pad canvas')
    return !c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(Boolean)
  })
  // A seated guest needs both permissions to paint a shared backdrop.
  await menu('רקעים ותפאורה')
  const backgrounds = side.getByLabel('לאפשר החלפת רקע למשתתפים')
  if (!(await backgrounds.isChecked())) await backgrounds.click()
  await click(guest, 'הכלים שלי')
  await click(guestPanel, 'רקע')
  await click(guestPanel, 'יצירת רקע')
  const guestPad = guest.locator('.scene-inset .direct-stage-pad')
  await guestPad.waitFor()
  for (const tool of ['קו', 'מלבן', 'אליפסה']) {
    await click(guest, tool)
    const box = await guestPad.boundingBox()
    await guest.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.25)
    await guest.mouse.down()
    await guest.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.65)
    await guest.mouse.up()
    await host.locator(sceneCanvas).waitFor()
    await click(guest, 'החזרת הקו האחרון שלי')
    await host.locator(sceneCanvas).waitFor({state:'detached'})
  }
  await click(guest, 'טוש')
  await guestPad.tap()
  await host.locator(sceneCanvas).waitFor()
  assert.equal(await guestPanel.count(), 0)
  const fit = await guest.evaluate(() => {
    const scene = document.querySelector('.direct-stage-pad').getBoundingClientRect()
    const toolbar = document.querySelector('.direct-art').getBoundingClientRect()
    return scene.bottom <= toolbar.top + 1 && toolbar.bottom <= document.querySelector('.child-footer').getBoundingClientRect().top + 1
  })
  assert.equal(fit, true, 'Shared art controls must not cover the surface on a phone')
  await click(guest, 'החזרת הקו האחרון שלי')
  await host.locator(sceneCanvas).waitFor({state:'detached'})
  await guestPad.tap()
  await host.locator(sceneCanvas).waitFor()
  await click(guest, 'סיימתי')
  assert.equal(await onScene(guest), await onScene(host))
  await click(guest, 'הכלים שלי')
  await click(guestPanel, 'רקע')
  await click(guestPanel, 'יצירת רקע')
  await guestPad.tap()
  await openStageTool(host, 'יצירה על דמות או רקע')
  await grant.click()
  await guestPad.waitFor({ state: 'detached' })
  await click(host, 'סיום המפגש')
  await click(host, 'סיום לכולם')
  await guest.getByRole('heading', { name: 'המפגש הסתיים' }).waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'PASS two-client drawing, touch, selective removal of shared pencil, shapes, transformed lines, props, chair, draft undo and background changes.',
  )
} finally {
  await browser.close()
}
