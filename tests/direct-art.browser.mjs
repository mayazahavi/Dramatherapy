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
  assert.equal(await self.locator('.body-handle').count(), 0)
  await self.locator('.sd-trigger').click()
  for (const size of ['1', '1.25'])
    await click(p.locator('.stage-direct .body-size[data-size="' + size + '"]'), 'הגדלת הגוף')
  await until(() => state.people.find(x => x.id === id).size === 1.5)
  await click(p, 'סגירת פעולות מהירות')
  const strip = p.getByRole('group', {name:'כלי הבמה שלי'})
  await strip.waitFor()
  assert.equal(await strip.getByRole('button', {name:'תפאורה'}).count(), 0)
  await act('permission', {key:'props', id, value:true})
  await click(strip, 'ארגז אביזרים')
  for (const [width,height] of [[320,568],[390,844],[844,390],[1366,768]]) {
    await p.setViewportSize({width,height})
    await p.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
    await strip.getByText('כוכב',{exact:true}).waitFor()
    assert.ok(await strip.evaluate(el => {
      const tray = el.querySelector('.child-tray')
      const stage = document.querySelector('.child-space').getBoundingClientRect()
      const dock = el.getBoundingClientRect()
      return tray.scrollWidth <= tray.clientWidth+1 && el.scrollWidth <= el.clientWidth+1 &&
        stage.bottom <= dock.top+1 && stage.height > 100 && dock.bottom <= innerHeight &&
        tray.getBoundingClientRect().top >= stage.bottom-1
    }), 'Participant shelf must fit at '+width)
    if (process.env.STAGE_SCREENSHOTS === 'yes')
      await p.screenshot({path:'test-results/shelf-'+width+'.jpg',animations:'disabled'})
  }
  await click(strip, 'כובע')
  await click(strip, 'על הדמות שלי')
  await peer.locator('.actor .hat-anchor [title="כובע"]').waitFor()
  assert.equal(state.director.props[0].target, id)
  await self.locator('.hat-anchor [title="כובע"]').press('Enter')
  await click(p.locator('.prop-tools'), 'הסרה')
  await until(() => state.director.props.length === 0)
  await click(strip, 'ארגז אביזרים')
  await click(strip, 'כוכב')
  await click(strip, 'הוספת כוכב למרכז הבמה')
  await until(() => state.director.props.length === 1)
  await peer.locator('.scene-inset .stage-prop').waitFor()
  // Reparent the same item without opening a form or cloning it.
  const propId = state.director.props[0].id
  const piece = p.locator('[data-prop="' + propId + '"]')
  async function moveProp(to, x = .5, y = .5) {
    await piece.waitFor()
    await to.waitFor()
    const from = await piece.boundingBox()
    const target = await to.boundingBox()
    await p.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await p.mouse.down()
    await p.mouse.move(target.x + target.width * x, target.y + target.height * y, { steps: 8 })
    await p.locator('.dragging-prop').waitFor()
    await p.mouse.up()
    await p.locator('.dragging-prop').waitFor({ state: 'detached' })
  }
  await moveProp(self.locator('.actor-body'))
  await peer.locator('.actor-body [data-prop="' + propId + '"]').waitFor()
  assert.equal(state.director.props[0].target, id)
  await piece.click()
  await click(p, 'צבע הבא לאביזר')
  await until(() => state.director.props[0].color !== '#854aba')
  await click(p, 'הגדלת אביזר')
  await until(() => state.director.props[0].scale === 1.1)
  await click(p, 'סגירת כלי האביזר')
  const before = state.director.props[0]
  await moveProp(p.locator('.actor:not([data-self]) .actor-body'))
  await moveProp(self.locator('.face'))
  await moveProp(p.locator('.scene-inset'), .93, .27)
  await peer.locator('.scene-inset [data-prop="' + propId + '"]').waitFor()
  assert.equal(state.director.props.length, 1)
  const after = state.director.props[0]
  assert.equal(after.rev, before.rev + 1, 'unauthorized body and face drops did not mutate the item')
  assert.equal(after.color, before.color)
  assert.equal(after.scale, before.scale)
  assert.equal(after.target, '')
  console.log('PASS direct participant attach, edit, denied transfers and synchronized return to stage')
  await p.locator('.shared-studio.performing[aria-keyshortcuts="Delete"]').press('Delete')
  await p.locator('.stage-prop .pick-object').click()
  await peer.locator('.scene-inset .stage-prop').waitFor({state:'detached'})
  await click(strip, 'ארגז אביזרים')
  await act('permission', {key:'props', id, value:false})
  await strip.locator('.child-tray').waitFor({state:'detached'})
  assert.equal(await strip.getByText('ארגז אביזרים').count(),0)
  await act('permission', {key:'background', id, value:true})
  await act('backdropPolicy', {key:'backdropLocked', value:false})
  await click(strip,'תפאורה')
  await click(strip,'כיתה')
  await peer.locator('.backdrop.classroom').waitFor()
  await click(strip,'תפאורה')
  await act('backdropPolicy', {key:'backdropLocked', value:true})
  await strip.locator('.child-tray').waitFor({state:'detached'})
  assert.equal(await strip.getByText('תפאורה').count(),0)
  await click(strip, 'ציור על הגוף')
  await p.locator('.actor-body .live-pad').waitFor()
  assert.equal(await p.locator('#child-panel').count(), 0)
  for (const [name, tool] of [['קו','line'], ['מלבן','rect'], ['אליפסה','oval']]) {
    await click(p, name)
    await click(p, 'כתום')
    await trace(p, [[10, 10], [60, 70]])
    await until(() => marks(id).length === 1)
    assert.equal(marks(id)[0].tool, tool)
    await click(p, 'החזרת הקו האחרון שלי')
    await until(() => marks(id).length === 0)
  }
  await click(p, 'טוש')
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
  await click(p, 'סיימתי')
  assert.equal(await p.locator('.direct-art, .live-pad, .removal-hits').count(), 0)
  await click(self, 'פעולות מהירות עבור אביב')
  await click(p, 'ציור על הדמות')
  await p.locator('.actor-body .live-pad').waitFor()
  await act('permission', { key:'draw', id, value:false })
  await p.locator('.live-pad').waitFor({ state:'detached' })
  assert.equal(await p.getByRole('button', {name:'ציור על הגוף'}).count(), 0)
  await act('permission', { key:'draw', id, value:true })
  await peer.setViewportSize({width:390,height:844})
  // Opening the menu with only drawing enabled used to start the draft editor.
  const peerId = clients[1].id
  for (const key of ['props', 'background', 'size', 'warmup'])
    await act('permission', { key, id:peerId, value:false })
  // Revoking and granting the pen again must not reopen old draft controls.
  await click(p, 'הכלים שלי')
  await click(p, 'אפשרויות ציור נוספות')
  const draft = p.getByLabel('משטח יצירה')
  await draft.waitFor()
  await act('permission', { key:'draw', id, value:false })
  await draft.waitFor({state:'detached'})
  await act('permission', { key:'draw', id, value:true })
  await p.locator('#child-panel').getByRole('button', {name:'ציור על הגוף'}).waitFor()
  assert.equal(await draft.count(), 0)
  await click(p, 'סגירת החלונית')
  await click(peer, 'הכלים שלי')
  const menu = peer.locator('#child-panel')
  await menu.getByRole('button', {name:'ציור על הרקע'}).waitFor()
  assert.equal(await menu.getByLabel('משטח יצירה').count(), 0)
  assert.equal(await menu.getByRole('button', {name:'ציור על הגוף'}).count(), 0)
  for (const page of [p, peer]) {
    await click(page, 'ציור על הרקע')
    await page.locator('.scene-inset .live-pad').waitFor()
    assert.equal(await page.locator('#child-panel').count(), 0)
    assert.equal(await page.locator('.creation-actions').count(), 0)
    assert.ok(await page.locator('.direct-art').evaluate(el => {
      const box = el.getBoundingClientRect()
      return el.scrollWidth <= el.clientWidth &&
        box.top >= document.querySelector('.child-space').getBoundingClientRect().bottom - 1 &&
        box.bottom <= document.querySelector('.child-footer').getBoundingClientRect().top + 1
    }))
    assert.equal(await page.getByRole('button', {name:'סיימתי',exact:true}).count(), 1)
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
