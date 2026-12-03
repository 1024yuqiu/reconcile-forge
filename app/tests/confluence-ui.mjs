import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch({ ...(process.env.RECONCILE_BROWSER === 'edge' ? { channel: 'msedge' } : {}), headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:4178/?three-tables&confluence');
  await page.getByText('CONFLUENCE PAGE / 42', { exact: true }).waitFor();
  await page.getByLabel('Worksheet B', { exact: true }).waitFor();
  assert.equal(await page.getByLabel('Worksheet B', { exact: true }).inputValue(), 'Transactions');
  assert.equal(await page.locator('details.advanced').getAttribute('open'), null);
  assert.ok(await page.getByLabel('Column mapping suggestions').isVisible());
  await page.getByRole('button', { name: 'Confirm mapping & run', exact: true }).click();
  await page.locator('.metrics').waitFor();
  assert.deepEqual(await page.locator('.metric strong').allTextContents(), ['3', '1', '2', '2', '0']);
  await page.getByText(/bank\.xlsx: amount residual 5\.01/).waitFor();
  assert.equal(await page.locator('details.evidence').getAttribute('open'), null);
  await page.getByText('Evidence & audit', { exact: true }).click();
  assert.equal(await page.getByLabel('Existing Confluence page ID in the report space').count(), 0);
  const generate = page.getByRole('button', { name: 'Generate Confluence report', exact: true });
  await generate.click();
  await page.getByRole('status').filter({ hasText: /Created Confluence report page/ }).waitFor();
  await generate.click();
  await page.getByRole('status').filter({ hasText: /Reused Confluence report page/ }).waitFor();
  assert.ok(await page.getByRole('button', { name: 'Open report', exact: true }).isVisible());
  assert.deepEqual(errors, []);
  console.log('Confluence UI passed: automatic sources, one-step mapping, readable residual, collapsed evidence, and report creation/reuse in the source space.');
} finally {
  await browser.close();
}
