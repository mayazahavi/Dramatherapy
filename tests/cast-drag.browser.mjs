import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'
import { joinChild } from './join-child.mjs'

const port = Number(process.env.STAGE_TEST_WEB || 4310)
assert.ok(Number.isInteger(port) && port >= 1024 && port < 65535)
const origin = 'http://127.0.0.1:' + port
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
})
const errors = []
const open = async (width, height) => {
  const page = await browser.newPage({
    locale: 'he-IL',
    viewport: { width, height },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(5000)
  page.on('pageerror', (e) => errors.push(e.message))
  return page
}
const button = (page, name) => page.getByRole('button', { name, exact: true })
const actor = (page, name) => page.locator('.actor').filter({ has: page.getByText(name, { exact: true }) })
const point = async (locator, y = 0.5) => {
  const b = await locator.boundingBox()
  return [b.x + b.width / 2, b.y + b.height * y]
}
async function drop(page, source, target) {
  await source.waitFor()
  await source.scrollIntoViewIfNeeded()
  await page.mouse.move(...(await point(source)))
  await page.mouse.down()
  await page.mouse.move(...target, { steps: 12 })
  await page.mouse.up()
}
async function drag(page, who, height) {
  await drop(page, actor(page, who).locator('.face'), await point(page.locator('.studio-field'), height))
}
async function dragDouble(page, name) {
  const face = actor(page, name).locator('.face')
  // The mobile role panel resizes the stage. Wait for the new layout and
  // verify the face is an actual pointer target before measuring its center.
  await face.hover()
  const [x, y] = await point(face)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y - 20, { steps: 4 })
  const zone = page.locator('.double-drop').first()
  await zone.waitFor()
  await page.mouse.move(...await point(zone), { steps: 10 })
  await page.mouse.up()
}
async function waitCast(page, count, lead) {
  await page.waitForFunction(
    ([count, lead]) => {
      const actors = document.querySelectorAll('.actor.onstage')
      const cushions = document.querySelectorAll('.audience-cushion')
      return (
        actors.length === count &&
        actors.length + cushions.length === document.querySelectorAll('.actor').length &&
        (!lead || document.querySelector('.actor.lead-player')?.textContent.includes(lead))
      )
    },
    [count, lead],
    { timeout: 5000 },
  )
}
try {
  const host = await open(1366, 768)
  await host.goto(origin)
  await button(host, 'פתיחת הדגמה').click()
  const quiet = button(host, 'הדגמה שקטה')
  await quiet.or(host.locator('.actor.facilitator')).first().waitFor()
  if (await quiet.isVisible()) await quiet.click()
  await host.locator('.actor.facilitator').waitFor()
  const facilitator = host.locator('.actor.facilitator')
  const quick = facilitator.locator('.sd-trigger')
  const popover = host.locator('.stage-direct')
  await quick.click()
  await button(popover, 'מעבר למרכז המעגל').click()
  await popover.waitFor({state:'detached'})
  await quick.click()
  await button(popover, 'חזרה למקום שלי').click()
  await popover.waitFor({state:'detached'})
  await drag(host, 'אור', 0.5)
  await host.waitForFunction(
    () => {
      const center = (node) => {
        const b = node.getBoundingClientRect()
        return [b.x + b.width / 2, b.y + b.height / 2]
      }
      const [x, y] = center(document.querySelector('.studio-field'))
      const [a, b] = center(
        [...document.querySelectorAll('.actor')].find((n) => n.textContent.includes('אור')),
      )
      return Math.hypot(a - x, b - y) < 3
    },
    null,
    { timeout: 5000 },
  )

  await button(host, 'מעבר לבמה').click()
  await waitCast(host, 0)
  const dragHost = async (y) => {
    await facilitator.locator('.face').hover()
    await drop(host, facilitator.locator('.face'), await point(host.locator('.studio-field'), y))
  }
  await dragHost(0.36)
  await waitCast(host, 1)
  await facilitator.locator('.actor-body svg.body').waitFor()
  assert.equal(await facilitator.locator('.body-handle').count(), 0)
  assert.equal(await facilitator.locator('.audience-cushion').count(), 0)
  assert.equal(await host.locator('.actor.lead-player').count(), 0)
  await quick.click()
  assert.equal(await popover.getByText('הרשאות לבחירה').count(), 0)
  await button(popover, 'הגדלת הגוף').click()
  await popover.locator('[data-size="1.25"]').waitFor()
  await popover.locator('select').selectOption('dance')
  await facilitator.locator('.body.pose-dance').waitFor()
  await quick.click()
  await popover.getByText('אביזרים על הדמות').click()
  await button(popover, 'כתר').click()
  await facilitator.locator('.hat-anchor .attached-prop').waitFor()
  await quick.click()
  await button(popover, 'ציור על הדמות').click()
  await facilitator.locator('.actor-body .live-pad').waitFor()
  await host.getByLabel('אביזר על הדמות', { exact: true }).selectOption('heart')
  await facilitator.locator('.actor-body [title="לב"]').waitFor()
  await button(host, 'סיימתי').click()
  await button(host, 'ארגז אביזרים').click()
  await drop(host, button(host.locator('.prop-shelf'), 'בלון'), await point(facilitator.locator('.actor-body')))
  await facilitator.locator('.actor-body [title="בלון"]').waitFor()
  await button(host, 'ארגז אביזרים').click()
  await button(host.locator('.prop-shelf'), 'צעיף').click()
  await host.getByLabel('מיקום האביזר', { exact: true }).selectOption({ label: 'על הדמות שלי' })
  await facilitator.locator('.actor-body [title="צעיף"]').waitFor()
  console.log('PASS facilitator self menu, costume, drawing, chest drag, pose and body size')
  await drag(host, 'אור', 0.36)
  await waitCast(host, 2, 'אור')
  await button(host, 'החלפת תפקידים על הבמה').click()
  await facilitator.locator('.actor-name').getByText('בעל הסיפור', {exact:true}).waitFor()
  await button(host, 'חילופי תפקידים').click()
  await actor(host, 'אור').locator('.actor-name').getByText('בעל הסיפור', {exact:true}).waitFor()
  await drag(host, 'אור', 0.90)
  await waitCast(host, 1)
  console.log('PASS facilitator and child play both roles and retain the child as lead')
  await dragHost(0.90)
  await waitCast(host, 0)
  await facilitator.locator('.audience-cushion').waitFor()
  assert.equal(await facilitator.locator('.actor-body').count(), 0)
  for (const name of ['חילופי תפקידים', 'הכפיל']) {
    const action = button(host, name)
    await action.waitFor()
    assert.ok(await action.isDisabled(), name + ' needs actors on stage')
  }
  await button(host, 'הכיסא הריק').click()
  await host.locator('.physical-chair').waitFor()
  await button(host, 'הסרת הכיסא הריק').click()
  await host.locator('.physical-chair').waitFor({state:'detached'})
  const chest = button(host, 'ארגז אביזרים')
  const shelf = host.locator('.prop-shelf')
  const prop = (name) => host.locator('.stage-prop[title="' + name + '"]')
  for (const [name, y] of [
    ['בלון', 0.25],
    ['כוכב', 0.75],
  ]) {
    await chest.click()
    await drop(host, button(shelf, name), await point(host.locator('.scene-inset'), y))
    await prop(name).waitFor()
  }
  await drop(host, prop('בלון'), await point(chest))
  await prop('בלון').waitFor({ state: 'detached' })
  assert.equal(await prop('כוכב').count(), 1)
  await drop(host, prop('כוכב'), await point(chest))
  await prop('כוכב').waitFor({ state: 'detached' })
  const names = ['אור', 'גל', 'טל']
  for (const [i, name] of names.entries()) {
    await drag(host, name, 0.39)
    await waitCast(host, i + 1, 'אור')
    if (i === 0) {
      const person = actor(host, 'אור')
      const body = person.locator('.actor-body')
      await chest.click()
      assert.equal(await button(shelf, 'עיצוב אביזר').count(), 0)
      await drop(host, button(shelf, 'כתר'), await point(person.locator('.face')))
      const crown = person.locator('.hat-anchor .attached-prop')
      await crown.waitFor()
      await crown.press('Enter')
      await button(host.locator('.prop-tools'), 'הסרה').click()
      await crown.waitFor({state:'detached'})
      await chest.click()
      await drop(host, button(shelf, 'לב'), await point(body))
      const attached = body.locator('[title="לב"]')
      await attached.waitFor()
      const scene = host.locator('.scene-inset')
      const field = await scene.boundingBox()
      await drop(host, attached, [field.x + field.width * .87, field.y + field.height * .37])
      const loose = scene.locator('[title="לב"]')
      await loose.waitFor()
      await drop(host, loose, await point(body))
      await attached.waitFor()
      await attached.click()
      await button(host.locator('.prop-tools'), 'הסרה').click()
      await attached.waitFor({state:'detached'})
      console.log('PASS facilitator chest to face, body, scene and back, with inline controls')
      assert.equal(await host.locator('.double-drop').count(), 0)
      await button(host, 'הכפיל').click()
      await dragDouble(host, 'גל')
      await host.locator('.double-player').getByText('כפיל', { exact: true }).waitFor()
      const lead = await host.locator('.lead-player').boundingBox()
      const twin = await host.locator('.double-player').boundingBox()
      assert.ok(twin.x >= lead.x + lead.width || lead.x >= twin.x + twin.width)
      assert.ok(twin.y + twin.height < lead.y + lead.height)
      await drag(host, 'גל', 0.9)
      await waitCast(host, 1, 'אור')
      assert.equal(await host.locator('.double-drop').count(), 0)
      // Facilitators can also drop anywhere on stage, click, or use Enter.
      for (const choose of [
        () => drag(host, 'טל', 0.18),
        () => actor(host, 'טל').locator('.face').click(),
        () => actor(host, 'טל').press('Enter'),
      ]) {
        await button(host, 'הכפיל').click()
        await actor(host, 'טל').and(host.locator('[data-double-source]')).waitFor()
        await choose()
        await actor(host, 'טל').getByText('כפיל', {exact:true}).waitFor()
        assert.equal(await host.locator('.stage-direct').count(), 0)
        await drag(host, 'טל', 0.9)
        await waitCast(host, 1, 'אור')
      }
    } else if (i === 1) {
      assert.equal(await actor(host, 'גל').locator('.actor-name small').count(), 0)
      await button(host, 'פעולות מהירות עבור גל').click()
      await button(host.locator('.stage-direct'), 'הגדלת הגוף').click()
      await host.locator('.stage-direct .body-size[data-size="1.25"]').waitFor()
      await button(host, 'סגירת פעולות מהירות').click()
      const body = (name) => actor(host, name).evaluate(el => ({
        x: el.style.left, y: el.style.top, ink: el.style.getPropertyValue('--ink-figure'),
        size: Number(el.querySelector('.figure').style.getPropertyValue('--body-scale')),
      }))
      const or = await body('אור'), gal = await body('גל')
      assert.equal(gal.size, 1.25)
      assert.equal(or.size, 1)
      assert.notEqual(or.x, gal.x)
      await button(host, 'חילופי תפקידים').click()
      await actor(host, 'גל').getByText('בעל הסיפור', {exact:true}).waitFor()
      assert.equal(await actor(host, 'אור').locator('.actor-name small').count(), 0)
      assert.deepEqual(await body('אור'), gal)
      assert.deepEqual(await body('גל'), or)
      assert.equal(await host.locator('.dt-detail').count(), 0)
      await facilitator.press('Enter')
      await waitCast(host, 3, 'אור')
      // Three actors now include the facilitator. Require an explicit pair.
      assert.equal(await button(host, 'החלפת תפקידים על הבמה').count(), 0)
      await button(host, 'חילופי תפקידים').click()
      await button(host.locator('.cast-action'), 'אור').click()
      await button(host.locator('.cast-action'), 'גל').click()
      await actor(host, 'אור').getByText('בעל הסיפור', {exact:true}).waitFor()
      await facilitator.press('Enter')
      await waitCast(host, 2, 'אור')
      assert.deepEqual(await body('אור'), or)
      assert.deepEqual(await body('גל'), gal)
    }
  }
  await button(host, 'חילופי תפקידים').click()
  const ribbon = host.locator('.cast-action')
  await button(ribbon, 'אור').click()
  await button(ribbon, 'טל').click()
  await actor(host, 'טל').getByText('בעל הסיפור', {exact:true}).waitFor()
  assert.equal(await actor(host, 'אור').locator('.actor-name small').count(), 0)
  await button(host, 'פעולות מהירות עבור גל').click()
  await button(host, 'בחירה כבעל הסיפור').click()
  await waitCast(host, 3, 'גל')
  await drag(host, 'גל', 0.9)
  await waitCast(host, 2, 'אור')
  await drag(host, 'אור', 0.9)
  await waitCast(host, 1, 'טל')

  await button(host, 'הזמנה למפגש').click()
  const href = await host.getByRole('link', { name: /פתיחת חלון משתתף/ }).getAttribute('href')
  assert.equal(new URL(href).origin, origin)
  const participant = await open(390, 844)
  await participant.goto(href)
  await joinChild(participant, 'דנה')
  await button(host, 'משתתפים במפגש').click()
  await button(host, 'אישור כניסה').click()
  await waitCast(participant, 1, 'טל')
  if (await button(host, 'חזרה לתפריט').isVisible()) await button(host, 'חזרה לתפריט').click()
  await dragHost(0.36)
  await waitCast(participant, 2, 'טל')
  await participant.locator('.actor.facilitator .actor-body svg.body').waitFor()
  await dragHost(0.90)
  await waitCast(participant, 1, 'טל')
  console.log('PASS demo facilitator drag, body, seat, keyboard, explicit pair selection and mobile observer')
  const enter = button(participant, 'עלייה לבמה')
  const panel = host.locator('.stage-direct')
  const toggleMove = async () => {
    await button(host, 'פעולות מהירות עבור דנה').click()
    await panel.getByText('הרשאות לבחירה', { exact: true }).click()
    await panel.getByRole('checkbox', { name: 'תנועה במרחב' }).click()
    await panel.waitFor({ state: 'hidden' })
  }
  await enter.waitFor()
  assert.equal(await participant.locator('.double-drop').count(), 0)
  await button(host, 'הכפיל').click()
  await actor(host, 'דנה').locator('.face').click()
  await participant.locator('.double-player[data-self]').waitFor()
  assert.equal(await button(participant, 'בקשה שממתינה לאישור שלך').count(), 0)
  await drag(host, 'דנה', 0.9)
  await waitCast(host, 1, 'טל')
  await enter.waitFor()
  await button(participant, 'הצטרפות ככפיל').click()
  await dragDouble(participant, 'דנה')
  await button(host, 'בקשה חדשה בפעילות').click()
  await button(host, 'אישור כפיל').waitFor()
  assert.equal(await host.locator('.double-player').count(), 0)
  await button(host, 'אישור כפיל').click()
  await participant.locator('.double-player[data-self]').waitFor()
  await participant.locator('#child-panel .child-heading button').click()
  if (await button(host, 'חזרה לתפריט').isVisible()) await button(host, 'חזרה לתפריט').click()
  await drag(participant, 'דנה', 0.9)
  await waitCast(host, 1, 'טל')
  await enter.waitFor()
  await toggleMove()
  await enter.waitFor({ state: 'hidden' })
  await toggleMove()
  await enter.click()
  for (const page of [host, participant]) await waitCast(page, 2, 'טל')
  await button(host, 'פעולות מהירות עבור דנה').click()
  await button(panel, 'הגדלת הגוף').click()
  assert.equal(await participant.locator('.body-handle').count(), 0)
  await participant.locator('.actor[data-self] .sd-trigger').click()
  const selfSize = participant.locator('.stage-direct .body-size[data-size="1.25"]')
  await button(selfSize, 'הקטנת הגוף').click()
  await panel.locator('.body-size[data-size="1"]').waitFor()
  await button(participant, 'סגירת פעולות מהירות').click()
  await button(participant, 'חזרה לקהל').click()
  for (const page of [host, participant]) {
    await waitCast(page, 1, 'טל')
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  }
  if (await button(host, 'סגירת פעולות מהירות').isVisible()) await button(host, 'סגירת פעולות מהירות').click()
  await enter.click()
  await waitCast(host, 2, 'טל')
  await drag(host, 'גל', 0.36)
  await waitCast(host, 3, 'טל')
  await drag(host, 'אור', 0.36)
  await waitCast(host, 4, 'טל')
  await dragHost(0.36)
  for (const page of [host, participant]) {
    await waitCast(page, 5, 'טל')
    const line = await page.locator('.actor.onstage .actor-body').evaluateAll(nodes =>
      nodes.map(node => {
        const {left,right,bottom} = node.getBoundingClientRect()
        return {left,right,bottom}
      }).sort((a,b) => a.left - b.left))
    assert.equal(line.length, 5)
    assert.ok(line.every((a,i) => Math.abs(a.bottom - line[0].bottom) < 1 &&
      (!i || a.left > line[i-1].right)), JSON.stringify(line))
    assert.equal(await page.getByText('אגו מסייע', {exact:true}).count(), 0)
    if (process.env.STAGE_SCREENSHOTS === 'yes')
      await page.screenshot({path:'test-results/ensemble-'+page.viewportSize().width+'.jpg',animations:'disabled'})
  }
  await button(host, 'משחקי תפקידים').click()
  await button(host, 'סיום וחזרה למעגל').click()
  await host.locator('.shared-studio.circle').waitFor()
  await button(host, 'מעבר לבמה').click()
  await button(host, 'משחקי תפקידים').click()
  const roles = host.locator('.dt-side')
  await roles.getByLabel('פרוטגוניסט · בעל הסיפור').selectOption({label:'דנה'})
  await roles.getByLabel('אגו מסייע 1').selectOption({label:'מנחה'})
  await roles.getByLabel('תפקיד בסצנה 1').fill('תלמידה')
  await roles.getByLabel('תפקיד בסצנה 2').fill('מורה')
  await button(roles, 'התחלת משחק ופתיחת במה').click()
  for (const page of [host, participant]) {
    await waitCast(page, 2, 'דנה')
    await page.locator('.actor.facilitator').getByText('מורה', {exact:true}).waitFor()
  }
  await button(roles, 'חילופי תפקידים').click()
  for (const page of [host, participant]) {
    await page.locator('.actor.facilitator').getByText('תלמידה', {exact:true}).waitFor()
    await page.locator('.actor.lead-player').getByText('מורה', {exact:true}).waitFor()
  }
  console.log('PASS assigned facilitator supporting role and live child exchange across two browsers')
  const childRole = participant.locator('#child-panel')
  const childHost = participant.locator('.actor.facilitator')
  await childHost.locator('.sd-trigger').click()
  const childMenu = participant.locator('.stage-direct')
  await button(childMenu, 'בקשה לכפיל מהמטפלת').waitFor()
  await button(childMenu, 'בקשת החלפת תפקידים').click()
  await button(host, 'משחקי תפקידים').click()
  await button(roles, 'אישור החלפה').click()
  await childHost.getByText('מורה', { exact:true }).waitFor()
  await button(participant,'התפקיד שלי').click()
  await button(childRole,'בקשת החלפת תפקידים').waitFor()
  await button(childRole,'בקשה לכפיל מהמטפלת').click()
  await button(roles,'אישור כפיל').waitFor()
  assert.equal(await childHost.locator('.actor-name small').innerText(),'מורה')
  await button(roles,'אישור כפיל').click()
  for (const page of [host,participant]) {
    await page.locator('.actor.facilitator.double-player').waitFor()
    await waitCast(page,2,'דנה')
  }
  await button(childRole,'סיום הכפיל').click()
  await waitCast(host,1,'דנה')
  await button(childRole,'בקשה לכפיל מהמטפלת').waitFor()
  await button(participant,'סגירת החלונית').click()
  await button(host,'חזרה לתפריט').click()
  await button(host,'הכפיל').click()
  await button(host,'הצטרפות שלי ככפיל').click()
  await participant.locator('.actor.facilitator.double-player').waitFor()
  await dragHost(0.90)
  for (const page of [host,participant]) {
    await waitCast(page,1,'דנה')
    assert.equal(await page.locator('.actor.facilitator.seated').count(),1)
  }
  console.log('PASS child requests swap and staff double, staff joins as double and returns to a seat')
  assert.deepEqual(errors, [])
  console.log(
    'PASS circle drag, prop return, swap, host and mobile doubles, consent, role-free entry, lead succession, size sync, 5 actors on one line',
  )
} finally {
  await browser.close()
}
