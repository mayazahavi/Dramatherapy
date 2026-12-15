// Direct art. Real browser clients plus a synthetic host, using only the local room stack.
import { chromium } from 'playwright'
import { io } from 'socket.io-client'
import { existsSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { joinChild } from './join-child.mjs'

const base = 'http://127.0.0.1:' + (Number(process.env.STAGE_TEST_WEB) || 4310)
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
})
const host = io(base, { transports: ['websocket'], reconnection: false, autoConnect: false })
let state
host.on('state', (s) => {
  state = s
})
const cmd = async (op, args = {}) => {
  const reply = await host.timeout(4000).emitWithAck('command', { op, ...args })
  assert.ok(reply.ok, reply.error)
  return reply
}
const act = (action, args = {}) => cmd('director', { action, ...args })
const until = async (check) => {
  for (let i = 0; i < 200; i++) {
    if (check()) return
    await delay(20)
  }
  assert.fail(String(check))
}
const click = (p, name) => p.getByRole('button', { name, exact: true }).click()
const marks = (target = '') => state.director.drawings.find((q) => q.target === target)?.strokes ?? []
async function trace(page, points, selector = '.live-pad') {
  await page.locator(selector).scrollIntoViewIfNeeded()
  const box = await page.locator(selector).boundingBox()
  const move = ([x, y]) => page.mouse.move(box.x + (box.width * x) / 100, box.y + (box.height * y) / 100)
  await move(points[0])
  await page.mouse.down()
  for (const point of points.slice(1)) await move(point)
  await page.mouse.up()
}
const errors = []
const clients = []
try {
  await new Promise((resolve, reject) => {
    host.once('connect', resolve)
    host.once('connect_error', reject)
    host.connect()
  })
  const { roomId } = await cmd('create', { seed: true, name: 'מנחה' })
  for (const name of ['אביב', 'נחל']) {
    const page = await browser.newPage({
      locale: 'he-IL',
      reducedMotion: 'reduce',
      viewport: { width: 1366, height: 768 },
    })
    page.setDefaultTimeout(6000)
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(base + '/#join=' + roomId)
    await joinChild(page, name)
    await until(() => state.waiting.length === 1)
    const id = state.waiting[0].id
    await cmd('approve', { id })
    await page.locator('.shared-studio.circle').waitFor()
    clients.push({ page, id })
  }
  await act('stageOpen', { value: true })
  await act('permission', { key: 'draw', value: true })
  await act('backdropPolicy', { key: 'backdropLocked', value: true })
  const [{ page: p, id }, { page: peer }] = clients
  await cmd('stage', { id })
  await cmd('stage', { id: state.people.find(p => p.simulated).id })
  await cmd('exercise', { value:true })
  await act('permission', { key:'size', value:true })
  const self = p.locator('.actor[data-self]')
  await self.locator('.actor-body').waitFor()
  const slider = self.locator('.body-handle input')
  assert.equal(await slider.count(), 0)
  await click(self, 'התאמת גודל הגוף')
  await slider.press('End')
  await until(() => state.people.find(x => x.id === id).size === 1.5)
  await click(self, 'סגירת שינוי הגודל')
  assert.equal(await slider.count(), 0)
  await click(p, 'ציור על הגוף')
  await p.locator('.actor-body .live-pad').waitFor()
  assert.equal(await p.locator('#child-panel').count(), 0)
  await click(p, 'כתום')
  await trace(p, [[20, 50], [80, 50]])
  await until(() => marks(id).length === 1)
  assert.equal(marks(id)[0].color, '#ea7748')
  const pixel = async (x, alpha) => peer.waitForFunction(({x, alpha}) => {
    const c = document.querySelector('.actor-body > .applied-drawing')
    return c && c.getContext('2d').getImageData(c.width * x, c.height / 2, 1, 1).data[3] === alpha
  }, { x, alpha }, { timeout: 4000 })
  await pixel(0.5, 255)
  await click(p, 'מחק')
  await trace(p, [[50, 15], [50, 90]])
  await until(() => marks(id).length === 2)
  assert.equal(marks(id)[1].tool, 'eraser')
  await pixel(0.5, 0)
  await pixel(0.3, 255)
  await click(p, 'סגירת כלי הציור')
  assert.equal(await p.locator('.direct-art, .live-pad, .removal-hits').count(), 0)
  await click(self, 'פעולות מהירות עבור אביב')
  await click(p, 'ציור על הדמות')
  await p.locator('.actor-body .live-pad').waitFor()
  await act('permission', { key:'draw', id, value:false })
  await p.locator('.live-pad').waitFor({ state:'detached' })
  assert.equal(await p.getByRole('button', {name:'ציור על הגוף'}).count(), 0)
  await act('permission', { key:'draw', id, value:true })
  await peer.setViewportSize({width:390,height:844})
  for (const page of [p, peer]) {
    await click(page, 'ציור על הרקע')
    await page.locator('.scene-inset .live-pad').waitFor()
    assert.equal(await page.locator('.creation-actions').count(), 0)
    assert.ok(await page.locator('.direct-art').evaluate(el => el.scrollWidth <= el.clientWidth))
    await trace(page, [[11, 25], [18, 29]])
  }
  await until(() => marks().length === 2)
  assert.equal(new Set(marks().map(q => q.author)).size, 2)
  await click(p, 'החזרת הקו האחרון שלי')
  await until(() => marks().length === 1)
  assert.equal(marks()[0].author, clients[1].id)
  await act('backdropPolicy', { key:'creationPaused', value:true })
  for (const {page} of clients) await page.locator('.live-pad').waitFor({state:'detached'})
  assert.deepEqual(errors, [])
  console.log('PASS direct body, eraser, shared background, participant size, permissions and mobile')
} finally {
  host.disconnect()
  await browser.close()
}
