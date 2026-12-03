# Try Reconcile on a Jira close ticket

At month-end, compare the ledger, bank and invoices on the issue where your team tracks the close. Each difference can become a Jira task with evidence.

[Install the shared Forge app](https://developer.atlassian.com/console/install/297ff2c3-3390-4087-999d-f7b0507e1854?signature=AYABeFEeI0jKV%2Fg55BiMMlIb2e4AAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB8IR%2Fr4eCcFtjv84f46z3lQAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDJEnRfbvYEyuAXePKgIBEIA7Uu8ui9sA7kWIbdibQfVEw1pF86ly7J%2FycGOB3oKIR17iEuP5ccWFAGy24Lj8VDM6%2BkLAXFrQurRQNIcAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHhlTS1%2FI6vlaZv%2B2dnwSiEAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMlsespPbwioQ7YLwZAgEQgDtatkNIwTfq8ZNd2JvxfgVqFDntP%2BhpKWkRZDXzCwpnJ0xKttfZJ6x8S4jN4gsRt2FTr8ax7qKyKhE6pQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAR5cs%2FECKKfdmkL5tsJ9AiIAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzR9WbeVQ1UBVEwZEgCARCAOwjqc2AB9av88qBTd9S%2BMR66%2FjUADlelxf82eP7E2vHGrWz4oAvnmEHi7cq%2B4GAKDB0LK84m08%2F28WjZAgAAAAAMAAAQAAAAAAAAAAAAAAAAABy2b3i%2BTufV5lK1NVWCYPj%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLZVhAHc5T8zOQRiTVCZgEXR7t4RtcF%2Ba3ziNE3TDx9ex%2Bf%2FOh1Jjs2Pk5Fc1Q2Oyv7m9Suw2dmfli0CRXW4RgUeAY%3D&product=jira&product=confluence)

A site administrator needs a Jira site before opening the link. Confluence can be added on the same site. These steps describe **4.2.1**. The November 11 fresh-site installation check covered **4.1.6**.

1. **Open the panel.** Attach `ledger.csv`, `bank.xlsx` and `invoices.csv` from the [month-end example](examples/month-end/README.md) to a test issue. Choose **Reconcile** in the Jira issue actions and scroll to the panel below the attachments. It loads ledger as A, bank as B and invoices as C.
2. **Confirm mapping & run.** Review the column table and leave the suggested leading-zero rule and invoice aggregation enabled. Expect **36 matches, 2 mismatches, 1 key present in the ledger but absent from a comparison file, 0 missing from the ledger and 1 duplicate key**. The bank shows a 405.01 residual, including the duplicate 400.00 payment and the 5.01 fee.
3. **Create one grouped Task.** Select keys 1003 and 1004. Click **Create 1 issue for 2 exceptions**, review the target and selection, then **Confirm creation**. Open the linked issue to check its source filenames, amounts and exception descriptions.
4. **Verify the corrections.** Use the corrected bank export on the same issue with the same rules and template. Run again and open the **Ready to close** task link to see the evidence comment with a run ID. The missing invoice remains visible. Apply the corrected invoice export to reach 40 matches. [Expected counts for each run](examples/month-end/expected.json)

If the issue has several versions of a source, choose the intended files in A/B/C and click **Load selected sources**. The current project's Task type is preselected when available. For a sub-task type, enter its parent issue key.

## Rovo and Confluence

Run once in the panel, then save the confirmed mapping as **Month-end AP** under **Advanced**. Type **@Reconciliation Assistant** and ask:

~~~text
Reconcile CLOSE-12 using the saved template Month-end AP.
Explain the exceptions from run <runId> on CLOSE-12.
Create one grouped Task in CLOSE for exceptions <numbers> from run <runId> on CLOSE-12.
~~~

Use your issue key, run ID and displayed exception numbers. Confirm the Rovo action before Jira creation. On a repeated confirmation against identical evidence, expect **Reused Issue** with the same key. Rovo matches exact filenames on the issue. If two attachments share a name, keep one matching file or supply explicit attachment IDs. Re-save older templates to record filenames.

To try the Confluence macro, add **Reconcile** to a saved page with the same attachments, run the comparison and open **Evidence & audit**. **Generate Confluence report** uses the current page's space. Click it again for the same run to check report reuse. Jira's Evidence section includes the audit table, possible matches and original-layout export settings.

## Verification

Production 4.1.6 was installed and checked from a fresh account and Jira site on November 11, 2026. The [three-table example](examples/three-tables/README.md) returned 3 / 1 / 2 / 2 / 0 and covered grouped creation, reuse, workbook output, session restore and Rovo. The 4.2.1 local preview and fixtures verify the source build. Repeat the Jira, Confluence and Rovo checks on a live site after deployment.

Additional samples cover [manual mapping](examples/mapping/README.md), [domestic encodings](examples/domestic/README.md), [amount combinations](examples/combinations/README.md) and [closure](examples/closure/README.md).

## Limits

Jira operations run with the caller's permissions. Issue creation needs Create Issues access and the project's required fields. Reconcile leaves issue closure to the user.

The app reads CSV/XLSX attachments up to 2 MiB each, up to 50,000 rows per table and 100 XLSX columns. Select up to 20 exceptions per create request. Data stays in Atlassian and the browser, and Forge stores bounded run and audit evidence. [Full limits](README.md#limits)
