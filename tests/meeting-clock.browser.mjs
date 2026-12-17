import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';
import { joinChild } from './join-child.mjs';

const origin = 'http://127.0.0.1:4312';
assert.ok(process.env.STAGE_TEST_WEB === '4312' && process.env.STAGE_TEST_KEY_2);
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
});
const click = (page, name) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).click();
async function open(url) {
  assert.equal(new URL(url).origin, origin);
  const page = await browser.newPage({ viewport: {width: 1366, height: 768}, locale: 'he-IL' });
  page.setDefaultTimeout(6500);
  await page.goto(url);
  return page;
}
// Shift the display clock only. Keep socket timers and the actual room running.
const skip = (page, minutes) => page.evaluate(n => {
  window.originalNow ??= Date.now;
  Date.now = () => window.originalNow() + n * 60000;
  document.dispatchEvent(new Event('visibilitychange'));
}, minutes);

try {
  const host = await open(origin + '/#dev-key');
  await host.getByLabel('מפתח מנחה מקומי').fill(process.env.STAGE_TEST_KEY);
  await click(host, 'התחברות');
  await click(host, /יצירת מפגש טיפולי חדש/);
  await host.getByLabel('כינוי').fill('מנחה ראשית');
  await click(host, 'שתי מטפלות');
  await host.getByLabel(/משך בדקות/).fill('45');
  await click(host, 'המשך להרשאות');
  await click(host, 'יצירת מפגש');
  await click(host, 'שיתוף קישור');
  const child = await open(await host.getByRole('link', {name:'פתיחת חלון משתתף'}).getAttribute('href'));
  await host.keyboard.press('Escape');
  await click(host, /הזמנת מטפלת נוספת/);
  await click(host, 'שיתוף קישור למטפלת');
  const second = await open(await host.getByRole('link', { name:'פתיחת חלון למטפלת נוספת' }).getAttribute('href'));
  await host.keyboard.press('Escape');
  await host.keyboard.press('Escape');
  await click(host, 'המשך להכנת המפגש');
  await second.getByText('כלי פיתוח', {exact:true}).click();
  await click(second, 'כניסה עם מפתח');
  await second.getByLabel('כינוי').fill('מנחה נוספת');
  await second.getByLabel('מפתח מנחה מקומי').fill(process.env.STAGE_TEST_KEY_2);
  await click(second, 'כניסה כמטפלת נוספת');
  await second.getByRole('heading', {name:'הכנה למפגש'}).waitFor();
  await joinChild(child, 'בדיקה');
  await click(host, 'אישור כניסה');
  await click(host, 'התחלת המפגש');
  await child.locator('.child-room').waitFor();
  // Both facilitators can step on and off the live stage without taking a child's role.
  await click(host, 'מעבר לבמה');
  const place = async (page, fraction, expected) => {
    const face = page.locator('.actor.facilitator[data-local] .face');
    await face.hover();
    const field = await page.locator('.studio-field').boundingBox();
    await page.mouse.down();
    await page.mouse.move(field.x + field.width / 2, field.y + field.height * fraction, {steps:12});
    await page.mouse.up();
    for (const client of [host, second, child]) {
      await client.waitForFunction(n =>
        document.querySelectorAll('.facilitator.onstage .actor-body').length === n &&
        document.querySelectorAll('.facilitator .audience-cushion').length === 2 - n &&
        document.querySelectorAll('.actor.seated:not(.facilitator)').length === 1, expected);
    }
  };
  await place(host, 0.36, 1);
  await place(second, 0.36, 2);
  for (const page of [host, second]) {
    assert.equal(await page.locator('.facilitator:not([data-local]) .sd-trigger').count(), 0);
    await page.locator('.facilitator[data-local] .sd-trigger').click();
    const tools = page.locator('.stage-direct');
    await tools.getByText('אביזרים על הדמות').click();
    await click(tools, page === host ? 'כובע' : 'לב');
  }
  for (const page of [host, second, child]) {
    await page.locator('.facilitator .hat-anchor [title="כובע"]').waitFor();
    await page.locator('.facilitator .actor-body [title="לב"]').waitFor();
  }
  assert.equal(await child.locator('.facilitator .sd-trigger').count(), 0);
  await place(host, 0.90, 1);
  await child.locator('.facilitator .hat-anchor [title="כובע"]').waitFor({state:'detached'});
  await child.locator('.facilitator .actor-body [title="לב"]').waitFor();
  await place(second, 0.90, 0);
  console.log('PASS independent facilitator drag, bodies and audience seats in all three views');
  await second.setViewportSize({width:390,height:844});
  for (const page of [host, second]) {
    await page.locator('.dt-time').getByText('נותרו 45 דק׳').waitFor();
    await skip(page, 34);
    await page.getByText('נותרו 11 דק׳').waitFor();
    assert.equal(await page.locator('.dt-time-notice').count(), 0);
  }
  for (const n of [10, 5]) {
    for (const page of [host, second]) {
      await skip(page, 45 - n);
      const notice = page.locator('.dt-time-notice');
      await notice.getByText('נותרו ' + n + ' דקות לסיום המתוכנן').waitFor();
      const bounds = await notice.boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= page.viewportSize().width + 1);
      if (process.env.STAGE_CLOCK_CAPTURE && n === 10)
        await page.screenshot({path: process.env.STAGE_CLOCK_CAPTURE + page.viewportSize().width + '.png'});
      await click(page, 'סגירת תזכורת הזמן');
      await skip(page, 45 - n + 0.25);
      assert.equal(await notice.count(), 0);
    }
    await skip(child, 45 - n);
    assert.equal(await child.locator('.dt-time,.dt-time-notice').count(), 0);
  }
  await click(host, /התראות/);
  for (const n of [10, 5])
    assert.equal(await host.getByText('תזכורת של ' + n + ' דקות לפני הסיום המתוכנן').count(), 1);
  for (const page of [host, second]) {
    await skip(page, 48);
    await page.getByText('מעבר לזמן').waitFor();
    await page.locator('.dt-time bdi').getByText(/^00:48:/).waitFor();
  }
  // Socket.IO checks Date.now() against its real heartbeat deadline when sending.
  for (const page of [host, second, child])
    await page.evaluate(() => { Date.now = window.originalNow; });
  await click(host, 'השהיה');
  await host.getByRole('heading', {name:'המפגש מושהה'}).waitFor();
  await child.locator('.dt-frozen').waitFor();
  await click(host, 'המשך המפגש');
  await child.locator('.child-room .shared-studio').waitFor();
  await click(host, 'סיום המפגש');
  await click(host, 'סיום לכולם');
  await child.getByRole('heading', {name:'המפגש הסתיים'}).waitFor();
  console.log('PASS two facilitators, private 10/5 reminders, dismiss, history, overtime and manual end');
} finally {
  await browser.close();
}
