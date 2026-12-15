# 特殊前端能力清单

本文件列出不能按普通 CRUD 页面迁移的能力。每项必须在 React 中有等价实现与回归测试。

## 1. 会话与安全

- Axios token 刷新、单文档 Promise 去重、Web Locks 跨标签页串行化。
- `auth_token`、`auth_user`、`refresh_token`、`token_expires_at`、`pending_auth_session`。
- 管理员和用户 UI 请求头与只读协助视角。
- 协助视角 generation 隔离、迟到响应丢弃、图片读取取消。
- 合规拦截事件与全局对话框。
- 路由确认后提交协助视角，候选请求不得泄漏。
- CSP nonce、公开配置注入、HTML ETag、静态资源 immutable 缓存。

## 2. 实时通信

- Ops WebSocket：token subprotocol、自动重连、指数退避、stale 超时、offline、jitter、最大重连次数。
- QPS WebSocket URL 构造与 `ws:`/`wss:` 选择。
- 账号测试 SSE：POST + `fetch` + `ReadableStream`，支持取消与分块解析。
- Key 测试 POST 读取完整响应，解析 JSON 文本和图片，区分超时、主动取消和空输出。
- 自动刷新：可见性、离线、Retry-After、指数退避、并发合并、暂停/恢复。

## 3. 认证

- 邮箱密码登录、注册、邮箱验证、忘记/重置密码。
- TOTP 2FA、step-up、倒计时与卸载清理。
- Passkey/WebAuthn：base64URL challenge、credential create/get、CAPTCHA proof。
- OAuth：通用回调、LinuxDo、微信、钉钉、OIDC、MCP authorize。
- 验证码：Cloudflare Turnstile、腾讯天御、阿里云验证码；程序化触发与区域隔离。
- pending OAuth 创建账号、邀请码、促销码、推荐码。

## 4. 支付

- Stripe Payment Element 按需加载、`confirmPayment`、暗色外观、ready/error/change 生命周期。
- Airwallex 按需初始化、弹窗与回调。
- 支付二维码、微信 JSAPI/H5/native deep link、`WeixinJSBridgeReady`。
- Stripe popup：`window.open`、`event.source`/origin 校验、轮询、关闭与恢复快照。
- 订单状态轮询、支付结果页、取消订单、失败重试。

## 5. 数据表格

- 桌面表格与 1024px 以下移动卡片。
- 服务端分页、排序、列显隐、列偏好持久化。
- sticky columns、静态 header/body 同步、透明表面裁剪。
- 大数据虚拟滚动。
- 微信式框选、滚轮持续选择、边缘自动滚动、Y 坐标二分查找。
- 行操作 ActionMenu、编号 Pagination、加载骨架、空/错状态。

## 6. 拖拽与指针

- 管理员分组拖拽排序。
- 自定义页面悬浮按钮 Pointer Capture 拖拽与点击抑制。
- 文件拖放上传。
- ResizeObserver、visualViewport、锚点下拉定位。

## 7. 文件与存储

- FormData 上传、头像压缩、图片预览。
- Blob 下载、ZIP、XLSX writer-only 导出、JSON 导出。
- 剪贴板 API 与 `execCommand('copy')` fallback。
- localStorage/sessionStorage 全部 key 与版本迁移。
- Batch Image IndexedDB 预览缓存与 Object URL 清理。

## 8. 内容与 iframe

- `marked` + `DOMPurify.sanitize`。
- 按来源区分首页管理员 HTML、公告、法律文档、支付帮助、模型说明、自定义页 Markdown、SVG、代码高亮和邮件预览 sandbox。
- 自定义页面按菜单可见性、page_slug 或 md: 选择 Markdown 或 HTTP(S) iframe。仅对照 `utils/embedded-url.ts` 的既有调用验证 user_id、token、theme、lang、ui_mode、src_host、src_url，禁止向新目的地扩散。用合成值检查，完整 URL 不可进入日志、录屏和快照。插件 fragment 协议单独验收。
- 插件 UI iframe：`sandbox="allow-scripts"`、无 `allow-same-origin`、fragment bridge token、`event.origin === "null"`。
- 插件 bridge 请求超时、导航失效、卸载清理。

## 9. 图表与可视化

- Chart.js Line、Bar、Doughnut。
- 实时运维图表、Token 趋势、模型/分组分布、收入趋势。
- React 侧使用 `react-chartjs-2`，保留现有配色与 tooltip。

## 10. 布局与浏览器 API

- 侧边栏折叠、移动抽屉、Header、公告、版本菜单。
- 全屏运维工作区：query 参数 + Escape，不使用 Fullscreen API。
- driver.js 新用户引导与 portal 状态。
- 路由 prefetch、navigation progress、chunk load error 限流刷新。
- iOS viewport、safe-area、主题与外观 CSS Variables。

## 11. 上游迁移

- Vue SFC dossier 生成。
- 组件映射 registry。
- API/类型/locale/工具函数 codemod。
- 上游 delta 分类与 React 影响分析。
- `frontend-migration.json` 映射门禁。
