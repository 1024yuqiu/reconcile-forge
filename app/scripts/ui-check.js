import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';
await mkdir('logs', { recursive: true });
const browser = await chromium.launch({ ...(process.env.RECONCILE_BROWSER === 'chromium' ? {} : { channel: 'msedge' }), headless: true });
const errors = [], evidence = [];
const button = (page, name) => page.getByRole('button', { name, exact: true });
const advanced = page => page.locator('details.advanced > summary').click();
try {
  const retryContext = await browser.newContext();
  const retryPage = await retryContext.newPage();
  retryPage.on('pageerror', e => errors.push(e.message));
  await retryPage.route(/\/mock-bridge\.js(?:\?.*)?$/, async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace('export async function invoke(operation, payload) {', `
      let failNextSave = true;
      export async function invoke(operation, payload) {
        if (operation === 'saveRun' && failNextSave) {
          failNextSave = false;
          throw new Error('Synthetic save failure');
        }
    `);
    await route.fulfill({ response, body });
  });
  await retryPage.goto('http://127.0.0.1:4178/');
  await button(retryPage, 'Confirm mapping & run').click();
  await retryPage.getByRole('alert').filter({ hasText: 'Synthetic save failure' }).waitFor();
  assert.equal(await retryPage.locator('.run-bar button').textContent(), 'Confirm mapping & run');
  assert.equal(await retryPage.locator('.metrics').count(), 0);
  await button(retryPage, 'Confirm mapping & run').click();
  await retryPage.locator('.metrics').waitFor();
  await retryPage.waitForFunction(() => !document.querySelector('.run-bar button').disabled);
  assert.equal(await button(retryPage, 'Run reconciliation').isEnabled(), true);
  evidence.push({ failedSaveKeepsMappingUnconfirmed: true, retryConfirmsMapping: true });
  await retryContext.close();
  // Reproduce cg24 live M-1 reload bug: 2-table run with auto leading-zeros -> add 3rd corrected attachment + reload -> 3 blank cards -> Remove table C -> load fixed -> leading-zeros & confirmed state must survive.
  const rerunContext = await browser.newContext();
  const rerunPage = await rerunContext.newPage();
  rerunPage.on('pageerror', e => errors.push(e.message));
  await rerunPage.route(/\/mock-bridge\.js(?:\?.*)?$/, async route => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace("const files = v3 ? await Promise.all(v3Bytes.map(f => readBytes(f.bytes, f.name))) : phase4 ? await Promise.all([", `
        const flipMode = params.has('cg24-flip');
        const flipFiles = [
          { name: 'ledger.csv', headers: ['Order ID', 'Amount'], rows: [{ 'Order ID': '0001', Amount: '10.00' }, { 'Order ID': '0002', Amount: '20.00' }, { 'Order ID': '0003', Amount: '30.00' }] },
          { name: 'bank.csv', headers: ['Order ID', 'Amount'], rows: [{ 'Order ID': '1', Amount: '10.00' }, { 'Order ID': '2', Amount: '20.00' }] },
          { name: 'bank-fixed.csv', headers: ['Order ID', 'Amount'], rows: [{ 'Order ID': '0001', Amount: '10.00' }, { 'Order ID': '0002', Amount: '20.00' }, { 'Order ID': '0003', Amount: '30.00' }] }
        ];
        const files = flipMode ? flipFiles.slice(0, localStorage.getItem('cg24-fixed') ? 3 : 2) : v3 ? await Promise.all(v3Bytes.map(f => readBytes(f.bytes, f.name))) : phase4 ? await Promise.all([
      `);
    await route.fulfill({ response, body });
  });
  await rerunPage.goto('http://127.0.0.1:4178/?cg24-flip');
  await button(rerunPage, 'Confirm mapping & run').waitFor();
  await advanced(rerunPage);
  assert.equal(await rerunPage.getByLabel('Ignore leading zeros in keys', { exact: true }).isChecked(), true);
  await button(rerunPage, 'Confirm mapping & run').click();
  await rerunPage.locator('.metrics').waitFor();
  await rerunPage.waitForFunction(() => !document.querySelector('.run-bar button').disabled);
  await rerunPage.evaluate(() => localStorage.setItem('cg24-fixed', '1'));
  await rerunPage.reload();
  await button(rerunPage, 'Remove table C').waitFor();
  await button(rerunPage, 'Remove table C').click();
  await rerunPage.getByLabel('Source A', { exact: true }).selectOption({ label: 'ledger.csv' });
  await rerunPage.getByLabel('Source B', { exact: true }).selectOption({ label: 'bank-fixed.csv' });
  await button(rerunPage, 'Load selected sources').click();
  await rerunPage.locator('.run-bar button').waitFor();
  await advanced(rerunPage);
  assert.equal(await rerunPage.getByLabel('Ignore leading zeros in keys', { exact: true }).isChecked(), true);
  assert.equal(await rerunPage.locator('.run-bar button').textContent(), 'Run reconciliation');
  evidence.push({ reloadRemoveExtraCardPreservesLeadingZeros: true });
  await rerunContext.close();
  for (const width of [1440, 375]) {
    const context = await browser.newContext({ viewport: { width, height: 1000 }, acceptDownloads: true });
    const page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    await page.route(/\/mock-bridge\.js(?:\?.*)?$/, async route => {
      const response = await route.fetch();
      const body = (await response.text()).replace("{ id: '10001', name: 'Task' }", "{ id: '10001', name: 'Task' }, { id: '10002', name: 'Bug' }");
      await route.fulfill({ response, body });
    });
    await page.goto('http://127.0.0.1:4178/');
    await button(page, /^(Confirm mapping & run|Run reconciliation)$/).click();
    await page.locator('.metric strong').first().waitFor();
    assert.deepEqual(await page.locator('.metric strong').allTextContents(), ['270', '18', '10', '10', '1']);
    await page.getByRole('combobox', { name: 'Result category' }).selectOption('mismatch');
    assert.equal(await page.locator('.results tbody tr').count(), 18);
    await page.getByRole('searchbox').fill('ap-0001'); assert.equal(await page.locator('.results tbody tr').count(), 1);
    assert.equal(await page.locator('tbody .diff-cell').count(), 2);
    await page.getByLabel('Select exception ap-0001', { exact: true }).check();
    assert.equal(await page.getByLabel('Issue type', { exact: true }).inputValue(), '10001');
    await page.getByLabel('Issue type', { exact: true }).selectOption('10002');
    await button(page, 'Create 1 issue for 1 exception').click();
    assert.match(await page.getByRole('region', { name: 'Confirm issue creation' }).innerText(), /one grouped issue for Exception \#\d+ \(key ap-0001\) in/);
    assert.match(await page.getByRole('region', { name: 'Confirm issue creation' }).innerText(), /type Bug \(10002\)/);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    evidence.push({ width, twoTableCounts: [270, 18, 10, 10, 1], defaultRunClicks: 1, specificSelectionConfirmation: true, bugUsesNeutralCreateLabel: true });
    await page.goto('http://127.0.0.1:4178/?three-tables');
    await button(page, 'Confirm mapping & run').waitFor();
    assert.deepEqual(await Promise.all(['A', 'B', 'C'].map(letter => page.getByLabel(`Source ${letter}`, { exact: true }).inputValue())), ['0', '1', '2']);
    assert.equal(await page.getByLabel('Worksheet B', { exact: true }).inputValue(), 'Transactions');
    await button(page, 'Confirm mapping & run').click();
    await page.locator('.metric strong').first().waitFor();
    assert.deepEqual(await page.locator('.metric strong').allTextContents(), ['3', '1', '2', '2', '0']);
    await advanced(page);
    assert.equal(await page.getByLabel('Ignore leading zeros in keys', { exact: true }).isChecked(), true);
    assert.equal(await page.getByLabel('Aggregate C', { exact: true }).isChecked(), true);
    await page.getByLabel('Template name', { exact: true }).fill(`4.2 synthetic ${width}`);
    await button(page, 'Save template').click();
    await page.getByRole('status').filter({ hasText: 'Template saved' }).waitFor();
    await page.getByLabel('Worksheet B', { exact: true }).selectOption('Read me');
    await button(page, 'Confirm mapping & run').waitFor();
    await page.getByLabel('Saved template', { exact: true }).selectOption({ label: `4.2 synthetic ${width}` });
    await page.waitForFunction(() => document.querySelector('[aria-label="Worksheet B"]').value === 'Transactions' && document.querySelector('[aria-label="Aggregate C"]').checked);
    await button(page, /^(Confirm mapping & run|Run reconciliation)$/).click();
    await page.locator('.metric strong').first().waitFor();
    assert.deepEqual(await page.locator('.metric strong').allTextContents(), ['3', '1', '2', '2', '0']);
    const mismatch = page.locator('.results tbody tr').filter({ has: page.locator('td.key', { hasText: /^3$/ }) });
    await mismatch.getByRole('button', { name: 'Review exception', exact: true }).click();
    await page.getByLabel('Review note', { exact: true }).fill('Synthetic fee explained');
    await page.getByRole('button', { name: 'Save review', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Review remembered' }).waitFor();
    await button(page, /^(Confirm mapping & run|Run reconciliation)$/).click();
    await page.getByText('Explained previously', { exact: true }).waitFor();
    await page.getByLabel('Hide previously explained / ignored', { exact: true }).check();
    assert.equal(await page.locator('.results tbody tr').count(), 7);
    await page.getByLabel('Hide previously explained / ignored', { exact: true }).uncheck();
    await page.locator('details.evidence > summary').click();
    await page.getByLabel('Include original table layouts', { exact: true }).check();
    const pending = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export XLSX' }).click();
    const download = await pending; const path = `logs/export-${width}.xlsx`; await download.saveAs(path);
    const book = new ExcelJS.Workbook(); await book.xlsx.readFile(path);
    assert.equal(book.worksheets.length, 10); assert.equal(book.getWorksheet('Results').rowCount, 9); assert.equal(book.getWorksheet('Reviewed exceptions').rowCount, 2);
    assert.equal(book.getWorksheet('Original 2').getCell('B4').fill.fgColor.argb, 'FFFFE7A0');
    await page.locator('.results').scrollIntoViewIfNeeded(); await page.screenshot({ path: `logs/results-${width}.png` });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    evidence.push({ width, threeTableCounts: [3, 1, 2, 2, 0], parsedRealCsvXlsxInWorker: true, sheetSelection: true, reviewCarryOver: true, hideReviewed: true, exportedSheets: book.worksheets.map(s => s.name), pageOverflow: false });
    await context.close();
  }
  assert.deepEqual(errors, []);
  const uploads = await browser.newContext();
  const local = await uploads.newPage(); local.on('pageerror', e => errors.push(e.message));
  await local.goto('http://127.0.0.1:4178/');
  await button(local, 'Confirm mapping & run').waitFor();
  await local.locator('input[type=file]').nth(0).setInputFiles('samples/ledger.csv');
  await local.locator('.file-meta strong').filter({ hasText: /^ledger.csv$/ }).waitFor();
  await local.locator('input[type=file]').nth(1).setInputFiles('samples/bank.xlsx');
  await local.getByLabel('Worksheet B', { exact: true }).selectOption('Transactions');
  await button(local, 'Confirm mapping & run').waitFor();
  await advanced(local);
  assert.equal(await local.getByLabel('Ignore leading zeros in keys', { exact: true }).isChecked(), true);
  await button(local, 'Confirm mapping & run').click();
  await local.locator('.metric strong').first().waitFor();
  assert.deepEqual(await local.locator('.metric strong').allTextContents(), ['4', '1', '1', '1', '0']);
  evidence.push({ localUploadWorksheetSelection: true, twoTableCounts: [4, 1, 1, 1, 0] });
  await uploads.close(); assert.deepEqual(errors, []);
  await writeFile('logs/ui-check.json', JSON.stringify({ passed: true, evidence, errors }, null, 2));
  console.log(JSON.stringify({ passed: true, evidence }, null, 2));
} finally { await browser.close(); }
