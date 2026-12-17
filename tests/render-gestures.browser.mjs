// Run after STAGE_RENDER=yes npm run build. Uses pinned assets and a synthetic frame only.
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'
import { previewHandler } from '../server/dist/secure.js'

const server = createServer()
await new Promise(ok => server.listen(0, '127.0.0.1', ok))
let browser
try {
  const host = '127.0.0.1:' + server.address().port
  const origin = 'http://' + host
  server.on('request', previewHandler({render:true, host, origin, mediaOrigin:'wss://127.0.0.1:1'}))
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  browser = await chromium.launch({ executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined) })
  const page = await browser.newPage()
  const external = [], blocked = []
  page.on('request', req => { if (!req.url().startsWith(origin + '/')) external.push(req.url()) })
  page.on('console', m => { if (/content security policy/i.test(m.text())) blocked.push(m.text()) })
  const result = await page.goto(origin)
  assert.ok(!result.headers()['content-security-policy'].includes("'unsafe-eval'"))
  assert.equal((await fetch(origin + '/gesture-trial/not-allowed.js')).status, 404)
  const loaded = await page.evaluate(async () => {
    const base = '/gesture-trial/'
    const vision = await import(base + 'vision_bundle.mjs')
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 256
    canvas.getContext('2d').fillRect(0,0,256,256)
    const files = await vision.FilesetResolver.forVisionTasks(base + 'wasm')
    const counts = []
    for (const [type, model] of [[vision.FaceLandmarker,'face'],[vision.HandLandmarker,'hand']]) {
      const detector = await type.createFromOptions(files, {
        runningMode:'VIDEO', baseOptions:{modelAssetPath:base + model + '_landmarker.task',delegate:'CPU'},
      })
      const frame = detector.detectForVideo(canvas, performance.now())
      counts.push((frame.faceLandmarks ?? frame.landmarks).length)
      detector.close()
    }
    return counts
  })
  assert.deepEqual(loaded,[0,0])
  assert.deepEqual(external,[])
  assert.deepEqual(blocked,[])
  console.log('PASS Render CSP, same-origin face and hand inference on blank frame')
} finally {
  await browser?.close()
  server.close()
}
