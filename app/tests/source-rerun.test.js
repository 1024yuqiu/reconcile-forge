import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { compactResult, reconcileTables, stableStringify } from '../src/multi.js';
import { keepConfirmedAfterRemove, prepareMapping } from '../src/defaults.js';
import { createService } from '../src/service.js';

const file = (name, values) => ({
  name, headers: ['Order ID', 'Amount'],
  rows: values.map(([key, amount]) => ({ 'Order ID': key, Amount: amount }))
});
const fixture = ({ beforeCreate } = {}) => {
  const ledger = file('ledger.csv', [['0001', '10.00'], ['0002', '20.00'], ['0003', '30.00']]);
  const bank = file('bank.csv', [['1', '10.00'], ['2', '20.00']]);
  const fixed = file('bank-fixed.csv', [['0001', '10.00'], ['0002', '20.00'], ['0003', '30.00']]);
  const partial = file('bank-partial.csv', [['0001', '10.00'], ['0002', '20.00']]);
  const files = [ledger, bank, fixed, partial];
  const state = new Map(), comments = [], created = [], issueLabels = new Map();
  let sequence = 0;
  const context = { accountId: 'reviewer', extension: { issue: { key: 'C-1' } } };
  const digest = value => createHash('sha256').update(value).digest('hex').slice(0, 32);
  const service = createService({
    store: {
      get: async k => structuredClone(state.get(k)),
      set: async (k, v, options) => {
        if (options?.keyPolicy === 'FAIL_IF_EXISTS' && state.has(k)) throw new Error('Key already exists');
        state.set(k, structuredClone(v));
      },
      delete: async k => state.delete(k)
    },
    uuid: () => 'run-' + ++sequence, digest, now: () => '2026-12-01T00:00:00Z',
    loadAttachment: async (_, attachment) => files[Number(attachment.id)],
    jira: async (op, payload) => {
      if (op === 'issue') return { key: payload.key, fields: { project: { key: 'C' } } };
      if (op === 'attachments') return files.map((f, i) => ({ id: String(i), name: f.name }));
      if (op === 'findException') return issueLabels.get(payload.label);
      if (op === 'create') {
        await beforeCreate?.();
        const key = 'C-' + (created.length + 2);
        created.push(key);
        for (const label of payload.fields.labels) issueLabels.set(label, key);
        return { key };
      }
      if (op === 'comment') { comments.push(payload); return; }
      throw new Error(op);
    }
  });
  async function save(i, config, templateName = '') {
    const result = compactResult(reconcileTables([ledger, files[i]], config));
    const saved = await service.saveRun(context, { sources: [{ id: '0' }, { id: String(i) }], config, result, templateName });
    return { ...saved, exceptions: result.results };
  }
  const create = (run, grouped = true) => service.createIssues(context, {
    runId: run.id, project: 'C', issueType: '10001', grouped, selectedIds: run.exceptions.map(row => row.id), confirmed: true
  });
  return { ledger, bank, fixed, partial, files, state, comments, created, issueLabels, digest, service, context, save, create };
};

test('cg22 identity probe: corrected source flips automatic key detection but the confirmed mapping verifies closure', async () => {
  const f = fixture();
  const initial = prepareMapping([f.ledger, f.bank]).config;
  assert.equal(initial.keyRules.leadingZeros, true);
  const first = await f.save(1, initial, 'Monthly');
  assert.equal(first.exceptions.length, 1);
  const issue = (await f.create(first)).created[0];
  assert.equal(prepareMapping([f.ledger, f.fixed]).config.keyRules.leadingZeros, false);
  const reloaded = prepareMapping([f.ledger, f.fixed], initial);
  assert.deepEqual(reloaded.config, initial);
  assert.equal(reloaded.mappingConfirmed, true);
  const fixed = await f.save(2, reloaded.config, 'Monthly');
  assert.equal(fixed.trackedIssueCount, 1);
  assert.deepEqual(fixed.readyToClose, [{ issue, evidenceRunId: fixed.id }]);
  assert.equal(f.comments.length, 1);
  assert.deepEqual(f.created, [issue]);
});

test('confirmed mappings, hand-edited rules and aggregate survive a correction; only the added table gets suggestions', () => {
  const ledger = file('ledger.csv', [['1', '10'], ['2', '20']]);
  const split = file('bank.csv', [['1', '4'], ['1', '6'], ['2', '20']]);
  const fixed = file('bank-fixed.csv', [['1', '10'], ['2', '20']]);
  const proposed = prepareMapping([ledger, split]).config;
  assert.deepEqual(proposed.aggregate, [false, true]);
  assert.deepEqual(prepareMapping([ledger, fixed]).config.aggregate, [false, false]);
  fixed.headers = ['Order ID', 'Total', 'Amount'];
  fixed.rows = fixed.rows.map(row => ({ ...row, Total: row.Amount, Amount: 'n/a' }));
  const confirmed = {
    ...proposed,
    fields: [{ ...proposed.fields[0], columns: ['Amount', 'Total'], abs: '0.02', name: 'Reviewed amount' }],
    combinationMatch: true
  };
  assert.notDeepEqual(prepareMapping([ledger, fixed]).config.fields[0].columns, confirmed.fields[0].columns);
  assert.deepEqual(prepareMapping([ledger, fixed], confirmed).config, confirmed);
  const invoice = file('invoice.csv', [['1', '3'], ['1', '7'], ['2', '20']]);
  const added = prepareMapping([ledger, fixed, invoice], confirmed);
  assert.equal(added.mappingConfirmed, false);
  assert.deepEqual(added.config.keys, [['Order ID'], ['Order ID'], ['Order ID']]);
  assert.deepEqual(added.config.fields, [{ ...confirmed.fields[0], columns: ['Amount', 'Total', 'Amount'] }]);
  assert.deepEqual(added.config.aggregate, [false, true, true]);
  assert.equal(added.config.combinationMatch, true);
  assert.equal(prepareMapping([ledger, split], confirmed).mappingConfirmed, false);
});

for (const grouped of [false, true]) {
  test('unchanged discrepancy reuses the issue after leading-zero rules flip (grouped=' + grouped + ')', async () => {
    const f = fixture();
    const first = await f.save(1, prepareMapping([f.ledger, f.bank]).config);
    const issue = (await f.create(first, grouped)).created[0];
    const changed = await f.save(3, prepareMapping([f.ledger, f.partial]).config);
    assert.notEqual(first.exceptions[0].key, changed.exceptions[0].key);
    assert.deepEqual((await f.create(changed, grouped)).reused, [issue]);
    assert.deepEqual(f.created, [issue]);
  });
}

test('a different config explicitly warns about tracked issues and leaves their evidence alone', async () => {
  const f = fixture();
  const first = await f.save(1, prepareMapping([f.ledger, f.bank]).config, 'Monthly');
  await f.create(first);
  const config = prepareMapping([f.ledger, f.fixed]).config;
  const changed = await f.save(2, config, 'Monthly');
  assert.equal(changed.trackedIssueCount, 1);
  assert.deepEqual(changed.readyToClose, []);
  assert.match(changed.resolutionWarning, /different settings.*original settings or load the template/i);
  const unrelated = await f.save(2, config, 'Another template');
  assert.equal(unrelated.trackedIssueCount, 0);
  assert.equal(unrelated.resolutionWarning, undefined);
  assert.equal(f.comments.length, 0);
});

test('a corrected reference key can still find a recently created issue through its original rules', async () => {
  const f = fixture();
  const first = await f.save(1, prepareMapping([f.ledger, f.bank]).config);
  const issue = (await f.create(first)).created[0];
  f.ledger.rows[2]['Order ID'] = '3';
  const config = prepareMapping([f.ledger, f.partial]).config;
  assert.equal(config.keyRules.leadingZeros, false);
  const changed = await f.save(3, config);
  assert.deepEqual((await f.create(changed)).reused, [issue]);
  assert.deepEqual(f.created, [issue]);
});

test('a prior zero-stripping rule cannot merge two distinct current discrepancies', async () => {
  const f = fixture();
  const first = await f.save(1, prepareMapping([f.ledger, f.bank]).config);
  const [issue] = (await f.create(first, false)).created;
  f.ledger.rows.push({ 'Order ID': '3', Amount: '30.00' });
  const config = prepareMapping([f.ledger, f.partial]).config;
  assert.equal(config.keyRules.leadingZeros, false);
  const changed = await f.save(3, config);
  const outcome = await f.create(changed, false);
  assert.deepEqual(outcome.reused, [issue]);
  assert.equal(outcome.created.length, 1);
});

test('concurrent requests under different configs reserve the same discrepancy before Jira creation', async () => {
  const entered = Promise.withResolvers(), resume = Promise.withResolvers();
  const f = fixture({ beforeCreate: () => { entered.resolve(); return resume.promise; } });
  const first = await f.save(1, prepareMapping([f.ledger, f.bank]).config);
  const second = await f.save(3, prepareMapping([f.ledger, f.partial]).config);
  const creating = f.create(first);
  await entered.promise;
  try {
    await assert.rejects(f.create(second), /already being created/);
  } finally { resume.resolve(); }
  const [issue] = (await creating).created;
  assert.deepEqual((await f.create(second)).reused, [issue]);
  assert.deepEqual(f.created, [issue]);
});

for (const changedRules of [false, true]) test('a 4.1.6/4.2.0 label reuses the old issue (changed rules=' + changedRules + ')', async () => {
  const f = fixture(), config = prepareMapping([f.ledger, f.bank]).config;
  const first = await f.save(1, config);
  const record = f.state.get('run:' + first.id);
  const [{ review, amounts, rawKey, ...evidence }] = record.exceptions;
  const grouped = { key: 'grouped', label: '1 exceptions', status: 'grouped', diffs: stableStringify([evidence]) };
  const hash = f.digest(stableStringify(['jira', 'C-1', 'C', '10001', '', record.rules, record.mappings, grouped]));
  f.issueLabels.set('reconcile-' + hash, 'C-99');
  // Seed the audit record that 4.1.6 or 4.2.0 would have saved before creating C-99.
  record.audit.push({ event: 'issue-confirmation', project: 'C', issueType: '10001', grouped: true, selectedIds: [evidence.id] });
  delete record.exceptions[0].rawKey;
  f.state.set('run:' + first.id, record);
  const current = changedRules ? await f.save(3, prepareMapping([f.ledger, f.partial]).config) : first;
  assert.deepEqual((await f.create(current)).reused, ['C-99']);
  assert.deepEqual(f.created, []);
});

test('removing an extra or blank source slot preserves a confirmed two-table mapping', () => {
  const f = fixture();
  const confirmed = { config: prepareMapping([f.ledger, f.bank]).config, name: '' };
  const threeBlank = [{ id: '' }, { id: '' }, { id: '' }];
  const noFiles = [null, null, null];
  assert.equal(keepConfirmedAfterRemove(confirmed, threeBlank, noFiles, 2), true);
  assert.equal(keepConfirmedAfterRemove(confirmed, threeBlank, noFiles, 1), true);
  assert.equal(keepConfirmedAfterRemove(confirmed, [{ id: '0' }, { id: '2' }, { id: '' }], [f.ledger, f.fixed, null], 2), true);
  assert.equal(keepConfirmedAfterRemove(confirmed, [{ id: '0' }, { id: '2' }, { id: '3' }], [f.ledger, f.fixed, f.partial], 0), false);
  const threeConfirmed = { config: { ...confirmed.config, keys: [['Order ID'], ['Order ID'], ['Order ID']] }, name: '' };
  assert.equal(keepConfirmedAfterRemove(threeConfirmed, threeBlank, noFiles, 2), false);
  assert.equal(keepConfirmedAfterRemove(null, threeBlank, noFiles, 2), false);
});


