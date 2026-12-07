# 生意参谋 → 自助分析 → 取数报表 → 商品 → 整体

Use the selected Ecom container to retrieve the platform's item traffic, orders, payment, refunds, conversion, and other report metrics.

## 1. Confirm the shop and reporting scope

- Resolve the exact container with `containers list --json`. Ask if a partial name or multiple containers match. Pin the same instance and container for all steps. Keep the profile selector when one was used.
- Run `sycm item-overall catalog --instance INSTANCE --container CONTAINER --json`. Add `--date-type day|week|month|customDaySum` and `--device overall|pc|wireless` for the user's scope. Inspect the authorized source shop, available grains, date window, and selected fields.
- If the catalog returns `AUTH_REQUIRED` and login recovery is authorized, use the [Qianniu recovery branch](../desktop-login.md#qianniu-recovery) in the same container. Retry the catalog after confirming sign-in, then continue here.
- Default to `day`, `overall`, and all products. The overall terminal includes the platform's cross-device metrics and shared identity fields. Keep PC and wireless views separate. The interval summary `customDaySum` has one platform-wide terminal scope.
- Resolve “最近 N 天” to N complete calendar days ending yesterday in Asia/Shanghai. Dates are inclusive `YYYY-MM-DD`. A weekly period runs Monday through Sunday. A monthly period uses the first and last day of the month. Use the exact date boundaries for interval summary. Recheck the live window and clarify if the user's time range is ambiguous.

## 2. Create the report

Run `sycm item-overall create --instance INSTANCE --container CONTAINER --start-date YYYY-MM-DD --end-date YYYY-MM-DD --json`, adding the desired grain and device when specified. Omit `--item-ids` for all products or supply comma-separated IDs. The CLI includes both online and delisted products, requests all fields available for the selected terminal and grain, and creates a temporary report without automatic updates.

Record the returned report ID, exact report name, shop, grain, terminal and requested range. If creation has an unknown outcome, check that temporary name before retrying.

## 3. Read the complete dataset

Run `sycm item-overall read --instance INSTANCE --container CONTAINER --report-id REPORT --out NEW_JSON --json`. The CLI decodes the complete platform file and checks shop, product scope, columns, and reported dates or periods. Match the returned grain, terminal and range to creation. Read rows in the order of `columns`.

Report the rows, unique product count and actual covered dates or periods. Missing periods and missing metrics stay missing. A sum or rate provided by the platform retains the platform's reporting semantics. For an oversized daily, weekly or monthly report, split along complete grain boundaries. For an interval summary, preserve its original date interval and narrow by product where authorized. Keep ratios and distinct-user figures from their original period. Report any remaining truncation or scope mismatch.

## 4. Clean up and deliver

Run `sycm item-overall cleanup --instance INSTANCE --container CONTAINER --report-id REPORT --json` for the temporary report in this run. Verify deletion and retain evidence of any cleanup failure. Deliver the full JSON, grain, terminal, requested and observed period, row count, and cleanup status. Use these Ecom CLI commands throughout the workflow.

### Original Excel and local recovery

Use `--xlsx-out NEW.xlsx` for the original platform workbook, or combine it with `--out NEW.json` to write both files from one download. With `--xlsx-out` alone the CLI skips JSON conversion. With neither output option the CLI keeps the existing inline JSON output. For large JSON results specify `--out` so the CLI writes rows incrementally.

If conversion fails after download, keep the returned workbook and receipt together. Run the same `read` command with `--from-receipt RECEIPT --out NEW.json --json` and omit the live instance, container, report ID, and dataset flags. The CLI verifies the workbook hash and converts it locally. When completeness is unverified, the available JSON includes `partial: true`. Report that status before using the data as a complete result.
