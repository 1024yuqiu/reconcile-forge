import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser = await chromium.launch({ ...(process.env.RECONCILE_BROWSER === 'edge' ? { channel: 'msedge' } : {}), headless: true });
const errors = [];
const typeHint = 'This project has no issue type named Task. Choose an issue type from the list.';
async function open(patch) {
  const page = await browser.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.route(/\/mock-bridge\.js(?:\?.*)?$/, async route => { const response = await route.fetch(); await route.fulfill({ response, body: patch(await response.text()) }); });
  await page.goto('http://127.0.0.1:4178/?three-tables');
  return page;
}
const settle = async page => {
  await page.getByRole('button', { name: 'Load selected sources', exact: true }).waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'Load selected sources' && !b.disabled));
};
const sources = (page, letters = ['A', 'B', 'C']) => Promise.all(letters.map(l => page.getByLabel(`Source ${l}`, { exact: true }).inputValue()));
try {
  // 1. Attachments listed in the reverse of the sample order are still selected as A ledger, B bank, C invoices.
  const reversed = await open(text => text.replace('size: 18000 }))', 'size: 18000 })).reverse()'));
  await settle(reversed);
  assert.deepEqual(await sources(reversed), ['0', '1', '2']);
  await reversed.close();

  // 2. Names that cannot be told apart are not auto-selected; the panel asks for manual A/B/C choices.
  const manual = await open(text => text.replace('name: f.name, size: 18000', "name: 'data' + i + '.csv', size: 18000"));
  const hint = "File names couldn't be identified as ledger / bank / invoices. Please choose sources A/B/C manually.";
  await manual.getByText(hint, { exact: true }).waitFor();
  assert.deepEqual(await sources(manual), ['', '', '']);
  await manual.getByRole('button', { name: 'Reset', exact: true }).click();
  await manual.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'Reset' && !b.disabled));
  await manual.getByText(hint, { exact: true }).waitFor();
  assert.deepEqual(await sources(manual), ['', '', '']);
  await manual.getByLabel('Source A', { exact: true }).selectOption('0');
  await manual.getByLabel('Source B', { exact: true }).selectOption('1');
  await manual.getByLabel('Source C', { exact: true }).selectOption('2');
  await manual.getByRole('button', { name: 'Load selected sources', exact: true }).click(); await settle(manual);
  assert.equal(await manual.getByText(hint, { exact: true }).count(), 0);
  await manual.close();

  // 3. A project without a type named Task keeps the issue type empty and says so.
  const noTask = await open(text => text.replace("[{ id: '10001', name: 'Task' }]", "[{ id: '10001', name: 'Story' }, { id: '10002', name: 'Bug' }, { id: '10003', name: 'Sub-task', subtask: true }]"));
  await settle(noTask);
  await noTask.getByRole('button', { name: 'Confirm mapping & run', exact: true }).click();
  await noTask.locator('.metrics').waitFor();
  await settle(noTask);
  const select = noTask.locator('select', { has: noTask.locator('option', { hasText: 'Choose an issue type' }) });
  assert.equal(await select.inputValue(), '');
  await noTask.getByText(typeHint, { exact: true }).waitFor();
  const create = noTask.getByRole('button', { name: /^Create 1 task for/ });
  await noTask.getByLabel('Select exception 3', { exact: true }).check();
  assert.equal(await create.isDisabled(), true);
  const parent = noTask.getByLabel('Parent key (for sub-tasks)', { exact: true });
  assert.equal(await parent.count(), 0);
  await select.selectOption('10002');
  assert.equal(await select.inputValue(), '10002');
  assert.equal(await parent.count(), 0);
  await select.selectOption('10003');
  await parent.waitFor();
  assert.equal(await create.isDisabled(), true);
  await parent.fill('DEMO-24');
  assert.equal(await create.isEnabled(), true);
  await noTask.close();
  assert.deepEqual(errors, []);
  console.log('D6 UI passed: ledger/bank/invoices selection independent of attachment order; ambiguous names ask for manual A/B/C; missing Task leaves the issue type empty with a notice.');
} finally { await browser.close(); }
