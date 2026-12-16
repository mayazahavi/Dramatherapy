import { openStageTool } from './stage-tools.mjs';
import { joinChild } from './join-child.mjs';
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
const dir = new URL("../", import.meta.url);
const secret = readFileSync(new URL(".local/staff-key", dir), "utf8").trim(),
  base =
    "http://127.0.0.1:" + (Number(process.env.STAGE_TEST_WEB) || 4310);
const browser = await chromium.launch({
  executablePath:
    process.env.STAGE_BROWSER_BIN ||
    (existsSync("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      : undefined),
  args: [
    "--use-fake-device-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
  ],
});
const button = (p, name) => p.getByRole("button", { name, exact: true });
const faults = [];
async function page(opts) {
  const c = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    ...opts,
  });
  const p = await c.newPage();
  p.setDefaultTimeout(14000);
  p.on("pageerror", (e) => faults.push(e.message));
  return p;
}
async function join(p, link, nick) {
  await p.goto(link);
  await joinChild(p, nick);
  await p.getByRole("heading", { name: "ממתינים לאישור" }).waitFor();
}
async function pressEnabled(p, label) {
  const b = button(p, label);
  await b.click();
  return b;
}
try {
  const staff = await page({ permissions: ["camera", "microphone"] });
  const actor = await page({ permissions: ["camera", "microphone"] });
  const denied = await page();
  // Simulate a user withholding devices without ever opening a system permission sheet.
  await denied.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("Permission denied", "NotAllowedError");
    };
  });
  await staff.goto(base);
  await pressEnabled(staff, "כניסת מטפלות");
  await staff.getByText("כלי פיתוח", { exact: true }).click();
  await pressEnabled(staff, "כניסה עם מפתח");
  await staff.getByLabel("מפתח מנחה מקומי").fill(secret);
  await pressEnabled(staff, "התחברות");
  await staff.getByRole("button", { name: /יצירת מפגש טיפולי חדש/ }).click();
  await staff.getByLabel("כינוי").fill("מנחה מדומה");
  await pressEnabled(staff, "המשך להרשאות");
  await pressEnabled(staff, "יצירת מפגש");
  await pressEnabled(staff, "שיתוף קישור");
  const link = await staff
    .getByRole("link", { name: /פתיחת חלון משתתף/ })
    .getAttribute("href");
  await pressEnabled(staff, "סגירה");
  await pressEnabled(staff, "המשך להכנת המפגש");
  await join(actor, link, "דמות א");
  await pressEnabled(staff, "אישור כניסה");
  await join(denied, link, "דמות ב");
  await pressEnabled(staff, "אישור כניסה");
  await pressEnabled(staff, "התחלת המפגש");
  await button(staff, "הפעלת מצלמה").waitFor();
  await button(actor, "כיבוי מצלמה").waitFor();
  await button(actor, "השתקת מיקרופון").waitFor();
  await button(denied, "הפעלת מצלמה").waitFor();
  await pressEnabled(denied, "הפעלת מצלמה");
  await denied
    .getByRole("alert")
    .filter({ hasText: /אין גישה למצלמה/ })
    .waitFor();
  await pressEnabled(denied, "הפעלת מיקרופון");
  await denied
    .getByRole("alert")
    .filter({ hasText: /אין גישה למיקרופון/ })
    .waitFor();
  assert.equal(await denied.locator(".actor").count(), 3);
  await pressEnabled(staff, "הפעלת מצלמה");
  await pressEnabled(staff, "הפעלת מיקרופון");
  for (const p of [staff, actor, denied])
    await p.waitForFunction(
      () =>
        [...document.querySelectorAll(".face video")].filter(
          (v) => v.videoWidth > 0 && v.readyState >= 2,
        ).length >= 2,
    );
  await actor.waitForFunction(() =>
    [...document.querySelectorAll("audio")].some((el) =>
      el.srcObject?.getAudioTracks().some((t) => t.readyState === "live"),
    ),
  );
  // Each actor changes places, keeping their own camera track.
  const side = staff.locator(".dt-side");
  if (await button(side, "חזרה לתפריט").isVisible()) await pressEnabled(side, "חזרה לתפריט");
  await pressEnabled(side, "מעבר לבמה");
  await staff.locator('.shared-studio.performing').waitFor();
  await openStageTool(staff, 'הכנת תפקידים מראש');
  await side.getByLabel("פרוטגוניסט · בעל הסיפור").selectOption({ label: "דמות א" });
  await side.getByLabel("אגו מסייע 1").selectOption({ label: "דמות ב" });
  await side.getByLabel("תפקיד בסצנה 1").fill("נהג");
  await side.getByLabel("תפקיד בסצנה 2").fill("נוסע");
  await pressEnabled(side, "התחלת משחק ופתיחת במה");
  const first = staff.locator(".onstage").filter({ hasText: "דמות א" });
  const second = staff.locator(".onstage").filter({ hasText: "דמות ב" });
  const track = () => first.locator(".face video").evaluate((v) => v.srcObject.getVideoTracks()[0].id);
  const x = (person) => person.evaluate((el) => parseFloat(el.style.left));
  const video = await track();
  const before = (await x(first)) - (await x(second));
  await pressEnabled(staff, "החלפת תפקידים על הבמה");
  assert.equal(await button(side, "אישור החלפה").count(), 0);
  if (!(await button(actor, "כן, להחליף").isVisible())) await pressEnabled(actor, "בקשה שממתינה לאישור שלך");
  await pressEnabled(actor, "כן, להחליף");
  assert.equal(await first.getByText("נוסע", { exact: true }).count(), 0);
  if (!(await button(denied, "כן, להחליף").isVisible())) await pressEnabled(denied, "בקשה שממתינה לאישור שלך");
  await pressEnabled(denied, "כן, להחליף");
  await first.getByText("נוסע", { exact: true }).waitFor();
  assert.equal((await x(first)) - (await x(second)), -before);
  assert.equal(await track(), video);
  assert.equal(await second.locator(".face video").count(), 0);
  console.log("PASS approved role swap exchanged positions and kept the remote camera track with its owner.");
  await pressEnabled(actor, "כיבוי מצלמה");
  await staff.waitForFunction(
    () => document.querySelectorAll(".face video").length === 1,
  );
  assert.equal(await staff.locator(".actor").count(), 3);
  await pressEnabled(actor, "השתקת מיקרופון");
  await pressEnabled(staff, "יציאה מהמפגש");
  await pressEnabled(staff, "אישור יציאה");
  await staff.getByRole("heading", { name: "יצאת מהחדר" }).waitFor();
  await actor.locator(".dt-frozen").waitFor();
  await actor.waitForFunction(
    () =>
      !document.querySelector(".face video") &&
      !document.querySelector("audio"),
  );
  await pressEnabled(staff, "חזרה למפגש");
  await button(staff, "הפעלת מצלמה").waitFor();
  await button(actor, "הפעלת מצלמה").waitFor();
  await pressEnabled(staff, "סיום המפגש");
  await pressEnabled(staff, "סיום לכולם");
  await actor.getByRole("heading", { name: "המפגש הסתיים" }).waitFor();
  assert.deepEqual(faults, []);
  console.log(
    "PASS: registered staff, group lobby, admission, actual bidirectional video and remote audio elements, individual camera and mic toggles, device denial keeps session active, host leave and recovery, end.",
  );
} finally {
  await browser.close();
}
