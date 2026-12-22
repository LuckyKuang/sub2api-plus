# 路由与页面入口清单

- 普通静态懒加载路由：63
- 通配 NotFound：1
- 静态懒加载路由合计：64（含 NotFound）
- 动态管理员协助路由：14（共用 `AdminSupportView.vue`）
- 重定向：7，另有 1 个保留地址的别名。静态指源码显式声明的路由记录，包括带路径参数的记录；下表的 `/auth/callback` 是别名入口，不计入普通静态懒加载路由。

## 普通静态懒加载路由

| # | Path | Name | Component |
| --- | --- | --- | --- |
| 1 | `/setup` | `Setup` | `@/views/setup/SetupWizardView.vue` |
| 2 | `/home` | `Home` | `@/views/HomeView.vue` |
| 3 | `/login` | `Login` | `@/views/auth/LoginView.vue` |
| 4 | `/register` | `Register` | `@/views/auth/RegisterView.vue` |
| 5 | `/email-verify` | `EmailVerify` | `@/views/auth/EmailVerifyView.vue` |
| 6 | `/auth/callback` | `OAuthCallback` | `@/views/auth/OAuthCallbackView.vue` |
| 7 | `/auth/linuxdo/callback` | `LinuxDoOAuthCallback` | `@/views/auth/LinuxDoCallbackView.vue` |
| 8 | `/auth/wechat/callback` | `WeChatOAuthCallback` | `@/views/auth/WechatCallbackView.vue` |
| 9 | `/auth/wechat/payment/callback` | `WeChatPaymentOAuthCallback` | `@/views/auth/WechatPaymentCallbackView.vue` |
| 10 | `/auth/dingtalk/callback` | `DingTalkOAuthCallback` | `@/views/auth/DingTalkCallbackView.vue` |
| 11 | `/auth/dingtalk/email-completion` | `dingtalk-email-completion` | `@/views/auth/DingTalkEmailCompletionView.vue` |
| 12 | `/auth/oidc/callback` | `OIDCOAuthCallback` | `@/views/auth/OidcCallbackView.vue` |
| 13 | `/forgot-password` | `ForgotPassword` | `@/views/auth/ForgotPasswordView.vue` |
| 14 | `/reset-password` | `ResetPassword` | `@/views/auth/ResetPasswordView.vue` |
| 15 | `/key-usage` | `KeyUsage` | `@/views/KeyUsageView.vue` |
| 16 | `/legal/:documentId` | `LegalDocument` | `@/views/public/LegalDocumentView.vue` |
| 17 | `/model-plaza` | `ModelPlaza` | `@/views/ModelPlazaView.vue` |
| 18 | `/dashboard` | `Dashboard` | `@/views/user/DashboardView.vue` |
| 19 | `/keys` | `Keys` | `@/views/user/KeysView.vue` |
| 20 | `/image-tasks` | `ImageTasks` | `@/views/user/ImageTasksView.vue` |
| 21 | `/usage` | `Usage` | `@/views/user/UsageView.vue` |
| 22 | `/redeem` | `Redeem` | `@/views/user/RedeemView.vue` |
| 23 | `/affiliate` | `Affiliate` | `@/views/user/AffiliateView.vue` |
| 24 | `/available-channels` | `UserAvailableChannels` | `@/views/user/AvailableChannelsView.vue` |
| 25 | `/settings/mcp` | `MCP` | `@/views/user/MCPView.vue` |
| 26 | `/oauth/mcp/authorize` | `MCPOAuthAuthorize` | `@/views/auth/MCPOAuthAuthorizeView.vue` |
| 27 | `/profile` | `Profile` | `@/views/user/ProfileView.vue` |
| 28 | `/subscriptions` | `Subscriptions` | `@/views/user/SubscriptionsView.vue` |
| 29 | `/purchase/redeem-shop` | `RedeemShop` | `@/views/user/RedeemShopView.vue` |
| 30 | `/purchase` | `PurchaseSubscription` | `@/views/user/PaymentView.vue` |
| 31 | `/orders` | `OrderList` | `@/views/user/UserOrdersView.vue` |
| 32 | `/payment/qrcode` | `PaymentQRCode` | `@/views/user/PaymentQRCodeView.vue` |
| 33 | `/payment/result` | `PaymentResult` | `@/views/user/PaymentResultView.vue` |
| 34 | `/payment/stripe` | `StripePayment` | `@/views/user/StripePaymentView.vue` |
| 35 | `/payment/airwallex` | `AirwallexPayment` | `@/views/user/AirwallexPaymentView.vue` |
| 36 | `/payment/stripe-popup` | `StripePopup` | `@/views/user/StripePopupView.vue` |
| 37 | `/custom/:id` | `CustomPage` | `@/views/user/CustomPageView.vue` |
| 38 | `/admin/dashboard` | `AdminDashboard` | `@/views/admin/DashboardView.vue` |
| 39 | `/admin/ops` | `AdminOps` | `@/views/admin/ops/OpsDashboard.vue` |
| 40 | `/admin/audit-logs` | `AdminAuditLogs` | `@/views/admin/AuditLogView.vue` |
| 41 | `/admin/ip-access-control` | `AdminIPAccessControl` | `@/views/admin/IPAccessControlView.vue` |
| 42 | `/admin/users` | `AdminUsers` | `@/views/admin/UsersView.vue` |
| 43 | `/admin/groups` | `AdminGroups` | `@/views/admin/GroupsView.vue` |
| 44 | `/admin/channels/pricing` | `AdminChannels` | `@/views/admin/ChannelsView.vue` |
| 45 | `/admin/channels/monitor` | `AdminChannelMonitor` | `@/views/admin/ChannelMonitorView.vue` |
| 46 | `/admin/quality-inspection` | `AdminQualityInspection` | `@/views/admin/QualityInspectionView.vue` |
| 47 | `/monitor` | `ChannelStatus` | `@/views/user/ChannelStatusView.vue` |
| 48 | `/admin/subscriptions` | `AdminSubscriptions` | `@/views/admin/SubscriptionsView.vue` |
| 49 | `/admin/accounts` | `AdminAccounts` | `@/views/admin/AccountsView.vue` |
| 50 | `/admin/plugins` | `AdminPlugins` | `@/views/admin/PluginsView.vue` |
| 51 | `/admin/announcements` | `AdminAnnouncements` | `@/views/admin/AnnouncementsView.vue` |
| 52 | `/admin/proxies` | `AdminProxies` | `@/views/admin/ProxiesView.vue` |
| 53 | `/admin/redeem` | `AdminRedeem` | `@/views/admin/RedeemView.vue` |
| 54 | `/admin/promo-codes` | `AdminPromoCodes` | `@/views/admin/PromoCodesView.vue` |
| 55 | `/admin/settings` | `AdminSettings` | `@/views/admin/SettingsView.vue` |
| 56 | `/admin/risk-control` | `AdminRiskControl` | `@/views/admin/RiskControlView.vue` |
| 57 | `/admin/prompt-audit` | `AdminPromptAudit` | `@/features/prompt-audit/PromptAuditView.vue` |
| 58 | `/admin/usage` | `AdminUsage` | `@/views/admin/UsageView.vue` |
| 59 | `/admin/affiliates/invites` | `AdminAffiliateInvites` | `@/views/admin/affiliates/AdminAffiliateInvitesView.vue` |
| 60 | `/admin/affiliates/rebates` | `AdminAffiliateRebates` | `@/views/admin/affiliates/AdminAffiliateRebatesView.vue` |
| 61 | `/admin/affiliates/transfers` | `AdminAffiliateTransfers` | `@/views/admin/affiliates/AdminAffiliateTransfersView.vue` |
| 62 | `/admin/orders/dashboard` | `AdminPaymentDashboard` | `@/views/admin/orders/AdminPaymentDashboardView.vue` |
| 63 | `/admin/orders` | `AdminOrders` | `@/views/admin/orders/AdminOrdersView.vue` |
| 64 | `/admin/orders/plans` | `AdminPaymentPlans` | `@/views/admin/orders/AdminPaymentPlansView.vue` |

## NotFound

| Path | Name | Component |
| --- | --- | --- |
| `/:pathMatch(.*)*` | `NotFound` | `@/views/NotFoundView.vue` |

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

按 `frontend/src/router/index.ts` 和 `frontend/src/utils/adminSupport.ts` 核对。别名保留访问 URL、query 和 hash，复用同一组件；单测 backend mode 回调白名单按路径判断的差异，不能自行放宽。图片旧入口用表中 mode 覆盖原 query，另测 hash 与历史前进后退。协助路由继承对应 self path 的 meta，再覆盖管理员权限。NotFound 未显式关闭鉴权。每条入口的功能域及任务见 `route-owners.md`。
