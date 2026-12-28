# 路由与页面入口清单（React）

- 普通静态懒加载路由：63
- 通配 NotFound：1
- 静态懒加载路由合计：64（含 NotFound）
- 动态管理员协助路由：14（共用 `@/features/admin/SupportPage.tsx`）
- 重定向：7，另有 1 个保留地址的别名。静态指源码显式声明的路由记录，包括带路径参数的记录；下表的 `/auth/callback` 是别名入口，不计入普通静态懒加载路由。

## 普通静态懒加载路由

| # | Path | Name | Component |
| --- | --- | --- | --- |
| 1 | `/setup` | `Setup` | `@/features/public/SetupWizardPage.tsx` |
| 2 | `/home` | `Home` | `@/features/public/HomePage.tsx` |
| 3 | `/login` | `Login` | `@/features/auth/LoginPage.tsx` |
| 4 | `/register` | `Register` | `@/features/auth/RegisterPage.tsx` |
| 5 | `/email-verify` | `EmailVerify` | `@/features/auth/EmailVerifyPage.tsx` |
| 6 | `/auth/callback` | `OAuthCallback` | `@/features/auth/OAuthCallbackPage.tsx` |
| 7 | `/auth/linuxdo/callback` | `LinuxDoOAuthCallback` | `@/features/auth/LinuxDoCallbackPage.tsx` |
| 8 | `/auth/wechat/callback` | `WeChatOAuthCallback` | `@/features/auth/WechatCallbackPage.tsx` |
| 9 | `/auth/wechat/payment/callback` | `WeChatPaymentOAuthCallback` | `@/features/auth/WechatPaymentCallbackPage.tsx` |
| 10 | `/auth/dingtalk/callback` | `DingTalkOAuthCallback` | `@/features/auth/DingTalkCallbackPage.tsx` |
| 11 | `/auth/dingtalk/email-completion` | `dingtalk-email-completion` | `@/features/auth/DingTalkEmailCompletionPage.tsx` |
| 12 | `/auth/oidc/callback` | `OIDCOAuthCallback` | `@/features/auth/OidcCallbackPage.tsx` |
| 13 | `/forgot-password` | `ForgotPassword` | `@/features/auth/ForgotPasswordPage.tsx` |
| 14 | `/reset-password` | `ResetPassword` | `@/features/auth/ResetPasswordPage.tsx` |
| 15 | `/key-usage` | `KeyUsage` | `@/features/public/KeyUsagePage.tsx` |
| 16 | `/legal/:documentId` | `LegalDocument` | `@/features/public/LegalDocumentPage.tsx` |
| 17 | `/model-plaza` | `ModelPlaza` | `@/features/public/ModelPlazaPage.tsx` |
| 18 | `/dashboard` | `Dashboard` | `@/features/user/DashboardPage.tsx` |
| 19 | `/keys` | `Keys` | `@/features/user/KeysPage.tsx` |
| 20 | `/image-tasks` | `ImageTasks` | `@/features/user/ImageTasksPage.tsx` |
| 21 | `/usage` | `Usage` | `@/features/user/UsagePage.tsx` |
| 22 | `/redeem` | `Redeem` | `@/features/user/RedeemPage.tsx` |
| 23 | `/affiliate` | `Affiliate` | `@/features/user/AffiliateViewPage.tsx` |
| 24 | `/available-channels` | `UserAvailableChannels` | `@/features/user/AvailableChannelsPage.tsx` |
| 25 | `/settings/mcp` | `MCP` | `@/features/user/MCPPage.tsx` |
| 26 | `/oauth/mcp/authorize` | `MCPOAuthAuthorize` | `@/features/auth/MCPOAuthAuthorizePage.tsx` |
| 27 | `/profile` | `Profile` | `@/features/user/ProfilePage.tsx` |
| 28 | `/subscriptions` | `Subscriptions` | `@/features/payment/SubscriptionsPage.tsx` |
| 29 | `/purchase/redeem-shop` | `RedeemShop` | `@/features/payment/RedeemShopPage.tsx` |
| 30 | `/purchase` | `PurchaseSubscription` | `@/features/payment/PurchasePage.tsx` |
| 31 | `/orders` | `OrderList` | `@/features/payment/OrdersPage.tsx` |
| 32 | `/payment/qrcode` | `PaymentQRCode` | `@/features/payment/PaymentQRCodePage.tsx` |
| 33 | `/payment/result` | `PaymentResult` | `@/features/payment/PaymentResultPage.tsx` |
| 34 | `/payment/stripe` | `StripePayment` | `@/features/payment/StripePaymentPage.tsx` |
| 35 | `/payment/airwallex` | `AirwallexPayment` | `@/features/payment/AirwallexPaymentPage.tsx` |
| 36 | `/payment/stripe-popup` | `StripePopup` | `@/features/payment/StripePopupPage.tsx` |
| 37 | `/custom/:id` | `CustomPage` | `@/features/user/CustomPagePage.tsx` |
| 38 | `/admin/dashboard` | `AdminDashboard` | `@/features/admin/DashboardPage.tsx` |
| 39 | `/admin/ops` | `AdminOps` | `@/features/admin/OpsDashboardView.tsx` |
| 40 | `/admin/audit-logs` | `AdminAuditLogs` | `@/features/admin/AuditLogPage.tsx` |
| 41 | `/admin/ip-access-control` | `AdminIPAccessControl` | `@/features/admin/IPAccessControlPage.tsx` |
| 42 | `/admin/users` | `AdminUsers` | `@/features/admin/UsersView.tsx` |
| 43 | `/admin/groups` | `AdminGroups` | `@/features/admin/GroupsView.tsx` |
| 44 | `/admin/channels/pricing` | `AdminChannels` | `@/features/admin/ChannelsView.tsx` |
| 45 | `/admin/channels/monitor` | `AdminChannelMonitor` | `@/features/admin/ChannelMonitorPage.tsx` |
| 46 | `/admin/quality-inspection` | `AdminQualityInspection` | `@/features/admin/QualityInspectionView.tsx` |
| 47 | `/monitor` | `ChannelStatus` | `@/features/user/ChannelStatusPage.tsx` |
| 48 | `/admin/subscriptions` | `AdminSubscriptions` | `@/features/admin/SubscriptionsPage.tsx` |
| 49 | `/admin/accounts` | `AdminAccounts` | `@/features/admin/AccountsPage.tsx` |
| 50 | `/admin/plugins` | `AdminPlugins` | `@/features/admin-advanced/PluginsPage.tsx` |
| 51 | `/admin/announcements` | `AdminAnnouncements` | `@/features/admin-advanced/AnnouncementsPage.tsx` |
| 52 | `/admin/proxies` | `AdminProxies` | `@/features/admin/ProxiesPage.tsx` |
| 53 | `/admin/redeem` | `AdminRedeem` | `@/features/admin/RedeemPage.tsx` |
| 54 | `/admin/promo-codes` | `AdminPromoCodes` | `@/features/admin/PromoCodesPage.tsx` |
| 55 | `/admin/settings` | `AdminSettings` | `@/features/admin-advanced/SettingsPage.tsx` |
| 56 | `/admin/risk-control` | `AdminRiskControl` | `@/features/admin-advanced/RiskControlPage.tsx` |
| 57 | `/admin/prompt-audit` | `AdminPromptAudit` | `@/features/admin-advanced/PromptAuditPage.tsx` |
| 58 | `/admin/usage` | `AdminUsage` | `@/features/admin/UsagePage.tsx` |
| 59 | `/admin/affiliates/invites` | `AdminAffiliateInvites` | `@/features/admin/AffiliateInvitesPage.tsx` |
| 60 | `/admin/affiliates/rebates` | `AdminAffiliateRebates` | `@/features/admin/AffiliateRebatesPage.tsx` |
| 61 | `/admin/affiliates/transfers` | `AdminAffiliateTransfers` | `@/features/admin/AffiliateTransfersPage.tsx` |
| 62 | `/admin/orders/dashboard` | `AdminPaymentDashboard` | `@/features/admin/PaymentDashboardPage.tsx` |
| 63 | `/admin/orders` | `AdminOrders` | `@/features/admin/OrdersPage.tsx` |
| 64 | `/admin/orders/plans` | `AdminPaymentPlans` | `@/features/admin/PaymentPlansPage.tsx` |

## NotFound

| Path | Name | Component |
| --- | --- | --- |
| `/:pathMatch(.*)*` | `NotFound` | `NotFoundPage` |`

## 动态管理员协助路由

| Resource | Path | Self path |
| --- | --- | --- |
| `overview` | `/admin/support/users/:user_id/overview` | `/dashboard` |
| `api-keys` | `/admin/support/users/:user_id/api-keys` | `/keys` |
| `async-images` | `/admin/support/users/:user_id/async-images` | `/async-image` |
| `usage` | `/admin/support/users/:user_id/usage` | `/usage` |
| `channels` | `/admin/support/users/:user_id/channels` | `/available-channels` |
| `channel-status` | `/admin/support/users/:user_id/channel-status` | `/monitor` |
| `subscriptions` | `/admin/support/users/:user_id/subscriptions` | `/subscriptions` |
| `orders` | `/admin/support/users/:user_id/orders` | `/orders` |
| `profile` | `/admin/support/users/:user_id/profile` | `/profile` |
| `batch-images` | `/admin/support/users/:user_id/batch-images` | `/batch-image` |
| `purchase` | `/admin/support/users/:user_id/purchase` | `/purchase` |
| `redeem` | `/admin/support/users/:user_id/redeem` | `/redeem` |
| `affiliate` | `/admin/support/users/:user_id/affiliate` | `/affiliate` |
| `custom` | `/admin/support/users/:user_id/custom/:id` | `/custom/:id` |

## 重定向

| From | To | Query |
| --- | --- | --- |
| `/` | `/home` | — |
| `/async-image` | `/image-tasks` | `mode=ordinary` |
| `/batch-image` | `/image-tasks` | `mode=batch` |
| `/docs/batch-image` | `/image-tasks` | `mode=batch` |
| `/admin` | `/admin/dashboard` | — |
| `/admin/channels` | `/admin/channels/pricing` | — |
| `/admin/affiliates` | `/admin/affiliates/invites` | — |

## 别名

| Alias | Path | Name |
| --- | --- | --- |
| `/auth/oauth/callback` | `/auth/callback` | `OAuthCallback` |

按 `frontend/src/router/index.tsx` 和 `frontend/src/features/admin/SupportPage.tsx` 核对。别名保留访问 URL、query 和 hash，复用同一组件；单测 backend mode 回调白名单按路径判断的差异，不能自行放宽。图片旧入口用表中 mode 覆盖原 query，另测 hash 与历史前进后退。协助路由继承对应 self path 的 meta，再覆盖管理员权限。NotFound 未显式关闭鉴权。每条入口的功能域及任务见 `route-owners.md`。
