# Vue 布局基线待处理项

2026-12-13 按 OpenSpec `react-frontend-full-rewrite` 任务 0.14 复核。权威来源为 `AGENTS.md` 的 Console Shapes / Select Controls / Filter Widths，以及 `CONTRIBUTING.md` 的 Development Checks / Requirement-based Test Design。所有验证均在 Colima 一次性容器内执行；宿主仅阅读输出和修改源码。

## 基线证据与修正

- 任务提供的干净 Vue 基线输出：`/private/tmp/claude-501/-Users-pontus-DevTools-code-Learning-sub2api/53e92ed2-7480-4e36-b50d-ed1d01c5a038/tasks/bdarudah9.output`。
- 该文件实际汇总为 **532 项中 456 通过、76 失败**（文件末尾第 2178–2179 行）。旧清单的“448 通过、84 失败”与输出不一致，以完整输出的 456/76 为准。
- 76 个失败覆盖 19 个测试标题，每个标题均在 user/admin 的 light/dark × en-US/zh-CN 四个 project 中失败。失败原因不是单一业务回归：包含过期尺寸/结构断言、两个测试夹具或采样问题，以及样式 token 注释/字面量维护问题。
- 未把实测值直接抄为期望。尺寸断言引用当前 token 或权威阶梯；结构断言保留顺序、不重叠、可见性、滚动、键盘和副作用检查。

## 逐项处理

| 失败类别 / 测试入口 | 期望来源与基线差异 | 处理与保留的行为断言 |
| --- | --- | --- |
| 桌面侧栏间距：`admin-layout.spec.ts` / admin keeps original horizontal reservations；`user-layout.spec.ts` / ordinary pages | 旧断言 24px；`styles/console.css` 的桌面 `--shell-gap` 为 14px，实测间距 14px | 更新为 14px 并引用 token；保留折叠侧栏、左右对称、固定表头/分页、横向滚动和文档不溢出的断言 |
| 窄屏外距：`user-layout.spec.ts` / user content；`admin-layout.spec.ts` / admin mobile cards；`three-zone-contract.spec.ts` / mobile clients | 旧断言 12/16px；当前共享 `--shell-gutter` 为 768px 以下 8px、768–1023px 10px | 按 token 断点更新；保留 320/390/767/768/1023 边界、字段完整、选择/操作、主题 portal 和文档滚动断言 |
| 折叠侧栏：`admin-layout.spec.ts` / admin reservations；`user-layout.spec.ts` / user content | 旧断言 72px；`styles/console.css` 的桌面折叠 `--sidebar-width` 为 68px | 更新为 68px 并引用 token；保留折叠后内容间距、表格滚动和分页固定断言 |
| 容器圆角：`user-layout.spec.ts` / user workspace；`admin-layout.spec.ts` / admin reservations；`three-zone-contract.spec.ts` / desktop、middle corners、user client | 旧断言 16px；`AGENTS.md` 与 `CONTRIBUTING.md` 规定 container 12px > card 10px | 更新为 12px；保留四角一致、卡片不大于容器、滚动时圆角不被裁切、static frame/scrollport 半径关系 |
| 工作区间距：`three-zone-contract.spec.ts` / desktop shell | 旧断言 16px；共享 `--shell-zone-gap` 为 10px | 更新为 10px 并引用 token；保留三区顺序、仅中区滚动和文档不滚动 |
| 行操作高度：`user-layout.spec.ts` / user tables | 旧断言至少 28px；compact control 的 `--control-height-xs` 为 24px，tag 圆角为 4px | 更新为至少 24px，并新增 4px tag 圆角断言；保留换行、实线边框、名称单行、悬停与空状态卡片断言 |
| 风控标题结构：`admin-layout.spec.ts` / risk heading | 旧断言强制三行；当前标题下方是 tabs/actions 共享的 wrapping toolbar | 允许桌面同一行或窄屏换行，但新增 actions 不早于 tabs 且不重叠的断言；保留标题→tabs→actions 顺序、右对齐、无边框 tabs 和无横向溢出 |
| 提示词审计操作位置：`admin-layout.spec.ts` / prompt actions | 旧断言要求 actions 前一个元素是 end-time label；当前主筛选行最后是 advanced toggle | 改为验证 actions 紧跟 advanced toggle、位于 `.filter-field` 之外且为行末；保留右对齐、不重叠、32px 对齐和无横向溢出 |
| 代理控件高度：`admin-layout.spec.ts` / proxy filters | 旧断言 36px；`AGENTS.md` / `CONTRIBUTING.md` 规定普通 control 32px | 更新为 32px；保留 390/1024/1280/1818 宽度、7 个操作、换行不越界、右对齐和无横向溢出 |
| 图生图模式卡：`user-audit-workspaces.spec.ts` / image task cards | 旧断言强制 320px 纵向堆叠；R1/R2 要求两卡适配手机且保持共享布局，当前横向 pair 实测不重叠 | 改为轴对齐不重叠断言（允许堆叠或横向 pair）；保留视口内、创建禁用、历史可见、键盘切换和单一 app layout |
| 推广邀请表：`user-audit-workspaces.spec.ts` / real affiliate layout | 2560×1205 下十行全部放得下，`useStaticTableHeaders` 按设计不拆分；旧夹具却等待 static viewport | 保留 2560 宽度，将夹具高度改为 900，真实触发溢出；保留十行、static header/body 同步、独立滚动、分页与无写入副作用 |
| 记录卡片像素：`admin-hover-cards.spec.ts` / frozen cells、reported IP and usage rows | 旧采样固定取底边上方第 4px，落在 fill 而非 1px inset hairline；角点单像素又命中 hairline/抗锯齿而非透明 gap | 底边改采样 padding-box 内第 3/4px 并取最强对比，明确排除第 2px 透明 gap；角点断言改为“不得画成实心 fill”，另有独立 gap 透明度断言；保留冻结/普通列连续性、rest/hover/selection 和滚动断言 |
| 样式维护：`styles/tables.css`、`styles/console.css`、`styles/surfaces.css` | `.table-action` 使用字面量 24px；两处注释仍描述旧的 search 宽度和 16px/8px 圆角 | 字面量改用 `var(--control-height-xs)`；注释同步当前单一 filter 宽度和 12px/10px/6px 阶梯 |

## 验证记录

镜像：`sub2api-validation:7e944f8b4b224e77`（image ID `sha256:02c001fc2aacd7bda1299877ba39ba9bd856e0d20376cc395ccd08d6d81006e7`）。运行环境：`DOCKER_HOST=unix:///Users/pontus/.colima/default/docker.sock`，容器内 `PATH=/usr/local/node/bin:$PATH NODE_OPTIONS=--max-old-space-size=4096 SUB2API_IN_VALIDATION=1`。

聚焦诊断命令（在一次性 writable `/tmp/validation` 副本中安装冻结依赖后执行）：

```bash
pnpm exec playwright test --config layout-tests/playwright.config.ts \
  --project=user-layout-light-en-US --project=admin-layout-light-en-US \
  --workers=1 --grep "real affiliate layout|frozen cells retain card paint"
```

结果：5 项中 1 通过、4 失败；确认 1440px affiliate 路径通过、2560px 无溢出路径不拆分，以及记录像素采样偏离 hairline。诊断后已移除容器。修复后的聚焦复验：记录像素 4/4 通过；响应式外距、折叠侧栏与移动卡片 7 项中 3 项通过、4 项为上述像素采样问题，随后像素修复复验 4/4 通过。

最终完整重跑命令（宿主启动，测试全部在一次性 writable `/tmp/validation` 副本中执行）：

```bash
DOCKER_HOST=unix:///Users/pontus/.colima/default/docker.sock docker run --rm \
  --label sub2api-validation=layout-014 --cpus 4 --memory 8g \
  -v /Users/pontus/DevTools/code/Learning/sub2api/.claude/worktrees/react-frontend-implementation:/src:ro \
  -e NODE_OPTIONS=--max-old-space-size=4096 -e SUB2API_IN_VALIDATION=1 \
  sub2api-validation:7e944f8b4b224e77 bash -lc '
    export PATH=/usr/local/node/bin:$PATH
    cp -a /src /tmp/validation
    cd /tmp/validation
    pnpm --dir frontend install --frozen-lockfile --config.confirmModulesPurge=false &&
    pnpm --dir frontend run test:layout &&
    pnpm --dir frontend exec vitest run \
      src/styles/__tests__/radiusLadder.spec.ts \
      src/styles/__tests__/controls.spec.ts \
      src/styles/__tests__/shellZones.spec.ts \
      src/styles/__tests__/filterWidths.spec.ts \
      src/styles/__tests__/tables.spec.ts
  '
```

最终结果（`/private/tmp/layout-014-final-2.output`）：

- `pnpm --dir frontend run test:layout`：**532/532 通过**，0 失败，9.7 分钟。
- 五个样式契约测试文件：**51/51 通过**。
- 容器退出码 0，`--rm` 自动移除；无残留项目验证容器或历史可写快照。

**0.14 已解决，无未解决布局阻塞。** 本次修改仅涉及 `frontend/layout-tests/`、`frontend/src/styles/` 与本清单。视觉基线冻结可由父任务继续；未修改 React 候选、后端、工具、CI 或其他文档。
