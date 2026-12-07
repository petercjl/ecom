# 生意参谋 → 自助分析 → 取数报表 → 商品 → 经营投产比

Use this workflow to retrieve daily operating and promotion metrics for one or more products or all products in a Taobao or Tmall shop. The current user request authorizes the temporary platform report lifecycle for that run.

## 1. Confirm the shop and scope

- Resolve the target with `containers list --json`. Use a stable container ID or a unique exact name. Ask for clarification when the name is only a partial match or multiple containers match.
- Run `sycm item-roi catalog --container ID --json`. Confirm that the authorized source shop matches the request and that the dates fall inside the live window. Keep the returned instance ID and container ID in the run record. Pass the same `--instance ID` and `--container ID` to the following commands, and keep the same profile selector when one was used. Ordinary invocation uses the CLI's standard discovery.
- If the catalog returns `AUTH_REQUIRED` and login recovery is authorized, use the [Qianniu recovery branch](../desktop-login.md#qianniu-recovery) in the same container. Retry the catalog after confirming sign-in, then continue here.
- Resolve “最近 N 天” to N complete calendar days in Asia/Shanghai ending yesterday. The input is an inclusive start and end in `YYYY-MM-DD`. A single day uses the same date twice. The report grain is daily. A command accepts at most 90 days, subject to the live platform date window and report availability.
- For selected products, supply their exact numeric IDs. For all products, omit the item selection. The returned IDs describe products with report rows in the requested period.

## 2. Create the temporary report

Run `sycm item-roi create --instance INSTANCE --container CONTAINER --start-date YYYY-MM-DD --end-date YYYY-MM-DD --json`. For a selected scope, add `--item-ids ID,ID`. Ecom uses all live fields and both product statuses and creates one temporary report with automatic updates disabled.

Save `reportId`, `reportName`, the returned shop, instance, container, requested dates and item IDs before reading. Check them against the intended scope. If creation reports an unknown outcome, look up that exact temporary name in the same authorized shop before deciding whether to create another report.

## 3. Read and verify the full data

Run `sycm item-roi read --instance INSTANCE --container CONTAINER --report-id REPORT --out NEW_JSON --json`. Use a new private output location for larger responses. The CLI prepares the full platform file through the API, decodes the workbook, and validates the rows. Without `--out`, the row data appears in stdout JSON.

Check that the returned shop, requested date range, and item IDs match the creation result. Report the row count, covered dates, and unique product count; use the column order in `columns` to interpret `rows`. Dates without rows stay missing. Keep empty and all-null-placeholder outcomes distinct from verified metrics. Keep the local original and any available rows when completeness is unverified. Check for missing periods before requesting any additional scope. Reject rows outside the requested scope. The report preview is a separate endpoint that can return only its first 30 rows.

## 4. Clean up and report

Run `sycm item-roi cleanup --instance INSTANCE --container CONTAINER --report-id REPORT --json` for the report created by this run after the data is recorded or the run ends in failure. Verify `temporaryReportDeleted`. Keep the report ID and exact temporary name for recovery when cleanup cannot be confirmed. Never apply cleanup to a previously saved report or a report from another run.

Deliver the JSON path or structured data, the requested date span, row count, unique product count, and cleanup state. For isolated slices, verify date coverage before combining. Keep data and signed file URLs private. Use Ecom CLI throughout this workflow and report unavailable native capabilities as a blocker.

### Original Excel and local recovery

Use `--xlsx-out NEW.xlsx` for the original platform workbook, or combine it with `--out NEW.json` to write both files from one download. With `--xlsx-out` alone the CLI skips JSON conversion. With neither output option the CLI keeps the existing inline JSON output. For large JSON results specify `--out` so the CLI writes rows incrementally.

If conversion fails after download, keep the returned workbook and receipt together. Run the same `read` command with `--from-receipt RECEIPT --out NEW.json --json` and omit the live instance, container, report ID, and dataset flags. The CLI verifies the workbook hash and converts it locally. When completeness is unverified, the available JSON includes `partial: true`. Report that status before using the data as a complete result.
