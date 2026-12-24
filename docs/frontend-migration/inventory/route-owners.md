# 入口、功能域和任务

每条 URL 只列一次，含别名、重定向与 NotFound。所有入口都由 3.4–3.8 负责路由与守卫，表中任务负责业务并包含末级子任务。共用 A01–A05、A16–A18，附加项按实际行为扩展。F05/F30 为嵌入入口，F32 同时负责跨域验收。协助页由 F31 验收，并复用对应用户页。

| 域 | 主任务 | 附加验收 | 入口 |
| --- | --- | --- | --- |
| F01 | 5.12–5.13 | A13 A19 | `/setup`、`/home`、`/` |
| F02 | 5.14–5.15 | A13 | `/key-usage`、`/legal/:documentId`、`/model-plaza` |
| F03 | 5.6–5.8 | A06 | `/login`、`/register`、`/email-verify`、`/forgot-password`、`/reset-password` |
| F04 | 5.9–5.11 | A06 A10 | `/auth/callback`、`/auth/linuxdo/callback`、`/auth/wechat/callback`、`/auth/wechat/payment/callback`、`/auth/dingtalk/callback`、`/auth/dingtalk/email-completion`、`/auth/oidc/callback`、`/oauth/mcp/authorize`、`/auth/oauth/callback` |
| F05 | 2.9、3.12、3.16 | A08 A15 | 全局应用壳 |
| F06 | 6.1–6.3 | A15 | `/dashboard` |
| F07 | 6.4–6.6 | A07 A09 A11 | `/keys` |
| F08 | 6.7–6.9 | A11 A12 | `/usage` |
| F09 | 6.10–6.12 | A04 A09 A12 | `/image-tasks`、`/async-image`、`/batch-image`、`/docs/batch-image` |
| F10 | 6.13–6.15 | A14 | `/available-channels` |
| F11 | 6.16–6.18 | A09 | `/monitor` |
| F12 | 6.19–6.21 | A10 | `/subscriptions`、`/purchase/redeem-shop`、`/purchase` |
| F13 | 6.22–6.24 | A10 | `/orders`、`/payment/qrcode`、`/payment/result`、`/payment/stripe`、`/payment/airwallex`、`/payment/stripe-popup` |
| F14 | 6.25–6.27 | A14 | `/redeem`、`/affiliate` |
| F15 | 6.28–6.30 | A06 A12 | `/settings/mcp`、`/profile` |
| F16 | 6.31–6.33 | A13 A14 | `/custom/:id` |
| F17 | 7.1–7.3 | A15 | `/admin/dashboard`、`/admin` |
| F18 | 7.4–7.6 | A09 A14 A15 | `/admin/ops` |
| F19 | 7.7–7.9 | A06 A09 A11 | `/admin/accounts` |
| F20 | 7.10–7.12 | A06 A07 A11 | `/admin/users` |
| F21 | 7.13–7.15 | A11 | `/admin/groups` |
| F22 | 7.16–7.18 | A09 A11 | `/admin/channels/pricing`、`/admin/channels/monitor`、`/admin/channels` |
| F23 | 7.19–7.21 | A10 A11 A15 | `/admin/subscriptions`、`/admin/affiliates/invites`、`/admin/affiliates/rebates`、`/admin/affiliates/transfers`、`/admin/orders/dashboard`、`/admin/orders`、`/admin/orders/plans`、`/admin/affiliates` |
| F24 | 7.22–7.24 | A11 A12 | `/admin/audit-logs`、`/admin/usage` |
| F25 | 8.1–8.3 | A12 A13 | `/admin/plugins` |
| F26 | 8.4–8.6 | A07 A13 | `/admin/announcements` |
| F27 | 8.7–8.9 | A06 A08 A13 | `/admin/settings` |
| F28 | 8.10–8.12 | A08 A11 | `/admin/risk-control`、`/admin/prompt-audit` |
| F29 | 8.13–8.15 | A09 A11 | `/admin/ip-access-control`、`/admin/quality-inspection` |
| F30 | 8.16–8.18 | A06 A12 | 设置备份分区、版本菜单 |
| F31 | 7.25–7.27 | A07 | `/admin/support/users/:user_id/overview`、`/admin/support/users/:user_id/api-keys`、`/admin/support/users/:user_id/async-images`、`/admin/support/users/:user_id/usage`、`/admin/support/users/:user_id/channels`、`/admin/support/users/:user_id/channel-status`、`/admin/support/users/:user_id/subscriptions`、`/admin/support/users/:user_id/orders`、`/admin/support/users/:user_id/profile`、`/admin/support/users/:user_id/batch-images`、`/admin/support/users/:user_id/purchase`、`/admin/support/users/:user_id/redeem`、`/admin/support/users/:user_id/affiliate`、`/admin/support/users/:user_id/custom/:id` |
| F32 | 3.14、3.17 | A16 A17 A18 | `/:pathMatch(.*)*` |
| F33 | 7.28–7.30 | A09 A11 A12 | `/admin/proxies` |
| F34 | 7.31–7.33 | A11 A12 | `/admin/redeem` |
| F35 | 7.34–7.36 | A11 | `/admin/promo-codes` |
