# 模块到功能域映射清单

本文件防止“页面级任务完成，但页面内嵌功能遗漏”。本表按功能域关联 `route-owners.md` 的任务，聚焦易漏的嵌入功能。每个模块在 0.8 分配唯一 ownerTask，完成时须有目标、测试和证据。

| 功能域 | 必须迁移的子功能 | 主要 Vue/TS 模块 | API 模块 | 验收要求 |
| --- | --- | --- | --- | --- |
| F19 账号管理 | 账号列表、创建、编辑、批量编辑 | `AccountsView.vue`、`CreateAccountModal.vue`、`EditAccountModal.vue`、`BulkEditAccountModal.vue` | `admin/accounts.ts` | CRUD、批量、迟到隔离、部分成功 |
| F19 账号管理 | 七供应商 OAuth 与 native reauth | `use*OAuth.ts`、`CNOAuthPanel.vue`、`ZhipuLinkPanel.vue` | `admin/cnOAuth.ts`、`admin/zhipu.ts`、`admin/grok.ts`、`admin/gemini.ts`、`admin/antigravity.ts` | owner、同账号替换、关闭/卸载、迟到回调 |
| F19 账号管理 | Codex CLI 账号与 runtime | `CodexCLIEditor.vue`、`CodexCLICreateSettings.vue`、`CodexCLIRuntimeSettings.vue` | `admin/codexCli.ts`、`admin/codexCliRuntime.ts`、`codex.ts` | secret 保留/替换/清除、版本手动、identity 不被覆写 |
| F19 账号管理 | TLS 指纹配置 | `TLSFingerprintProfilesModal.vue` | `admin/tlsFingerprintProfile.ts` | YAML 解析、eligible 平台、删除确认 |
| F19 账号管理 | 错误透传规则 | `ErrorPassthroughRulesModal.vue` | `admin/errorPassthrough.ts` | 条件校验、优先级、启用状态、并发点击 |
| F19 账号管理 | 定时测试 | `ScheduledTestsPanel.vue` | `admin/scheduledTests.ts` | cron、max results、自动恢复、结果迟到隔离 |
| F19 账号管理 | Claude 重置次数 | `ClaudeResetCreditsCell.vue` | `admin/claudeResetCredits.ts` | 幂等键、冷却、未知结果、确认文案 |
| F19 账号管理 | Grok 模型诊断 | `GrokModelDiagnosticsPanel.vue` | `admin/grok.ts` | 当前端点与历史目录分离、失败保留旧数据 |
| F20 用户管理 | 用户 CRUD、余额、状态、详情 | `UsersView.vue`、`UserEditModal.vue` | `admin/users.ts` | 权限、step-up、失败保留 |
| F20 用户管理 | 用户属性 | `UserAttributesConfigModal.vue`、`UserAttributeForm.vue` | `admin/userAttributes.ts` | 动态字段、批量读取、取消、只读协助视角 |
| F20 用户管理 | 用户 API Key 摘要 | `UserApiKeysModal.vue` | `admin/apiKeySummary.ts`、`admin/apiKeys.ts` | 分页、脱敏、协助视角 |
| F21 分组管理 | 分组 CRUD、拖拽排序、RPM overrides、复合分组 | `GroupsView.vue` | `admin/groups.ts` | 排序保存、并发、失败回滚 |
| F22 通道管理 | 通道 CRUD、模型、价格、测试 | `ChannelsView.vue`、`PricingEntryCard.vue` | `admin/channels.ts` | 价格保留、未知字段、批量测试 |
| F22 通道管理 | 通道监控与模板 | `ChannelMonitorView.vue`、`MonitorFormDialog.vue` | `admin/channelMonitor.ts`、`admin/channelMonitorTemplate.ts` | 重复配置、账号选择、迟到结果 |
| F21 分组管理 | Composite 策略与报价 | `GroupsView.vue`、`KeysView.vue` | `admin/groups.ts`、`groups.ts` | 7.15 负责费率、版本冲突与草稿；6.6 负责四个选组入口 |
| F23 订阅/订单/推广 | 订阅、批量操作 | `SubscriptionsView.vue`、`BulkSubscriptionActionDialog.vue` | `admin/subscriptions.ts` | 批量结果、部分成功、分页 |
| F23 订阅/订单/推广 | 订单、套餐、收入 | `AdminOrdersView.vue`、`AdminPaymentPlansView.vue`、`AdminPaymentDashboardView.vue` | `admin/payment.ts` | 图表、筛选、编辑、导出 |
| F23 订阅/订单/推广 | 邀请、返佣、转账 | `AdminAffiliateInvitesView.vue`、`AdminAffiliateRebatesView.vue`、`AdminAffiliateTransfersView.vue` | `admin/affiliates.ts` | 记录表、筛选、状态、失败保留 |
| F24 用量与审计 | 用量、导出、审计日志、IP 地理 | `UsageView.vue`、`AuditLogView.vue` | `admin/usage.ts`、`admin/audit.ts`、`utils/ipGeoLookup.ts` | XLSX 安全、取消、缓存、外部查询失败降级 |
| F25 插件 | 上传、启用、配置、UI bridge | `PluginsView.vue` | `admin/plugins.ts` | sandbox、origin/source、超时、导航失效 |
| F26 公告 | 管理、已读、弹窗 | `AnnouncementsView.vue`、`AnnouncementReadStatusDialog.vue` | `admin/announcements.ts`、`announcements.ts` | 协助视角隔离、标记已读 |
| F27 系统设置 | 站点、认证、支付、邮件、外观 | `SettingsView.vue`、`AppearanceSettingsCard.vue`、`EmailTemplateEditor.vue` | `admin/settings.ts`、`admin/appearance.ts` | 分区保存、未知字段保留、失败保留 |
| F27 系统设置 | 管理员访问密钥 | `AdminAccessKeysSettings.vue` | `admin/adminAccessKeys.ts` | 权限规则、full access 确认、secret 仅显示一次 |
| F27 系统设置 | 出站身份 | `OutboundIdentitySettings.vue`、`OutboundIdentityEditor.vue` | `admin/outboundIdentity.ts` | 身份优先级、保留未展示字段、版本-only 更新 |
| F27 系统设置 | OpenAI Fast 策略与价格回退 | `OpenAIFastPolicyUserSelector.vue`、`PlatformPricingFallbackSettings.vue` | `admin/settings.ts` | 用户选择、价格回退、未知字段 |
| F27 系统设置 | Codex CLI runtime | `CodexCLIRuntimeSettings.vue` | `admin/codexCliRuntime.ts` | 不自动安装、不自动检查最新版、失败保留旧状态 |
| F27 系统设置 | 图片任务独立设置 | `ImageTaskSettings.vue` | `imageTasks.ts` | 8.9.8 开关分别确认、并发失败不互相覆盖、存储密钥保护 |
| F30 备份与系统 | 数据管理 API | `admin/index.ts` 聚合导出，无独立设置分区 | `admin/dataManagement.ts` | 8.18.1 agent 健康、来源、对象存储、备份契约 |
| F28 风控与提示词审计 | 风控规则、事件、预设 | `RiskControlView.vue` | `admin/riskControl.ts` | 删除范围、确认、迟到响应 |
| F28 风控与提示词审计 | Prompt Audit 配置、端点、事件、工作区 | `features/prompt-audit/*` | `features/prompt-audit/api.ts` | 配置、probe、删除预览、批量删除、迟到隔离 |
| F29 质量与 IP | 质量检测、IP 规则、地理 | `QualityInspectionView.vue`、`IPAccessControlView.vue` | `admin/qualityInspection.ts`、`admin/ipAccessControl.ts` | 边界、失败、缓存 |
| F30 备份与系统 | 备份、恢复、分片下载、更新、重启、回滚、step-up | `BackupView.vue`、`VersionBadge.vue` | `admin/backup.ts`、`admin/system.ts` | 瞬态用户激活、分片下载、危险操作确认 |
| F31 协助视角 | 14 种资源、只读、路由映射 | `AdminSupportView.vue`、`adminSupportContext.ts` | `admin/supportView.ts` | generation、取消、迟到隔离、禁止写入 |
| F05 应用壳 | 新手引导与区域切换 | `useOnboardingTour.ts`、`usePortalArea.ts`、`Guide/steps.ts` | `stores/onboarding.ts` | 3.16 重播、定位、卸载、协助隔离 |
| F33 代理管理 | 批量、质量测试、关联账号、导入导出 | `ProxiesView.vue` | `admin/proxies.ts` | 7.28–7.30 绑定冲突、迟到探测与脱敏 |
| F34 兑换码管理 | 生成、编辑、过期、删除、导出 | `RedeemView.vue`（admin） | `admin/redeem.ts` | 7.31–7.33 权限、筛选、部分成功与下载清理 |
| F35 促销码管理 | 创建、编辑、删除、使用记录 | `PromoCodesView.vue` | `admin/promo.ts` | 7.34–7.36 开关、校验、分页与错误保留 |

## 使用规则

1. 每个表行必须至少对应一个 `tasks.md` 任务。
2. 每个 API 模块必须出现在 `frontend-migration.json`。
3. 每个表行必须链接到成功、失败、边界和副作用测试。
4. 未完成项保留 pending/in-progress。禁止跳过 Plus 功能，例外规则见持久账本手册。
5. 上游 delta 产生的新模块必须先加入本表，再开始实现。
