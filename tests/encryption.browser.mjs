// A browser without encoded transforms must never silently start an ordinary media call.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'

const browser = await chromium.launch({
  ...(existsSync('/Applications/Google Chrome.app') ? { channel: 'chrome' } : {}),
  args: ['--use-fake-device-for-media-stream'],
})
try {
  const page = await browser.newPage()
  await page.addInitScript(() => {
    delete window.RTCRtpScriptTransform
    delete window.RTCRtpSender.prototype.createEncodedStreams
    window.peerCount = 0
    const RTC = window.RTCPeerConnection
    window.RTCPeerConnection = class extends RTC {
      constructor(...args) {
        super(...args)
        window.peerCount++
      }
    }
  })
  const sent = []
  page.on('websocket', ws => {
    ws.on('framesent', ({ payload }) => {
      if (typeof payload !== 'string') return
      if (payload.includes('media:connected')) sent.push('connected')
      if (payload.includes('media:lost')) sent.push('lost')
    })
  })
  await page.goto('http://127.0.0.1:' + (Number(process.env.STAGE_DEV_WEB_PORT) || 4310))
  for (const name of ['פתיחת הדגמה', 'הדגמה עם שמע ווידאו'])
    await page.getByRole('button', { name, exact: true }).click()
  await page.locator('.dt-frozen').waitFor({ timeout: 8000 })
  await page.locator('.dt-frozen').getByText(/לא ניתן להצפין את השיחה/).waitFor({ timeout: 3000 })
  assert.deepEqual(sent, ['lost'])
  assert.equal(await page.evaluate(() => window.peerCount), 0)
  console.log('PASS unsupported encryption prevents WebRTC and suspends unsupervised room')
} finally {
  await browser.close()
}
