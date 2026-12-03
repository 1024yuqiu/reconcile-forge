import { DEFAULT_RULES, normalize } from './reconcile.js';
import { mappingSuggestions, suggestOptions } from './multi.js';

// Default source selection, default issue type and readable exception names.
// Roles are recognized only from the file name. Anything ambiguous is left for the user.
export const SOURCE_ROLES = [
  { role: 'ledger', test: /ledger|general[\s_-]*ledger|\bgl\b/i },
  { role: 'bank', test: /bank|statement/i },
  { role: 'invoices', test: /invoice/i }
];
// A = ledger (base), B = bank, C = invoices. This is the order the three-table guide uses.
const roleOf = name => {
  const hits = SOURCE_ROLES.filter(r => r.test.test(String(name ?? '').replace(/\.[^.]+$/, '')));
  return hits.length === 1 ? hits[0].role : null;
};

// Returns { sources: [{ id }], reason } where sources is empty when the choice is not reliable.
export function chooseSources(attachments) {
  const list = Array.isArray(attachments) ? attachments : [];
  if (list.length < 2) return { sources: [], reason: 'few' };
  if (list.length === 2) {
    const ranked = list.map((a, i) => ({ a, i, rank: SOURCE_ROLES.findIndex(r => r.role === roleOf(a.name)) }));
    const known = ranked.every(r => r.rank >= 0) && ranked[0].rank !== ranked[1].rank;
    if (known) ranked.sort((x, y) => x.rank - y.rank);
    return { sources: ranked.map(r => ({ id: r.a.id })), reason: 'pair' };
  }
  if (list.length > 5) return { sources: [], reason: 'ambiguous' };
  const roles = list.map(a => roleOf(a.name));
  if (roles.some(r => !r) || new Set(roles).size !== roles.length) return { sources: [], reason: 'ambiguous' };
  const order = SOURCE_ROLES.map(r => r.role);
  const sorted = list.map((a, i) => ({ a, rank: order.indexOf(roles[i]) })).sort((x, y) => x.rank - y.rank);
  return { sources: sorted.map(s => ({ id: s.a.id })), reason: 'roles' };
}

const TASK_NAMES = ['task', '任务', '任務'];
const typeName = value => {
  const name = String(value ?? '').trim().toLowerCase();
  return TASK_NAMES.includes(name) ? TASK_NAMES[0] : name;
};
export function namedIssueTypes(types, name) {
  const expected = typeName(name);
  return (Array.isArray(types) ? types : []).filter(t => !t?.subtask && typeName(t?.name) === expected);
}

// Select only an unambiguous non-subtask Task, including Jira's Chinese name.
export function defaultIssueType(types) {
  const matches = namedIssueTypes(types, 'Task');
  return matches.length === 1 ? String(matches[0].id) : '';
}

// Storage uses zero-based result positions. Every display uses the same one-based number.
export const exceptionNumber = id => Number(id) + 1;
export const exceptionText = ({ id, label }) => `Exception #${exceptionNumber(id)} (key ${label})`;

// Attachment list identity: file name + id, order independent. Used to decide whether a saved session still matches the issue.
export const attachmentSignature = list => (Array.isArray(list) ? list : []).map(a => `${String(a?.id)}\u0000${String(a?.name ?? '')}`).sort().join('\u0001');
export const attachmentSnapshot = list => (Array.isArray(list) ? list : []).map(a => ({ id: String(a.id), name: String(a.name ?? '') }));

// Number of empty source cards to offer when nothing could be chosen automatically: three attachments keep A / B / C available.
const blankCards = list => Math.min(3, Math.max(2, Array.isArray(list) ? list.length : 0));
export const blankSources = list => Array.from({ length: blankCards(list) }, () => ({ id: '' }));

// Decides how the panel starts, for a first open, a reload with a saved session, and Reset (previous = null).
// mode: 'session' (saved sources are still valid), 'attachments' (chosen from file names), 'manual' (user chooses), 'none' (fewer than two attachments).
// A saved session is used only when its attachment snapshot (name + id) equals the current attachment list.
export function planStart(attachments, previous) {
  const list = Array.isArray(attachments) ? attachments : [];
  const saved = previous?.sources;
  const same = Array.isArray(previous?.attachments) && attachmentSignature(previous.attachments) === attachmentSignature(list);
  const usable = Array.isArray(saved) && saved.length >= 2 && saved.length <= 5 && saved.every(s => s && !s.local && (s.kind === 'jql' || list.some(a => a.id === s.id)));
  if (usable && same) return { mode: 'session', sources: saved, changed: false };
  const changed = Boolean(previous) && Array.isArray(saved) && saved.length > 0 && !same;
  if (list.length >= 2) {
    const { sources } = chooseSources(list);
    if (sources.length) return { mode: 'attachments', sources, changed };
    return { mode: 'manual', sources: blankSources(list), changed };
  }
  return { mode: 'none', sources: blankSources(list), changed };
}

export const ATTACHMENTS_CHANGED = 'Attachments changed since your last session, so sources were re-checked.';

// Readable list of exceptions for confirmations.
export function exceptionListText(items, max = 3) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 1) return exceptionText(list[0]);
  const shown = list.slice(0, max).map(e => `#${exceptionNumber(e.id)} (key ${e.label})`).join(', ');
  return `${list.length} exceptions: ${shown}${list.length > max ? ' …' : ''}`;
}

// "Task (10001)" using the loaded issue type list; just the id when the name is unknown (manually typed id).
export function issueTypeText(types, id) {
  const type = (Array.isArray(types) ? types : []).find(t => String(t?.id) === String(id));
  return type?.name ? `${type.name} (${id})` : String(id);
}

// Confirmation sentence shown before creating Jira issues.
export function confirmCreateText({ items, grouped, project, types, issueType, parent }) {
  const count = items.length;
  const what = grouped ? 'one grouped issue' : count === 1 ? 'one issue' : `${count} separate issues`;
  return `Create ${what} for ${exceptionListText(items)} in ${project}, type ${issueTypeText(types, issueType)}${parent ? `, parent ${parent}` : ''}?`;
}

// Creation result sentence, same wording as the Rovo action: "Created Issue: X" / "Reused Issue: X".
export function issueResultText(created, reused, separator = '. ') {
  const parts = [...(created || []).map(key => `Created Issue: ${key}`), ...(reused || []).map(key => `Reused Issue: ${key}`)];
  return parts.length ? parts.join(separator) : 'No issue was created or reused';
}

// Older confirmation events only have selectedIds (no selected/key).
export function auditSelectionText(event) {
  const ids = Array.isArray(event?.selectedIds) ? event.selectedIds : [];
  const list = Array.isArray(event?.selected) ? event.selected.map(e => exceptionText({ id: e.id, label: e.key })).join('; ') : `Exception IDs: ${ids.map(id => `#${exceptionNumber(id)}`).join(', ')}`;
  return `Selected exceptions: ${ids.length} · ${list} · Confirmed: ${String(event.confirmed)} · Grouped: ${String(event.grouped)} · Project: ${event.project} · Type: ${event.issueType}`;
}

// Hint for the 'manual' start. Three attachments whose names are not ledger / bank / invoices get a specific reason;
// any other count keeps the general text.
export const MANUAL_THREE = "File names couldn't be identified as ledger / bank / invoices. Please choose sources A/B/C manually.";
export const manualHint = count => count === 3
  ? MANUAL_THREE
  : `This issue has ${count} attachments, so sources were not auto-selected. Choose A / B / C manually (for the three-table sample: ledger as A), then click Load selected sources.`;

// Session record saved in sessionStorage: sources, the mapping config, the two option checkboxes that are easy to lose
// (Ignore leading zeros in keys, Aggregate per table) and whether the column mapping was confirmed.
export const sessionOptions = config => ({ leadingZeros: Boolean(config?.keyRules?.leadingZeros), aggregate: (config?.aggregate || []).map(Boolean) });
export function sessionRecord({ sources, config, mappingConfirmed, attachments, namedTemplate, confirmed }) {
  return { sources, config, options: config ? sessionOptions(config) : null, mappingConfirmed: Boolean(config && mappingConfirmed), attachments, namedTemplate: typeof namedTemplate === 'string' ? namedTemplate : '', ...(confirmed ? { confirmed } : {}) };
}
export const OPTIONS_RECHECK = 'This older session did not store the checkboxes, so "Ignore leading zeros in keys" and "Aggregate" were reset. Please re-check them.';

// After a refresh the panel recomputes and shows the result by itself, but only when the restore is complete and trustworthy:
// the saved session still matches the attachments (plan.mode 'session', not changed), the saved config fits the files, its
// column mapping was confirmed, it is not an older session whose checkboxes were reset, and every table has data rows.
// The result is computed for display only: no run record, audit event or history entry is written (that needs a click on Run).
export function shouldAutoRun(plan, back, files) {
  return Boolean(plan && plan.mode === 'session' && !plan.changed && back && back.config && back.mappingConfirmed === true && !back.optionsReset
    && Array.isArray(files) && files.length >= 2 && files.every(f => f && Array.isArray(f.rows) && f.rows.length > 0));
}
export const RESTORED_RESULT_NOTICE = 'Results were recalculated from your restored session and shown for review only. No new run was saved. Click Run reconciliation to save a run record (needed to create Jira issues, audit trail or report).';

// A saved config is reused only when it still fits the loaded tables: same table count, and every mapped column exists.
function fits(config, files) {
  if (!config || !Array.isArray(files) || files.some(f => !f)) return false;
  const n = files.length, has = (i, c) => c === '' || files[i].headers.includes(c);
  return Array.isArray(config.keys) && config.keys.length === n && config.keys.every((keys, i) => Array.isArray(keys) && keys.every(k => has(i, k)))
    && Array.isArray(config.fields) && config.fields.every(f => Array.isArray(f.columns) && f.columns.length === n && f.columns.every((c, i) => has(i, c)))
    && Array.isArray(config.aggregate) && config.aggregate.length === n && config.keyRules && typeof config.keyRules === 'object';
}

export function prepareMapping(files, confirmed) {
  const known = confirmed?.keys?.length ?? 0;
  if (known >= 2 && known <= files.length && fits(confirmed, files.slice(0, known))) {
    // Accepted pairs point to specific rows. A correction may have removed one side
    // or supplied the exact key that the pair was standing in for.
    let config = confirmed;
    if (confirmed.acceptedPairs?.length) {
      const counts = files.slice(0, known).map((file, t) => {
        const byKey = new Map();
        for (const row of file.rows) {
          const key = JSON.stringify(confirmed.keys[t].map(h => normalize(row[h], confirmed.keyRules)));
          byKey.set(key, (byKey.get(key) || 0) + 1);
        }
        return byKey;
      });
      const acceptedPairs = confirmed.acceptedPairs.filter(({ table, from, to }) =>
        counts[confirmed.baseIndex].has(to) && counts[table]?.get(from) === 1 && !counts[table].has(to));
      if (acceptedPairs.length !== confirmed.acceptedPairs.length) config = { ...confirmed, acceptedPairs };
    }
    if (known === files.length) return { config, advice: [], evidence: null, mappingConfirmed: true };
    const { proposed, advice } = mappingSuggestions(files, config.baseIndex, config);
    const { aggregate, evidence } = suggestOptions(files, { ...config, ...proposed }, { detectLeadingZeros: false, confirmed: config });
    return { config: { ...config, ...proposed, aggregate }, advice, evidence, mappingConfirmed: false };
  }
  const { proposed, advice } = mappingSuggestions(files);
  const base = { ...proposed, baseIndex: 0, keyRules: DEFAULT_RULES, acceptedPairs: [] };
  const { keyRules, aggregate, evidence } = suggestOptions(files, base);
  return { config: { ...base, keyRules, aggregate }, advice, evidence, mappingConfirmed: false };
}
// Keep a previously confirmed mapping when removing an extra or blank source slot
// (e.g. removing the 3rd blank card shown after uploading a corrected file to a 2-table issue).
export function keepConfirmedAfterRemove(confirmed, sources, files, index) {
  const known = confirmed?.config?.keys?.length ?? 0;
  if (known < 2 || !Array.isArray(sources) || sources.length - 1 < known) return false;
  const source = sources[index];
  const blankSlot = !source?.id && !source?.local && source?.kind !== 'jql' && !files?.[index];
  return blankSlot || index >= known;
}
// Template name recorded with a run: only a template the user saved or loaded; the default text in the name box is not one.
export const recordedTemplateName = namedTemplate => (typeof namedTemplate === 'string' ? namedTemplate.trim() : '');
// Returns { config, mappingConfirmed, optionsReset } for restoring a session after loading files. config is null when the
// saved one does not fit (the caller keeps its fresh proposal). Sessions saved before 4.1.5 have no options: defaults are used.
export function restoreSession(previous, files, fresh) {
  if (!fits(previous?.config, files)) return { config: null, mappingConfirmed: false, optionsReset: false };
  const stored = previous.options && typeof previous.options === 'object' ? previous.options : null;
  const n = files.length;
  const options = stored
    ? { leadingZeros: Boolean(stored.leadingZeros), aggregate: Array.from({ length: n }, (_, i) => Boolean(stored.aggregate?.[i])) }
    : { leadingZeros: Boolean(fresh?.keyRules?.leadingZeros), aggregate: Array.from({ length: n }, (_, i) => Boolean(fresh?.aggregate?.[i])) };
  const config = { ...previous.config, keyRules: { ...previous.config.keyRules, leadingZeros: options.leadingZeros }, aggregate: options.aggregate };
  return { config, mappingConfirmed: Boolean(stored) && previous.mappingConfirmed === true, optionsReset: !stored };
}
