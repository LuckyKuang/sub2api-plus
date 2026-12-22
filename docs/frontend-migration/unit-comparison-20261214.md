# Vue → React 单测与交互差集 · 2026-12-14

**迁移未完成。** 比较对象为 `d2caff8c28` 加本地工作区，Vue 仍是对照站。不得把文件存在、测试同名、空数据可渲染或首屏截图相近视为全流程验收。

## 统计口径

在 Colima Docker 中按 [前端验证文档](../FRONTEND_TESTING.md) 分别收集 Vue 的 Vitest 展开清单和 React 的实际运行报告。Vue 本次收集 502 个单测文件、5,194 个用例；冻结清单中的浏览器文件不计入 Vitest。按 [迁移清单](../../frontend-migration.json) 的源路径和目标路径、完整嵌套标题、重复次数逐项匹配。未匹配包含未迁移和标题或粒度不同的场景；匹配成功后还须人工核对断言和原业务约束。仅有逻辑函数测试的场景仍需证明组件已调用它。

React r11 共 237 个文件、1,985 个用例全部通过。Vue 与 React 匹配且通过 1,593 项，Vue 未匹配 3,601 项，React 独有或未配对 392 项。较 r7 增加 63 个用例，其中 54 项新增同名匹配。`unitParity.mjs` 按预期返回 1，差集未清零。

| Vue 目录 | 文件 | 全部同名的文件 | Vue 用例 | 已匹配且通过 | 未匹配 |
|---|---:|---:|---:|---:|---:|
| `__tests__` | 8 | 0 | 308 | 0 | 308 |
| api | 38 | 38 | 301 | 301 | 0 |
| components | 199 | 18 | 2290 | 332 | 1958 |
| composables | 31 | 4 | 224 | 51 | 173 |
| constants | 1 | 1 | 5 | 5 | 0 |
| directives | 1 | 0 | 4 | 0 | 4 |
| features | 18 | 5 | 112 | 32 | 80 |
| i18n | 12 | 12 | 119 | 119 | 0 |
| router | 6 | 6 | 75 | 75 | 0 |
| stores | 9 | 0 | 103 | 36 | 67 |
| styles | 8 | 8 | 111 | 111 | 0 |
| utils | 50 | 50 | 364 | 364 | 0 |
| views | 121 | 21 | 1178 | 167 | 1011 |

未匹配最多的文件：

- `__tests__/integration/native-reauth-management.spec.ts`：130
- `__tests__/integration/reauth-owner-generation.spec.ts`：115
- `components/account/__tests__/AccountUsageCell.spec.ts`：112
- `components/account/__tests__/EditAccountModal.spec.ts`：104
- `components/account/__tests__/CreateAccountModal.spec.ts`：81
- `views/admin/__tests__/SettingsView.spec.ts`：74
- `components/admin/usage/__tests__/UsageTable.spec.ts`：69
- `components/account/__tests__/EditAccountModal.grokUpstream.spec.ts`：63
- `components/account/__tests__/BulkEditAccountModal.spec.ts`：63
- `components/keys/__tests__/KeyTestModal.spec.ts`：58
- `components/account/__tests__/ModelWhitelistSelector.spec.ts`：57
- `components/account/__tests__/GrokModelDiagnosticsPanel.spec.ts`：57

## 本轮复现与修复

| 入口 / 模块 | 修复及回归范围 |
|---|---|
| 全局提示、设置、外观 | 原来页面写入 Zustand，但提示浮层读取独立的 React 队列。现在共用一份数据，关闭一条不影响别的提示，卸载清理定时器。旧公开设置请求不能回写刚保存的配色，也不能结束新请求。保存通用设置刷新公开设置及菜单。 |
| 语言与路由 | 核对动态路由、权限、设置加载、首屏布局策略及重定向。修复竖线被误当复数、Vue 转义占位符、图片计数、风控弹窗文案、管理页字段和切换语言保留输入。运行时翻译测试直接调用生产逻辑。 |
| 管理列表 | 修复读取和更新缓存键不一致造成的分组排序、渠道与套餐、账号优先级和质量巡检刷新问题，覆盖错误回滚。补选行、状态、IP 页签、仪表盘与风控计数。 |
| 设置、账号、提示词审计、内容审计 | 缺少邮件模板列表、TLS 模板列表或审计事件列表时局部报错。验证设置切换不丢草稿、创建账号弹窗可打开、风控六个页签可以点击且不显示裸键。 |
| 日期范围、仪表盘和用量 | 补回范围控件、日历弹层和翻译。日期按月初排星期；分别验证范围确认、取消、点击外部、嵌套焦点、视口平移和软键盘缩放。首查及重置请求带上显示的日期，错误历史不再复用其他日期的结果。 |
| 付款、计价与用量 | 验证支付别名、金额及套餐限制、复合分组策略、视频价格的空值和零值、分页与导出快照。支付回调未对接外部真实交易。 |
| 可用渠道 | 目录按平台、类别、模型聚合；恢复固定工具栏、平台筛选、卡片与列表、按政策切换、报价区间、零值、未知与混合单位、个人费率、复制反馈。按用户、协助对象和语言隔离缓存，验证 180 秒边界、主动刷新、取消、失败重试、定价保存后失效及键盘焦点。页面和列表共 40 项通过。 |

## 文档、实现和剩余差异

- `frontend-migration.json` 原先包含按 Vue 位置推断的目标路径，例如 `stores/__tests__/app.test.tsx` 及 `views/user/__tests__/AvailableChannelsView.spec.ts`。已按实际文件 `stores/__tests__/app.spec.ts` 和 `features/user/__tests__/AvailableChannelsPage.test.tsx` 修正；渠道卡片、列表实际合并到 `components/channels/CatalogResults.tsx`，报价位于 `features/user/AvailableChannelsPage.tsx`。路径修正不改变任务状态。
- `docs/UI_INTERACTION.md` 对保存外观立即生效的要求原先会被 `frontend-react/src/stores/app.ts` 的迟到响应破坏，已修复并增加乱序回归。
- `frontend/src/views/user/__tests__/AvailableChannelsView.spec.ts` 规定每次打开时单一报价也默认折叠；`frontend-react/src/features/user/__tests__/AvailableChannelsPage.test.tsx` 已有测试要求直接可见价格与服务层级。保留原断言，单一报价折叠、服务层级重置与键盘循环尚未对齐。多报价默认折叠，已验证展开和 Escape 返回焦点。
- [上一轮逐页记录](route-comparison-20261214.md) 的截图百分比仅对应当时的构建。访客 404、无效重置链接、用量自定义时间入口及注册按钮文案差异仍待处理。管理列表、筛选、账号编辑、系统设置和多种异常数据还需要逐字段比对。
- `frontend/src/components/common/DateRangePicker.vue` 的入口已对应到 `frontend-react/src/components/common/DateRangePicker.tsx`。原先 `UserUI.tsx` 的两个独立日期框与 Vue 的组合控件不一致，已移除。`styles/__tests__/controls.spec.ts` 同时检查日期范围与日期时间按钮，不用其中一个代替另一个。
- 真实写入、支付、外部回调和需要真实数据的路径不在本轮浏览器合成场景内。不得据此关闭全站验收。

## 早期构建的部署后浏览器记录

- 本地 8081 当时为 `sub2api-frontend-react:audit-unit-20261214-r7`（镜像 ID 前缀 `fb65db40f897`），仅替换 React 静态容器。8080、PostgreSQL、Redis 的容器与启动时间保持不变。Colima 中 lint、类型检查、语言测试、Vitest、生产构建、30 个布局用例和 2 个 E2E 用例全部通过。离线测试环境的开发代理仍会记录预期的连接拒绝；单测通过不意味着每个请求都成功。
- 部署后 `checkRouteAppearance.mjs` 通过 348/348：87 个入口，375 px 中文、1440 px 英文各自跑亮暗两种主题，检查去向、空白、溢出、背景色、浏览器异常和裸翻译键。受保护页为模拟身份和接口。
- `checkAdminInteractions.mjs` 的中英 × 亮暗四组均通过，验证管理弹窗、草稿、局部异常、渠道双报价合并、切换布局、窄屏打开列表详情、焦点恢复和读取次数。用量页验证初始范围和切换到近七天只新增一次请求，375 px 日历位置、两次 Escape 和焦点恢复。请求拦截下无真实业务写入。前一版（r6）另用真实公开配置，仅用 GET，在 375 和 1440 px 验证首页、登录和用量入口的主题、刷新及输入保留。
- r6 另测仪表盘、密钥、用量、资料、审计、用户、账号、设置及协助资料共 9 页的主题保持、菜单、窄屏抽屉和 Escape。日历改动后另对照仪表盘和用量页的中文暗色呈现；工具栏间距、自动刷新选择器、用量列顺序和空态仍有区别。
- Vue 与 React r6 同一份双报价数据：候选中文暗色及部署后英文亮色各采样 1440、1024、1023、1000、768、375 px，未检测到整页溢出。1440 px 对照首屏仍有平台图标、布局切换按钮、页头通知入口等差异，未验收为像素一致。
- 附表为另一次合成数据下的 1440 px 探索性扫描。按当前可见按钮文本抽样，通过 DOM click 触发，跳过危险操作、下载、表单提交等，转向或弹窗后尝试退出。共 174 组场景、457 次点击，未捕获未处理的页面异常。账号导入说明中的文件名 `auth.json` 命中裸键规则，人工核实为误报。点击数不代表控件总数、鼠标可达性或业务断言；有 26 个入口两栏均为 0，没有从本次扫描取得交互证据。逐页待处理项见[原始比对表](route-comparison-20261214.md#逐页结果)。

| # | Vue 路由 | 英文浅色点击 | 中文深色点击 |
|---:|---|---:|---:|
| 1 | `/setup` | 0 | 1 |
| 2 | `/home` | 0 | 0 |
| 3 | `/login` | 2 | 2 |
| 4 | `/register` | 3 | 3 |
| 5 | `/email-verify` | 2 | 1 |
| 6 | `/auth/callback` | 0 | 0 |
| 7 | `/auth/linuxdo/callback` | 1 | 1 |
| 8 | `/auth/wechat/callback` | 1 | 1 |
| 9 | `/auth/wechat/payment/callback` | 1 | 1 |
| 10 | `/auth/dingtalk/callback` | 1 | 1 |
| 11 | `/auth/dingtalk/email-completion` | 5 | 5 |
| 12 | `/auth/oidc/callback` | 1 | 1 |
| 13 | `/forgot-password` | 1 | 1 |
| 14 | `/reset-password` | 1 | 1 |
| 15 | `/key-usage` | 2 | 2 |
| 16 | `/legal/:documentId` | 0 | 0 |
| 17 | `/model-plaza` | 1 | 1 |
| 18 | `/dashboard` | 1 | 1 |
| 19 | `/keys` | 10 | 10 |
| 20 | `/image-tasks` | 0 | 0 |
| 21 | `/usage` | 21 | 21 |
| 22 | `/redeem` | 0 | 0 |
| 23 | `/affiliate` | 0 | 0 |
| 24 | `/available-channels` | 5 | 5 |
| 25 | `/settings/mcp` | 0 | 0 |
| 26 | `/oauth/mcp/authorize` | 1 | 1 |
| 27 | `/profile` | 2 | 2 |
| 28 | `/subscriptions` | 0 | 0 |
| 29 | `/purchase/redeem-shop` | 1 | 1 |
| 30 | `/purchase` | 2 | 1 |
| 31 | `/orders` | 11 | 9 |
| 32 | `/payment/qrcode` | 1 | 1 |
| 33 | `/payment/result` | 2 | 1 |
| 34 | `/payment/stripe` | 1 | 0 |
| 35 | `/payment/airwallex` | 1 | 0 |
| 36 | `/payment/stripe-popup` | 0 | 0 |
| 37 | `/custom/:id` | 0 | 0 |
| 38 | `/admin/dashboard` | 2 | 2 |
| 39 | `/admin/ops` | 6 | 6 |
| 40 | `/admin/audit-logs` | 2 | 2 |
| 41 | `/admin/ip-access-control` | 4 | 4 |
| 42 | `/admin/users` | 9 | 9 |
| 43 | `/admin/groups` | 8 | 7 |
| 44 | `/admin/channels/pricing` | 4 | 5 |
| 45 | `/admin/channels/monitor` | 3 | 3 |
| 46 | `/admin/quality-inspection` | 0 | 0 |
| 47 | `/monitor` | 0 | 0 |
| 48 | `/admin/subscriptions` | 3 | 3 |
| 49 | `/admin/accounts` | 15 | 16 |
| 50 | `/admin/plugins` | 1 | 1 |
| 51 | `/admin/announcements` | 1 | 1 |
| 52 | `/admin/proxies` | 4 | 5 |
| 53 | `/admin/redeem` | 3 | 3 |
| 54 | `/admin/promo-codes` | 3 | 3 |
| 55 | `/admin/settings` | 11 | 10 |
| 56 | `/admin/risk-control` | 3 | 3 |
| 57 | `/admin/prompt-audit` | 2 | 2 |
| 58 | `/admin/usage` | 3 | 3 |
| 59 | `/admin/affiliates/invites` | 1 | 1 |
| 60 | `/admin/affiliates/rebates` | 1 | 1 |
| 61 | `/admin/affiliates/transfers` | 1 | 1 |
| 62 | `/admin/orders/dashboard` | 2 | 2 |
| 63 | `/admin/orders` | 2 | 2 |
| 64 | `/admin/orders/plans` | 2 | 2 |
| 65 | `/:pathMatch(.*)*` | 0 | 0 |
| 66 | `/admin/support/users/:user_id/overview` | 1 | 1 |
| 67 | `/admin/support/users/:user_id/api-keys` | 8 | 8 |
| 68 | `/admin/support/users/:user_id/async-images` | 0 | 0 |
| 69 | `/admin/support/users/:user_id/usage` | 21 | 21 |
| 70 | `/admin/support/users/:user_id/channels` | 5 | 5 |
| 71 | `/admin/support/users/:user_id/channel-status` | 0 | 0 |
| 72 | `/admin/support/users/:user_id/subscriptions` | 0 | 0 |
| 73 | `/admin/support/users/:user_id/orders` | 11 | 9 |
| 74 | `/admin/support/users/:user_id/profile` | 0 | 0 |
| 75 | `/admin/support/users/:user_id/batch-images` | 0 | 0 |
| 76 | `/admin/support/users/:user_id/purchase` | 2 | 1 |
| 77 | `/admin/support/users/:user_id/redeem` | 0 | 0 |
| 78 | `/admin/support/users/:user_id/affiliate` | 0 | 0 |
| 79 | `/admin/support/users/:user_id/custom/:id` | 0 | 0 |
| 80 | `/` | 0 | 0 |
| 81 | `/async-image` | 0 | 0 |
| 82 | `/batch-image` | 0 | 0 |
| 83 | `/docs/batch-image` | 0 | 0 |
| 84 | `/admin` | 2 | 2 |
| 85 | `/admin/channels` | 4 | 5 |
| 86 | `/admin/affiliates` | 1 | 1 |
| 87 | `/auth/oauth/callback` | 0 | 0 |


## 同后端对照与本轮增量

本地 8081 现为 `sub2api-frontend-react:audit-unit-20261214-r11`（镜像 ID 前缀 `671bc2c049e7`），和候选镜像一致。8080、PostgreSQL 和 Redis 的容器 ID 与启动时间均未变化。
Colima 内生产构建、语言检查、类型检查、lint、34 项布局及 2 项 E2E 通过。
本机 8081 的静态服务器将 API 和 setup 请求代理到 8080 对应的 Vue 后端；
`frontend-react/src/api/url.ts` 默认使用相对路径。对照使用同一网络中的服务名，
不复制数据库，不注入公开配置，不以拦截数据替换在线响应。
[公开入口对照脚本](../../frontend-react/scripts/comparePublicBackend.mjs)
只允许同源 GET，先校验两侧公开设置的完整 data，再分开创建浏览器上下文。
同一后端不代表同一登录身份。未提供两端已正常登录同一测试账号的容器浏览器，
受保护业务数据仍待真实验收。

| 页面 | 修复与证据 | 仍未验收 |
|---|---|---|
| 法律文档 | 补登录入口、站点图标和文档标题区域。375 px 检查文档存在与不存在、跳转登录。 | 真实长文、全部内容排版 |
| 找回及重置密码 | 恢复邮箱图标、成功说明、返回登录和重置目标只读展示。 | 无效链接下 React 多出禁用重置按钮；保留已有 `authPages.test.tsx` 的禁用断言。未真实发信。 |
| 回调及钉钉邮箱补全 | 恢复微信支付回调卡片、第三方登录标题及错误提示；校验失败保留输入。钉钉按配置切换验证码和邀请码，移除多余确认框。 | 仅缺参和隔离表单，未进行外部登录、付款或真实创建。 |
| 用户 | 筛选、属性、余额、批量选择与部分选中。长邮箱在宽窄屏可读；加载、空页及读取失败禁用全选。 | 编辑、权限、协助视角、真实分组与余额 |
| 分组 | 列偏好、按需加载用量与容量、排序和移动卡片。 | 原 React 测试要求的勾选与排序按钮仍在，拖拽及编辑器未对齐。 |
| 账号 | 列和筛选、延迟分组名、批量编辑翻译和目标范围；今日费用区分缺失与零，保留 A/U 提示，读取中显示占位。 | 多供应商用量窗口、账号编辑器、列入口、移动选择和优先级控件仍有差异。 |
| 设置 | 分区、背景、颜色、遮罩、透明度与双主题预览，离开通用页撤销预览、保留草稿。 | 真实保存、全部设置子页及权限 |

`docs/UI_INTERACTION.md` 要求外观调整仅在管理员本地预览、离开通用页撤销，
原 `SettingsPage.tsx` 只有输入表单；现由 `AppearanceSettingsCard.tsx`
和 app store 实施。Vue 的 `TablePageLayout.vue` 和 `DataTable.vue`
使用固定工具栏、桌面单表头和移动卡片，React 原 `AdminUI.tsx` 的列表布局未覆盖这些页面。
用户、分组和账号现使用 `ListWorkspace.tsx`，已修正清单原先指向不存在的
`components/layout/TablePageLayout.tsx` 的条目，保留 pending。其余管理列表仍需逐页检查。

### r10 部署后复核

- 两个公开设置接口均为 HTTP 200，完整 data 一致。两端各 18 个入口 × 中英 × 亮暗共 72 对。1440 px 比较路径、标题、正文、输入数量、主题和背景，另查 1024、1023、375 px 横向溢出。68 对上述字段一致，4 对差在 `/reset-password` 的正文。两端均未捕获页面异常或整页溢出。没有比较截图像素。
- 18 个入口为根路径、初始化、首页、登录、注册、邮箱验证、找回密码、重置密码、用量查询、法律文档、模型广场、普通回调、LinuxDo、微信、微信支付、钉钉、钉钉邮箱补全和 OIDC。真实后端的开关和重定向可能使多个入口显示同一页。
- 对照脚本返回 1。除上述差异，Vue 的 72 次页面采样均阻止了外站脚本，两站各 16 次采样阻止了回调 POST。匹配只说明受限环境下的可见状态相符。375、1440 px 另测 React 首页、登录页和用量查询页，真实公开设置下主题切换、刷新和输入保持均通过。
- 隔离回归：管理、可用渠道、用量交互的中英 × 亮暗四组通过。桌面单表头、表格裁剪、行菜单退出、移动折叠和透明度预览撤销有点击断言；账号今日统计中仅返回账户费用时不显示用户计费徽章。合成数据对照仍有图标、行高、选框及按钮差异。

- r10 对照其余 69 个入口的中文暗色访客状态：63 个在两端都到达登录页。没有未捕获的页面异常；支付结果和 Stripe 弹窗的文字不同，404 的路径和重定向不同。Vue 的 `frontend/src/router/index.ts` 要求访客先登录；React 的 `e2e/runtime.spec.ts` 要求未知路径直接显示 404，保留原断言。两端跳登录不算受保护页面验收。
- r10 隔离渲染通过 348/348。该记录与真实公开设置对照相互独立。

### 支付访客状态及无效链接回归

Vue 的 `PaymentResultView.vue` 使用装饰性状态图标，`StripePopupView.vue`
在有金额时展示金额及可选订单号，初始化期间只显示进度提示。
React 原 `PaymentResultPage.tsx` 使用文本符号，`StripePopupPage.tsx` 总是显示额外标题和加载文字、缺失金额与订单号。
已按 Vue 对齐上述呈现，并补回无效重置链接的单次提示。新增断言在旧实现上均失败。
未发起真实支付或密码重置。


### r11 同后端首屏抽样

Colima 内 Chromium，Vue 与候选静态容器各自使用独立访客上下文，仅允许同源 GET。
等待网络空闲、非空正文和字体就绪，关闭动画和光标后对比 900 px 高的视口。
下表记录任一 RGB 通道不同的像素百分比（四舍五入到三位小数）。不保存截图或业务数据。
样本为直接进入相应地址的实际结果，受后端开关和跳转影响；低差异或四舍五入为零不代表全流程通过。

| 入口 | 英文亮色 1440 | 中文暗色 375 |
|---|---:|---:|
| /home | 0.004 | 0 |
| /login | 0.017 | 0.014 |
| /register | 0.017 | 0.014 |
| /forgot-password | 0.018 | 0.014 |
| /reset-password | 9.708 | 33.743 |
| /key-usage | 0.032 | 0.103 |
| /legal/privacy | 0.090 | 0.327 |
| /auth/dingtalk/email-completion | 0.017 | 0.014 |
| /auth/wechat/payment/callback | 2.550 | 8.525 |
| /payment/result | 0 | 0 |
| /payment/stripe-popup | 0 | 0 |

无效重置链接和微信支付回调缺参时都有临时提示，正文匹配不能证明提示布局和时间一致。
两页仍需核对，特别是窄屏。

### r11 部署后结果

- 公开入口扩展到 21 个（增加普通 OAuth 别名、支付结果和 Stripe 弹窗）。候选版和部署后分别比较 84 对，两次均为 80 对可见字段一致、4 对无效重置页正文不同。无未捕获的页面异常、主题错误或整页横向溢出。脚本仍返回 1：除差异外，每轮 Vue 侧 84 次阻止外部脚本，两端各 20 次阻止 POST。仅确认缺参、未初始化的可见状态。
- 375 px 中文暗色与 1440 px 英文亮色使用真实公开配置，点击法律页登录入口、从无效重置链接进入重新申请页；检查提示仅一条、未收集密码、结果页标题和弹窗示例金额。未提交业务请求。
- 隔离渲染 348/348 通过。保护页仍使用测试夹具，不能代替真实账号验收。单测差集、访客 404、无效重置按钮、微信回调提示布局、管理端业务数据和交互仍未关闭。
