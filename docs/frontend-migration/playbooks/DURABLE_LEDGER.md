# 迁移账本与冻结源

## 从本地计划初始化

0.6 在干净 worktree 记录 Plus 提交、上游仓库与 UPSTREAM.md 的真实 peeled commit、前端树摘要和工具链输入。冻结前对照工作区未提交的前端变化，列为后续增量，禁止把混杂现场当成已提交基线。

0.9 建立 docs/FRONTEND_ARCHITECTURE.md、docs/FRONTEND_MIGRATION.md、docs/FRONTEND_TESTING.md。0.11 将任务 ID、描述、依赖、状态、证据和交接字段写入 docs/frontend-migration/ledger.md。将本地 specs 中的持久契约、验收表、入口归属、执行顺序和手册内容整理进上述文档及其相对链接，把 schema 与正反样例放入 tools/frontend-migrate/schemas/。空白证据不可继承完成状态。新克隆应能仅从持久文件恢复，不要求 GitHub issue、本地计划或其他 agent 会话。

1.14、0.10 在干净树生成 docs/frontend-migration/inventory/ 及 summary.json。Git 跟踪的 frontend/ 路径集合与各清单的并集逐项比较，另记录外部依赖如 docs/legal 和 backend/internal/pkg/cnmodels/models.json。0.8 在根目录生成 frontend-migration.json。每个唯一源文件一条，vue 字段表示历史输入路径，包含 TS、测试、配置、资源、文档。多源可共用目标，拆分时 react 表示主目标，relatedTargets 列出其他目标。不要为清单间重叠重复建账。ownerTask 指向最终验收任务，开发和测试的中间任务可以先完成。

## 状态与检查

- pending 已分配任务和计划目标，允许目标尚不存在。in-progress 正在实施。阻塞记到 ledger，既有状态不得当作通过。
- ported 要求实际目标、适用契约数组、测试路径和脱敏证据。无适用契约用空数组。CI 校验真实文件、测试结果、证据和 ownerTask 完成状态。禁止路径越界、重复来源、孤立引用、未验证骨架和伪造证据。文档或资源可关联检查其引用或产物的测试。
- skipped 仅限无产品行为的 Vue 专属输入或明确排除的上游差异，需理由、影响、责任任务、替代或不适用证明。既有功能和测试场景不可跳过。所有状态变更同时更新持久 ledger，本地计划存在时再同步复选框。无映射的工具、建账与发布任务只查各自交付物。
- 0.12、1.17 的 CI 读取持久文件，按路径集合、任务 ID、依赖、状态和证据校验。禁止比较任务总数与模块总数。迁移期允许其他任务尚未完成；验收前必须没有 pending/in-progress 或未解决差异。故意删一条、换一条但保持总数、重复来源、移除测试或回退状态都要使相应检查失败。

## 双目录期间与切换后

每次 Vue 生产变更按上次已核对的 Plus SHA 对比新增、修改、删除和重命名，记录增量、重开受影响条目和依赖任务，重新冻结相关契约与证据。删除要保留历史来源、行为处置和回归证据。0.12 在 CI 检出漏记，11.1 冻结后再对最后一个 Vue 树做双向差集。

11.15 记录最终 Vue SHA、路径及摘要快照。历史 vue、SHA 和旧证据不改写；现行 react、relatedTargets、api、tests、delta 目标、工具配置和文档示例迁至 frontend/。切换后的 CI 对持久历史快照与增量核对来源，对当前 React 树检查目标，不能向已删除的 Vue 路径查存在性。后续上游同步以独立 delta 追加映射和处置历史。新 React 原生功能单独登记，禁止伪造 Vue 来源。
