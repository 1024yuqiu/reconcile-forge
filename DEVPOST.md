# Reconcile

**Tagline**

Close the books in Jira, with a task for every exception you choose to investigate.

**Inspiration**

At month-end, an accounts-payable team has a ledger, a bank statement and an invoice export. Different keys and split payments make the spreadsheet comparison slow. When someone asks how a 5.01 difference was resolved, the evidence is often spread across a workbook, email and a Jira task.

**What it does**

1. Open Reconcile on the Jira close ticket. It loads the attached ledger, bank and invoice exports when it recognizes them.
2. Review the proposed columns and select **Confirm mapping & run**. The results show the affected files, source rows and amount residuals.
3. Select exceptions and confirm a grouped Jira Task with the run ID and evidence.
4. Rerun with corrected exports. Forge verifies the linked keys against the source files and adds the new run evidence to the task for the reviewer to close.

The Confluence macro can publish a report in its page's space. With Rovo, a reviewer can ask the Reconciliation Assistant to run a saved template by Jira issue key and template name, explain the exceptions, and prepare issue creation for confirmation.

**How we built it**

Reconcile uses Atlassian Forge, Jira and Confluence APIs, and Forge storage. A browser worker compares CSV/XLSX records using integer cents, field tolerances and optional same-key aggregation. Its Jira actions run with the user's permissions. Source rows stay transient and the audit trail preserves bounded evidence.

**Try it**

The October example covers 40 keys, including a split payment, a 5.01 fee, a duplicate debit, a missing invoice and a two-day date difference. It includes corrected exports and the expected results. Follow the [judge guide](JUDGE-INSTALL.md) and [month-end example](examples/month-end/README.md).
