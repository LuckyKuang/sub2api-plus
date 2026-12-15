# Agent 操作指南

## 开始与恢复

1. 读根目录 AGENTS.md、CONTRIBUTING.md 的测试设计和容器规则，再读本计划 proposal、design、playbooks/EXECUTION.md 和 tasks.md。文中计划文件相对本 change，源码与命令相对仓库根。
2. 计划被 Git 忽略。0.6 在现有工作区外建立干净实施 worktree，单独带入这份本地计划，禁止把它加入版本控制。0.9、0.11 按 DURABLE_LEDGER 首次建账。新克隆从 docs/FRONTEND_MIGRATION.md 和持久 ledger 恢复，缺少计划与账本时应报告缺失输入，不能凭记忆重建状态。
3. 检查分支、基线 SHA、在途变更、任务归属和前置证据。只认领未阻塞项；不覆盖、回退或混入已有修改。没有授权不提交、推送、操作远端、部署、发布或回滚。GitHub 远端操作只用宿主已认证 gh，容器无 GitHub 身份。
4. 阅读验收矩阵、相关 specs、inventory/route-owners.md、feature-matrix、module-feature-map、special-capabilities 和对应源码、测试、后端契约。优先遵守安全边界和权威契约。实现与要求不符时记录反例并修复，不能把缺陷当作基线。

## 任务分流

- B0–B3 读 DURABLE_LEDGER、vue-react-migration-pipeline 和 upstream-frontend-sync。工具未建时使用现有 Git 清单、源码和脚本；未建立的 dossier、manifest 或 React 工程不作为这些任务的前置条件。
- R1–R3 读 react-frontend-runtime、frontend-contract-parity、design-system-parity 及对应专项 spec。先验证共享接口和 fixture，页面集成另验。
- P1–P4 按 MIGRATION_PLAYBOOK。涉及会话/协助、表格、实时、支付、文件/图表、富文本/插件时，分别加载 auth-session-security、data-table-platform、realtime-streaming、payment-flows、browser-platform、content-iframe-security。独立 TS、资源与测试从调用方和引用链开始，无需生成 SFC 骨架。
- U 按 UPSTREAM_SYNC_PLAYBOOK，D/A/C/M 按 frontend-acceptance-cutover、acceptance-matrix 及 owning 文档执行。11.8 若改仓库规则必须使用 skills/compress-cli。任何发布遵循 docs/RELEASING.md，任务清单本身不授予发布权限。

## 检查和交付

每项先枚举成功、失败、边界、必须/禁止副作用，再写独立期望和回归，最后实现。每次验证均在 macOS Colima Docker、Windows WSL2 Debian/Ubuntu 内 Docker 或 Linux Docker 执行。容器不可用就停止并报告。依 CONTRIBUTING.md 处理运行时代理、当前代缓存与清理。验证中不记录凭据、用户数据、生产配置或原始网络正文。

**容器内部**在一次性可写副本运行。Vue 基线依次执行下列现有命令，迭代时 Vitest 可追加相关测试路径。语言变更单独跑 check:i18n，共享样式、弹窗和下拉跑 test:layout。检查后清理副本，包括 build 写入的 backend/internal/web/dist。

```bash
pnpm --dir frontend install --frozen-lockfile --config.confirmModulesPurge=false
pnpm --dir frontend run lint:check
pnpm --dir frontend run typecheck
pnpm --dir frontend run test:run
pnpm --dir frontend run check:i18n
pnpm --dir frontend run build
pnpm --dir frontend run test:layout
```

- 2.3 提供候选包同名脚本及 test:e2e，届时将上述目录换为 frontend-react。先确认脚本、pnpm 与独立锁文件存在。仅运行当前 frontend 的检查无法覆盖候选。工具任务按 1.13 的独立测试入口。后端改动还需对应 Go 测试，2.14、4.15 和切换必须用实际 dist 与 embed 构建标签。
- 管理浏览器入口是容器内 `python3 tools/run_seven_provider_browser.py`。按 frontend/e2e/README.md 使用 root、一次性 PostgreSQL/Redis、隔离网络和 SUB2API_E2E_ISOLATED=1。1.18/2.3 先让 runner 在隔离副本指向候选，完整运行须命中 REQUIRED_BROWSER_TITLES 的 七供应商共 14 个管理场景和 2 个 Composite 场景。禁止跳过、请求拦截或用代理管理结果替代真实授权证据。另测分离的用户流程和生产 Go embed。
- UI 按单页手册做真实渲染；敏感套件禁止截图、视频与 trace，记录脱敏断言结果。支付仅用获准沙箱。外部条件缺失写 blocked，继续独立任务。
- **宿主仅负责启动容器**。维护入口为 `python3 skills/push-cli/scripts/push_cli.py ensure`。干净且有精确 base/head 时用 `python3 skills/push-cli/scripts/push_cli.py check` 自动选范围，完整矩阵用 `python3 skills/push-cli/scripts/push_cli.py check --profile full --serial`。完整矩阵一律串行。check 不覆盖未提交工作或本地 OpenSpec。每次结束清理项目一次性资源、历史可写快照和过时代缓存，保留当前匹配代，禁止全局 prune。

将适用测试、真实渲染、文档和路径核对结果写入 ledger，按 DURABLE_LEDGER 更新受影响的映射。仅在任务范围内所有必要证据通过后勾选；未运行和不适用分开记录。交接按 EXECUTION 模板，列明文件、命令、结果、风险与恢复条件。
