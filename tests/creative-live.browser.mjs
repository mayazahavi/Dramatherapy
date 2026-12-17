// QA-06. Real browser clients plus a synthetic host, using only the local room stack.
import { chromium } from 'playwright'
import { io } from 'socket.io-client'
import { existsSync, mkdirSync } from 'node:fs'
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
const screenshot = async (page, name) => {
  const dir = process.env.STAGE_CREATIVE_SCREENSHOTS
  if (!dir) return
  mkdirSync(dir, { recursive: true })
  await page.screenshot({ path: dir + '/' + name + '.jpg', quality: 90, animations: 'disabled' })
}
try {
  await new Promise((resolve, reject) => {
    host.once('connect', resolve)
    host.once('connect_error', reject)
    host.connect()
  })
  const { roomId } = await cmd('create', { seed: true, name: 'מנחה' })
  for (const name of ['אביב', 'נחל', 'שקד']) {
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
  for (const { page } of clients) {
    await click(page, 'הכלים שלי')
    const menu = page.locator('.dt-side')
    await menu.getByRole('button', { name: 'ציור על הרקע' }).waitFor()
    assert.equal(await menu.getByLabel('משטח יצירה').count(), 0)
    await click(menu, 'אפשרויות ציור נוספות')
  }
  await click(p, 'ירוק יער')
  await trace(
    p,
    [
      [16, 79],
      [29, 78],
      [39, 80],
      [43, 78],
    ],
    '.creation-pad',
  )
  assert.equal(marks().length, 0)
  await click(p, 'הצגה לצוות ההנחיה בלבד')
  await until(() => state.director.artOffers.length === 1)
  assert.equal(await peer.locator('.creation-offer').count(), 0)
  assert.equal(marks().length, 0)
  assert.equal(state.director.artOffers[0].mayPublish, false)
  await click(p, 'מתן רשות למנחה לשלב בבמה')
  await until(() => state.director.artOffers[0]?.mayPublish === true)
  await act('acceptInk', { id: state.director.artOffers[0].id })
  await peer.locator('.scene-inset > canvas').waitFor()
  await Promise.all(
    clients.map(async ({ page }, i) => {
      await click(page, 'ציור ישיר על הבמה')
      const pad = page.locator('.scene-inset .live-pad')
      await pad.waitFor()
      await page.getByLabel('עובי מברשת').press('ArrowUp')
      await click(page, ['כחול כהה', 'כתום', 'ירוק יער'][i])
      const lines = [
        [
          [21, 78],
          [21, 51],
          [37, 51],
          [37, 78],
          [21, 78],
        ],
        [
          [19, 51],
          [29, 34],
          [39, 51],
          [19, 51],
        ],
        [
          [70, 78],
          [69, 55],
          [68, 55],
          [65, 51],
          [65, 45],
          [68, 42],
          [69, 35],
          [73, 33],
          [76, 38],
          [76, 43],
          [78, 47],
          [77, 52],
          [73, 55],
          [71, 55],
          [71, 78],
        ],
      ]
      await trace(page, lines[i])
    }),
  )
  await until(() => marks().length === 4)
  assert.equal(new Set(marks().map((q) => q.author)).size, 3)
  const before = marks().filter((q) => q.author !== id)
  await click(p, 'ביטול קו שלי')
  await until(() => marks().length === 3)
  assert.deepEqual(
    marks().filter((q) => q.author !== id),
    before,
  )
  await click(p, 'ביצוע מחדש')
  await until(() => marks().length === 4)
  assert.deepEqual(
    marks().filter((q) => q.author !== id),
    before,
  )
  await trace(p, [
    [30, 78],
    [30, 61],
    [34, 61],
    [34, 78],
  ])
  await trace(peer, [
    [24, 59],
    [27, 59],
    [27, 66],
    [24, 66],
    [24, 59],
  ])
  await trace(clients[2].page, [
    [60, 79],
    [68, 78],
    [76, 79],
    [80, 78],
  ])
  await until(() => marks().length === 7)
  await screenshot(p, 'scene')
  await click(p, 'סיום ציור ישיר')
  await cmd('stage', { id })
  await p.getByLabel('אזור הציור').selectOption(id)
  await click(p, 'ציור ישיר על הגוף')
  const pad = p.locator('.actor-body .live-pad')
  await click(p, 'ורוד')
  await p.getByLabel('עובי מברשת').press('End')
  await trace(p, [
    [36, 11],
    [44, 15],
    [55, 15],
    [65, 11],
    [57, 17],
    [75, 45],
    [65, 45],
    [54, 17],
  ])
  await until(() => marks(id).length === 1)
  assert.equal(marks(id)[0].author, id)
  await p.locator('button:enabled', { hasText: 'ביטול קו שלי' }).waitFor()
  await screenshot(p, 'body')
  await act('permission', { id, key: 'draw', value: false })
  await pad.waitFor({ state: 'detached' })
  assert.equal(marks(id).length, 1)
  const panel = p.locator('.dt-side')
  if (await panel.getByRole('button', { name: 'אביזרים', exact: true }).isVisible())
    await click(panel, 'אביזרים')
  const star = panel.getByRole('button', { name: 'כוכב', exact: true })
  await star.scrollIntoViewIfNeeded()
  const button = await star.boundingBox(),
    surface = await p.locator('.scene-inset').boundingBox()
  await p.mouse.move(button.x + button.width / 2, button.y + button.height / 2)
  await p.mouse.down()
  await p.mouse.move(surface.x + surface.width * 0.69, surface.y + surface.height * 0.14, {
    steps: 8,
  })
  await p.mouse.up()
  await until(() => state.director.props.length === 1)
  const prop = p.locator('.scene-inset .stage-prop')
  await prop.click()
  const originalWidth = (await prop.boundingBox()).width
  const widerThan = (width) =>
    p.waitForFunction(
      (oldWidth) => document.querySelector('[data-prop]')?.getBoundingClientRect().width > oldWidth,
      width,
    )
  await click(p, 'הגדלת אביזר')
  await until(() => state.director.props[0].rev === 1)
  await widerThan(originalWidth)
  await click(p, 'סיבוב אביזר')
  await until(() => state.director.props[0].rotation === 15)
  await p.waitForFunction(() =>
    document.querySelector('[data-prop] > div')?.style.cssText.includes('15deg'),
  )
  await screenshot(p, 'prop')
  const resizedWidth = (await prop.boundingBox()).width
  const grip = await p.locator('.prop-grip').boundingBox()
  await p.mouse.move(grip.x + 10, grip.y + 10)
  await p.mouse.down()
  await p.mouse.move(grip.x + 30, grip.y + 30, { steps: 4 })
  await p.mouse.up()
  await until(() => state.director.props[0].scale > 1.1)
  await widerThan(resizedWidth)
  await click(p, 'שינוי שקיפות האביזר')
  await until(() => state.director.props[0].opacity === 0.7)
  await p.locator('.prop-tools').getByText('70%').waitFor()
  await click(p, 'שכפול אביזר')
  await until(() => state.director.props.length === 2)
  assert.equal(state.director.props[1].opacity, 0.7)
  await prop.nth(1).waitFor()
  await click(p.locator('.prop-tools'), 'הסרה')
  await until(() => state.director.props.length === 1)
  await p.locator('.prop-tools').waitFor({ state: 'detached' })
  await prop.click()
  await click(p.locator('.prop-tools'), 'הסרה')
  await until(() => state.director.props.length === 0)
  // A seated artist can remove one of their lines without the right to replace the backdrop.
  const otherArtists = () => marks().filter((line) => line.author !== clients[1].id)
  const allOthers = otherArtists()
  await click(peer, 'סיום ציור ישיר')
  await peer.locator('.shared-studio.performing[aria-keyshortcuts="Delete"]').press('Delete')
  const choices = peer.locator('.scene-inset .removal-hits path')
  await choices.first().waitFor()
  assert.equal(await choices.count(), 2)
  await choices.first().press('Enter')
  await until(() => marks().length === 6)
  assert.deepEqual(otherArtists(), allOthers)
  await act('permission', { key: 'background', value: true })
  await act('backdropPolicy', { key: 'backdropLocked', value: false })
  await act('backdropPolicy', { key: 'guestUploads', value: true })
  await click(panel, 'רקע')
  const upload = panel.getByLabel('העלאת תמונת רקע')
  const png = await p.evaluate(
    () => document.createElement('canvas').toDataURL('image/png').split(',')[1],
  )
  await upload.setInputFiles({
    name: 'sky.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  })
  await panel.locator('.creation-preview[style*="data:image/jpeg"]').waitFor()
  assert.ok(!state.backdropId)
  await click(panel, 'שיתוף התמונה עם כולם')
  await until(() => !!state.backdropId)
  await act('backdropPolicy', { key: 'backdropLocked', value: true })
  await upload.waitFor({ state: 'detached' })
  assert.equal(await panel.getByRole('button', { name:'בית', exact:true }).count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'PASS QA-06: preview, offer and merge; three concurrent artists; personal undo/redo and removal; body and revocation; prop grip, size, rotation, opacity, clone and removal; upload and lock',
  )
} catch (error) {
  for (const [i, { page }] of clients.entries()) await screenshot(page, 'failure-' + i)
  throw error
} finally {
  host.disconnect()
  await browser.close()
}
