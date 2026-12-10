// Use after navigating to the participant invitation. Device previews remain opt-in.
export async function joinChild(page, name) {
  await page.getByLabel('איך קוראים לך?', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'המשך להכנה למפגש', exact: true }).click();
  await page.getByRole('button', { name: 'הצטרפות למפגש', exact: true }).click();
}
