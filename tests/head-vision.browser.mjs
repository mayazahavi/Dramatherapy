// After building the server and running setup-head.mjs. No device or cloud services.
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const sample = readFileSync(process.env.STAGE_HEAD_FIXTURE || '.local/gesture/sample.jpg')
const combined = process.env.STAGE_TEST_LLAMA === 'yes'
const port = 4622
const origin = 'http://127.0.0.1:' + port
const backend = spawn(process.execPath, ['server/dist/main.js'], {
  env: {
    PATH: process.env.PATH,
    STAGE_TRIAL_LLAMA: combined ? 'yes' : 'no',
    STAGE_PORT: String(port + 1),
    STAGE_DEV_WEB_PORT: String(port),
    STAGE_STAFF_KEY: randomBytes(32).toString('base64url'),
  },
  stdio: ['ignore', 'pipe', 'inherit'],
})
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
let vite, browser
try {
  await Promise.race([
    once(backend.stdout, 'data'),
    once(backend, 'exit').then(() => {
      throw Error('Server could not start')
    }),
  ])
  process.env.STAGE_DEV_API_PORT = String(port + 1)
  vite = await createServer({
    root: resolve('web'),
    cacheDir: resolve('node_modules/.vite-head-trial'),
    server: { port, hmr: false, watch: null },
  })
  await vite.listen()
  browser = await chromium.launch({
    executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
  })
  const page = await browser.newPage({ locale: 'he-IL', viewport: { width: 1366, height: 768 } })
  const requests = [],
    errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error(msg.text().slice(0, 200))
  })
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue()
    requests.push(url)
    if (url.origin !== origin) return route.abort()
    await route.continue()
  })
  page.setDefaultTimeout(8000)
  await page.addInitScript(
    (src) => {
      window.requests = 0
      window.pose = { offset: 0, scale: 1 }
      navigator.mediaDevices.getUserMedia = async () => {
        window.requests++
        const face = new Image()
        face.src = src
        await face.decode()
        const canvas = document.createElement('canvas')
        canvas.width = 640
        canvas.height = 480
        const ctx = canvas.getContext('2d')
        function draw() {
          ctx.fillStyle = 'gray'
          ctx.fillRect(0, 0, 640, 480)
          const { offset, scale, blank } = window.pose
          const size = 480 * scale
          if (!blank) ctx.drawImage(face, 320 - size / 2 + offset, 240 - size / 2, size, size)
          requestAnimationFrame(draw)
        }
        draw()
        return canvas.captureStream(20)
      }
    },
    'data:image/jpeg;base64,' + sample.toString('base64'),
  )
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const trial = page.locator('.head-trial')
  const pose = (offset, scale = 1, blank = false) =>
    page.evaluate(
      (p) => {
        window.pose = p
      },
      { offset, scale, blank },
    )
  const start = async () => {
    await click('ניסוי תנועת ראש')
    await click('הסכמה והתחלת כיול')
  }
  const towardTal = () =>
    page.evaluate(() => {
      const field = document.querySelector('.shared-studio').getBoundingClientRect()
      const tal = [...document.querySelectorAll('.actor')]
        .find((e) => e.innerText.includes('טל'))
        .getBoundingClientRect()
      return tal.x + tal.width / 2 > field.x + field.width / 2 ? -48 : 48
    })
  await page.goto(origin)
  await click('פתיחת הדגמה')
  await page.locator('.actor.facilitator').waitFor()
  await click('הפעלת מצלמה')
  await page.waitForFunction(
    () => document.querySelector('.studio-person[data-local] video')?.currentTime > 0,
  )
  const side = page.locator('.dt-side')
  if (combined) {
    await click('סיכום זמני')
    await side.getByLabel(/המפגש מיועד לבדיקה/).check()
    await click('הפעלת סיכום להתנסות')
    await button('הכנת טיוטה').waitFor()
    await click('חזרה לתפריט')
  }
  await click('פעילויות חימום')
  await click('משחק כדור')
  const turn = (name) => page.locator('.actor[data-turn]').getByText(name, { exact: true }).waitFor()
  await turn('אור')
  assert.ok(!requests.some((url) => url.pathname.startsWith('/gesture-trial/')))
  await start()
  try {
    await trial.getByText(/זזים מעט/).waitFor()
    const direction = await towardTal()
    await pose(direction)
    await trial.getByText(/לבחירה של טל/).waitFor()
    await pose(direction, 1.22)
    await turn('טל')
  } catch (err) {
    console.error(
      'Current trial:',
      await trial.innerText({ timeout: 500 }).catch(() => ''),
      requests.filter((u) => u.pathname.includes('gesture-trial')).map((u) => u.pathname),
    )
    throw err
  }
  console.log('PASS MediaPipe WASM: calibrated, locked recipient, advanced and passed on stage')
  await pose(0)
  await start()
  await trial.getByText(/זזים מעט/).waitFor()
  await pose(0, 1, true)
  await trial.getByText(/נדרשות פנים/).waitFor()
  await turn('טל')
  await click('חזרה ללחיצה')
  console.log('PASS face loss blocked pass')
  await pose(0)
  await click('העברת חפץ דמיוני')
  await turn('אור')
  await start()
  await trial.getByText(/זזים מעט/).waitFor()
  const target = await towardTal()
  await pose(target)
  await trial.getByText(/לבחירה של טל/).waitFor()
  await pose(target, 1.22)
  await turn('טל')
  console.log('PASS object transfer using head motion')
  await pose(0)
  await click('משחק כדור')
  await turn('אור')
  await page.getByText('אפשרויות מסירה', { exact: true }).click()
  for (const label of ['לכלול מנחים בסבב', /תפיסה בלחיצה/]) {
    const toggle = page.getByLabel(label)
    if (!(await toggle.isChecked())) await toggle.click()
    await toggle.and(page.locator(':checked')).waitFor()
  }
  await page.getByLabel('למי להעביר?').selectOption({ label: 'מנחה' })
  const since = Date.now()
  await click('מסירת הכדור')
  await button('תפיסה').waitFor()
  await start()
  await trial.getByText(/לתפיסה, מתקרבים/).waitFor()
  await pose(0, 1.22)
  await button('תפיסה').waitFor({ state: 'hidden' })
  assert.ok(Date.now() - since < 3600, 'Catch must precede four-second automatic timeout')
  await turn('מנחה')
  if (combined) {
    await click('סיום החימום')
    await click('חזרה לתפריט')
    await click('סיכום זמני')
    await click('הכנת טיוטה')
    await side.getByText(/ניסוח מוגבל בעזרת מודל מקומי|תבנית עובדתית ללא מודל/).waitFor()
    assert.equal(await side.getByText(/ניסוח מוגבל בעזרת מודל מקומי/).count(), 1, 'Model fell back to template')
    // Ball + object + return to host. Lost face and catch must add no passes.
    await side.getByText(/מספר המסירות היה 3|נרשמו 3 מסירות/).waitFor()
    console.log('PASS local model reported exactly three accepted transfers')
  }
  assert.ok(requests.every((url) => url.origin === origin))
  assert.ok(requests.some((url) => url.pathname.endsWith('.wasm')))
  assert.ok(requests.some((url) => url.pathname.endsWith('.task')))
  assert.equal(await page.evaluate(() => window.requests), 1)
  assert.deepEqual(errors, [])
  console.log('PASS gesture catch before timer, no external requests, no second camera')
} finally {
  await browser?.close()
  await vite?.close()
  backend.kill()
}
