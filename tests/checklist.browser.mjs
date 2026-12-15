import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
const root = new URL('../', import.meta.url);
const dir = existsSync(new URL('docs/POC-checklist-he.md', root)) ? 'docs' : 'deliverables';
const base = new URL(dir + '/POC-checklist-he.', root);
const text = readFileSync(new URL(base.href + 'md'), 'utf8');
const rows = [...text.matchAll(/^- \[([ x])\] \*\*(\d{3}) · (.*?)\*\* \| (.*?) \|/gm)];
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  executablePath: process.env.STAGE_BROWSER_BIN || (existsSync(chrome) ? chrome : undefined),
});
const errors = [];
try {
  const p = await browser.newPage({
    locale: 'he-IL',
    offline: true,
    viewport: { width: 1366, height: 768 },
  });
  p.setDefaultTimeout(5000);
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base.href + 'html');
  const visible = p.locator('article:visible');
  assert.equal(await visible.count(), rows.length);
  assert.deepEqual(
    await visible.locator('h3').allTextContents(),
    rows.map((m) => m[3]),
  );
  assert.deepEqual(
    await visible.locator('b').allTextContents(),
    rows.map((m) => (m[1] === 'x' ? '✓ ' : '') + m[4]),
  );
  assert.equal(await p.locator('#fr button').count(), 48);
  for (const [i, state] of ['קיים', 'חלקי', 'חסר', 'להחלטה', 'מחוץ לגרסה'].entries()) {
    await p
      .locator('nav button')
      .nth(i + 1)
      .click();
    assert.equal(await visible.count(), rows.filter((m) => m[4] === state).length);
  }
  await p.locator('#gaps').click();
  assert.equal(
    await visible.count(),
    rows.filter((m) => ['חלקי', 'חסר', 'להחלטה'].includes(m[4])).length,
  );
  await p.locator('#reset').click();
  await p.locator('#origin').selectOption({ label: 'אפיון הילדים' });
  assert.equal(await visible.count(), 31);
  await p.locator('#query').fill('השיתוף אוטומטי בסיום כל קו');
  assert.deepEqual(await visible.evaluateAll(nodes=>nodes.map(n=>n.id)), ['r244']);
  await p.locator('#reset').click();
  await p.locator('#query').fill('בימוי');
  await p.locator('#origin').selectOption({ label: 'אפיון המטפלת' });
  assert.ok((await visible.count()) > 0 && (await visible.count()) < rows.length);
  await p.locator('#section').selectOption({ index: 1 });
  await p.locator('#query').fill('zzznotfound');
  await p.locator('#empty').waitFor();
  await p.locator('#reset').click();
  await p.locator('#fr summary').click();
  for (const link of await p.locator('#fr button').all()) {
    await link.click();
    const ids = (await link.getAttribute('data-ids')).split(', ').map(Number);
    const selected = await visible.evaluateAll((a) => a.map((n) => Number(n.id.slice(1))));
    assert.deepEqual(
      selected,
      ids.sort((a, b) => a - b),
    );
  }
  await p.locator('#reset').click();
  await p.locator('#fr summary').click();
  await p.locator('#fold').click();
  assert.equal(await visible.count(), 0);
  await p.locator('#fold').press('Enter');
  assert.equal(await visible.count(), rows.length);
  await p.evaluate(() => window.scrollTo(0, 0));
  if (process.env.STAGE_SCREENSHOTS === 'yes') {
    mkdirSync(new URL('test-results/', root), { recursive: true });
    await p.screenshot({ path: 'test-results/checklist.png' });
  }
  await p.addScriptTag({ path: createRequire(import.meta.url).resolve('axe-core/axe.min.js') });
  const violations = await p.evaluate(async () =>
    (
      await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
      })
    ).violations.map((v) => [v.id, v.nodes[0].target]),
  );
  assert.deepEqual(violations, []);
  for (const width of [390, 320]) {
    await p.setViewportSize({ width, height: 844 });
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.locator('#query').fill('219');
    assert.equal(await visible.count(), 1);
    await p.locator('#reset').click();
  }
  await p.goto(base.href + 'html#r079');
  assert.ok(await p.locator('#r079').isVisible());
  assert.deepEqual(errors, []);
  console.log(
    'PASS offline checklist, ' +
      rows.length +
      ' entries, matched statuses, 48 SRS filters, keyboard, mobile, accessibility',
  );
} finally {
  await browser.close();
}
