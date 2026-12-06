# 商品360跳失去向分析

Use `ecom-cli sycm item-loss --container SHOP --item-id ITEM_ID --json` for one owned Taobao or Tmall product. Use the exact owning shop name or stable container ID. The last seven completed calendar days end yesterday in Asia/Shanghai. Use the inclusive dates in the result.

| Result | Page and interpretation |
| --- | --- |
| `tables.destinations` | 生意参谋 → 商品 → 商品360 → 跳失去向分析. The command reads `item.loss-rank` in the 全部 detail-module scope, preserves each 跳失后购买 and 跳失后未购买 ranking, and reads all available pages. A product may appear in both groups. 跳失人气 is the platform ranking metric. |
| `tables.modules` | 生意参谋 → 商品 → 商品360 → 商品详情. The command reads `item.detail-list` once. Each row includes module exposure, interaction, loss and loss rate plus other returned metrics. Users can appear in several modules. |

Verify both tables' period and coverage. A group with `status=blocked` makes the report `partial`. A group with `status=empty` has no returned records. Preserve unknown fields and original values under each row's `platform` property when handing results to another application. Both tables use the selected browser-managed session. For authorized sign-in recovery on the first request, use `--recover-login`. Platform verification stays in the selected shop.
