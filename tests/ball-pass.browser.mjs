import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'
import { joinChild } from './join-child.mjs'

const port = process.env.STAGE_TEST_WEB || '4310'
assert.match(port, /^(4310|4312|4410|4420)$/)
const origin = 'http://127.0.0.1:' + port
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
})
const button = (p, name) => p.getByRole('button', { name, exact: true })
const click = (p, name) => button(p, name).click()
const errors = []
async function page(width) {
  const p = await browser.newPage({ locale: 'he-IL', viewport: { width, height: 850 }, reducedMotion: 'reduce' })
  p.setDefaultTimeout(4000)
  p.on('pageerror', e => errors.push(e.message))
  return p
}
try {
  const host = await page(1440)
  const side = host.locator('.dt-side')
  const menu = async name => {
    if (await button(side, 'חזרה לתפריט').isVisible()) await click(side, 'חזרה לתפריט')
    await click(side, name)
  }
  await host.goto(origin)
  await click(host, 'פתיחת הדגמה')
  const quiet = button(host, 'הדגמה שקטה')
  await quiet.or(host.locator('.actor.facilitator')).first().waitFor()
  if (await quiet.isVisible()) await quiet.click()
  await host.locator('.actor.facilitator').waitFor()
  await menu('פעילויות חימום')
  await click(side, 'משחק כדור')
  const pick = side.getByLabel('למי להעביר?', { exact: true })
  const pass = 'מסירת הכדור'
  async function check(current, next) {
    await side.getByText('עכשיו אצל ' + current, {exact:true}).waitFor()
    assert.equal(await pick.locator('option:checked').textContent(), next, 'after ' + current)
    assert.equal(await pick.locator('option').getByText(current, {exact:true}).count(), 0)
  }
  await check('אור','גל')
  await click(side, pass)
  await check('גל','טל')
  await click(side, pass)
  await check('טל','אור')
  await click(side, pass)
  await check('אור','גל')
  const centers = await Promise.all(['אור','גל','טל'].map(async name => {
    const box = await host.locator('.actor').filter({has:host.getByText(name,{exact:true})}).first().boundingBox()
    return [box.x + box.width / 2, box.y + box.height / 2]
  }))
  const [[x1,y1],[x2,y2],[x3,y3]] = centers
  assert.ok((x2-x1)*(y3-y1) - (y2-y1)*(x3-x1) > 0, 'clockwise in screen coordinates')
  await pick.selectOption({label:'טל'})
  await click(side, pass)
  await check('טל','אור')
  await click(side, 'השהיית הפעילות')
  await button(side,'המשך הפעילות').waitFor()
  assert.ok(await button(side,pass).isDisabled())
  await click(side, 'המשך הפעילות')
  await click(side, pass)
  await check('אור','גל')
  console.log(port, 'clockwise, wrap, manual override, pause and resume passed')
  await click(side, 'סיום החימום')
  await click(host, 'הזמנה למפגש')
  const href = await host.getByRole('link', { name: /פתיחת חלון משתתף/ }).getAttribute('href')
  assert.equal(new URL(href).origin, origin)
  const guest = await page(390)
  await guest.goto(href)
  await joinChild(guest, 'דנה')
  await click(host, 'משתתפים במפגש')
  await click(side, 'אישור כניסה')
  await guest.locator('.shared-studio.circle').waitFor()
  await menu('פעילויות חימום')
  await click(side,'משחק כדור')
  await check('דנה','אור')
  const mode = side.getByLabel('סדר העברה')
  await click(guest, 'בחירה למסירה אל טל')
  await check('טל','דנה')
  assert.equal(await button(guest,'ביטול בחירה').count(),0)
  await click(host, 'מסירה לבא בתור')
  await check('דנה','אור')
  await click(guest,pass+' לאור')
  await check('אור','גל')
  await pick.selectOption({label:'דנה'})
  await click(side,pass)
  await check('דנה','אור')
  await click(guest, 'בחירה למסירה אל גל')
  assert.equal(await button(guest,'ביטול בחירה').count(),0)
  await check('גל','טל')
  await mode.selectOption('guided')
  await pick.selectOption({label:'דנה'})
  await click(side,pass)
  await guest.getByText(/המטפלת בוחרת למי להעביר/).waitFor()
  assert.equal(await button(guest,pass+' לאור').count(),0)
  await check('דנה','אור')
  await click(side,'תרגילי תיאטרון')
  await host.locator('.actor').filter({has:host.getByText('אור',{exact:true})}).first().locator('.face').click()
  await side.getByText('הזמנת משתתף נוסף לאלתור').click()
  await click(side,'הזמנה של דנה')
  await click(guest,'כן, נאלתר יחד')
  await side.getByText(/אור יחד עם דנה/).waitFor()
  const me = guest.locator('.studio-person[data-local]')
  await me.locator('.figure').click()
  await guest.locator('.stage-direct').getByLabel('תנוחה של דנה').selectOption('wave')
  await host.locator('.studio-person[data-pose=wave]').first().waitFor()
  await click(guest,'סיום ההשתתפות באלתור')
  await me.locator('.actor-body').waitFor({state:'hidden'})
  assert.deepEqual(errors,[])
  console.log(port, 'child default, direct passes without extra confirmation, guided permissions passed')
} finally { await browser.close() }
