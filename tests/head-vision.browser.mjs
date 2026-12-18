// After building the server and running setup-head.mjs. No device or cloud services.
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { joinChild } from './join-child.mjs'

const sample = readFileSync(process.env.STAGE_HEAD_FIXTURE || '.local/gesture/sample.jpg')
const combined = process.env.STAGE_TEST_LLAMA === 'yes'
const port = 4622
const origin = 'http://' + (combined ? 'localhost' : '127.0.0.1') + ':' + port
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
  const localRequests = (windowPage) =>
    windowPage.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue()
      requests.push(url)
      if (url.origin !== origin) return route.abort()
      await route.continue()
    })
  await localRequests(page)
  page.setDefaultTimeout(8000)
  const cameraFixture = (room) =>
    room.addInitScript(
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
            const { offset, vertical = 0, scale, blank } = window.pose
            const size = 480 * scale
            if (!blank) ctx.drawImage(face, 320 - size / 2 + offset, 240 - size / 2 + vertical, size, size)
            requestAnimationFrame(draw)
          }
          draw()
          const stream = canvas.captureStream(20)
          window.latestTrack = stream.getVideoTracks()[0]
          return stream
        }
      },
      'data:image/jpeg;base64,' + sample.toString('base64'),
    )
  await cameraFixture(page)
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
  const chest = page.locator('.room-chest')
  const startGame = async (name) => {
    if (await button('חזרה לתפריט').isVisible()) await click('חזרה לתפריט')
    if ((await button('פעילויות חימום').getAttribute('aria-current')) !== 'step')
      await click('פעילויות חימום')
    else if ((await button('ארגז אביזרים').getAttribute('aria-expanded')) === 'false')
      await click('ארגז אביזרים')
    await chest.getByRole('button', { name, exact: true }).click()
  }
  if (combined) {
    await button('סיכום פעיל').waitFor()
  }
  await startGame('משחק כדור')
  const turn = (name) => page.locator('.actor[data-turn]').getByText(name, { exact: true }).waitFor()
  await turn('מנחה')
  // The quiet demo may show the only local video on a simulated participant.
  await page.getByLabel('הצגת הווידאו על').selectOption({ label: 'אור' })
  await page.waitForFunction(
    () => document.querySelector('.actor:not([data-local]) .demo-camera')?.currentTime > 0,
  )
  assert.ok(!requests.some((url) => url.pathname.startsWith('/gesture-trial/')))
  await click('ניסוי תנועת ראש')
  await click('ניסוי צביטה ביד')
  await click('הסכמה והתחלת כיול')
  await trial.getByText(/כף יד פתוחה/).waitFor()
  assert.ok(requests.some(u => u.pathname.endsWith('hand_landmarker.task')))
  await click('ביטול הניסוי')
  if (await button('חזרה ללחיצה').isVisible()) await click('חזרה ללחיצה')
  await turn('מנחה')
  assert.equal(await page.locator('[data-hand-preview]').count(), 0)
  console.log('PASS hand model loaded on device, no hand or cancellation cannot pass')
  if (!combined) {
    // The real model was loaded above. Feed known landmark positions separately
    // to exercise the complete gesture -> turn path without a private video.
    await page.evaluate(async () => {
      const { HandLandmarker } = await import('/gesture-trial/vision_bundle.mjs')
      const original = HandLandmarker.createFromOptions
      window.restoreHand = () => { HandLandmarker.createFromOptions = original }
      HandLandmarker.createFromOptions = async () => {
        return {
          close() {},
          detectForVideo() {
            const { center, gap, y, side } = window.hand
            const points = []
            points[4] = { x: center, y: y - 0.1 }
            points[8] = { x: center + side * gap, y: y - 0.1 }
            points[5] = { x: center, y }
            points[17] = { x: center + side * 0.12, y }
            return { landmarks: [points] }
          },
        }
      }
    })
    const move = (center, gap, y = 0.5, side = 1) =>
      page.evaluate(p => { window.hand = p }, { center, gap, y, side })
    const faceCenter = () => page.locator('.demo-camera').evaluate(video => {
      const { x, y, width, height } = video.getBoundingClientRect()
      return [x + width / 2, y + height / 2]
    })
    // The separate live-media renderer normally supplies an inline crop.
    await page.locator('.demo-camera').evaluate(video => { video.style.objectFit = 'cover' })
    const before = await faceCenter()
    await move(0.14, 0.1, 0.7)
    await click('ניסוי תנועת ראש')
    await click('ניסוי צביטה ביד')
    await click('הסכמה והתחלת כיול')
    await trial.getByText(/כף יד פתוחה/).waitFor()
    for (const [x, side, y, name] of [[0.14, 1, 0.79, 'גל'], [0.86, -1, 0.61, 'מנחה']]) {
      await move(x, 0.1, 0.7, side)
      await page.waitForTimeout(230)
      await move(x, 0.02, 0.7, side)
      await trial.getByText(/מזיזים את היד/).waitFor()
      await move(x, 0.02, y, side)
      await page.locator('[data-gesture-target]').getByText(name, { exact: true }).waitFor()
      await page.waitForTimeout(260)
      const after = await faceCenter()
      assert.ok(after.every((value, i) => Math.abs(value - before[i]) < 1), 'camera drifted away from the face')
      assert.equal(await trial.locator('video').count(), 0)
      await move(x, 0.1, y, side)
      await turn(name)
      await trial.getByText(/כף יד פתוחה/).waitFor()
    }
    console.log('PASS simulated short pinches beside each shoulder, down and back up with the camera at its original face')
    await move(0.5, 0.1)
    await page.waitForTimeout(230)
    await move(0.5, 0.02)
    await trial.getByText(/מזיזים את היד/).waitFor()
    const center = 0.5 + Math.sign(await towardTal()) * 0.2
    await move(center, 0.02)
    await trial.getByText(/למסירה אל טל/).waitFor()
    await page.waitForTimeout(260)
    await turn('מנחה')
    assert.ok(await page.locator('[data-hand-preview] video').evaluate(v =>
      v === document.querySelector('.demo-camera') && v.videoWidth > 0 &&
      getComputedStyle(v).objectFit === 'contain'))
    await page.locator('[data-gesture-target]').getByText('טל', { exact: true }).waitFor()
    await move(center, 0.1)
    await turn('טל')
    await trial.getByText(/כף יד פתוחה/).waitFor()
    await move(0.5, 0.02)
    await trial.getByText(/מזיזים את היד/).waitFor()
    await move(1 - center, 0.02)
    await trial.getByText(/למסירה אל אור/).waitFor()
    await page.waitForTimeout(260)
    await move(1 - center, 0.1)
    await turn('אור')
    await trial.getByText(/כף יד פתוחה/).waitFor()
    await page.evaluate(() => window.restoreHand())
    await click('ביטול הניסוי')
    if (await button('חזרה ללחיצה').isVisible()) await click('חזרה ללחיצה')
    await page.locator('[data-hand-preview]').waitFor({ state: 'detached' })
    assert.equal(await page.locator('.demo-camera').evaluate(v => getComputedStyle(v).objectFit), 'cover')
    console.log('PASS four consecutive releases with one consent and one local camera, then cancel')
  }
  await start()
  try {
    await trial.getByText(/זזים מעט/).waitFor()
    const direction = await towardTal()
    await pose(direction)
    await trial.getByText(/בכיוון של טל/).waitFor()
    await turn('טל')
  } catch (err) {
    console.error(
      'Current trial:',
      await trial.innerText({ timeout: 500 }).catch(() => ''),
      requests.filter((u) => u.pathname.includes('gesture-trial')).map((u) => u.pathname),
    )
    throw err
  }
  console.log('PASS MediaPipe WASM: calibrated, passed on a sustained head movement without leaning forward on stage')
  await pose(0)
  await trial.getByText(/זזים מעט/).waitFor()
  await pose(0, 1, true)
  await trial.getByText(/נדרשות פנים/).waitFor()
  await turn('טל')
  await pose(0)
  await trial.getByText(/זזים מעט/).waitFor()
  await click('ביטול הניסוי')
  console.log('PASS face loss blocked pass')
  await pose(0)
  await startGame('העברת חפץ דמיוני')
  await turn('מנחה')
  await start()
  await trial.getByText(/זזים מעט/).waitFor()
  const target = await towardTal()
  await pose(target)
  await trial.getByText(/בכיוון של טל/).waitFor()
  await turn('טל')
  console.log('PASS object transfer using head motion')
  await pose(0)
  await startGame('משחק כדור')
  await turn('מנחה')
  await click('אפשרויות מסירה')
  await click('מסירת הכדור')
  await turn('אור')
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
    await click('סיום המפגש')
    await click('לעיון בסיכום')
    await click('הכנת טיוטה')
    await side.getByText(/ניסוח מוגבל בעזרת מודל מקומי|תבנית עובדתית ללא מודל/).waitFor({ timeout: 25000 })
    assert.equal(
      await side.getByText(/ניסוח מוגבל בעזרת מודל מקומי/).count(),
      1,
      'Model fell back to template',
    )
    // Ball + object + first manual pass + return to host. No extra passes.
    await side.getByText(/מספר המסירות היה 4|נרשמו 4 מסירות/).waitFor()
    console.log('PASS local model reported exactly four accepted transfers')
  }
  if (!combined) {
    await click('ביטול הניסוי')
    const catchControl = page.getByLabel(/תפיסה בלחיצה/)
    if (!await catchControl.isVisible()) await click('אפשרויות מסירה')
    if (await catchControl.isChecked()) await catchControl.click()
    await catchControl.and(page.locator(':not(:checked)')).waitFor()
    // The current holder sits at the top, opposite Gal at the bottom.
    // Exercise the actual model, server permissions and both directions.
    await pose(0)
    await start()
    for (const [vertical, name] of [[42, 'גל'], [-42, 'מנחה']]) {
      await pose(0)
      await trial.getByText(/זזים מעט/).waitFor()
      await page.evaluate(vertical => {
        window.pose = { offset: 0, scale: 1, vertical }
      }, vertical)
      await trial.getByText('נשארים רגע בכיוון של ' + name).waitFor()
      await turn(name)
    }
    console.log('PASS MediaPipe WASM: vertical down to Gal and up to facilitator')
    for (const phase of ['סבב דופק', 'שיתוף וסגירה']) {
      await pose(0)
      await click(phase)
      await page.locator('.round-question').getByText('שיתוף חופשי').waitFor()
      assert.equal(await page.locator('.actor[data-turn]').count(), 0)
      await start()
      await trial.getByText(/זזים מעט/).waitFor()
      const direction = await towardTal()
      await pose(direction)
      await trial.getByText(/בכיוון של טל/).waitFor()
      await turn('טל')
    }
    console.log('PASS facilitator head transfer in check-in and sharing')
    await click('הזמנה למפגש')
    const href = await page.getByRole('link', { name: /פתיחת חלון משתתף/ }).getAttribute('href')
    assert.equal(new URL(href).origin, origin)
    const guest = await browser.newPage({ locale: 'he-IL', viewport: { width: 1024, height: 768 } })
    guest.setDefaultTimeout(8000)
    guest.on('pageerror', (err) => errors.push(err.message))
    await localRequests(guest)
    await cameraFixture(guest)
    await guest.goto(href)
    await joinChild(guest, 'דנה')
    await click('משתתפים במפגש')
    await click('אישור כניסה')
    await guest.locator('.shared-studio').waitFor()
    assert.equal(await guest.locator('.actor video').count(), 0)
    await startGame('העברת חפץ דמיוני')
    await turn('מנחה')
    await click('אפשרויות מסירה')
    const catchToggle = page.getByLabel(/תפיסה בלחיצה/)
    if (await catchToggle.isChecked()) {
      await catchToggle.click()
      await catchToggle.and(page.locator(':not(:checked)')).waitFor()
    }
    await page.getByLabel('למי להעביר?').selectOption({ label: 'דנה' })
    await click('העברת החפץ')
    await turn('דנה')
    const guestClick = (name) => guest.getByRole('button', { name, exact: true }).click()
    const guestTrial = guest.locator('.head-trial')
    async function assertControls(client) {
      for (const name of ['ניסוי תנועת ראש', 'ניסוי צביטה ביד']) {
        const control = client.getByRole('button', {name, exact:true})
        // Wait for the cue height change and its corresponding stage resize.
        await control.click({trial:true})
        assert.ok(await control.evaluate(button => {
          const {left,top,right,bottom} = button.getBoundingClientRect()
          return left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight &&
            button.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2))
        }), 'Gesture control hidden or blocked: ' + name)
      }
    }
    await assertControls(guest)
    await guestClick('ניסוי תנועת ראש')
    await guestTrial.getByText(/נדרשת מצלמה פעילה/).waitFor()
    assert.equal(await guest.evaluate(() => window.requests), 0)
    await guestClick('חזרה ללחיצה')
    await guestClick('הפעלת מצלמה')
    await guest.waitForFunction(
      () => document.querySelector('.studio-person[data-local] video')?.currentTime > 0,
    )
    await guestClick('ניסוי תנועת ראש')
    await guestClick('הסכמה והתחלת כיול')
    await guestTrial.getByText(/זזים מעט/).waitFor()
    const vector = await guest.evaluate(() => {
      const field = document.querySelector('.actor[data-turn]').getBoundingClientRect()
      const tal = [...document.querySelectorAll('.actor')]
        .find((e) => e.innerText.includes('טל'))
        .getBoundingClientRect()
      const x = tal.x + tal.width / 2 - field.x - field.width / 2
      const y = tal.y + tal.height / 2 - field.y - field.height / 2
      return { offset: (-48 * x) / Math.hypot(x, y), vertical: (48 * y) / Math.hypot(x, y) }
    })
    await guest.evaluate((v) => {
      window.pose = { ...v, scale: 1 }
    }, vector)
    await guestTrial.getByText(/בכיוון של טל/).waitFor()
    await turn('טל')
    await guest.locator('.actor[data-turn]').getByText('טל', { exact: true }).waitFor()
    await guestTrial.waitFor({ state: 'hidden' })
    await guestClick('כיבוי מצלמה')
    await guest.locator('.actor video').waitFor({ state: 'detached' })
    assert.equal(await guest.evaluate(() => window.latestTrack.readyState), 'ended')
    assert.equal(await guest.evaluate(() => window.requests), 1)
    console.log('PASS local participant camera, consent, transfer, synchronized turn and camera shutdown')
    await guestClick('הפעלת מצלמה')
    await guest.waitForFunction(() => document.querySelector('.actor[data-local] video')?.currentTime > 0)
    // A second camera holder can opt in before the pass. Check actual
    // signaling and ownership in both directions with deterministic hands.
    await startGame('משחק כדור')
    await turn('מנחה')
    if (!await catchToggle.isVisible()) await click('אפשרויות מסירה')
    if (!await catchToggle.isChecked()) await catchToggle.click()
    await catchToggle.and(page.locator(':checked')).waitFor()
    await assertControls(page)
    await guest.setViewportSize({width:390, height:844})
    await assertControls(guest)
    for (const client of [guest, page]) {
      await client.evaluate(async () => {
        const { HandLandmarker } = await import('/gesture-trial/vision_bundle.mjs')
        window.fingers = { x: 0.5, y: 0.5, gap: 0.1 }
        HandLandmarker.createFromOptions = async () => ({
          close() {},
          detectForVideo() {
            const {x,y,gap} = window.fingers
            const points = []
            points[4] = { x, y }
            points[8] = { x: x + gap, y }
            points[5] = { x: x - 0.06, y }
            points[17] = { x: x + 0.06, y }
            return { landmarks: [points] }
          },
        })
      })
      await client.getByRole('button',{name:'ניסוי צביטה ביד',exact:true}).click()
      await client.getByRole('button',{name:'הסכמה והתחלת כיול'}).click()
    }
    const fingers = (client, gap, x=0.5, y=0.5) =>
      client.evaluate(p => { window.fingers = p }, {gap,x,y})
    for (const [from, to, name] of [[page, guest, 'דנה'], [guest, page, 'מנחה']]) {
      await to.getByText(/צביטה בתור הבא/).waitFor()
      assert.equal(await to.locator('[data-hand-preview]').count(), 0)
      await fingers(from, 0.1)
      await from.locator('.head-trial').getByText(/כף יד פתוחה/).waitFor()
      await from.waitForTimeout(180)
      await fingers(from, 0.02)
      await from.locator('.head-trial').getByText(/מזיזים את היד/).waitFor()
      const a = await from.locator('.actor[data-turn]').boundingBox()
      const b = await from.locator('.actor').filter({hasText:name}).boundingBox()
      const dx = b.x+b.width/2-a.x-a.width/2, dy = b.y+b.height/2-a.y-a.height/2
      const length = Math.hypot(dx, dy)
      const x = 0.5 - dx/length*0.12, y = 0.5 + dy/length*0.16
      await fingers(from, 0.02, x, y)
      await from.locator('[data-gesture-target]').filter({hasText:name}).waitFor()
      await from.waitForTimeout(160)
      const started = Date.now()
      await fingers(from, 0.1, x, y)
      await turn(name)
      await to.locator('.head-trial').getByText(/לתפיסה מראים/).waitFor()
      await fingers(to, 0.02)
      await to.getByRole('button',{name:'תפיסה',exact:true}).waitFor({state:'hidden'})
      assert.ok(Date.now()-started < 3600, 'Pinch must beat automatic catch')
      await to.locator('.head-trial').getByText(/כף יד פתוחה/).waitFor()
      await to.waitForTimeout(160)
      await turn(name)
    }
    await click('ביטול הניסוי')
    await guest.getByText(/צביטה בתור הבא/).click()
    console.log('PASS opt-in while waiting and bidirectional hand pass/catch before timeout, one consent each')
    const centerFace = client => client.evaluate(() => { window.pose = {offset:0, scale:1} })
    for (const client of [guest, page]) {
      await centerFace(client)
      await client.getByRole('button',{name:'ניסוי תנועת ראש',exact:true}).click()
      await client.getByRole('button',{name:'הסכמה והתחלת כיול'}).click()
    }
    for (const [from, to, name] of [[page, guest, 'דנה'], [guest, page, 'מנחה']]) {
      await to.getByText(/תנועת ראש בתור הבא/).waitFor()
      await from.locator('.head-trial').getByText(/זזים מעט/).waitFor()
      const a = await from.locator('.actor[data-turn]').boundingBox()
      const b = await from.locator('.actor').filter({hasText:name}).boundingBox()
      const dx = b.x+b.width/2-a.x-a.width/2, dy = b.y+b.height/2-a.y-a.height/2
      const length = Math.hypot(dx,dy)
      await from.evaluate(p=>{window.pose=p},{offset:-dx/length*46,vertical:dy/length*46,scale:1})
      await from.locator('[data-gesture-target]').filter({hasText:name}).waitFor()
      await turn(name)
      const started = Date.now()
      await centerFace(from)
      await to.locator('.head-trial').getByText(/לתפיסה, מתקרבים/).waitFor()
      await to.evaluate(()=>{window.pose={offset:0,scale:1.18}})
      await to.getByRole('button',{name:'תפיסה',exact:true}).waitFor({state:'hidden'})
      assert.ok(Date.now()-started < 3600, 'Head catch must beat automatic catch')
      await centerFace(to)
    }
    await click('ביטול הניסוי')
    await guest.getByText(/תנועת ראש בתור הבא/).click()
    console.log('PASS two-way MediaPipe face movement and catch with simulated video, one consent each')
    await click('סבב דופק')
    await page.locator('.actor').filter({hasText:'דנה'}).locator('.face').click()
    await turn('דנה')
    await assertControls(guest)
    await guestClick('הצעה להעביר את התור למנחה')
    await guest.getByText(/מחכים לאישור המטפלת/).waitFor()
    await turn('דנה')
    await guestClick('ביטול ההצעה')
    await assertControls(guest)
    await guestClick('ניסוי תנועת ראש')
    await guestTrial.getByText(/המטפלת תקבל את ההצעה/).waitFor()
    await guestClick('הסכמה והתחלת כיול')
    await guestTrial.getByText(/זזים מעט/).waitFor()
    const towardFacilitator = async () => {
      const speaker = await guest.locator('.actor[data-turn]').boundingBox()
      const host = await guest.locator('.actor.facilitator').boundingBox()
      const sx = host.x+host.width/2-speaker.x-speaker.width/2
      const sy = host.y+host.height/2-speaker.y-speaker.height/2
      const len = Math.hypot(sx, sy)
      return { x:-sx/len, y:sy/len }
    }
    const head = await towardFacilitator()
    await guest.evaluate(p=>{window.pose=p}, {offset:head.x*46,vertical:head.y*46,scale:1})
    await guest.getByText(/מחכים לאישור המטפלת/).waitFor()
    await page.getByRole('button', {name:/^התראות \(/}).click()
    await turn('דנה')
    await click('אישור העברת התור')
    await turn('מנחה')
    await guestTrial.waitFor({state:'hidden'})
    await click('חזרה לתפריט')
    await click('שיתוף וסגירה')
    await page.locator('.actor').filter({hasText:'דנה'}).locator('.face').click()
    await turn('דנה')
    await assertControls(guest)
    await fingers(guest, 0.1)
    await guestClick('ניסוי צביטה ביד')
    await guestClick('הסכמה והתחלת כיול')
    await guestTrial.getByText(/כף יד פתוחה/).waitFor()
    await fingers(guest, 0.02)
    await guestTrial.getByText(/מזיזים את היד/).waitFor()
    const hand = await towardFacilitator()
    const x = 0.5 + hand.x*0.06, y = 0.5 + hand.y*0.08
    await fingers(guest,0.02,x,y)
    await guestTrial.getByText(/להצעת התור למנחה/).waitFor()
    await fingers(guest,0.1,x,y)
    await guest.getByText(/מחכים לאישור המטפלת/).waitFor()
    await page.getByRole('button', {name:/^התראות \(/}).click()
    await click('דחיית העברת התור')
    await turn('דנה')
    await assertControls(guest)
    console.log('PASS mobile guest can suggest a speaker by tap, head or pinch. Only the facilitator grants the turn.')
    await click('משתתפים במפגש')
    await side.getByRole('button', { name: 'פעולות עבור דנה', exact: true }).click()
    await click('כיבוי המצלמה של דנה')
    await guest.locator('.actor video').waitFor({ state: 'detached' })
    assert.equal(await guest.evaluate(() => window.latestTrack.readyState), 'ended')
    assert.equal(await guest.evaluate(() => window.requests), 2)
    console.log('PASS facilitator stops the private preview after an explicit second camera start')
    await guest.close()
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
