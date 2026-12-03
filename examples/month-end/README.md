# October 2026 month-end close

These files contain synthetic USD exports. Attach `ledger.csv`, `bank.xlsx` and `invoices.csv` to the same Jira close ticket. Open Reconcile, check the proposed columns and select **Confirm mapping & run**. The initial run counts 36 matches, two mismatches, one missing invoice and one duplicate key. [Expected results](expected.json)

| Key | Evidence |
| --- | --- |
| 1001 | Ledger key `001001` matches the unpadded bank and invoice keys. |
| 1002 | Two invoice rows for 80.00 and 120.00 sum to the 200.00 payment. |
| 1003 | The bank debits 305.01 against a 300.00 entry. The difference is 5.01. |
| 1004 | The bank lists the 400.00 payment twice. Its amount and the fee explain the 405.01 bank residual. |
| 1005 | The invoice export omits a 500.00 ledger item. The statement lists it as missing. |
| 1006 | The bank date is October 8 against October 6 in the ledger, outside the default one-day tolerance. |

Select keys **1003** and **1004** and create one grouped Task. Replace the bank export with `bank-fixed.xlsx` on the same ticket, then reopen Reconcile and rerun with the same mapping and rule settings. The rerun verifies the Task and the missing invoice remains visible. To resolve that residual exception, replace the invoice export with `invoices-fixed.csv` and rerun to reach 40 matches. A saved Rovo template matches attachment names exactly. For the ID-free run, upload corrected content under the template's recorded names with one attachment per name, or save the template with the replacement filenames.
