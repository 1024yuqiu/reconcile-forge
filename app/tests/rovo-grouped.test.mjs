import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../package.json', import.meta.url));
const state = new Map(), writes = [];
const issueTypes = [
  { id: '10001', name: '任务' },
  { id: '10004', name: 'Task', subtask: true },
  { id: '10002', name: 'Work' },
  { id: '10003', name: 'Work' }
];
mock.module(require.resolve('@forge/api'), { defaultExport: { asUser: () => ({ requestJira: async (path, options) => {
  if (path === '/rest/api/3/project/TEST') return { ok: true, json: async () => ({ issueTypes }) };
  if (path.includes('search/jql')) return { ok: true, json: async () => ({ issues: [] }) };
  if (options?.method === 'POST') { writes.push(JSON.parse(options.body)); return { ok: true, json: async () => ({ key: `TEST-${writes.length}` }) }; }
  return { ok: true, json: async () => ({ key: 'TEST-1', fields: { project: { key: 'TEST' } } }) };
} }) }, namedExports: { route: (parts, ...values) => parts.reduce((s, p, i) => s + p + (values[i] ?? ''), ''), assumeTrustedRoute: p => p } });
mock.module(require.resolve('@forge/kvs'), { namedExports: { kvs: { get: async k => state.get(k), set: async (k, v) => state.set(k, v), delete: async k => state.delete(k) } } });
mock.module(require.resolve('@forge/resolver'), { namedExports: { makeResolver: d => d } });
const { rovoCreate, rovoExplain } = await import('../src/index.js');
const record = { id: 'group-test', templateName: '', source: { kind: 'jira', id: 'TEST-1' }, config: {}, files: ['synthetic.csv'], rules: {}, mappings: {}, exceptionCount: 2, exceptions: [{ id: '0', label: 'A', key: 'A', status: 'mismatch', diffs: '5.01' }, { id: '1', label: 'B', key: 'B', status: 'only-a', diffs: '' }] };
state.set('run:group-test', record);
const payload = { issueKey: 'TEST-1', runId: record.id, project: 'TEST', issueType: 'task', exceptionIds: '1,2', confirmed: 'true' };
test('Rovo defaults to shared grouped creation and serial retry reuses exactly one issue', async () => {
  const first = await rovoCreate(payload, { accountId: 'synthetic' });
  assert.deepEqual(first.created, ['TEST-1']);
  assert.equal(first.mode, 'Grouped');
  assert.deepEqual(first.exceptions, ['Exception #1 (key A)', 'Exception #2 (key B)']);
  assert.equal(first.message, 'Mode: Grouped. Exceptions: Exception #1 (key A); Exception #2 (key B). Created Issue: TEST-1');
  assert.equal(writes.length, 1); assert.match(writes[0].fields.summary, /grouped/);
  assert.deepEqual(writes[0].fields.issuetype, { id: '10001' });
  const second = await rovoCreate({ ...payload, grouped: 'true', issueType: '10001' }, {});
  assert.deepEqual(second.reused, ['TEST-1']);
  assert.deepEqual(second.created, []);
  assert.match(second.message, /Reused Issue: TEST-1$/);
  assert.match(second.message, /key A/);
  assert.equal(writes.length, 1);
  const audit = state.get('run:group-test').audit.find(e => e.event === 'issue-confirmation');
  assert.deepEqual(audit.selected, [{ id: '0', key: 'A' }, { id: '1', key: 'B' }]);
});
test('Rovo rejects missing confirmation and invalid grouped values before writes', async () => {
  assert.throws(() => rovoCreate({ ...payload, confirmed: 'false' }, {}), /confirmation/);
  assert.throws(() => rovoCreate({ ...payload, grouped: 'maybe' }, {}), /Grouped mode/);
  assert.throws(() => rovoCreate({ ...payload, exceptionIds: '0' }, {}), /starting at 1/);
  await assert.rejects(rovoCreate({ ...payload, issueType: 'Work' }, {}), /missing or ambiguous/);
  await assert.rejects(rovoCreate({ ...payload, issueType: 'Story' }, {}), /missing or ambiguous/);
  assert.equal(writes.length, 1);
});
test('Rovo explain names exceptions by sequence number and key', async () => {
  const explained = await rovoExplain({ context: { jira: { issueKey: 'TEST-1' } }, runId: record.id }, {});
  assert.deepEqual(explained.examples.map(e => e.exception), ['Exception #1 (key A)', 'Exception #2 (key B)']);
  assert.deepEqual(explained.examples.map(e => e.id), ['1', '2']);
  assert.match(explained.note, /start at 1/);
});

test('localized Task aliases resolve to one non-subtask and still reject ambiguity', async () => {
  for (const issueType of ['Task', '任务', '任務']) {
    const result = await rovoCreate({ ...payload, issueType }, {});
    assert.deepEqual(result.reused, ['TEST-1']);
  }
  issueTypes.push({ id: '10005', name: '任務' });
  try {
    await assert.rejects(rovoCreate(payload, {}), /missing or ambiguous/);
  } finally {
    issueTypes.pop();
  }
  assert.equal(writes.length, 1);
});
