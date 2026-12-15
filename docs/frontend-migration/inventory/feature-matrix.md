# 功能域与迁移矩阵

本文件按业务域列出必须 1:1 迁移的功能。路由完整列表见 `routes.md`，文件完整列表见其他 inventory 文件。

| ID | 功能域 | 主要路由 | 必须迁移的能力 | 主要 API/Store | 阶段 |
| --- | --- | --- | --- | --- | --- |
| F01 | 初始化与公开设置 | `/setup`、`/home` | setup wizard、公开设置、品牌注入、首页 iframe/HTML | `setup.ts`、`app.ts` | 2/3 |
| F02 | 公开页面 | `/legal/:documentId`、`/model-plaza`、`/key-usage` | 法律文档、模型广场、Key 用量公开页 | `modelPlaza.ts`、`usage.ts` | 3 |
| F03 | 认证 | `/login`、`/register`、`/email-verify`、`/forgot-password`、`/reset-password` | 密码、验证码、邀请、促销、TOTP、Passkey | `auth.ts`、`totp.ts`、`passkey.ts`、`auth.ts` store | 3 |
| F04 | OAuth 回调 | `/auth/*`、`/oauth/mcp/authorize` | 通用、LinuxDo、微信、钉钉、OIDC、MCP、pending account | `auth.ts`、`mcp.ts`、OAuth composables | 3 |
| F05 | 应用壳 | 全局 | Sidebar、Header、移动抽屉、导航进度、公告、合规、主题、外观 | `app.ts`、`announcements.ts`、`adminCompliance.ts` | 1/2 |
| F06 | 用户仪表盘 | `/dashboard` | 统计、图表、最近记录、快捷入口 | `usage.ts` | 4 |
| F07 | API Keys | `/keys` | 创建/编辑/删除、分组绑定、批量操作、列偏好、Native Access、Key 测试 | `keys.ts`、`keyTest.ts`、`groups.ts` | 4 |
| F08 | 用量记录 | `/usage` | 筛选、分页、列显隐、导出、错误记录、详情 tooltip | `usage.ts` | 4 |
| F09 | 图片任务 | `/image-tasks`、重定向 `/async-image`、`/batch-image`、`/docs/batch-image` | 普通/批量模式、轮询、预览缓存、下载 ZIP、重试、取消 | `imageTasks.ts`、`asyncImage.ts`、`batchImage.ts` | 4 |
| F10 | 可用通道 | `/available-channels` | 模型目录、分组、端点、报价、详情、复制 | `channels.ts`、`groups.ts` | 4 |
| F11 | 通道状态 | `/monitor` | V1/V2/V3、自动刷新、平台筛选、详情、全屏 | `channelMonitor*.ts` | 4 |
| F12 | 订阅与购买 | `/subscriptions`、`/purchase`、`/purchase/redeem-shop` | 套餐、订阅、购买、兑换商城、支付方式 | `subscriptions.ts`、`payment.ts` | 4 |
| F13 | 订单与支付 | `/orders`、`/payment/*` | 订单列表、二维码、Stripe、Airwallex、popup、结果、恢复快照 | `payment.ts`、`payment.ts` store | 4 |
| F14 | 兑换与推广 | `/redeem`、`/affiliate` | 兑换码、邀请、返佣、转账、链接复制 | `redeem.ts`、`user.ts` | 4 |
| F15 | 个人资料与 MCP | `/profile`、`/settings/mcp` | 资料、头像、TOTP、Passkey、通知、MCP OAuth | `user.ts`、`mcp.ts`、`totp.ts`、`passkey.ts` | 4 |
| F16 | 自定义页面 | `/custom/:id` | iframe/Markdown、TOC、代码复制、悬浮按钮拖拽 | 公开设置、自定义页面 API | 4 |
| F17 | 管理员仪表盘 | `/admin/dashboard` | 统计、图表、分布、最近活动 | `admin/dashboard.ts` | 5 |
| F18 | 运维工作台 | `/admin/ops` | WebSocket、图表、告警、日志、全屏、自动刷新 | `admin/ops.ts` | 5 |
| F19 | 账号管理 | `/admin/accounts` | 七供应商、OAuth、Codex CLI、批量编辑、测试、排序、筛选 | `admin/accounts.ts`、`admin/codexCli*.ts`、OAuth hooks | 5 |
| F20 | 用户管理 | `/admin/users` | 用户 CRUD、分组、余额、状态、详情、协助视角 | `admin/users.ts`、`admin/supportView.ts` | 5 |
| F21 | 分组管理 | `/admin/groups` | 分组 CRUD、拖拽排序、费率、容量、账号绑定 | `admin/groups.ts` | 5 |
| F22 | 通道管理 | `/admin/channels/pricing`、`/admin/channels/monitor` | 通道 CRUD、模型、价格、测试、监控与模板 | `admin/channels.ts`、`admin/channelMonitor*.ts` | 5 |
| F23 | 订阅/订单/推广管理 | `/admin/subscriptions`、`/admin/orders*`、`/admin/affiliates/*` | 订阅、订单、套餐、返佣、转账、邀请记录 | `admin/subscriptions.ts`、`admin/payment.ts`、`admin/affiliates.ts` | 5 |
| F24 | 用量与审计 | `/admin/usage`、`/admin/audit-logs` | 用量筛选、导出、审计日志、IP 地理 | `admin/usage.ts`、`admin/audit.ts` | 5 |
| F25 | 插件 | `/admin/plugins` | 上传、启用、配置、UI session、iframe bridge | `admin/plugins.ts` | 6 |
| F26 | 公告 | `/admin/announcements` | CRUD、已读状态、弹窗、全局通知 | `admin/announcements.ts`、`announcements.ts` | 6 |
| F27 | 系统设置 | `/admin/settings` | 站点、协议、功能、安全、用户、网关、身份、支付、邮件、图片任务、备份，含 Codex runtime | `admin/settings.ts`、`imageTasks.ts` 及子模块 | 6 |
| F28 | 风控与提示词审计 | `/admin/risk-control`、`/admin/prompt-audit` | 规则、事件、预设、删除范围、审计配置 | `admin/riskControl.ts`、prompt-audit feature | 6 |
| F29 | 质量与 IP | `/admin/quality-inspection`、`/admin/ip-access-control` | 质量检测、隔离、IP 规则、地理 | `admin/qualityInspection.ts`、`admin/ipAccessControl.ts` | 6 |
| F30 | 备份与系统 | 设置与版本菜单 | 备份、恢复、下载分片、回滚、step-up | `admin/backup.ts`、`admin/system.ts`、`admin/dataManagement.ts` | 6 |
| F31 | 管理员协助视角 | `/admin/support/users/:user_id/*` | 14 种资源、只读保护、路由映射、迟到隔离 | `admin/supportView.ts`、`adminSupportContext.ts` | 2/5 |
| F32 | 跨端能力 | 全局 | 响应式、明暗、中英文、reduced-motion、键盘、焦点、错误边界 | 全部 | 0-8 |
| F33 | 代理管理 | `/admin/proxies` | 单个与批量操作、绑定账号、质量检查、导入导出 | `admin/proxies.ts` | 5 |
| F34 | 兑换码管理 | `/admin/redeem` | 生成、批量更新与删除、过期、导出 | `admin/redeem.ts` | 5 |
| F35 | 促销码管理 | `/admin/promo-codes` | CRUD、使用记录、开关与权限 | `admin/promo.ts` | 5 |
