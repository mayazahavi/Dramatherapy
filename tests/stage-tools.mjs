export async function openStageTool(page, name) {
  await page.getByRole('button', { name: 'הגדרות שיחה', exact: true }).click()
  const side = page.locator('.dt-side')
  const summary = side.getByText('כלים נוספים לבמה', { exact: true })
  if (!await summary.evaluate(node => node.closest('details').open)) await summary.click()
  await side.getByRole('button', { name, exact: true }).click()
}
