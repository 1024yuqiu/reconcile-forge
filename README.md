# Reconcile v4.2.1 for Jira & Confluence

At month-end, AP teams spend hours matching ledger, bank and invoice exports and then chase differences across email and spreadsheets. Reconcile puts the comparison, Jira tasks and proof of correction on the close ticket.

1. **Open Reconcile** on a Jira issue with the ledger, bank and invoice exports attached. Recognized sources load automatically.
2. **Confirm mapping & run.** Review the proposed columns and matching options, then compare the files. The result names the affected files and shows the amount residual.
3. **Create a task** from selected exceptions. The issue records the run, source files and differences.
4. **Rerun after correcting the exports.** Review the linked evidence on each verified task and close it in Jira.

Start with the 40-key [October month-end example](examples/month-end/README.md) and the [judge installation guide](JUDGE-INSTALL.md). This source package is **4.2.1**. The November 11 fresh-site check and the existing v14 video cover **4.1.6**.

## Mapping and evidence

Compare two to five CSV/XLSX tables. Review High and Medium proposals and fill any blank Low cells. Use **Advanced** for the reference file, composite keys, extra tables, JQL, normalization, per-field tolerances, templates and annotations. Dismiss an automatic option using its label or change the checkboxes in Advanced.

Ignoring leading zeros must strictly increase cross-table key matches without merging distinct keys in a file. Same-key aggregation is suggested when each repeated group sums to matching amounts against a single-row reference and its nonnumeric mapped values agree within the group.

**Evidence & audit** contains possible matches, original-layout export options and the audit event table. In the Confluence macro it also contains **Generate Confluence report**, which creates or reuses a report in the source page's space.

A refresh restores the same-tab mapping and choices when attachment names and IDs are unchanged. Confirmed sessions can show recalculated counts immediately. Click **Run reconciliation** to save a new run for issues, audit and reports. A changed worksheet, mapping or rule calls for a new confirmation.

## Rovo

Type **@Reconciliation Assistant**. Run the mapping in the panel and save it under **Advanced**. Rovo looks up the exact template name and matches its recorded filenames in table order on the source issue.

~~~text
Reconcile CLOSE-12 using the saved template Month-end AP.
Explain the exceptions from run <runId> on CLOSE-12.
Create one grouped Task in CLOSE for exceptions <numbers> from run <runId> on CLOSE-12.
~~~

Review the create confirmation and use the displayed one-based exception numbers. Issue types such as **Task** resolve in the target project. Each recorded filename must identify exactly one attachment on that issue. Re-save older templates with the attached files or use explicit IDs in the template's table order.

## Run locally

Use Node 24.22.1 or a compatible version accepted by the locked Forge CLI.

~~~powershell
cd app
npm ci
npm test
npm run test:adapter
npm run check:manifest
npm run build
npm run preview
~~~

Open `http://127.0.0.1:4178/?three-tables` for a local preview. Add `&confluence` to preview the macro. Run `npm run test:ui` and `npm run test:d1` with the preview running. The mock browser uses synthetic data and local browser storage. Production builds use the Forge bridge. `npm run lint:forge` uses Forge credentials. The optional historical reference comparison uses `RECONCILE_REFERENCE_FILE`.

## Permissions and storage

| Scope | Purpose |
| --- | --- |
| `read:jira-work` | Read source issues, attachments, JQL results and existing exception references. |
| `write:jira-work` | Create explicitly confirmed exception issues/sub-tasks and add server-verified resolution comments. |
| `read:attachment:confluence` | Discover and download selected page attachments. |
| `read:page:confluence` | Verify source page access, report space and reused report access. |
| `write:page:confluence` | Create a new report page in the source page’s space. |
| `storage:app` | Bounded templates, run summaries, compact exception/review evidence and dedupe references. |

Reconciliation data stays within Atlassian and the user’s browser: the app uses Atlassian product APIs and Forge storage, with no application-initiated external network calls.

Product requests use `api.asUser()`. The server derives the issue/page from Forge context, rechecks access and attachment membership, and rejects arbitrary source attachment IDs. Templates are shared by project/space; stored runs are only readable from their authorized source. Full workbooks are not stored in Forge KVS. Every declared scope is used by the product API or Forge KVS adapters. Removing Jira read/write and Confluence page-read scopes individually produces Forge lint errors; attachment and KVS scope use is verified by code and adapter coverage because lint does not infer those dynamic paths. The manifest has no external egress permission or remote backend; the app calls no external model endpoint. Exports are downloaded by the user. The `@aws-sdk/client-s3` dependency only satisfies exceljs packaging of an optional require: there are no S3 calls, external egress permissions or AWS credentials. See [PRIVACY.md](PRIVACY.md) and [SUPPORT.md](SUPPORT.md).

## Architecture

```mermaid
flowchart TD
    Jira[Jira issue panel] --> Bridge[Forge bridge and source authorization]
    Confluence[Confluence macro] --> Bridge
    Rovo[Rovo actions and explicit create confirmation] --> Service[Shared reconciliation service]
    Bridge --> Service
    Jira --> Worker[Browser Worker: CSV/XLSX parsing and comparison]
    Confluence --> Worker
    Worker --> Engine[Shared multi-table engine]
    Worker --> Export[User downloads XLSX evidence]
    Worker --> Compact[Compact exception evidence]
    Compact --> Service
    Service --> Engine
    Service --> Product[Atlassian product APIs as the user]
    Service --> KVS[Bounded Forge KVS: templates, runs, reviews, dedupe]
```

Stable property-order serialization binds reviews and dedupe to unchanged rules and actual evidence. The SDK's named `makeResolver` API is preserved. The original two-table engine remains covered by regression tests.

## Verification

The 4.2.1 local suite covers automatic and manual sources, suggested options, confirm-and-run, session restore, type lookup, XLSX export, the Confluence macro and the Rovo adapters. The month-end fixture checks 36 matches, two mismatches, one missing invoice and one duplicate before correction, and 40 matches after all corrections. [Expected results](examples/month-end/expected.json)

On November 11, 2026, a fresh Atlassian account and free Jira site installed production 4.1.6 with the sharing link. Checks covered A/B/C selection, sample counts, grouped creation and reuse, export, refresh and a saved-template Rovo run. The [published v14 video](https://youtu.be/dBggPDcc7wk) shows 4.1.6 and earlier development captures plus recorded Rovo conversations. The 4.2.1 live Jira, Confluence and Rovo checks follow deployment.

## Limits

- CSV/XLSX only; UTF-8 and GBK/GB18030 CSV. Encrypted XLSX and legacy XLS are unsupported. Formulas use cached values, without recalculation. Header inference examines the first 20 rows; fix ambiguous source headers when necessary.
- Up to 50,000 rows per table and 100 XLSX columns; attached compressed files are capped at 2 MiB each, local uploads at 8 MiB. The live development Jira Worker path processed **three 50,000-row CSV tables** (150,000 input rows) in 13.884 seconds including loading, template saving and run persistence. This is the tested maximum for these narrow synthetic CSVs, not a guarantee for every workbook. A 50,001-row sheet is rejected with “Use 1–50,000 data rows per sheet; split larger exports.”
- Bridge payload safety limit: 3 MiB. The server resolver returning full rows passed three 1,000-row tables in 3.683 seconds; 5k/10k/20k per table hit the explicit 3 MiB result guard in 3.911/5.266/8.307 seconds. The normal Jira UI uses a browser Worker and only saves compact evidence, so those same sizes and 50k passed there. No Forge timeout or out-of-memory boundary was reached; those physical platform limits are not claimed as measured. JQL is capped at 5,000 issues (key/summary/status); Confluence discovery at 1,000 attachments.
- At most 100 tracked issue references per source/template (170,000-byte tracker budget). Last 20 run summaries per source, up to 200 compact exceptions per run, 180,000-byte run records, and 20 templates per project/space. Full comparison rows are transient. Grouped descriptions may truncate; retain XLSX for full evidence.
- At most 20 selected exceptions per creation request. Jira project permissions and required fields apply. Ordinary serial retries reuse references. Concurrent requests or a crash between Jira creation and KVS recording can still duplicate issues; serialize creation.
- Original-layout export preserves selected data columns/rows, rather than the source workbook's complete formatting, title preambles or unselected sheets. No FX conversion or unattended schedule is included.
- Existing pre-fix signatures are not migrated. Offline mocks do not establish real tenant permissions, quotas, consent or distribution eligibility. Concurrent creation is not claimed to be atomic.

## Live CSV capacity measurements

All values are development measurements on three identical, narrow synthetic tables, not a performance SLA. UI times include attachment loading, template saving, reconciliation and compact persistence.

| Rows per table | Jira Worker path | End-to-end seconds | Full-result server resolver |
| ---: | --- | ---: | --- |
| 1,000 | Passed | 13.209 | Passed |
| 5,000 | Passed | 10.124 | 3 MiB guard |
| 10,000 | Passed | 11.032 | 3 MiB guard |
| 20,000 | Passed | 12.096 | 3 MiB guard |
| 50,000 | Passed | 13.884 | Not measured |
| 50,001 | Friendly row-limit rejection | 45.061 | Not measured |

## License and dependencies

[MIT](LICENSE), Copyright (c) 2026 Chuzheng Xia. ExcelJS, Papa Parse and React use permissive licenses. [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md) preserves direct/transitive notices and tooling licenses; [LICENSING-REVIEW.md](LICENSING-REVIEW.md) explains the unzipper override and optional bundler dependency. The dependency license gate remains unchanged: unknown and non-allowlisted declarations fail. Passing it is not a full security audit.

## Changelog and historical acceptance

**4.2.1** keeps confirmed rerun settings for compatible attachments, warns when linked issues used different settings and reuses issues for unchanged discrepancies. Rovo also accepts attached IDs from older templates and recognizes localized Task names.

**4.2.0** adds assisted defaults, a single mapping confirmation, simplified Jira and Confluence panels, month-end example exports, links to verified tasks, an audit table and filename-based Rovo runs.

When upgrading from **4.1.6**, an existing Jira issue that says `Exception #0` refers to `Exception #1` in the current panel.

Production 2.1.0 passed a read-only Jira smoke check on an existing synthetic test issue: the three attachments returned **3 / 1 / 2 / 2 / 0**, the checked source issue fields remained unchanged, and no issue was created. The existing sharing link still displays the app, both products and the expected scopes. Production Confluence macro rendering remains unverified: the existing synthetic page contains only a development macro, and no page was changed during the read-only production check. Its successful development coverage below is separate.

On development 3.8.0, real Jira and Confluence UI runs compared three attached files containing **6 / 6 / 7** data rows. Both returned **3 matched / 1 value mismatch / 2 only in base / 2 missing from base / 0 duplicates**. Actual downloaded workbooks were checked for ten worksheets, eight result keys and the differing amount cell's colour.

Development 3.9.0 repeated the Jira counts and fixed unstable property-order serialization in evidence identities. One explicit grouped confirmation created one test issue for selected keys 3 and 4. After a full page refresh, saved-template reload and identical rerun, the next confirmation reused that issue with no new issue. Both Explained and Ignored reviews and their notes returned; hiding reviewed exceptions reduced eight displayed rows to six. Changed amounts, row counts and rules invalidate old reviews and prevent issue reuse in local service tests. Old-version records were not migrated or claimed as migrated.

On a free Forge demo development site, the real Rovo agent ran a saved three-table template, returned a persisted run ID and the same counts, and explained the observed 300 versus 305 amount difference, delta 5. The run was independently found in the real run-history UI. After explicit confirmation, Rovo created one Jira issue for a single selected exception; a repeated request reused that same issue with zero new issues. On development 3.10.0, Rovo explicitly confirmed Mode: Grouped for two selected exceptions, created one grouped test issue, then reused it with zero new issues on a second explicitly confirmed request.

Development 4.0.0 live acceptance recorded a Jira run, review and explicit grouped confirmation that reused the task’s existing issue with zero new issues. A real Confluence macro run generated one new report in the existing synthetic test space; the source page’s version/body remained unchanged and a repeated request reused the unchanged report. Production was not upgraded during that historical development acceptance; the production package recorded at that time was 4.1.3, during that acceptance.
