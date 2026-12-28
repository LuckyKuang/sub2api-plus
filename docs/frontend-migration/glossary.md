# 术语

- **1:1**：功能、路由、API、i18n、storage、交互、布局与安全行为等价；不包括复制 Vue 实现方式。
- **Dossier**：从 Vue SFC 自动生成的迁移档案，是单页实施清单。
- **Mapping manifest**：历史快照 `historical/frontend-migration.json`，记录全部前端输入到 React 的来源、目标、契约、测试与状态。
- **Reference worktree**：同步上游时使用的临时 Vue 工作树，不进入生产 React 仓库。
- **Contract parity**：路由、API、locale、storage 等外部契约的等价检查。
- **Behavioral test**：验证用户或系统行为，不依赖源码字符串或组件内部实现。
- **Golden master**：当前 Vue 在关键流程、视口、主题和语言下的行为与视觉基线。
- **Delta gate**：阻止未映射上游前端变更合并的 CI 检查。
- **Upstream delta record**：`upstream-frontend-delta.json`，记录上游 base/head、文件、分类、React 目标、测试和跳过理由的持久输入。
- **Durable ledger**：`docs/frontend-migration/ledger.md` 中的持久任务记录，在 OpenSpec 归档后继续记录任务状态。
- **Cutover**：将 React 迁回 `frontend/`、删除 Vue 并切换生产构建输入的独立发布步骤。
- **Plus-owned behavior**：Plus 保留的安全、身份、审计、计费、UI 或运维契约，优先于上游冲突实现。
