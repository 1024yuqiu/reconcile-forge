import { makeResolver } from '@forge/resolver';
import api, { route, assumeTrustedRoute } from '@forge/api';
import { kvs } from '@forge/kvs';
import { randomUUID, createHash } from 'node:crypto';
import { createService } from './service.js';
import { readBytes } from './files.js';
import { exceptionNumber, exceptionText } from './defaults.js';
import { categoryLabels } from './describe.js';

async function json(response) {
  if (!response.ok) throw new Error(`Atlassian request failed (${response.status}). Check permissions, project fields and retry.`);
  return response.json();
}
async function jira(operation, p) {
  const client = api.asUser();
  if (operation === 'issue' || operation === 'attachments') {
    const issue = await json(await client.requestJira(route`/rest/api/3/issue/${p.key}?fields=project,attachment`));
    return operation === 'issue' ? issue : issue.fields.attachment.filter(a => /\.(csv|xlsx)$/i.test(a.filename)).map(a => ({ id: a.id, name: a.filename, size: a.size }));
  }
  if (operation === 'issueTypes') {
    const project = await json(await client.requestJira(route`/rest/api/3/project/${p.project}`));
    return project.issueTypes.map(type => ({ id: type.id, name: type.name, ...(type.subtask ? { subtask: true } : {}) }));
  }
  if (operation === 'jql') {
    const issues = []; let nextPageToken;
    do {
      const data = await json(await client.requestJira(route`/rest/api/3/search/jql`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jql: p.jql, fields: ['summary', 'status'], maxResults: 100, ...(nextPageToken ? { nextPageToken } : {}) }) }));
      issues.push(...data.issues);
      nextPageToken = data.isLast ? undefined : data.nextPageToken;
      if (issues.length > 5000) throw new Error('JQL exceeds 5,000 issues. Narrow the query.');
    } while (nextPageToken);
    return { name: 'JQL results', headers: ['Issue key', 'Summary', 'Status'], rows: issues.map(i => ({ 'Issue key': i.key, Summary: i.fields.summary, Status: i.fields.status.name })) };
  }
  if (operation === 'findException') {
    const data = await json(await client.requestJira(route`/rest/api/3/search/jql`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jql: `project = "${p.project}" AND labels = "${p.label}"`, maxResults: 1, fields: ['key'] }) }));
    return data.issues[0]?.key;
  }
  if (operation === 'create') return json(await client.requestJira(route`/rest/api/3/issue`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) }));
  if (operation === 'comment') return json(await client.requestJira(route`/rest/api/3/issue/${p.key}/comment`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: p.text }] }] } }) }));
  throw new Error('Unknown Jira operation.');
}
async function confluence(operation, p) {
  const client = api.asUser();
  if (operation === 'page') return json(await client.requestConfluence(route`/wiki/api/v2/pages/${p.id}`));
  if (operation === 'createPage') return json(await client.requestConfluence(route`/wiki/api/v2/pages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) }));
  const all = []; let cursor;
  do {
    const path = cursor ? route`/wiki/api/v2/pages/${p.id}/attachments?limit=100&cursor=${cursor}` : route`/wiki/api/v2/pages/${p.id}/attachments?limit=100`;
    const data = await json(await client.requestConfluence(path));
    all.push(...data.results);
    cursor = data._links?.next ? new URL(data._links.next, 'https://local.invalid').searchParams.get('cursor') : undefined;
    if (all.length > 1000) throw new Error('More than 1,000 attachments. Use a page with fewer attachments.');
  } while (cursor);
  return all.filter(a => /\.(csv|xlsx)$/i.test(a.title)).map(a => ({ id: a.id, name: a.title, size: a.fileSize, downloadLink: a.downloadLink }));
}
async function loadAttachment(s, attachment, sheet, rawBytes = false) {
  // Bound compressed bytes before parsing; response JSON is bounded separately below.
  if (attachment.size > 2 * 1024 * 1024) throw new Error('Attached file exceeds the 2 MB server safety limit. Split it into smaller files.');
  let response;
  if (s.kind === 'jira') response = await api.asUser().requestJira(route`/rest/api/3/attachment/content/${attachment.id}?redirect=false`);
  else {
    const url = new URL(attachment.downloadLink, 'https://local.invalid');
    const path = url.pathname.startsWith('/wiki/') ? url.pathname : `/wiki${url.pathname}`;
    if (!path.startsWith('/wiki/download/attachments/') && path !== `/wiki/rest/api/content/${s.id}/child/attachment/${attachment.id}/download`) throw new Error('Unsupported Confluence attachment download path.');
    response = await api.asUser().requestConfluence(assumeTrustedRoute(path + url.search));
  }
  if (!response.ok) throw new Error(`Attachment download failed (${response.status}).`);
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > 2 * 1024 * 1024) throw new Error('Attachment exceeds 2 MB. Split the export.');
  return rawBytes ? { name: attachment.name, bytes64: Buffer.from(bytes).toString('base64'), sheet } : readBytes(bytes, attachment.name, sheet);
}
const service = createService({ store: kvs, jira, confluence, loadAttachment, uuid: randomUUID, digest: value => createHash('sha256').update(value).digest('hex').slice(0, 32), now: () => new Date().toISOString() });
const definitions = {};
for (const operation of ['bootstrap', 'saveTemplate', 'run', 'saveRun', 'reviewException', 'createIssues', 'auditRun', 'annotateRun', 'createReport', 'issueTypes']) definitions[operation] = async ({ context, payload }) => {
  const result = await service[operation](context, payload);
  if (Buffer.byteLength(JSON.stringify(result)) > 3 * 1024 * 1024) throw new Error('Results exceed the 3 MB bridge safety limit. Split the source files and rerun.');
  return result;
};
definitions.loadSource = async ({ context, payload }) => {
  const result = await service.source(await service.scope(context), { ...payload, rawBytes: true });
  if (Buffer.byteLength(JSON.stringify(result)) > 3 * 1024 * 1024) throw new Error('Source exceeds the 3 MB bridge safety limit. Split the export.');
  return result;
};
export const handler = makeResolver(definitions);
const validIssueKey = issue => typeof issue === 'string' && /^[A-Z][A-Z0-9_]*-\d+$/.test(issue);
function displayCounts(summary, files, base = 0) {
  const labels = categoryLabels(files[base], files.length);
  return Object.fromEntries(Object.entries(summary || {}).map(([status, count]) => [labels[status] || status, count]));
}
export async function rovoRun(payload, context) {
  if (!validIssueKey(payload.issueKey)) throw new Error('Enter the source Jira issue key.');
  const ctx = { ...context, extension: { issue: { key: payload.issueKey } } };
  const data = await service.bootstrap(ctx);
  const template = data.templates.find(t => t.name === payload.template);
  if (!template) throw new Error('Saved template not found in this project.');
  if (template.sources?.some(source => source?.kind === 'jql')) {
    throw new Error('Templates with JQL sources are not supported in Rovo yet. Run this template from the Reconcile panel.');
  }
  const count = template.config?.keys?.length ?? template.mappings?.length ?? 2;
  let ids;
  if (payload.attachmentIds || payload.attachmentA || payload.attachmentB) {
    ids = payload.attachmentIds ? String(payload.attachmentIds).split(',').map(id => id.trim()) : [payload.attachmentA, payload.attachmentB];
    if (ids.length !== count || ids.some(id => !/^\d+$/.test(id))) throw new Error(`Provide ${count} attachment IDs in template table order.`);
  } else {
    if (template.sources?.length !== count || template.sources.some(source => !source?.name && source?.id === undefined)) {
      throw new Error('This template has no complete attachment names. Re-save it from the panel with attachments or supply attachment IDs in template order.');
    }
    ids = template.sources.map(({ name, id }) => {
      if (!name) {
        const attachment = data.attachments.find(attachment => String(attachment.id) === String(id));
        if (!attachment) throw new Error(`An attachment saved in this older template is no longer attached to ${data.scope.id}. Re-save the template from the panel with the current attachments.`);
        return attachment.id;
      }
      const matches = data.attachments.filter(attachment => attachment.name === name);
      if (!matches.length) throw new Error(`Attachment ${name} is missing from ${data.scope.id}.`);
      if (matches.length !== 1) throw new Error(`Attachment name ${name} is ambiguous on ${data.scope.id}. Keep one matching file or specify attachment IDs.`);
      return matches[0].id;
    });
  }
  const sources = ids.map((id, i) => ({ id, sheet: template.sources?.[i]?.sheet }));
  const result = await service.run(ctx, { sources, mappings: template.mappings, rules: template.rules, config: template.config, templateName: template.name });
  return { runId: result.id, summary: result.summary, counts: displayCounts(result.summary, result.files.map(file => file.name), result.baseIndex), inputRows: result.inputRows };
}
function rovoContext(payload, context) {
  const issue = payload.issueKey || payload.context?.jira?.issueKey;
  if (issue) {
    if (!validIssueKey(issue)) throw new Error('Enter the source Jira issue key.');
    return { ...context, extension: { issue: { key: issue } } };
  }
  const page = payload.context?.confluence?.contentId;
  if (page) return { ...context, extension: { content: { id: page } } };
  throw new Error('Provide the source Jira issue key or open the source issue or Confluence page.');
}
export async function rovoExplain(payload, context) {
  const run = await service.savedRun(rovoContext(payload, context), payload.runId);
  return { runId: run.id, summary: run.summary, counts: displayCounts(run.summary, run.files, run.baseIndex), examples: run.exceptions.slice(0, 10).map(e => ({ ...e, id: String(exceptionNumber(e.id)), exception: exceptionText(e) })), note: 'Observed differences only; causes require human investigation. Exception numbers start at 1. Use the numbers shown when selecting exceptions.' };
}
export const rovoCreate = (payload, context) => {
  if (String(payload.confirmed).toLowerCase() !== 'true' || !payload.exceptionIds) throw new Error('Explicit confirmation and selected exception IDs are required.');
  if (payload.grouped !== undefined && !['true', 'false'].includes(String(payload.grouped).toLowerCase())) throw new Error('Grouped mode must be true or false.');
  const grouped = String(payload.grouped ?? 'true').toLowerCase() === 'true';
  const numbers = String(payload.exceptionIds).split(',').map(v => v.trim().replace(/^#/, ''));
  if (numbers.some(n => !/^[1-9]\d*$/.test(n) || !Number.isSafeInteger(Number(n)))) throw new Error('Use the displayed exception numbers, starting at 1.');
  const selectedIds = numbers.map(n => String(Number(n) - 1));
  return service.createIssues(rovoContext(payload, context), { ...payload, grouped, selectedIds, confirmed: true }).then(response => {
    const mode = grouped ? 'Grouped' : 'Individual', exceptions = response.selectedExceptions.map(e => e.text);
    const message = [`Mode: ${mode}`, `Exceptions: ${exceptions.join('; ')}`, ...response.created.map(key => `Created Issue: ${key}`), ...response.reused.map(key => `Reused Issue: ${key}`)].join('. ');
    return { ...response, selectedExceptions: response.selectedExceptions.map(e => ({ ...e, id: String(exceptionNumber(e.id)) })), mode, exceptions, message };
  });
};
