import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readBytes } from '../src/files.js';
import { mappingSuggestions, reconcileTables, suggestOptions } from '../src/multi.js';
import { DEFAULT_RULES } from '../src/reconcile.js';

const folder = new URL('../../examples/month-end/', import.meta.url);
const load = names => Promise.all(names.map(async name => readBytes(await readFile(new URL(name, folder)), name)));

test('monthly close exports meet the expected counts before and after corrections with the same rules', async () => {
  const expected = JSON.parse(await readFile(new URL('expected.json', folder), 'utf8'));
  const files = await load(expected.initial.sources);
  const proposed = { ...mappingSuggestions(files).proposed, baseIndex: 0, keyRules: DEFAULT_RULES };
  const { keyRules, aggregate } = suggestOptions(files, proposed);
  assert.equal(keyRules.leadingZeros, true);
  assert.deepEqual(aggregate, [false, false, true]);
  const config = { ...proposed, keyRules, aggregate };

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
