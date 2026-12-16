import { joinChild } from './join-child.mjs';
import { openStageTool } from './stage-tools.mjs';
// Four isolated browser contexts in an ephemeral local demonstration. No patient data.
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
});
const origin = 'http://127.0.0.1:' + (Number(process.env.STAGE_TEST_WEB) || 4310);
const btn = (p, name) => p.getByRole('button', { name, exact: true });
const click = (p, name) => btn(p, name).click();
const errors = [];
async function page(phone = false) {
  const p = await browser.newPage({
    locale: 'he-IL',
    reducedMotion: 'reduce',
    viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 800 },
  });
  p.setDefaultTimeout(6500);
  p.on('pageerror', (e) => errors.push(e.message));
  return p;
}
try {
  const h = await page();
  const side = h.locator('.dt-side');
  await h.goto(origin);
  await click(h, 'פתיחת הדגמה');
  const quiet = btn(h, 'הדגמה שקטה');
  await quiet.or(h.locator('.actor.facilitator')).first().waitFor();
  if (await quiet.isVisible()) await quiet.click();
  await click(h, 'הזמנה למפגש');
  const url = await h.getByRole('link', { name: /פתיחת חלון משתתף/ }).getAttribute('href');
  assert.equal(new URL(url).origin, origin);
  await click(h, 'משתתפים במפגש');
  async function join(name, phone) {
    const p = await page(phone);
    await p.goto(url);
    await joinChild(p, name);
    await click(side, 'אישור כניסה');
    await p.locator('.shared-studio.circle').waitFor();
    return p;
  }
  const lead = await join('ים');
  const helper = await join('שחר', true);
  const audience = await join('נחל');
  await click(side, 'חזרה לתפריט');
  await click(side, 'מעבר לבמה');
  await h.locator('.theater.performing').waitFor();
  await openStageTool(h, 'הכנת תפקידים מראש');
  await side.getByLabel('פרוטגוניסט · בעל הסיפור').selectOption({ label: 'ים' });
  await side.getByLabel('אגו מסייע 1').selectOption({ label: 'שחר' });
  await side.getByLabel('תפקיד בסצנה 1').fill('נוסע');
  await side.getByLabel('תפקיד בסצנה 2').fill('נהג');
  await click(side, 'התחלת משחק ופתיחת במה');
  const grant = side.getByLabel('בימוי בידי בעל הסיפור');
  await grant.waitFor();
  assert.equal(await grant.isChecked(), false);
  await grant.click();
  await side.locator('.dt-direction input:checked').waitFor();
  const inviteFace = btn(lead, 'פעולות מהירות עבור נחל');
  await inviteFace.click();
  await click(lead, 'הזמנה ככפיל');
  await btn(side, 'אישור כפיל').waitFor();
  assert.equal(await btn(audience, 'בקשה שממתינה לאישור שלך').count(), 0);
  await click(side, 'ביטול בקשת הכפיל');
  await btn(side, 'אישור כפיל').waitFor({ state: 'detached' });
  await click(lead, 'הסצנה שלי');
  await click(helper, 'התפקיד שלי');
  const directing = lead.getByRole('region', { name: 'בימוי הסצנה' });
  await directing.getByLabel('למי להציע?').selectOption({ label: 'נחל' });
  await click(directing, 'הזמנה ככפיל');
  await click(side, 'אישור כפיל');
  await click(audience, 'בקשה שממתינה לאישור שלך');
  assert.equal(await h.locator('.double-player').count(), 0);
  await click(audience, 'כן, להצטרף ככפיל');
  for (const p of [h, lead, helper, audience])
    await p.locator('.double-player').filter({ hasText: 'נחל' }).waitFor();
  await click(audience, 'סיום הכפיל');
  await h.locator('.double-player').waitFor({ state: 'detached' });
  await click(audience, 'סגירת החלונית');
  console.log('PASS double invitation from audience face and director panel, host veto, two approvals, return');
  await openStageTool(h, 'יצירה על דמות או רקע');
  const grantDraw = side.getByLabel('לאפשר ציור למשתתפים');
  if (!(await grantDraw.isChecked())) await grantDraw.click();
  await side.locator('.creation-access input:checked').waitFor();
  await click(h, 'הגדרות שיחה');
  await click(side, 'שליטה במרחב');
  const grantMove = side.getByLabel('לאפשר תנועה לקבוצה');
  if (!(await grantMove.isChecked())) await grantMove.click();
  await side.getByLabel('מצב תנועה').selectOption('guided');
  const target = (page) => page.locator('.onstage').filter({ hasText: 'שחר' });
  await target(lead).locator('.face').waitFor();
  assert.equal(await target(lead).evaluate(el => el.classList.contains('movable')), false);
  await helper.getByRole('checkbox', {name:/להזיז את הדמות שלי/}).click();
  await lead.waitForFunction(() =>
    [...document.querySelectorAll('.actor.movable')].some((el) => el.innerText.includes('שחר')),
  );
  const left = await target(h).evaluate((el) => el.style.left);
  await target(lead).press('ArrowRight');
  await h.waitForFunction(
    (left) =>
      [...document.querySelectorAll('.onstage')].some(
        (q) => q.innerText.includes('שחר') && q.style.left !== left,
      ),
    left,
  );
  await click(side, 'חזרה לתפריט');
  await click(side, 'משחקי תפקידים');
  await click(lead, 'הכלים שלי');
  const leadPanel = lead.locator('.dt-side');
  await click(leadPanel, 'אביזרים');
  const prop = leadPanel.getByLabel('יעד האביזר');
  assert.ok(!(await prop.textContent()).includes('שחר'));
  const consent = helper.getByRole('checkbox', { name: /לצייר על הדמות שלי/ });
  await consent.click();
  await side.getByText(/אישור ליצירה/).waitFor();
  await prop.selectOption({ label: 'שחר · נהג' });
  await click(leadPanel, 'כתר');
  await click(leadPanel, 'הצמדה לגוף');
  await target(h).locator('.attached-prop').waitFor();
  await target(lead).locator('.attached-prop.movable').waitFor();
  const drawPartner = 'ציור על הדמות של שחר';
  await btn(leadPanel, drawPartner).waitFor();
  await click(lead,'סגירת החלונית');
  await click(target(lead),'פעולות מהירות עבור שחר');
  await click(lead.locator('.stage-direct'),'ציור על הדמות');
  const pad = target(lead).getByLabel('ציור ישיר על הגוף');
  await pad.focus();
  await pad.press('Space');
  await pad.press('ArrowRight');
  await pad.press('ArrowDown');
  await pad.press('Space');
  await target(h).locator('.applied-drawing').waitFor();
  await consent.click();
  await pad.waitFor({state:'detached'});
  assert.equal(await lead.locator('.live-pad').count(), 0);
  await target(lead).locator('.attached-prop.movable').waitFor({ state: 'detached' });
  await click(lead, 'הכלים שלי');
  assert.equal(await btn(leadPanel, drawPartner).count(), 0);
  await click(leadPanel, 'אביזרים');
  assert.ok(!(await prop.textContent()).includes('שחר'));
  await click(leadPanel, 'אביזרים');
  await click(lead, 'הסצנה שלי');
  const proposal = async (name, role) => {
    await directing.getByLabel('למי להציע?').selectOption({ label: name });
    await directing.getByLabel('התפקיד המוצע').fill(role);
    await click(directing, 'שליחת הצעה');
    await btn(side, 'ביטול הצעת התפקיד').waitFor();
  };
  await proposal('נחל', 'כרטיסן');
  await click(audience, 'בקשה שממתינה לאישור שלך');
  await click(audience, 'לא עכשיו');
  await btn(side, 'ביטול הצעת התפקיד').waitFor({ state: 'detached' });
  assert.equal(await h.locator('.onstage').count(), 2);
  await proposal('נחל', 'תחנה');
  await click(side, 'ביטול הצעת התפקיד');
  await btn(audience, 'כן, להצטרף').waitFor({ state: 'detached' });
  await proposal('נחל', 'נוסע נוסף');
  await click(audience, 'כן, להצטרף');
  await audience.getByText(/הסכמת לתפקיד/).waitFor();
  assert.equal(await h.locator('.onstage').count(), 2);
  await click(side, 'אישור הצעת התפקיד');
  await side.getByLabel('פעולות עבור נחל').waitFor();
  await h.locator('.onstage').nth(2).waitFor();
  await proposal('שחר · נהג', 'נהגת');
  await click(side, 'אישור הצעת התפקיד');
  await click(helper, 'כן, לשנות');
  await side.getByText('נהגת', { exact: true }).waitFor();
  await consent.click();
  await side.getByText(/אישור ליצירה/).waitFor();
  await consent.click();
  await side.getByText(/אישור ליצירה/).waitFor({ state: 'hidden' });
  await click(helper, 'אני רוצה הפסקה');
  await side.getByText(/בהפסקה לבקשת שחר/).waitFor();
  assert.ok(await btn(side, 'המשך הפעילות').isDisabled());
  await click(helper, 'אפשר להמשיך מבחינתי');
  await click(side, 'המשך הפעילות');
  await btn(side, 'השהיית הפעילות').waitFor();
  await audience.getByText('יציאה מהתפקיד', { exact: true }).click();
  await click(audience.locator('.dt-side'), 'חזרה לקהל');
  await side.getByLabel('פעולות עבור נחל').waitFor({ state: 'hidden' });
  await audience.locator('.shared-studio').waitFor();
  await proposal('נחל', 'מבקר');
  await grant.click();
  await directing.waitFor({ state: 'detached' });
  await btn(audience, 'כן, להצטרף').waitFor({ state: 'detached' });
  await consent.waitFor({ state: 'detached' });
  await side.getByLabel('פעולות עבור שחר').click();
  await side.getByLabel('תפקיד של שחר').fill('מדריכה');
  await click(side, 'הצעת שינוי תפקיד');
  await btn(helper, 'כן, לשנות').waitFor();
  assert.equal(await helper.locator('.onstage').getByText('מדריכה',{exact:true}).count(),0);
  await click(helper,'כן, לשנות');
  await helper.locator('.onstage').getByText('מדריכה', { exact: true }).waitFor();
  await click(side, 'סיום וחזרה למעגל');
  for (const p of [h, lead, helper, audience]) await p.locator('.shared-studio.circle').waitFor();
  assert.deepEqual(errors, []);
  await click(h, 'סיום המפגש');
  await click(h, 'סיום לכולם');
  console.log(
    'PASS delegated direction, consent-gated props and drawing, keyboard movement, revocation and role changes in four windows',
  );
} finally {
  await browser.close();
}
