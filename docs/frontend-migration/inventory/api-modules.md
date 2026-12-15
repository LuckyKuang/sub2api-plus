# API 与网络模块清单

- `frontend/src/api/` 生产模块：74
- `frontend/src/features/` API 模块：1
- API 模块合计：75（含聚合导出，非 endpoint 数）
- API 测试文件：38

## 模块之外的直接请求（另计）

- `frontend/src/utils/adminSupportContext.ts`：协助视角图片/资源读取与只读保护。
- `frontend/src/utils/ipGeoLookup.ts`：IP 地理外部查询与缓存。

- `frontend/src/views/KeyUsageView.vue` 公开用量查询。
- `frontend/src/views/user/CustomPageView.vue` 页面 Markdown 与相对图片。
- `frontend/src/views/user/StripePopupView.vue` 订单状态轮询。
- `frontend/src/views/setup/SetupWizardView.vue` 安装状态探测。
- `frontend/src/components/common/VersionBadge.vue` 重启后的健康检查。
- `frontend/src/components/account/AccountTestModal.vue` 和 `frontend/src/components/admin/account/AccountTestModal.vue` 账号测试流，分别核对调用方与可达性。
- `frontend/src/components/keys/KeyTestModal.vue` 非流式网关请求。
- `frontend/vite.config.ts` 开发期公开配置请求，与运行时 API 分开验证。

以 `api/url.ts` 的 API base 与 gateway origin 为界，另测 setup client、直接 Axios 刷新、Ops WS、SDK 和 iframe。逐调用点记录 method、路径模板、query、header、credentials、body、响应/错误、timeout、重试、取消及旁路原因。禁止把控制台 token 发送到外部查询或无关网关。

## API 模块

- `frontend/src/api/admin/accounts.ts`
- `frontend/src/api/admin/adminAccessKeys.ts`
- `frontend/src/api/admin/affiliates.ts`
- `frontend/src/api/admin/announcements.ts`
- `frontend/src/api/admin/antigravity.ts`
- `frontend/src/api/admin/apiKeySummary.ts`
- `frontend/src/api/admin/apiKeys.ts`
- `frontend/src/api/admin/appearance.ts`
- `frontend/src/api/admin/audit.ts`
- `frontend/src/api/admin/backup.ts`
- `frontend/src/api/admin/channelMonitor.ts`
- `frontend/src/api/admin/channelMonitorTemplate.ts`
- `frontend/src/api/admin/channels.ts`
- `frontend/src/api/admin/claudeResetCredits.ts`
- `frontend/src/api/admin/cnOAuth.ts`
- `frontend/src/api/admin/cnProviders.ts`
- `frontend/src/api/admin/codexCli.ts`
- `frontend/src/api/admin/codexCliRuntime.ts`
- `frontend/src/api/admin/compliance.ts`
- `frontend/src/api/admin/dashboard.ts`
- `frontend/src/api/admin/dataManagement.ts`
- `frontend/src/api/admin/errorPassthrough.ts`
- `frontend/src/api/admin/gemini.ts`
- `frontend/src/api/admin/grok.ts`
- `frontend/src/api/admin/groups.ts`
- `frontend/src/api/admin/index.ts`
- `frontend/src/api/admin/ipAccessControl.ts`
- `frontend/src/api/admin/ops.ts`
- `frontend/src/api/admin/outboundIdentity.ts`
- `frontend/src/api/admin/payment.ts`
- `frontend/src/api/admin/plugins.ts`
- `frontend/src/api/admin/promo.ts`
- `frontend/src/api/admin/proxies.ts`
- `frontend/src/api/admin/qualityInspection.ts`
- `frontend/src/api/admin/redeem.ts`
- `frontend/src/api/admin/riskControl.ts`
- `frontend/src/api/admin/scheduledTests.ts`
- `frontend/src/api/admin/settings.ts`
- `frontend/src/api/admin/subscriptions.ts`
- `frontend/src/api/admin/supportView.ts`
- `frontend/src/api/admin/system.ts`
- `frontend/src/api/admin/tlsFingerprintProfile.ts`
- `frontend/src/api/admin/usage.ts`
- `frontend/src/api/admin/userAttributes.ts`
- `frontend/src/api/admin/users.ts`
- `frontend/src/api/admin/zhipu.ts`
- `frontend/src/api/adminUIRequest.ts`
- `frontend/src/api/announcements.ts`
- `frontend/src/api/asyncImage.ts`
- `frontend/src/api/auth.ts`
- `frontend/src/api/batchImage.ts`
- `frontend/src/api/channelMonitor.ts`
- `frontend/src/api/channelMonitorV2.ts`
- `frontend/src/api/channelMonitorV3.ts`
- `frontend/src/api/channels.ts`
- `frontend/src/api/client.ts`
- `frontend/src/api/codex.ts`
- `frontend/src/api/groups.ts`
- `frontend/src/api/imageTasks.ts`
- `frontend/src/api/index.ts`
- `frontend/src/api/keyTest.ts`
- `frontend/src/api/keys.ts`
- `frontend/src/api/mcp.ts`
- `frontend/src/api/modelPlaza.ts`
- `frontend/src/api/passkey.ts`
- `frontend/src/api/payment.ts`
- `frontend/src/api/redeem.ts`
- `frontend/src/api/setup.ts`
- `frontend/src/api/subscriptions.ts`
- `frontend/src/api/tokenRefresh.ts`
- `frontend/src/api/totp.ts`
- `frontend/src/api/url.ts`
- `frontend/src/api/usage.ts`
- `frontend/src/api/user.ts`
- `frontend/src/features/prompt-audit/api.ts`
