# Vue 与 React 单测差集 · 2026-12-15

## 2026-12-16 P0–P3 re-measurement

The React candidate now passes **309 files / 3,497 cases** in WSL2 Docker. V8
coverage is **55.95% statements, 48.09% branches, 47.29% functions and 59.43%
lines**; the executable bootstrap floor was raised to 55/48/47/59. Vue remains
at 502 files / 5,194 cases and 70.57% / 61.14% / 60.14% / 72.36%.

The title-based parity script reports **2,117 matched and passed, 3,077
unmapped Vue cases and 1,380 React-only cases**. It still exits 1. The improvement
is concentrated in the integration directory (278/308 title matches); ported
account creation/editing, Settings and admin suites intentionally use
requirement-oriented titles and additional boundary cases, so title mismatch is
not evidence that those behaviors are absent. The ledger records the reviewed
scenario coverage. Genuine remaining gaps outside the repaired batches include
AccountUsageCell, BulkEditAccountModal, KeyTestModal and other unported areas.
Strict parity acceptance therefore remains open.

The December 15 snapshot below is historical.

**尚未达到迁移验收条件。** r22 通过 271 个 React 测试文件、2,357 项用例。Vue 基线展开后有 502 个 Vitest 文件、5,194 项用例。按主目标和完整标题匹配，1,852 项匹配且通过，3,342 项仍未匹配，另有 505 项 React 用例未配对。相对[前次记录](unit-comparison-20261214.md)的 r11，React 增加 372 项，匹配增加 259 项。

## 统计方法

在 Colima Docker 内使用 Vue 展开清单、React 实际运行结果和[迁移清单](../../frontend-migration.json)，通过 [unitParity.mjs](../../frontend-react/scripts/unitParity.mjs) 对照。每个用例按源文件对应的主目标、完整套件和标题逐个消费。重复标题按次数计。脚本未将 `relatedTargets` 中的其他文件合并计数。未匹配原因包括场景未迁移、标题不同、场景拆分和映射尚未更新。标题匹配也要人工核对断言、错误路径及副作用。差集检查返回 1。

| Vue 源目录 | 文件 | 该文件全部标题匹配 | Vue 用例 | 匹配通过 | 未匹配 |
|---|---:|---:|---:|---:|---:|
| `__tests__` | 8 | 0 | 308 | 0 | 308 |
| `api` | 38 | 38 | 301 | 301 | 0 |
| `components` | 199 | 35 | 2290 | 465 | 1825 |
| `composables` | 31 | 4 | 224 | 51 | 173 |
| `constants` | 1 | 1 | 5 | 5 | 0 |
| `directives` | 1 | 1 | 4 | 4 | 0 |
| `features` | 18 | 5 | 112 | 32 | 80 |
| `i18n` | 12 | 12 | 119 | 119 | 0 |
| `router` | 6 | 6 | 75 | 75 | 0 |
| `stores` | 9 | 5 | 103 | 67 | 36 |
| `styles` | 8 | 8 | 111 | 111 | 0 |
| `utils` | 50 | 50 | 364 | 364 | 0 |
| `views` | 121 | 34 | 1178 | 258 | 920 |
| 合计 | 502 | 199 | 5,194 | 1,852 | 3,342 |

## 核对重点

- `HomeView.compact.spec.ts` 13 项、`BackupView.spec.ts` 6 项、`QualityInspectionView.spec.ts` 7 项、`MCPView.spec.ts` 8 项、`PendingOAuthCreateAccountForm.spec.ts` 12 项已匹配。自定义页两个文件 15 项、Airwallex 两个文件 5 项、Stripe 页面 10 项已匹配。授权配置、支付、备份、设置和计划写入均使用模拟接口。
- `SettingsView.spec.ts` 已匹配 7/74，`AccountUsageCell.spec.ts` 已匹配 21/115。账号切换、主动和被动读取乱序、移动端首屏、批量失败保留观察值和重试有回归测试。`LoginView.spec.ts` 6 项与 `RegisterView.spec.ts` 11 项仍未同名匹配，需要对照 React 认证测试逐项复核。
- 较大的缺口依次列于下表。来源为 `frontend/src/` 下的 Vue 测试，完整未匹配文件明细见文末。

| Vue 测试 | 匹配通过 | 未匹配 |
|---|---:|---:|
| `__tests__/integration/native-reauth-management.spec.ts` | 0 | 130 |
| `__tests__/integration/reauth-owner-generation.spec.ts` | 0 | 115 |
| `components/account/__tests__/EditAccountModal.spec.ts` | 0 | 104 |
| `components/account/__tests__/AccountUsageCell.spec.ts` | 21 | 94 |
| `components/account/__tests__/CreateAccountModal.spec.ts` | 0 | 81 |
| `components/admin/usage/__tests__/UsageTable.spec.ts` | 0 | 69 |
| `views/admin/__tests__/SettingsView.spec.ts` | 7 | 67 |
| `components/account/__tests__/BulkEditAccountModal.spec.ts` | 0 | 63 |
| `components/account/__tests__/EditAccountModal.grokUpstream.spec.ts` | 0 | 63 |
| `components/keys/__tests__/KeyTestModal.spec.ts` | 0 | 58 |
| `components/account/__tests__/GrokModelDiagnosticsPanel.spec.ts` | 0 | 57 |
| `components/account/__tests__/ModelWhitelistSelector.spec.ts` | 0 | 57 |
| `views/user/__tests__/KeysView.spec.ts` | 0 | 52 |
| `components/keys/__tests__/UseKeyModal.spec.ts` | 0 | 47 |
| `components/modelPlaza/__tests__/PlazaModelPricingTable.spec.ts` | 0 | 42 |
| `views/user/__tests__/PaymentView.spec.ts` | 0 | 40 |

## React 测试调整与依据

以下路径相对 `frontend-react/src/`。调整依据来自 Vue 组件、规范或已确认的例外。未将标题匹配直接当作业务通过。

| 既有测试 | 对照依据与调整 |
|---|---|
| `layout-tests/shell.spec.ts` 和 `e2e/runtime.spec.ts` | 公开设置区分正常响应和 503，增加配置失败后仍可登录、404 保持原 URL、重置参数缺失不提交和保留目的查询参数。原先开发服务器依赖的本地 8080 未启动，不能只检查空壳宽度。 |
| `features/public/__tests__/HomePage.spec.tsx` | 按 Vue `HomeView.vue` 和 `HomeView.compact.spec.ts` 验证内容优先级、角色入口、配置缓存、模型广场和默认首页。新增的断网用例暴露 React 误用法律页错误提示，已恢复默认首页和登录入口。 |
| `app/Onboarding.test.tsx` | Vue 引导目录区分管理端 17 步和用户端 6 步。验证跨路由、目标未出现、重播和清理，替换旧短流程预期。 |
| `features/user/__tests__/DashboardPage.test.tsx` | Vue 仪表盘使用日期范围、粒度与组合倒计时刷新，核对自动刷新和停止时机。 |
| `features/user/__tests__/RedeemPage.test.tsx` | Vue 兑换页区分提示与协助限制。核对具体文案、只读行为及禁止提交。 |
| `features/admin/__tests__/AccountParityPanels.spec.tsx` | 按 Vue 额度组件检查本地化文案、确认和忙态，保留失败重试幂等、只读和迟到结果断言。 |
| `components/account/__tests__/AccountUsageCell.test.tsx` | Vue 单元格必须接收账号。给原统计场景传入 Key 类型，删除隐式模拟账号。新增切换账号只读取一次、旧请求不得结束新请求、错误与零值区分。 |
| `features/admin/__tests__/PaymentPlansPage.structuredEditor.spec.tsx` | 对照套餐编辑器，订阅分组、分组限额和生成目录分别验证。区分空与零，限制提交字段并覆盖失败回滚。 |
| `features/admin-advanced/__tests__/SettingsPage.spec.tsx` | Vue `SettingsView.vue` 在超时配置变化时才提交该段。核对未变省略、清空、非法值、跨页签保存顺序和失败保留。另检查备份独立保存与草稿。 |
| `features/admin-advanced/__tests__/BackupPage.spec.tsx` | 删除重复的页面内备份客户端后改用 `api/admin/backup.ts`，保留原下载、运行状态、卸载和日期开关断言。另以集成测试核对实际请求路径、载荷、取消及分卷链接。 |
| `features/admin/__tests__/OpsPage.lifecycle.spec.tsx` | Vue `OpsDashboard.vue` 首次进入读取快照和高级设置，无 QPS 订阅。替换两个常驻连接的预期，检查无连接、刷新与卸载取消。独立 WebSocket 客户端测试保留。 |
| `features/admin/__tests__/QualityInspectionPage.spec.tsx` 及 `QualityInspectionPage.structuredEditor.spec.tsx` | 按 Vue `QualityInspectionView.vue` 核对启用中计划删除前确认和忙态、执行后自动选中历史、行内结果、每页 20 条、10 轮上限和跨页比较。 |
| `features/auth/__tests__/authPages.test.tsx` | Vue 待创建账号只用一个密码框。核对密码太短、失败保留、重复兑换防护。无效重置链接保留 React 禁用提交和重新申请的断言。 |
| `features/payment/__tests__/PaymentQRCodePage.spec.tsx` | jsdom 无可用绘图上下文。模拟二维码绘制并核对画布、原始值、宽度、边距和纠错等级，保留取消、过期与轮询断言。 |

## 文档与代码核对

- `docs/FRONTEND_TESTING.md` 原先要求评审前全部保持 pending，与 `frontend-migration.json` 和 `ledger.md` 对活跃任务的约定不一致。已统一为未开始 pending、推进中 in-progress。当前 1,279 个条目中 230 个推进中、1,049 个未开始，尚无已验收条目。39 个推进中的目标仍为规划路径，清单列出的测试和关联文件均已存在。
- `frontend-migration.json` 将初始化向导分在首页任务 5.13，`ledger.md` 将向导列入 5.12 并按此前实现标记完成。已把向导及测试映射回 5.12，因安装状态和 Vue 场景仍待核对，台账保持推进中。首页及测试归 5.13。
- 交接清单中的 `SettingsView.tsx`、`lib/vueCompat*`、旧侧栏、`ConsoleDataTable` 和重复质检页已由手写实现替换或删除。`docs/FRONTEND_ARCHITECTURE.md` 记录采用 `components/common/DataTable.tsx`、单侧栏、Ops 快照、批量用量、备份和 MCP 的实现。旧 `AdminUI`、`ListWorkspace` 仍有调用方。设置及账号、分组仍有简化区块。
- 交接任务 7.5 将 `AccountUsageCell.spec.ts` 记为 112 项。Vitest 实际展开 115 项，本地清单按展开数更正。交接 `6.2` 的连接报错来自 React 额外启动的连接，已按 Vue 快照行为修正。`frontend/pnpm-lock.yaml` 与 `frontend-react/pnpm-lock.yaml` 将 driver.js 分别锁定到 1.4.0 和 1.14.0，沿用现有锁文件，React 的 `styles/onboarding.css` 对齐引导样式，仍需逐步视觉复核。
- Vue `frontend/src/stores/announcements.ts` 重置会清除个人已弹标记，`frontend/src/stores/__tests__/announcements.support.spec.ts` 要求协助结束后恢复下一条。React `stores/announcements.ts` 保留个人已弹 ID 并隔离协助状态。Vue 生产树是只读对照，本次未改动。
- Vue 访客路由守卫及无效重置链接与 React 既有测试相冲突。按用户决定保留 React 行为，处理和测试位置见[迁移例外](../FRONTEND_MIGRATION.md#accepted-behavior-differences)。Vue 设置页 iframe 异常不属于复刻目标。

## 本地验证和限制

- Colima Docker 中 `lint:check`、`typecheck`、`check:i18n`（14 文件 125 项）、`test:run`（271 文件 2,357 项）、生产构建、`test:layout`（42 项）和 `test:e2e`（6 项）通过。语言用例包括在单测中。已部署到本地 8081，详见[路由对照](route-comparison-20261215.md)。
- 单测日志仍有 6 处本地 3000 端口连接被拒绝、41 处 React act 警告。此前布局和 E2E 的 Vite 日志分别有 6 和 5 处未模拟的公开设置请求连接容器内 8080 失败。补充配置成功、失败场景后最新两项浏览器日志均为 0 处连接被拒绝。单测仍需补齐测试隔离。上述测试与实际双站对照使用不同服务。
- 迁移清单、台账及原迁移计划的结构检查通过。默认 `parity_check.py` 仅读取 Git 已跟踪文件。候选树未跟踪，首次四类均报缺失。容器中通过隔离的临时索引和对象目录纳入 `frontend-react/src` 后重新对照，未改变仓库索引。路由 87/87、API 路径字面量 484/484、存储键 35/35 均无集合差异。语言叶子键 Vue 10,211，React 11,016，React 缺少的 Vue 键为 0，React 独有 805 项（含 adminConsole 740 项）。该静态检查返回 1，仍需逐项收敛。它与英中文案一致性检查口径不同，不能据此推断所有载荷、权限和存储行为一致。
- 跨页数据、所有业务状态、弹层和协助视图仍待复核，没有切换生产前端，也没有修改外部服务。

<details>
<summary>全部仍有未匹配项的 303 个 Vue 文件</summary>

| 相对路径 | 匹配通过 | 未匹配 |
|---|---:|---:|
| `__tests__/integration/data-import.spec.ts` | 0 | 6 |
| `__tests__/integration/native-reauth-management.spec.ts` | 0 | 130 |
| `__tests__/integration/navigation.spec.ts` | 0 | 10 |
| `__tests__/integration/oauth-proxy-generation.spec.ts` | 0 | 20 |
| `__tests__/integration/proxy-data-import.spec.ts` | 0 | 7 |
| `__tests__/integration/reauth-owner-generation.spec.ts` | 0 | 115 |
| `__tests__/integration/seven-provider-proxy-lifecycle.spec.ts` | 0 | 17 |
| `__tests__/integration/usage-reasoning-effort.spec.ts` | 0 | 3 |
| `components/__tests__/AliyunCaptchaWidget.spec.ts` | 0 | 7 |
| `components/__tests__/ApiKeyCreate.spec.ts` | 0 | 5 |
| `components/__tests__/Dashboard.spec.ts` | 0 | 5 |
| `components/__tests__/LoginForm.spec.ts` | 0 | 5 |
| `components/__tests__/TencentCaptchaGate.spec.ts` | 0 | 15 |
| `components/__tests__/TurnstileWidget.spec.ts` | 0 | 4 |
| `components/account/__tests__/AccountTestModal.spec.ts` | 0 | 2 |
| `components/account/__tests__/AccountUsageCell.spec.ts` | 21 | 94 |
| `components/account/__tests__/BulkEditAccountModal.spec.ts` | 0 | 63 |
| `components/account/__tests__/CNOAuthPanel.spec.ts` | 0 | 16 |
| `components/account/__tests__/CNProviderBalanceCell.spec.ts` | 0 | 7 |
| `components/account/__tests__/CNProviderQuotaCell.spec.ts` | 0 | 15 |
| `components/account/__tests__/ClaudeResetCreditsCell.spec.ts` | 0 | 29 |
| `components/account/__tests__/CodexCLICreateSettings.spec.ts` | 0 | 8 |
| `components/account/__tests__/CodexCLIEditor.spec.ts` | 0 | 30 |
| `components/account/__tests__/CreateAccountModal.grok.spec.ts` | 0 | 4 |
| `components/account/__tests__/CreateAccountModal.spec.ts` | 0 | 81 |
| `components/account/__tests__/EditAccountModal.codexCli.spec.ts` | 0 | 23 |
| `components/account/__tests__/EditAccountModal.grokMediaEligibility.spec.ts` | 0 | 3 |
| `components/account/__tests__/EditAccountModal.grokUpstream.spec.ts` | 0 | 63 |
| `components/account/__tests__/EditAccountModal.spec.ts` | 0 | 104 |
| `components/account/__tests__/GrokModelDiagnosticsPanel.spec.ts` | 0 | 57 |
| `components/account/__tests__/GrokQuotaProbeCell.spec.ts` | 0 | 1 |
| `components/account/__tests__/HeaderOverrideEditor.spec.ts` | 0 | 5 |
| `components/account/__tests__/IdentityRuntimeField.spec.ts` | 0 | 4 |
| `components/account/__tests__/ModelWhitelistSelector.spec.ts` | 0 | 57 |
| `components/account/__tests__/OllamaCloudUsageCell.spec.ts` | 0 | 10 |
| `components/account/__tests__/OllamaCloudUsageSettings.spec.ts` | 0 | 5 |
| `components/account/__tests__/OpenAIImageSizeTiersField.spec.ts` | 0 | 4 |
| `components/account/__tests__/OpenAIQuotaResetCell.spark_shadow.spec.ts` | 0 | 18 |
| `components/account/__tests__/OpenCodeGoProtocolRulesEditor.spec.ts` | 0 | 3 |
| `components/account/__tests__/OutboundIdentityEditor.spec.ts` | 0 | 38 |
| `components/account/__tests__/UpstreamRequestIdHeaderField.spec.ts` | 0 | 4 |
| `components/account/__tests__/UsageProgressBar.spec.ts` | 0 | 12 |
| `components/account/__tests__/ZhipuLinkPanel.spec.ts` | 0 | 9 |
| `components/account/__tests__/ZhipuStartPlanCell.spec.ts` | 0 | 11 |
| `components/account/__tests__/stepfun.spec.ts` | 0 | 9 |
| `components/admin/__tests__/ErrorPassthroughRulesModal.toggle.spec.ts` | 0 | 4 |
| `components/admin/__tests__/ImageTaskSettings.spec.ts` | 0 | 5 |
| `components/admin/account/__tests__/AccountActionMenu.position.spec.ts` | 0 | 10 |
| `components/admin/account/__tests__/AccountActionMenu.spark_shadow.spec.ts` | 0 | 11 |
| `components/admin/account/__tests__/AccountBulkActionsBar.spec.ts` | 0 | 1 |
| `components/admin/account/__tests__/AccountTestModal.spec.ts` | 0 | 16 |
| `components/admin/account/__tests__/ReAuthAccountModal.grok.spec.ts` | 0 | 4 |
| `components/admin/account/__tests__/ScheduledTestsPanel.results.spec.ts` | 0 | 4 |
| `components/admin/announcements/__tests__/AnnouncementReadStatusDialog.spec.ts` | 0 | 1 |
| `components/admin/channel/__tests__/ModelTagInput.keyboard.spec.ts` | 0 | 4 |
| `components/admin/channel/__tests__/PricingEntryCard.modelDefaultPrice.spec.ts` | 0 | 5 |
| `components/admin/channel/__tests__/PricingEntryCard.modelPricing.spec.ts` | 0 | 4 |
| `components/admin/channel/__tests__/PricingEntryCard.timePricing.spec.ts` | 0 | 16 |
| `components/admin/channel/__tests__/PricingEntryCard.ultrafastPricing.spec.ts` | 0 | 4 |
| `components/admin/channel/__tests__/TimePricingSection.spec.ts` | 0 | 11 |
| `components/admin/group/__tests__/BillingRatePolicyFields.spec.ts` | 0 | 7 |
| `components/admin/group/__tests__/CodexManifestAccountsField.spec.ts` | 0 | 4 |
| `components/admin/group/__tests__/GroupI18nField.spec.ts` | 0 | 10 |
| `components/admin/group/__tests__/GroupModal.cleanup.spec.ts` | 0 | 4 |
| `components/admin/group/__tests__/GroupModelRateFields.spec.ts` | 0 | 3 |
| `components/admin/group/__tests__/GroupModelRateLink.spec.ts` | 0 | 1 |
| `components/admin/group/__tests__/GroupRPMOverridesModal.edit.spec.ts` | 0 | 6 |
| `components/admin/group/__tests__/GroupRPMOverridesModal.requests.spec.ts` | 0 | 5 |
| `components/admin/group/__tests__/GroupRateMultipliersModal.edit.spec.ts` | 0 | 5 |
| `components/admin/group/__tests__/GroupRateMultipliersModal.requests.spec.ts` | 0 | 5 |
| `components/admin/group/__tests__/LongContextPolicyFields.spec.ts` | 0 | 4 |
| `components/admin/group/__tests__/ReasoningEffortPolicyFields.spec.ts` | 0 | 3 |
| `components/admin/monitor/MonitorActionsCell.spec.ts` | 0 | 6 |
| `components/admin/monitor/__tests__/MonitorAdvancedRequestConfig.stream.spec.ts` | 0 | 6 |
| `components/admin/monitor/__tests__/MonitorPrimaryModelCell.spec.ts` | 0 | 2 |
| `components/admin/monitor/__tests__/MonitorTemplateManagerDialog.requests.spec.ts` | 0 | 4 |
| `components/admin/payment/__tests__/AdminRefundDialog.balance.spec.ts` | 0 | 4 |
| `components/admin/payment/__tests__/orderCurrencyDisplay.spec.ts` | 0 | 4 |
| `components/admin/settings/__tests__/AdminAccessKeysSettings.i18n.spec.ts` | 0 | 4 |
| `components/admin/settings/__tests__/AdminAccessKeysSettings.spec.ts` | 0 | 16 |
| `components/admin/settings/__tests__/RegistrationEmailBlacklistEditor.spec.ts` | 0 | 8 |
| `components/admin/subscription/__tests__/BulkSubscriptionActionDialog.spec.ts` | 0 | 20 |
| `components/admin/usage/__tests__/ClientDisconnectEventsPanel.spec.ts` | 0 | 6 |
| `components/admin/usage/__tests__/UsageCleanupDialog.spec.ts` | 0 | 3 |
| `components/admin/usage/__tests__/UsageFilters.spec.ts` | 0 | 16 |
| `components/admin/usage/__tests__/UsageStatsCards.spec.ts` | 0 | 2 |
| `components/admin/usage/__tests__/UsageTable.spec.ts` | 0 | 69 |
| `components/admin/usage/__tests__/UserTokenRanking.spec.ts` | 0 | 2 |
| `components/admin/user/__tests__/BulkEditUserModal.spec.ts` | 0 | 9 |
| `components/admin/user/__tests__/UserEditModal.spec.ts` | 0 | 2 |
| `components/admin/user/__tests__/UserPlatformQuotaModal.spec.ts` | 0 | 32 |
| `components/channels/__tests__/AvailableChannelsTable.spec.ts` | 0 | 7 |
| `components/channels/__tests__/CatalogPriceDetails.spec.ts` | 0 | 5 |
| `components/channels/__tests__/CatalogQuoteDetails.spec.ts` | 0 | 12 |
| `components/channels/__tests__/SupportedModelChip.spec.ts` | 0 | 1 |
| `components/charts/__tests__/ChartTooltipAppearance.spec.ts` | 0 | 4 |
| `components/charts/__tests__/DistributionBreakdown.spec.ts` | 0 | 12 |
| `components/charts/__tests__/DistributionRecordCards.spec.ts` | 0 | 6 |
| `components/charts/__tests__/GroupDistributionChart.spec.ts` | 0 | 3 |
| `components/charts/__tests__/GroupEndpointDistributionCard.spec.ts` | 0 | 1 |
| `components/charts/__tests__/ModelDistributionChart.spec.ts` | 0 | 4 |
| `components/charts/__tests__/TokenUsageTrend.spec.ts` | 0 | 1 |
| `components/common/__tests__/ActionMenu.spec.ts` | 0 | 5 |
| `components/common/__tests__/AutoRefreshButton.spec.ts` | 0 | 1 |
| `components/common/__tests__/BaseDialog.escape.spec.ts` | 0 | 3 |
| `components/common/__tests__/BaseDialog.ids.spec.ts` | 0 | 2 |
| `components/common/__tests__/BaseDialog.spec.ts` | 0 | 4 |
| `components/common/__tests__/CheckboxDropdown.spec.ts` | 0 | 6 |
| `components/common/__tests__/ConfirmDialog.spec.ts` | 0 | 2 |
| `components/common/__tests__/DataTable.spec.ts` | 0 | 19 |
| `components/common/__tests__/DataTable.user-layout.spec.ts` | 0 | 3 |
| `components/common/__tests__/DateTimePicker.spec.ts` | 0 | 16 |
| `components/common/__tests__/GroupOptionItem.spec.ts` | 0 | 1 |
| `components/common/__tests__/GroupSelector.spec.ts` | 0 | 3 |
| `components/common/__tests__/HelpTooltip.spec.ts` | 0 | 9 |
| `components/common/__tests__/IpGeoBatchToolbar.spec.ts` | 0 | 3 |
| `components/common/__tests__/IpGeoCell.spec.ts` | 0 | 6 |
| `components/common/__tests__/LocaleSwitcher.spec.ts` | 0 | 2 |
| `components/common/__tests__/MonitorQuotaView.spec.ts` | 0 | 8 |
| `components/common/__tests__/NavigationProgress.spec.ts` | 0 | 5 |
| `components/common/__tests__/Pagination.jump.spec.ts` | 0 | 5 |
| `components/common/__tests__/Pagination.modes.spec.ts` | 0 | 5 |
| `components/common/__tests__/ProxySelector.testing.spec.ts` | 0 | 6 |
| `components/common/__tests__/SearchableSelect.spec.ts` | 0 | 18 |
| `components/common/__tests__/Select.ime.spec.ts` | 0 | 4 |
| `components/common/__tests__/Select.spec.ts` | 0 | 12 |
| `components/common/__tests__/TitleTooltip.spec.ts` | 0 | 10 |
| `components/common/__tests__/Toggle.spec.ts` | 0 | 4 |
| `components/common/__tests__/VersionBadge.spec.ts` | 5 | 1 |
| `components/common/__tests__/WorkspaceTabs.spec.ts` | 0 | 3 |
| `components/common/__tests__/disabledSelectors.spec.ts` | 0 | 2 |
| `components/keys/__tests__/BulkEditKeysModal.spec.ts` | 0 | 12 |
| `components/keys/__tests__/EndpointPopover.spec.ts` | 0 | 2 |
| `components/keys/__tests__/GroupRateSummary.spec.ts` | 0 | 3 |
| `components/keys/__tests__/KeyTestModal.spec.ts` | 0 | 58 |
| `components/keys/__tests__/NativeAccessFields.spec.ts` | 0 | 6 |
| `components/keys/__tests__/UseKeyModal.spec.ts` | 0 | 47 |
| `components/layout/__tests__/AppHeader.responsive.spec.ts` | 2 | 2 |
| `components/layout/__tests__/AppSidebar.monitor-visibility.spec.ts` | 1 | 3 |
| `components/layout/__tests__/AppSidebar.spec.ts` | 10 | 6 |
| `components/modelPlaza/__tests__/ModelPlazaContent.spec.ts` | 0 | 5 |
| `components/modelPlaza/__tests__/PlazaFilterBar.spec.ts` | 0 | 3 |
| `components/modelPlaza/__tests__/PlazaGroupSection.spec.ts` | 0 | 7 |
| `components/modelPlaza/__tests__/PlazaModelCardDetail.spec.ts` | 0 | 7 |
| `components/modelPlaza/__tests__/PlazaModelPricingTable.spec.ts` | 0 | 42 |
| `components/payment/__tests__/AmountInput.spec.ts` | 0 | 11 |
| `components/payment/__tests__/PaymentMethodSelector.spec.ts` | 0 | 3 |
| `components/payment/__tests__/PaymentProviderDialog.spec.ts` | 0 | 19 |
| `components/payment/__tests__/PaymentQRDialog.spec.ts` | 0 | 1 |
| `components/payment/__tests__/PaymentStatusPanel.spec.ts` | 0 | 8 |
| `components/payment/__tests__/PlanModelCatalog.spec.ts` | 0 | 6 |
| `components/payment/__tests__/SubscriptionPlanCard.spec.ts` | 0 | 29 |
| `components/payment/__tests__/paymentCountdown.spec.ts` | 0 | 9 |
| `components/user/__tests__/MonitorCard.quota.spec.ts` | 0 | 5 |
| `components/user/__tests__/MonitorDetailDialog.spec.ts` | 0 | 1 |
| `components/user/__tests__/MonitorTiming.spec.ts` | 0 | 3 |
| `components/user/__tests__/PlatformUsageBreakdown.spec.ts` | 0 | 2 |
| `components/user/__tests__/UserCardScroll.spec.ts` | 0 | 2 |
| `components/user/__tests__/UserDashboardStats.spec.ts` | 0 | 1 |
| `components/user/__tests__/UserErrorRequestsTable.workspace.spec.ts` | 0 | 3 |
| `components/user/__tests__/UserPlatformQuotaCell.spec.ts` | 0 | 5 |
| `components/user/dashboard/__tests__/UserDashboardStats.spec.ts` | 0 | 12 |
| `components/user/profile/__tests__/ProfileAvatarCard.spec.ts` | 0 | 4 |
| `components/user/profile/__tests__/ProfileBalanceNotifyCard.spec.ts` | 0 | 9 |
| `components/user/profile/__tests__/ProfileEditForm.draft.spec.ts` | 0 | 4 |
| `components/user/profile/__tests__/ProfileEditForm.spec.ts` | 0 | 3 |
| `components/user/profile/__tests__/ProfileIdentityBindingsSection.spec.ts` | 0 | 28 |
| `components/user/profile/__tests__/ProfileInfoCard.spec.ts` | 0 | 6 |
| `components/user/profile/__tests__/ProfilePasswordForm.spec.ts` | 0 | 4 |
| `components/user/profile/__tests__/Totp.errors.spec.ts` | 0 | 11 |
| `components/user/profile/__tests__/TotpSetupModal.inputs.spec.ts` | 0 | 3 |
| `components/user/profile/__tests__/totp-timer-cleanup.spec.ts` | 0 | 4 |
| `composables/__tests__/useAnchoredDropdown.spec.ts` | 0 | 2 |
| `composables/__tests__/useAntigravityOAuth.spec.ts` | 0 | 6 |
| `composables/__tests__/useAsyncImageAccess.spec.ts` | 0 | 5 |
| `composables/__tests__/useAutoRefresh.spec.ts` | 0 | 7 |
| `composables/__tests__/useCNOAuth.spec.ts` | 0 | 5 |
| `composables/__tests__/useClipboard.spec.ts` | 0 | 10 |
| `composables/__tests__/useConsoleAppearance.spec.ts` | 0 | 7 |
| `composables/__tests__/useDialogFocus.spec.ts` | 0 | 5 |
| `composables/__tests__/useDocumentDarkMode.spec.ts` | 0 | 1 |
| `composables/__tests__/useForm.spec.ts` | 0 | 7 |
| `composables/__tests__/useGeminiOAuth.errors.spec.ts` | 0 | 5 |
| `composables/__tests__/useGrokOAuth.spec.ts` | 0 | 2 |
| `composables/__tests__/useGroupRateQuotes.spec.ts` | 0 | 2 |
| `composables/__tests__/useImageTaskModes.spec.ts` | 0 | 3 |
| `composables/__tests__/useKeyedDebouncedSearch.spec.ts` | 0 | 3 |
| `composables/__tests__/useNavigationLoading.spec.ts` | 0 | 11 |
| `composables/__tests__/useOpenAIOAuth.spec.ts` | 0 | 4 |
| `composables/__tests__/usePollingBudget.spec.ts` | 0 | 3 |
| `composables/__tests__/useProductAppearance.spec.ts` | 0 | 1 |
| `composables/__tests__/useQuoteRefresh.spec.ts` | 0 | 2 |
| `composables/__tests__/useRoutePrefetch.spec.ts` | 0 | 15 |
| `composables/__tests__/useStaticTableHeaders.spec.ts` | 0 | 21 |
| `composables/__tests__/useStepUp.spec.ts` | 0 | 11 |
| `composables/__tests__/useSwipeSelect.spec.ts` | 0 | 5 |
| `composables/__tests__/useTableLoader.spec.ts` | 0 | 13 |
| `composables/__tests__/useUserView.spec.ts` | 0 | 1 |
| `composables/__tests__/useZhipuOAuth.spec.ts` | 0 | 16 |
| `features/channel-monitor-v2/__tests__/FilterMultiSelect.spec.ts` | 0 | 2 |
| `features/channel-monitor-v2/__tests__/MetricCell.spec.ts` | 0 | 4 |
| `features/channel-monitor-v2/__tests__/MonitorModelPicker.spec.ts` | 0 | 4 |
| `features/channel-monitor-v2/__tests__/MonitorPlatformManager.spec.ts` | 0 | 6 |
| `features/channel-monitor-v2/__tests__/MonitorPlatformManager.tooltips.spec.ts` | 0 | 3 |
| `features/channel-monitor-v2/__tests__/MonitorSettingsPanel.spec.ts` | 0 | 5 |
| `features/channel-monitor-v2/__tests__/RelayPulseMatrix.spec.ts` | 0 | 17 |
| `features/channel-monitor-v2/__tests__/designSystem.structure.spec.ts` | 0 | 8 |
| `features/channel-monitor-v3/__tests__/StatusSettingsPanel.spec.ts` | 0 | 4 |
| `features/prompt-audit/__tests__/EventWorkspace.spec.ts` | 0 | 1 |
| `features/prompt-audit/__tests__/PromptAuditView.spec.ts` | 0 | 10 |
| `features/prompt-audit/__tests__/components.spec.ts` | 0 | 13 |
| `features/prompt-audit/__tests__/integrationSurface.spec.ts` | 0 | 3 |
| `stores/__tests__/announcements.support.spec.ts` | 1 | 3 |
| `stores/__tests__/app.spec.ts` | 36 | 4 |
| `stores/__tests__/auth.spec.ts` | 0 | 25 |
| `stores/__tests__/payment.config.spec.ts` | 0 | 4 |
| `views/__tests__/KeyUsageView.spec.ts` | 0 | 5 |
| `views/admin/__tests__/AccountsView.lite.spec.ts` | 3 | 17 |
| `views/admin/__tests__/AccountsView.oauthOwner.spec.ts` | 0 | 3 |
| `views/admin/__tests__/AccountsView.schedulerScore.spec.ts` | 0 | 5 |
| `views/admin/__tests__/AccountsView.selectAllResults.spec.ts` | 0 | 5 |
| `views/admin/__tests__/AccountsView.sparkShadow.spec.ts` | 2 | 8 |
| `views/admin/__tests__/ChannelMonitorView.checkModeBadge.spec.ts` | 0 | 3 |
| `views/admin/__tests__/ChannelMonitorView.duplicate.spec.ts` | 0 | 8 |
| `views/admin/__tests__/ChannelMonitorView.grok.spec.ts` | 0 | 2 |
| `views/admin/__tests__/ChannelsView.bedrockCompat.spec.ts` | 0 | 5 |
| `views/admin/__tests__/ChannelsView.modelSync.spec.ts` | 0 | 7 |
| `views/admin/__tests__/ChannelsView.pricing-sync.spec.ts` | 0 | 14 |
| `views/admin/__tests__/ChannelsView.webSearchEmulation.spec.ts` | 0 | 12 |
| `views/admin/__tests__/DashboardView.spec.ts` | 0 | 5 |
| `views/admin/__tests__/GroupsView.codexManifest.spec.ts` | 0 | 9 |
| `views/admin/__tests__/GroupsView.duplicate.spec.ts` | 0 | 34 |
| `views/admin/__tests__/GroupsView.openaiForcedTier.spec.ts` | 0 | 7 |
| `views/admin/__tests__/IPAccessControlView.spec.ts` | 0 | 20 |
| `views/admin/__tests__/MonitorFormDialog.accountSelector.spec.ts` | 0 | 11 |
| `views/admin/__tests__/PluginsView.spec.ts` | 0 | 12 |
| `views/admin/__tests__/ProxiesView.credentials.spec.ts` | 0 | 4 |
| `views/admin/__tests__/ProxiesView.filters.spec.ts` | 0 | 6 |
| `views/admin/__tests__/ProxiesView.ipv6.spec.ts` | 0 | 12 |
| `views/admin/__tests__/ProxiesView.probe-owner.spec.ts` | 0 | 12 |
| `views/admin/__tests__/RedeemView.batchUpdate.spec.ts` | 0 | 4 |
| `views/admin/__tests__/RiskControlView.spec.ts` | 0 | 7 |
| `views/admin/__tests__/SettingsView.spec.ts` | 7 | 67 |
| `views/admin/__tests__/SubscriptionsView.adjustAndReset.spec.ts` | 0 | 19 |
| `views/admin/__tests__/SubscriptionsView.bulkActions.spec.ts` | 0 | 4 |
| `views/admin/__tests__/SubscriptionsView.userUsageLink.spec.ts` | 0 | 6 |
| `views/admin/__tests__/UsageView.spec.ts` | 0 | 25 |
| `views/admin/__tests__/groupModelAllowlistLayout.spec.ts` | 0 | 2 |
| `views/admin/__tests__/platformFilterCatalogUsage.spec.ts` | 0 | 3 |
| `views/admin/ops/__tests__/OpsDashboard.workspace.spec.ts` | 0 | 3 |
| `views/admin/ops/components/__tests__/OpsAlertEventsCard.pagination.spec.ts` | 0 | 5 |
| `views/admin/ops/components/__tests__/OpsAlertRulesCard.duration.spec.ts` | 0 | 3 |
| `views/admin/ops/components/__tests__/OpsDashboardHeader.spec.ts` | 0 | 5 |
| `views/admin/ops/components/__tests__/OpsDashboardHeader.timezone.spec.ts` | 0 | 3 |
| `views/admin/ops/components/__tests__/OpsErrorDetailModal.spec.ts` | 0 | 6 |
| `views/admin/ops/components/__tests__/OpsErrorLogTable.spec.ts` | 0 | 8 |
| `views/admin/ops/components/__tests__/OpsErrorScopeCharts.spec.ts` | 0 | 3 |
| `views/admin/ops/components/__tests__/OpsOpenAITokenStatsCard.spec.ts` | 0 | 8 |
| `views/admin/ops/components/__tests__/OpsRequestDetailsModal.spec.ts` | 0 | 7 |
| `views/admin/ops/components/__tests__/OpsSettingsDialog.loading.spec.ts` | 0 | 3 |
| `views/admin/ops/components/__tests__/OpsSystemLogTable.spec.ts` | 0 | 4 |
| `views/admin/orders/__tests__/AdminOrdersView.workspace.spec.ts` | 0 | 3 |
| `views/admin/orders/__tests__/AdminPaymentDashboardView.spec.ts` | 0 | 1 |
| `views/admin/orders/__tests__/AdminPaymentPlansView.spec.ts` | 0 | 9 |
| `views/admin/orders/__tests__/PlanEditDialog.spec.ts` | 0 | 3 |
| `views/admin/settings/OutboundIdentitySettings.spec.ts` | 0 | 24 |
| `views/admin/settings/__tests__/CodexCLIRuntimeSettings.spec.ts` | 0 | 28 |
| `views/admin/settings/__tests__/OpenAIFastPolicyUserSelector.spec.ts` | 0 | 3 |
| `views/admin/settings/__tests__/PlatformPricingFallbackSettings.spec.ts` | 0 | 9 |
| `views/admin/support/__tests__/AdminSupportView.spec.ts` | 0 | 4 |
| `views/auth/__tests__/EmailVerifyView.spec.ts` | 0 | 16 |
| `views/auth/__tests__/LinuxDoCallbackView.spec.ts` | 0 | 17 |
| `views/auth/__tests__/LoginView.spec.ts` | 0 | 6 |
| `views/auth/__tests__/MCPLoginRedirect.spec.ts` | 0 | 8 |
| `views/auth/__tests__/MCPOAuthAuthorizeView.spec.ts` | 0 | 23 |
| `views/auth/__tests__/OAuthCallbackView.spec.ts` | 0 | 6 |
| `views/auth/__tests__/OidcCallbackView.spec.ts` | 0 | 15 |
| `views/auth/__tests__/RegisterView.spec.ts` | 0 | 11 |
| `views/auth/__tests__/TencentCaptchaActionGate.spec.ts` | 0 | 7 |
| `views/auth/__tests__/TencentCaptchaForgotPassword.spec.ts` | 0 | 2 |
| `views/auth/__tests__/WechatCallbackView.spec.ts` | 0 | 25 |
| `views/auth/__tests__/WechatPaymentCallbackView.spec.ts` | 0 | 3 |
| `views/setup/__tests__/SetupWizardView.spec.ts` | 0 | 13 |
| `views/user/__tests__/AffiliateView.spec.ts` | 0 | 7 |
| `views/user/__tests__/AsyncImageView.spec.ts` | 0 | 31 |
| `views/user/__tests__/AvailableChannelsView.spec.ts` | 35 | 2 |
| `views/user/__tests__/ChannelStatusV1View.details.spec.ts` | 0 | 6 |
| `views/user/__tests__/ChannelStatusV1View.refresh.spec.ts` | 0 | 3 |
| `views/user/__tests__/ChannelStatusV2View.matrix.spec.ts` | 0 | 4 |
| `views/user/__tests__/ChannelStatusV3View.spec.ts` | 0 | 28 |
| `views/user/__tests__/ChannelStatusView.mode.spec.ts` | 0 | 15 |
| `views/user/__tests__/DashboardView.workspace.spec.ts` | 0 | 1 |
| `views/user/__tests__/KeysView.spec.ts` | 0 | 52 |
| `views/user/__tests__/PaymentResultView.spec.ts` | 0 | 14 |
| `views/user/__tests__/PaymentView.spec.ts` | 0 | 40 |
| `views/user/__tests__/ProfileView.spec.ts` | 0 | 1 |
| `views/user/__tests__/RedeemOrderPresentation.spec.ts` | 0 | 3 |
| `views/user/__tests__/RedeemShopView.spec.ts` | 0 | 3 |
| `views/user/__tests__/RedeemView.errors.spec.ts` | 0 | 8 |
| `views/user/__tests__/RedeemView.spec.ts` | 0 | 11 |
| `views/user/__tests__/SubscriptionsView.spec.ts` | 0 | 6 |
| `views/user/__tests__/UsageView.spec.ts` | 0 | 24 |
| `views/user/__tests__/stripeLazyLoading.spec.ts` | 0 | 4 |

</details>
