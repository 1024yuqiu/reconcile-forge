import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { readBytes } from '../src/files.js';
import { mappingSuggestions, reconcileTables, suggestOptions } from '../src/multi.js';
import { DEFAULT_RULES } from '../src/reconcile.js';
import { createService } from '../src/service.js';

const folder = new URL('../../examples/month-end/', import.meta.url);
const load = names => Promise.all(names.map(async name => readBytes(await readFile(new URL(name, folder)), name)));
function monthEndConfig(files) {
  const proposed = { ...mappingSuggestions(files).proposed, baseIndex: 0, keyRules: DEFAULT_RULES };
  const { keyRules, aggregate } = suggestOptions(files, proposed);
  return { ...proposed, keyRules, aggregate };
}

test('monthly close exports meet the expected counts before and after corrections with the same rules', async () => {
  const expected = JSON.parse(await readFile(new URL('expected.json', folder), 'utf8'));
  const files = await load(expected.initial.sources);
  const config = monthEndConfig(files);
  assert.equal(config.keyRules.leadingZeros, true);
  assert.deepEqual(config.aggregate, [false, false, true]);

  for (const [stage, reference] of Object.entries(expected)) {
    const run = reconcileTables(stage === 'initial' ? files : await load(reference.sources), config);
    assert.deepEqual(run.inputRows, reference.inputRows, stage);
    assert.deepEqual(run.summary, reference.summary, stage);
    assert.deepEqual(run.statements.map(statement => statement.residual), reference.residuals, stage);
    if (stage === 'initial') {
      const byKey = new Map(run.results.map(row => [row.label, row]));
      assert.equal(byKey.get('1001').status, 'matched');
      assert.equal(byKey.get('1002').entries[2].components.length, 2);
      assert.equal(byKey.get('1003').diffs[0].delta, 5.01);
      assert.equal(byKey.get('1004').status, 'duplicate');
      assert.equal(byKey.get('1005').entries[2], null);
      assert.equal(byKey.get('1006').diffs[0].delta, 2);
    }
  }
});

test('a bank-only fix verifies the grouped bank task once and leaves the missing invoice open', async () => {
  const files = await load(['ledger.csv', 'bank.xlsx', 'invoices.csv', 'bank-fixed.xlsx']);
  const state = new Map(), comments = [];
  let choices = ['0', '1', '2'], runSequence = 0;
  const context = { accountId: 'reviewer', extension: { issue: { key: 'CLOSE-12' } } };
  const service = createService({
    store: { get: async key => state.get(key), set: async (key, value) => state.set(key, value), delete: async key => state.delete(key) },
    uuid: () => `run-${++runSequence}`, digest: value => createHash('sha256').update(value).digest('hex'),
    now: () => '2026-10-31T12:00:00.000Z',
    loadAttachment: async (_, attachment) => files[Number(attachment.id)],
    jira: async (operation, payload) => {
      if (operation === 'issue') return { key: payload.key, fields: { project: { key: 'CLOSE' } } };
      if (operation === 'attachments') return choices.map(id => ({ id, name: files[Number(id)].name }));
      if (operation === 'findException') return undefined;
      if (operation === 'create') return { key: 'CLOSE-13' };
      if (operation === 'comment') return comments.push(payload);
      assert.fail(`Unexpected operation ${operation}`);
    }
  });
  const reconcile = () => service.run(context, { sources: choices.map(id => ({ id })), config, templateName: 'Month-end AP' });
  const config = monthEndConfig(files.slice(0, 3));
  const initial = await reconcile();
  const selectedIds = initial.results.filter(row => ['1003', '1004'].includes(row.label)).map(row => row.id);
  assert.deepEqual((await service.createIssues(context, { runId: initial.id, project: 'CLOSE', issueType: '10001', grouped: true, selectedIds, confirmed: true })).created, ['CLOSE-13']);
  choices = ['0', '3', '2'];
  const fixed = await reconcile();
  assert.equal(fixed.summary['only-a'], 1);
  assert.equal(fixed.trackedIssueCount, 1);
  assert.deepEqual(fixed.readyToClose, [{ issue: 'CLOSE-13', evidenceRunId: fixed.id }]);
  assert.equal(comments[0].key, 'CLOSE-13');
  assert.ok(comments[0].text.includes(`Verified run: ${fixed.id}`));
  await reconcile();
  assert.equal(comments.length, 1);
});
