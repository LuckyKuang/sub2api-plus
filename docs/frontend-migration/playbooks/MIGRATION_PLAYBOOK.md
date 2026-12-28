# 单页面 Vue→React 迁移手册

路径相对仓库根。以下 CLI 接口已由 `tools/frontend-migrate/` 实现，并可在验证容器内执行。示例用 Keys，生成器禁止覆盖已有工作。

## 0. 输入

- Vue 页面路径。
- 对应路由与 meta。
- API 模块与类型。
- en/zh locale namespace。
- 现有单元、集成、E2E、布局测试。
- `inventory/module-feature-map.md` 中该页面包含的所有子功能行。
- `inventory/special-capabilities.md` 中适用的特殊能力。

## 1. 生成 dossier

```bash
# 在验证容器内执行
git worktree add /tmp/sub2api-vue-reference <pre-cutover-sha>
python3 tools/frontend-migrate/dossier.py --root /tmp/sub2api-vue-reference --vue frontend/src/views/user/KeysView.vue --output /tmp/keys.json
```

确认 dossier 包含：

- 路由、标题、权限、公开设置依赖。
- 子组件与映射状态。
- API endpoint 与取消/重试语义。
- i18n key 与动态 key。
- storage key 与版本。
- 定时器、轮询、WebSocket、SSE。
- 浏览器 API、指针、文件、iframe。
- 现有测试与 layout fixture。

## 2. 建立行为清单

至少写出：

- 成功场景。
- 失败场景。
- 边界场景。
- 必须副作用。
- 禁止副作用。
- 加载、空、错误、禁用、只读状态。
- 键盘与焦点行为。
- 移动端与桌面端差异。

## 3. 迁移契约层

按顺序：

1. 类型与 DTO。
2. API endpoint 与错误映射。
3. locale key。
4. storage key/schema。
5. 路由 meta 与守卫。
6. 纯业务计算。

契约层必须有测试，不依赖 React 渲染。

## 4. 生成 React 骨架

```bash
# 在验证容器内执行
python3 tools/frontend-migrate/scaffold.py --dossier /tmp/keys.json --target frontend/src/features/keys
```

骨架必须标记 `unverified`，不得直接视为完成。

## 5. 实现页面

- 使用项目共享组件，不创建重复 Button/Select/Dialog/DataTable。
- 服务端状态使用 Query，客户端状态使用 Zustand。
- 所有异步操作支持取消、迟到隔离和卸载清理。
- 所有交互状态齐全。
- 样式只使用现有 token。
- 不引入 `transition: all`、大面积 blur、无限装饰动画。
- 小于 1024px 时按移动卡片/筛选规则实现，1024px 起验证桌面布局。展开下拉、表格、分页和浮层按 CONTRIBUTING.md 与 design-system-parity 验收。

## 6. 迁移测试

1. 纯逻辑测试优先迁移。
2. Vue 组件测试改写为 RTL 行为测试。
3. 为源码断言增加行为证据，保留安全、构建和样式门禁。原 Vue 测试在 11.4 核对逐场景替代后移除。
4. 增加迟到响应、取消、重复提交、权限和清理测试。
5. 更新 Playwright 与 layout fixture。

## 7. 视觉与交互验证

必须检查：

- 375×812、768×900、1000×600、1023×900、1024×900、1440×900。
- light/dark。
- en/zh。
- 长文本、空列表、加载、错误。
- 键盘 Tab、Escape、焦点恢复。
- reduced-motion。
- sticky bar、表头、分页不遮挡内容。

## 8. 更新映射

按 DURABLE_LEDGER 和 frontend-migration.example.json 填写真实路径、ownerTask、场景与证据。只有整个模块通过验收后才设为 ported。中间任务独立交接，不得提前关闭父模块。上游参考树从指定 SHA 读取，切换后目标前缀使用 React `frontend/`；该流程为历史记录，阶段三后不再保留 Vue 生产树。

## 9. 完成门槛

逐项满足 AGENT_GUIDE 的适用条件，确认无 Vue 运行时或未验证骨架，路由与调用方已联通，记录通过证据、阻塞与后续任务。
