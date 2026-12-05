import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const base = '/entity-resolution/lab/';
async function download(page: Page, name: string) {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name }).click();
  return readFile(await (await pending).path());
}

test('resolve a disagreement, resume and reopen without changing local reviews', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(base + '#/adjudicate');
  await page.getByText('Try a simulated disagreement').click();
  await expect(page.getByLabel('Review queue')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('combobox', { name: 'Ruling', exact: true }).selectOption({ index: 1 });
  await page.getByLabel('Adjudicator alias').fill('third');
  await page.getByLabel('Rationale').fill('Reviewed the original master');
  await page.getByText('Record ruling').click();
  const links = JSON.parse((await download(page, 'Export approved links')).toString());
  expect(links.source).toBe('simulation');
  expect(links.links).toHaveLength(1);
  const buffer = await download(page, 'Save review bundle');
  await page.reload();
  await page
    .getByLabel('Resume a saved review bundle')
    .setInputFiles({ name: 'saved.json', mimeType: 'application/json', buffer });
  await expect(page.getByText('Reviewed the original master')).toBeVisible();
  await page.getByLabel('Adjudicator alias').fill('third');
  await page.getByLabel('Reason for reopening').fill('Check the release year');
  await page.getByText('Reopen case').click();
  await expect(page.getByText('Export approved links')).toBeDisabled();
  await page.getByTestId('tab-receipt').click();
  await expect(page.getByTestId('ledger-export')).toContainText('0 events');
});

test('pair separate browser exports, reject duplicate histories and defer', async ({ browser, page }) => {
  const cases = await (await page.request.get(base + 'data/cases.json')).json();
  const id = cases.cases.find((c: { evidence: { exported: boolean }[] }) =>
    c.evidence.some((r) => r.exported),
  ).a_id;
  async function ledger(action: string) {
    const reviewer = await browser.newPage();
    await reviewer.goto('http://127.0.0.1:4173' + base + '#/cases/' + id);
    await reviewer.getByTestId('btn-' + action).click();
    await reviewer.getByTestId('tab-receipt').click();
    const buffer = await download(reviewer, 'export ledger JSON');
    await reviewer.close();
    return { name: action + '.json', mimeType: 'application/json', buffer };
  }
  const first = await ledger('accept');
  const second = await ledger('reject');
  await page.goto(base + '#/adjudicate');
  await page.getByLabel('first reviewer alias').fill('one');
  await page.getByLabel('second reviewer alias').fill('two');
  await page.getByLabel('first ledger').setInputFiles(first);
  await page.getByLabel('second ledger').setInputFiles(first);
  await page.getByText('Compare reviews', { exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Shared event IDs');
  await page.getByLabel('second ledger').setInputFiles(second);
  await page.getByText('Compare reviews', { exact: true }).click();
  await expect(page.getByText(/1 paired · 1 disagreement/)).toBeVisible();
  await page.getByRole('combobox', { name: 'Ruling', exact: true }).selectOption('defer');
  await page.getByLabel('Adjudicator alias').fill('third');
  await page.getByLabel('Rationale').fill('Missing pressing information');
  await page.getByText('Record ruling').click();
  await expect(page.getByText('Missing pressing information')).toBeVisible();
  await expect(page.getByText('Export approved links')).toBeDisabled();
});
