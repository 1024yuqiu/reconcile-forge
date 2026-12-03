import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DEFAULT_RULES } from '../src/reconcile.js';

const require = createRequire(new URL('../package.json', import.meta.url));
const state = new Map(), downloads = [];
const attachments = [{ id: '20', filename: 'bank.csv', size: 20 }, { id: '10', filename: 'ledger.csv', size: 20 }];
const client = { requestJira: async path => {
  if (path.includes('/issue/CLOSE-1?')) return { ok: true, json: async () => ({ key: 'CLOSE-1', fields: { project: { key: 'CLOSE' }, attachment: attachments } }) };
  if (path.includes('/issue/CLOSE-2?')) return { ok: true, json: async () => ({ key: 'CLOSE-2', fields: { project: { key: 'CLOSE' }, attachment: [] } }) };
  const id = path.match(/\/attachment\/content\/(\d+)\?/)?.[1];
  assert.ok(id, path);
  downloads.push(id);
  return { ok: true, arrayBuffer: async () => new TextEncoder().encode('Order ID,Amount\n1,5.00\n').buffer };
} };
mock.module(require.resolve('@forge/api'), { exports: {
  default: { asUser: () => client },
  route: (parts, ...values) => parts.reduce((s, p, i) => s + p + (values[i] ?? ''), ''),
  assumeTrustedRoute: p => p
} });
mock.module(require.resolve('@forge/kvs'), { exports: { kvs: { get: async k => state.get(k), set: async (k, v) => state.set(k, v), delete: async k => state.delete(k) } } });
mock.module(require.resolve('@forge/resolver'), { exports: { makeResolver: definitions => definitions } });
const { handler, rovoRun, rovoExplain } = await import('../src/index.js');

test('Rovo resolves authorized attachment names in saved table order and rejects missing or ambiguous files', async () => {
  const context = { accountId: 'reviewer', extension: { issue: { key: 'CLOSE-1' } } };
  const config = { keys: [['Order ID'], ['Order ID']], fields: [{ id: 'amount', name: 'amount', type: 'number', columns: ['Amount', 'Amount'] }], keyRules: DEFAULT_RULES };
  const payload = { name: 'Month-end AP', config, sources: [{ id: '10', name: 'untrusted.csv' }, { id: '20' }] };
  const [template] = await handler.saveTemplate({ context, payload });
  assert.deepEqual(template.sources.map(source => source.name), ['ledger.csv', 'bank.csv']);
  await assert.rejects(handler.saveTemplate({ context, payload: { ...payload, sources: [{ id: '99' }, { id: '20' }] } }), /not on this issue/);

  const request = { issueKey: 'CLOSE-1', template: 'Month-end AP' };
  const result = await rovoRun(request, { accountId: 'reviewer' });
  assert.deepEqual(downloads, ['10', '20']);
  assert.equal(result.counts['Only in ledger.csv'], 0);
  assert.equal(result.summary.matched, 1);
  await assert.rejects(rovoExplain({ issueKey: 'CLOSE-2', runId: result.runId }, {}), /Run not found/);

  downloads.length = 0;
  attachments.push({ id: '30', filename: 'bank.csv', size: 20 });
  await assert.rejects(rovoRun(request, {}), /bank.csv is ambiguous/);
  await assert.rejects(rovoRun({ ...request, issueKey: 'CLOSE-2' }, {}), /ledger.csv is missing/);
  await assert.rejects(rovoRun({ ...request, attachmentIds: '10,99' }, {}), /not on this issue/);
  assert.ok(!downloads.includes('99'));
  assert.deepEqual((await rovoRun({ ...request, attachmentA: '10', attachmentB: '20' }, {})).inputRows, [1, 1]);

  await handler.saveTemplate({ context, payload: { name: 'Legacy', config, sources: [{}, {}] } });
  await assert.rejects(rovoRun({ ...request, template: 'Legacy' }, {}), /Re-save it from the panel/);
  assert.equal((await rovoRun({ ...request, template: 'Legacy', attachmentIds: '10,20' }, {})).summary.matched, 1);
});

test('Rovo reuses pre-upgrade template IDs only while attached to the source issue', async () => {
  const config = { keys: [['Order ID'], ['Order ID']], fields: [], keyRules: DEFAULT_RULES };
  state.set('templates:project:CLOSE', [{ name: 'Old ID template', config, sources: [{ id: '10' }, { id: 20 }] }]);
  const request = { issueKey: 'CLOSE-1', template: 'Old ID template' };
  downloads.length = 0;
  assert.equal((await rovoRun(request, {})).summary.matched, 1);
  assert.deepEqual(downloads, ['10', '20']);
  await assert.rejects(rovoRun({ ...request, issueKey: 'CLOSE-2' }, {}), /no longer attached.*Re-save/i);
  assert.deepEqual(downloads, ['10', '20']);
});

test('Rovo directly reports that JQL templates are unsupported, including with override IDs', async () => {
  const config = { keys: [['Order ID'], ['Issue key']], fields: [], keyRules: DEFAULT_RULES };
  state.set('templates:project:CLOSE', [{ name: 'JQL comparison', config, sources: [{ name: 'ledger.csv' }, { kind: 'jql' }] }]);
  downloads.length = 0;
  const request = { issueKey: 'CLOSE-1', template: 'JQL comparison' };
  await assert.rejects(rovoRun(request, {}), /JQL sources.*not supported in Rovo/i);
  await assert.rejects(rovoRun({ ...request, attachmentIds: '10,20' }, {}), /JQL sources.*not supported in Rovo/i);
  assert.deepEqual(downloads, []);
});

test('Rovo run and explain normalize a lowercase issue key before the Jira request', async () => {
  const config = { keys: [['Order ID'], ['Order ID']], fields: [], keyRules: DEFAULT_RULES };
  state.set('templates:project:CLOSE', [{ name: 'Lowercase key', config, sources: [{ name: 'ledger.csv' }, { id: '20' }] }]);
  const run = await rovoRun({ issueKey: 'close-1', template: 'Lowercase key' }, {});
  assert.equal(run.summary.matched, 1);
  assert.equal((await rovoExplain({ issueKey: 'close-1', runId: run.runId }, {})).runId, run.runId);
  assert.equal((await rovoExplain({ context: { jira: { issueKey: 'close-1' } }, runId: run.runId }, {})).runId, run.runId);
  await assert.rejects(rovoRun({ issueKey: '../close-1', template: 'Lowercase key' }, {}), /Enter the source Jira issue key/);
});
