import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'

const port = process.env.STAGE_TEST_WEB || '4310'
assert.match(port, /^(4310|4312|4410|4420)$/)
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
})
const errors = []
const button = (p, name) => p.getByRole('button', { name, exact: true })
const click = (p, name) => button(p, name).click()

async function inspect(locator) {
  return locator.evaluate(b => {
    const s = getComputedStyle(b)
    const { x,y,width,height } = b.getBoundingClientRect()
    // An opaque, unblurred shadow must not fill one side of the focus gap.
    const hardEdges = [...s.boxShadow.matchAll(/\) (-?[\d.]+)px (-?[\d.]+)px 0px (-?[\d.]+)px( inset)?/g)]
      .filter(m => !m[4] && (Number(m[1]) || Number(m[2])))
    return {
      visible: b.matches(':focus-visible'),
      outline: parseFloat(s.outlineWidth), gap: parseFloat(s.outlineOffset),
      rect: [x,y,width,height], hardEdges: hardEdges.length,
    }
  })
}
try {
  for (const width of [1440,390]) {
    const page = await browser.newPage({viewport:{width,height:844}, locale:'he-IL', reducedMotion:'reduce'})
    page.setDefaultTimeout(4000)
    page.on('pageerror', e => errors.push(e.message))
    await page.goto('http://127.0.0.1:' + port)
    await click(page,'פתיחת הדגמה')
    const quiet = button(page,'הדגמה שקטה')
    await quiet.or(page.locator('.actor.facilitator')).first().waitFor()
    if (await quiet.isVisible()) await quiet.click()
    await page.locator('.actor.facilitator').waitFor()
    const side = page.locator('.dt-side')
    if (!(await side.isVisible())) await page.locator('.dt-reveal').click()
    await click(side, 'פעילויות חימום')
    const chest = page.locator('.room-chest')
    await click(chest, 'משחק כדור')
    await page.locator('.actor.facilitator[data-turn]').waitFor()
    await click(chest, 'אפשרויות מסירה')
    const pass = button(chest, 'מסירת הכדור')
    await page.evaluate(() => document.fonts.ready)
    await chest.getByLabel('למי להעביר?', {exact:true}).focus()
    await page.keyboard.press('Tab')
    await pass.scrollIntoViewIfNeeded()
    const focus = await inspect(pass)
    assert.ok(focus.visible && focus.outline >= 2 && focus.gap >= 2, 'visible keyboard focus')
    await pass.hover()
    const hover = await inspect(pass)
    await page.keyboard.down('Space')
    const pressed = await inspect(pass)
    await page.keyboard.up('Space')
    await page.locator('.actor[data-turn]').getByText('אור', {exact:true}).waitFor()
    for (const state of [focus, hover, pressed]) {
      assert.deepEqual(state.rect, focus.rect, 'button moved on hover or press')
      assert.equal(state.hardEdges, 0, 'solid shadow fills focus gap')
      assert.ok(state.visible)
    }
    await click(side, 'עצירת חימום')
    await button(side, 'המשך חימום').waitFor()
    assert.ok(await pass.isDisabled())
    await page.close()
    console.log('PASS ball button focus, hover, press and disable on ' + port + ' at ' + width)
  }
  assert.deepEqual(errors, [])
} finally { await browser.close() }
