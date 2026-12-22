# 前端迁移清单说明

本目录是 React 全量重写的静态输入快照。`generated.json` 与 `summary.json` 由迁移工具从 Git 跟踪的 `frontend/` 和 `frontend-react/` 生成；分类 Markdown 保留 Vue 迁移清单及人工审计说明。所有机器数量以 `summary.json` 为准；`summary.json` 的分类计数覆盖两棵树，分类 Markdown 中的 `frontend/src/...` 数量仅指 Vue 树。

## 清单文件

- `summary.json`：机器可读数量摘要。
- `routes.md`：63 个普通静态懒加载路由、1 个 NotFound、14 个动态协助路由、7 个重定向、1 个 OAuth 别名。
- `vue-files.md`：全部 378 个 Vue 文件。
- `views.md`：`frontend/src/views/` 下 96 个视图文件。
- `components.md`：`frontend/src/components/` 下 260 个组件文件。
- `feature-vue-files.md`：`frontend/src/features/` 下 17 个 Vue 文件。
- `feature-typescript.md`：`frontend/src/features/` 下 6 个生产 TypeScript 模块。
- `api-modules.md`：75 个 API 模块及独立的直接网络调用点。
- `utils-constants-types.md`：66 个 utils、5 个 constants、5 个 types。
- `composables-stores.md`：38 个 composable、10 个 store。
- `i18n-tests.md`：33 个语言模块/语言、579 个 Vue 源码测试；两棵前端树的布局与 E2E 汇总见 `summary.json`。
- `feature-matrix.md`：35 个功能域与迁移阶段。
- `module-feature-map.md`：页面内嵌子功能、API 模块与验收要求，防止遗漏。
- `special-capabilities.md`：不能按普通 CRUD 迁移的特殊能力。
- `layout-blockers.md` 记录当前 Vue 浏览器验收差异。
- `other-inputs.md` 补足入口、组件和视图内 TS、指令、样式、静态资源、测试辅助、文档及构建文件。所有清单按路径去重后覆盖整个 Git 跟踪的 `frontend/`。
- `route-owners.md` 将每条入口映射到功能域和任务。

## 使用规则

1. 每迁移一个页面，必须更新 `frontend-migration.json` 映射。
2. 每完成一个任务，按 `playbooks/DURABLE_LEDGER.md` 更新证据和任务状态。
3. 不得以“文件已创建”代替行为验收；必须通过对应测试与浏览器验证。
4. 上游变动单独记录到 delta。冻结后的 Plus 基线通过增量记录更新，不覆盖旧证据。
5. 本目录已纳入版本控制；`generated.json` 是完整双树证据，分类 Markdown 用于人工迁移审计。
6. 重新生成清单后，必须同步 `summary.json`、`generated.json` 与受数量变化影响的分类说明。
