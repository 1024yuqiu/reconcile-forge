# Resolve an existing exception

Load base/open/third and select **Confirm mapping & run** to see one 5.01 mismatch. Save a named template under **Advanced** and run again so the run uses that template name. Select the exception and confirm a grouped issue. Switch the second source to fixed, select the same saved template and rerun. Forge reads the authorized attachments and verifies the old key now matches before adding an evidence comment to the app-created issue. **Ready to close** links to the verified task. A repeated balanced rerun keeps the same evidence comment. Close the issue manually after review.

`closure-base.csv`, `closure-open.csv`, `closure-third.csv` and `closure-fixed.csv` each contain only one data row. The panel shows “This sheet has almost no data rows — check the worksheet selection.” for each file. This warning is expected for these example files and can be ignored.

The server-verified evidence comment is added to the grouped issue created by the app (not to the issue where the panel was opened).
