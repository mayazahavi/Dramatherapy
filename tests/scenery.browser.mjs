import { chromium } from "playwright";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const browser = await chromium.launch({executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined)});
const click = (page, name) => page.getByRole("button", {name, exact: true}).click();
const paths = (page) => page.locator(".floor .workshop-scenery polyline").evaluateAll(nodes => nodes.map(n => n.getAttribute("points")));
try {
  const host = await browser.newPage({viewport: {width:1440,height:900},locale:"he-IL",reducedMotion:"reduce"});
  await host.goto("http://127.0.0.1:" + (process.env.STAGE_TEST_WEB === "4312" ? "4312" : "4310"));
  await click(host,"פתיחת הדגמה");
  const guest = await browser.newPage({locale:"he-IL",hasTouch:true,viewport:{width:390,height:844}});
  await guest.goto(await host.getByRole("link",{name:/פתיחת חלון משתתף/}).getAttribute("href"));
  await guest.getByLabel("כינוי").fill("צופה"); await click(guest,"בקשת כניסה"); await click(host,"אישור כניסה");
  assert.equal(await guest.getByRole("button",{name:"ציור",exact:true}).count(),0);
  const childRow = host.locator(".person").filter({hasText:"צופה"});
  await childRow.getByRole("button",{name:"לבמה",exact:true}).click();
  await guest.getByRole("button",{name:"ציור",exact:true}).tap();
  await guest.getByRole("button",{name:"סגול",exact:true}).tap();
  const childPage = guest.getByLabel("ציור ישירות על הבמה");
  await childPage.waitFor();
  const box = await childPage.boundingBox();
  await guest.touchscreen.tap(box.x+box.width*.5,box.y+box.height*.4);
  await host.locator(".floor .workshop-scenery circle").waitFor();
  assert.equal(await host.locator(".floor .workshop-scenery circle").getAttribute("fill"),"#7378a4");
  await click(guest,"ביטול קו");
  await host.waitForFunction(()=>!document.querySelector(".floor .workshop-scenery circle"));
  await childRow.getByRole("button",{name:"למעגל",exact:true}).click();
  await childPage.waitFor({state:"detached"});
  await host.locator(".person").filter({hasText:"אור"}).getByRole("button",{name:"לבמה",exact:true}).click();
  await click(host,"ציור בתור אור");
  const pad = host.getByLabel("ציור ישירות על הבמה");
  await pad.waitFor();
  const scene = host.getByLabel("רקע להדגמה");
  await scene.selectOption("garden"); await guest.locator(".backdrop.garden").waitFor();
  await pad.scrollIntoViewIfNeeded();
  await host.evaluate(()=>Promise.allSettled(document.getAnimations().map(a=>a.finished)));
  const rect = await pad.boundingBox();
  // Draw a park bench with the same pointer actions used for freehand scenery.
  for (const line of [[[.33,.60],[.68,.60],[.68,.67],[.33,.67],[.33,.60]],[[.36,.67],[.34,.80]],[[.65,.67],[.67,.80]]]) {
    for (const [i,[x,y]] of line.entries()) {
      await host.mouse.move(rect.x+rect.width*x,rect.y+rect.height*y,{steps:i?3:1});
      if (i===0) await host.mouse.down();
    }
    await host.mouse.up();
  }
  await guest.waitForFunction(()=>document.querySelectorAll(".floor .workshop-scenery polyline").length===3);
  await host.waitForFunction(()=>document.querySelectorAll(".floor .workshop-scenery polyline").length===3);
  assert.deepEqual(await paths(guest),await paths(host));
  if (process.env.STAGE_SCENERY_SCREENSHOT) await host.screenshot({path:process.env.STAGE_SCENERY_SCREENSHOT,animations:"disabled"});
  for (const value of ["classroom","studio"]) {
    await scene.selectOption(value);
    await guest.waitForFunction(s=>s==="studio"?!document.querySelector(".floor .backdrop"):!!document.querySelector(".backdrop."+s),value);
    assert.equal((await paths(guest)).length,3);
  }
  await click(host,"ניקוי הציור");
  await guest.waitForFunction(()=>!document.querySelector(".floor .workshop-scenery polyline"));
  await click(host,"סיום המפגש"); await click(host,"כן, לסיים");
  console.log("PASS: matched freehand strokes, garden/classroom/neutral scene changes and clearing on two clients.");
} finally {await browser.close();}
