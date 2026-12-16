import { joinChild } from './join-child.mjs';
import { openStageTool } from './stage-tools.mjs';
// Public demo flow only. All participants are synthetic.
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
const bin = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(bin) ? bin : undefined),
});
const btn = (page, name) => page.getByRole('button', { name, exact: true });
const click = (page, name) => btn(page, name).click();
const base = 'http://127.0.0.1:' + (Number(process.env.STAGE_TEST_WEB) || 4310) + '/';
try {
  const h = await browser.newPage({ locale: 'he-IL' });
  h.setDefaultTimeout(6800);
  const side = h.locator('.dt-side');
  const nav = async (n) => {
    await click(side, 'חזרה לתפריט');
    await click(side, n);
  };
  await h.goto(base);
  await click(h, 'עזרה');
  await h.getByRole('dialog').waitFor();
  const guide = h.getByRole('dialog');
  await click(guide, 'תרגיל בזוג');
  await guide.locator('.preview-person.onstage').nth(1).waitFor();
  await click(guide, 'מעגל');
  assert.equal(await guide.locator('.onstage').count(), 0);
  assert.equal(await guide.locator('video').count(), 0);
  await click(h, 'סגירה');
  await click(h, 'פתיחת הדגמה');
  const quiet = btn(h, 'הדגמה שקטה');
  await quiet.or(h.locator('.actor.facilitator')).first().waitFor();
  if (await quiet.isVisible()) await quiet.click();
  const character = h.locator('.actor').filter({ hasText: 'גל' }).first();
  await character.locator('.face').click();
  await click(h.locator('.stage-direct'), 'כל הפעולות');
  await btn(side, 'בחירה לתפקיד').waitFor();
  await click(side, 'חזרה לתפריט');
  await character.press('Enter');
  await click(h.locator('.stage-direct'), 'כל הפעולות');
  await click(side, 'בחירה לתפקיד');
  assert.equal(
    await side.getByLabel('פרוטגוניסט · בעל הסיפור').locator('option:checked').textContent(),
    'גל',
  );
  await click(h, 'עזרה');
  await h.getByText('איך מעלים סצנה?').waitFor();
  await click(side, 'הזמנה למפגש');
  const url = await h.getByRole('link', { name: /פתיחת חלון משתתף/ }).getAttribute('href');
  await click(h, 'העתקת קישור');
  await h.locator('button:has-text("הקישור הועתק"), input[aria-label="קישור להזמנה"]').first().waitFor();
  const join = async (name) => {
    const p = await browser.newPage({ locale: 'he-IL' });
    p.setDefaultTimeout(5500);
    await p.goto(url);
    await joinChild(p, name);
    await p.getByRole('heading', { name: 'ממתינים לאישור' }).waitFor();
    return p;
  };
  await click(h, 'משתתפים במפגש');
  const a = await join('בדיקה א');
  await click(a, 'ביטול בקשת הכניסה');
  await a.getByLabel('איך קוראים לך?').waitFor();
  await btn(side, 'אישור כניסה').waitFor({ state: 'hidden' });
  const b = await join('בדיקה ב');
  await click(side, 'דחייה');
  await b.getByRole('heading', { name: 'הכניסה למפגש לא אושרה' }).waitFor();
  await click(b, 'סגירה');
  await nav('מעבר לבמה');
  await h.locator('.theater.performing').waitFor();
  await openStageTool(h, 'הכנת תפקידים מראש');
  await side.getByLabel('תפקיד בסצנה 1').fill('מורה');
  await side.getByLabel('תפקיד בסצנה 2').fill('תלמיד');
  await click(side, 'התחלת משחק ופתיחת במה');
  await nav('משחקי תפקידים');
  await btn(side, 'הוספת כפיל').waitFor();
  await btn(side, 'כיסא ריק').waitFor();
  await click(side, 'חילופי תפקידים');
  await h.locator('.onstage').filter({ hasText: 'אור' }).filter({ hasText: 'תלמיד' }).waitFor();
  await click(side, 'משחקי תפקידים');
  await click(side, 'שחזור התפקידים המקוריים');
  await h.locator('.onstage').filter({ hasText: 'אור' }).filter({ hasText: 'מורה' }).waitFor();
  assert.equal(await side.getByLabel('תפקיד של אור').inputValue(), 'מורה');
  await click(side, 'סיום והשארת הבמה פתוחה');
  await h.locator('.theater.performing').waitFor();
  await openStageTool(h, 'התנדבות לסיפור וכלי תרגול');
  await click(side, 'פתיחת כלי המפגש');
  await click(side, 'סגירת הכלים');
  await btn(side, 'סגירת הכלים').waitFor({ state: 'detached' });
  assert.equal(await side.locator('details[open]').count(), 0);
  await nav('פתיחה במעגל');
  await h.locator('.theater.circle').waitFor();
  await click(h, 'סיום המפגש');
  await click(h, 'חזרה למפגש');
  await click(h, 'סיום המפגש');
  await click(h, 'סיום לכולם');
  await click(h, 'חזרה למסך הבית');
  await btn(h, 'פתיחת הדגמה').waitFor();
  console.log(
    'PASS guide, invites, admission cancellation, rejection, role swap and restoration, end to open stage, workshop, close and return home.',
  );
} finally {
  await browser.close();
}
