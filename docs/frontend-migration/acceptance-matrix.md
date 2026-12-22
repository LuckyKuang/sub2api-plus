# 验收矩阵

每个维度必须附命令、结果、证据路径和未验证项。只允许在验证容器中运行正式检查。

| ID | 维度 | 必须验证 | 证据 | 阻塞发布 |
| --- | --- | --- | --- | --- |
| A01 | 路由 | 64 普通静态、1 NotFound、14 动态协助、7 个重定向、1 个 OAuth 别名（含 query）、守卫、title、chunk 恢复 | parity 报告 + Playwright | 是 |
| A02 | API | 75 个 API 模块与 api-modules.md 中额外直接调用点的 endpoint、method、payload、response、error、cancel、retry、auth | 契约测试 + 网络录制 | 是 |
| A03 | i18n | en/zh key、动态 key、plural、插值、富文本、转义、无 unsafe-eval | locale 测试 | 是 |
| A04 | Storage | localStorage、sessionStorage、IndexedDB key/schema/version/cleanup | storage parity + 浏览器测试 | 是 |
| A05 | 功能域 | F01–F35 全部页面、流程与 `module-feature-map.md` 全部子功能 | route-owners + feature matrix + module map 逐项签收 | 是 |
| A06 | 认证安全 | 登录、刷新、TOTP、Passkey、OAuth、CAPTCHA、pending、step-up | 单元/集成/E2E | 是 |
| A07 | 协助视角 | 14 资源、只读、generation、取消、迟到隔离、安全落地 | 安全回归 + E2E | 是 |
| A08 | 合规 | 事件、对话框、受限动作、错误分类 | API client 测试 + E2E | 是 |
| A09 | 实时 | WebSocket 重连/stale/offline、SSE POST、轮询预算、取消 | 单元/集成/浏览器 | 是 |
| A10 | 支付 | Stripe、Airwallex、二维码、微信、popup、恢复、source/origin | sandbox + E2E | 是 |
| A11 | 表格 | 移动卡片、虚拟化、sticky、静态表头、框选、列偏好、导出 | 单测 + 布局 + 性能 | 是 |
| A12 | 文件 | 上传、压缩、Blob、ZIP、XLSX writer-only、Object URL | 单测 + 浏览器 | 是 |
| A13 | 内容安全 | Markdown、DOMPurify、自定义 HTML、iframe、插件 bridge | 安全测试 | 是 |
| A14 | 浏览器 API | 剪贴板、IndexedDB、Pointer、ResizeObserver、visualViewport、全屏 query | 单测 + 浏览器 | 是 |
| A15 | 图表/引导 | Chart.js 类型/tooltip/配色、driver.js 生命周期 | 组件 + 浏览器 | 是 |
| A16 | 布局 | 375/768/1000/1023/1024/1440、明暗、中英文、长文本、空/错、透明表面 | layout Playwright | 是 |
| A17 | 无障碍 | 键盘、焦点恢复、Escape 层级、inert、对比度、reduced-motion | a11y + 手工键盘 | 是 |
| A18 | 性能 | 首屏 JS/CSS、路由 chunk、10k 表格、内存、动画、支付懒加载 | bundle + trace | 是 |
| A19 | 构建契约 | Go embed、公开配置、标题、favicon、nonce、ETag、fallback、immutable assets | Go 集成测试 | 是 |
| A20 | 无 Vue | 生产包无 Vue runtime/SFC/router/store/i18n/test-utils | bundle 扫描 | 是 |
| A21 | 上游能力 | 历史 delta 演练、未映射门禁、跳过理由、UPSTREAM 更新 | drill 报告 + CI | 是 |
| A22 | 回滚 | 已知良好镜像/提交、无 DB 回滚、监控告警 | runbook | 是 |
| A23 | 迁移账本 | inventory 与冻结源及其增量一致、manifest 条件 schema、持久 ledger、上游 delta 无 pending | CI 报告 + ledger | 是 |

## 证据和判定

0.7、0.13 在对应候选指标比较前冻结 Vue 基线。以同一容器镜像、浏览器、字体、时区、数据种子、网络条件、缓存状态、构建模式和脚本对照。每行记录基线 SHA、候选 SHA 或补丁摘要、任务、scenario、命令、环境、期望、实测、差异与脱敏证据。使用 `playbooks/AGENT_GUIDE.md` 中的验证入口。任务 10.1–10.5 对应 A01–A05，10.6 对应 A06–A08，10.7–10.9 对应 A09–A11，10.10 对应 A12/A14/A15，10.11 对应 A13，10.12 补充跨域 E2E，10.13–10.17 对应 A16–A20，9.11 对应 A21，10.20 对应 A22/A23。

- A01–A05、A23 逐项双向差集为零。按唯一源路径计数，另列每个测试场景的目标和结果，不能以文件数相等替代。既有行为与权威契约冲突时，保留反例并按契约修复。
- A06–A15 检查正反权限和真实副作用次数。使用合成数据，管理套件覆盖 runner 全部必需标题，另跑用户流程。支付沙箱、真实 WebAuthn 或外部回调缺条件时保留阻塞状态，mock 只能作补充。
- A16–A17 对照相同页面状态、视口、主题和语言。保留现有 layout 几何断言，另测 1023/1024 分界、缩放、键盘和 reduced-motion。仅遮蔽事先登记的动态区域，未解释的视觉差异、遮挡、溢出、焦点丢失和新增可访问性违规均失败。
- A18 按冷启动与路由分别记录 gzip JS/CSS 字节、首屏和交互耗时、10k 滚动帧间隔 p95、重复挂载卸载后堆增量。每组至少五轮取中位数，0.13 先登记每项单位、阈值与噪声依据，默认不高于 Vue 基线；预算调整需在比较前明确批准。首屏支付 SDK 请求为零，卸载残留监听器/连接为零。
- A19–A20 核对构建入口、依赖图、产物模块和实际响应；候选期扫描 React 包，迁回后扫描最终 frontend。独立迁移工具的解析器不得进入应用依赖闭包。
- A21–A23 在无本地 OpenSpec 的克隆中验证。10.18 仅在有权限的隔离 staging 演练。回滚记录旧镜像摘要或提交、操作人、触发阈值、切回步骤及旧版重新登录、支付恢复和缓存验证。任一安全泄漏、重复扣款或认证不可用立即停止切换，按授权回滚。

## 2026-12-16 P0–P3 repair evidence

All listed application checks ran in the WSL2 Ubuntu Docker validation image.
Focused batch evidence is recorded in the [ledger](ledger.md).

| Check | Command | Result | Status |
| --- | --- | --- | --- |
| React unit coverage | `pnpm --dir frontend-react run test:coverage --maxWorkers=3` | 309 files / 3,497 cases passed; 55.95% statements, 48.09% branches, 47.29% functions, 59.43% lines | passed; 80% target open |
| Vue unit coverage | `pnpm --dir frontend run test:coverage --maxWorkers=2` | 502 files / 5,194 cases passed; 70.57% / 61.14% / 60.14% / 72.36% | passed; 80% target open |
| React integration | `pnpm --dir frontend-react exec vitest run src/__tests__/integration --maxWorkers=1` | 8 files / 311 cases passed | passed |
| React typecheck/build | `pnpm --dir frontend-react run typecheck` and `pnpm --dir frontend-react run build` | both passed | passed |
| Vue lint/typecheck/build | `pnpm --dir frontend run lint:check`, `typecheck`, `build` | all passed | passed |
| React E2E | `pnpm --dir frontend-react run test:e2e` | 6/6 passed with a 90-second WSL2 cold-start budget | passed |
| React layout | `pnpm --dir frontend-react run test:layout` | 42/42 passed with a 15-second expect budget | passed |
| Title parity | `node frontend-react/scripts/unitParity.mjs ...` | 2,117 matched, 3,077 unmapped Vue cases, 1,380 React-only cases; exit 1 | open |
| Full React lint | `pnpm --dir frontend-react run lint:check` | 271 errors and 11 warnings in existing legacy/compat files | failed |
| Migration tool tests | `python3 -m unittest discover -s tools/frontend-migrate/tests -t tools/frontend-migrate -v` | directory does not exist | blocked |
| Backend/full repository matrix | maintained full launcher | not rerun after frontend-only changes | not run |

Strict parity, the 80% coverage target, repository-wide React lint and the
missing migration-tool suite remain release blockers. Passing unit, integration,
E2E and layout checks do not close the unrun backend or live-provider acceptance
items.

## 验收结论规则

- 任一“阻塞发布”项失败：不得切换生产构建。
- 未运行、无证据、失败或跳过的阻塞项均不得计为通过。记录原因、影响、负责人和恢复条件。仅明确排除的上游差异或无行为的 Vue 专属输入可按账本处理。
- 测试通过不等于业务正确；必须同时核对 spec scenario 和真实浏览器行为。
- 最终报告必须列出所有未验证项，不得声称未运行的检查通过。
