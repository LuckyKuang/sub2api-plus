# Sub2API 插件开发教程

本文面向希望为 Sub2API 开发、打包和发布插件的团队。传输插件是独立进程和静态 UI 组成的 `.s2plugin` 包，宿主通过稳定的 gRPC 协议调用它。声明式请求插件由宿主读取清单和配置。本文说明两种能力的准备方式与职责边界。

本文不是一个可直接安装的完整插件，也不代表 Sub2API 已经发布对应的官方插件包。当前文档主要描述公开协议、宿主边界和开发流程。后续是否发布可安装包、支持哪些 Provider，以及如何提供示例仓库，都需要另行公告。

## 1. 准备开发环境

建议使用以下环境：

- 使用本仓库 Go SDK（`backend/pkg/pluginapi/v1`）时，Go 工具链须满足
  [`backend/go.mod`](../backend/go.mod) 的声明；独立实现 gRPC 客户端时，按所用语言及生成代码的要求准备工具链；
- Node.js（仅在插件 UI 使用 JavaScript 时需要）；
- Git；
- 与目标部署环境一致的构建工具链。

协议定义和通用说明位于：

- `backend/pkg/pluginapi/v1/plugin.proto`：进程间消息和流式请求定义；
- `backend/pkg/pluginapi/v1/runtime.go`：插件进程启动入口；
- `backend/pkg/pluginapi/v1/manifest.schema.json`：包清单 JSON Schema；
- `backend/pkg/pluginapi/docs/`：开发、UI Bridge、包格式和安全边界说明。

目前暂未提供可直接复制的官方示例源码。开发者可以按照本文的目录和协议说明创建自己的插件工程；示例仓库发布后，会在本文补充正式的获取地址、目录说明和版本要求。公开协议始终以 `backend/pkg/pluginapi/` 为准。

## 2. 创建插件工程

在示例仓库发布前，可以先创建一个独立的 Go 工程，目录建议如下：

```text
my-plugin/
├── cmd/<plugin>/main.go
├── internal/pluginconfig/
├── internal/transport/
├── ui/index.html
├── ui/assets/
├── tools/
├── manifest.source.json
└── build.sh
```

开发时至少准备以下部分：

1. `manifest.source.json`：插件 ID、名称、版本、作者、能力和兼容的 Sub2API 版本；
2. `cmd/<plugin>/main.go`：启动入口和运行时版本注入，并同步打包器中的构建目标和二进制名称；
3. `internal/pluginconfig/`：配置结构、默认值、严格校验和规范化；
4. `internal/transport/`：HTTP 客户端、代理、请求头、请求体、网络连接参数、响应流和资源回收；
5. `ui/index.html` 与 `ui/assets/`：插件自己的配置界面；
6. 单元测试、进程集成测试和目标平台构建配置。

入口文件应保持很小，只负责调用 `pluginv1.Serve`。实际逻辑放在可独立测试的包中，避免把配置解析、网络请求和协议组装全部写在 `main.go`。

## 3. 编写运行时

运行时实现 `TransportPlugin` 服务，必须满足以下约定：

| 方法 | 要求 |
| --- | --- |
| `GetInfo` | 返回的插件 ID、版本、协议版本、传输 API 版本和能力必须与清单一致。 |
| `Health` | 快速返回进程是否可以接收新请求，不执行长时间网络探测。 |
| `ValidateConfig` | 严格解析 JSON，拒绝未知字段和非法范围，并返回完整的规范化配置。 |
| `ApplyConfig` | 成功后原子切换配置；失败时保留旧配置和旧连接。 |
| `TestConfig` | 针对已保存配置进行快速诊断，返回简短、可展示的结果。 |
| `Forward` | 按协议接收请求流，发出上游请求，再按顺序返回响应流。 |

请求帧顺序为 `start`、零到多个 `body_chunk`、`body_end`；响应帧顺序为 `start`、零到多个 `body_chunk`、`end`。不能继续处理时发送 `error` 帧。

`ForwardResponseError.request_sent` 必须准确：只有在能够确认尚未调用上游 HTTP Transport 时才返回 `false`；一旦已经调用，或无法确认上游是否收到请求，就返回 `true`。宿主会据此决定是否允许切换账号重试，避免重复执行同一个请求。

资源管理也属于运行时契约：复用 HTTP Transport 和连接池，配置切换时关闭旧空闲连接，沿用 gRPC stream 的 context 取消 DNS、连接、上传和响应读取，并始终关闭上游响应体。日志和错误消息不能包含 Token、代理凭据、完整请求体或敏感响应头。

## 4. 设计插件配置

插件配置由插件定义，由 Sub2API 加密保存。推荐流程是：

1. 在 `internal/pluginconfig.Config` 中定义字段和默认值；
2. 使用 `json.Decoder.DisallowUnknownFields` 等严格方式解析；
3. 将空对象规范化为完整默认配置；
4. 在 `ValidateConfig` 和 `ApplyConfig` 中复用同一套校验；
5. 配置应用成功后再让宿主保存，保存失败时允许恢复旧配置。

JSON 字段统一使用 `snake_case`。敏感配置不要放入 URL、UI 通知、诊断结果或日志。插件不应从 UI 读取、刷新或持久化 OAuth Token；宿主只在运行时调用需要的网络转发接口。

## 5. 实现插件自己的配置 UI

UI 是插件包内的静态页面，不需要修改 Sub2API 前端源码。宿主会在受限 iframe 中加载 `ui/index.html`，并通过 UI Bridge 提供配置读写和测试能力。

页面初始化流程：

1. 加载包内 HTML、CSS 和 JavaScript；
2. 创建 Bridge 并注册 `message` 监听；
3. 发送 `sub2api.plugin.ready`；
4. 调用 `config.load` 渲染表单；
5. 编辑后调用 `config.save`；
6. 测试前先保存，再调用 `config.test`；
7. 页面卸载时调用 `dispose()`。

当前 Bridge 支持：

| 消息 | 用途 |
| --- | --- |
| `config.load` | 读取当前配置。 |
| `config.save` | 提交配置，由运行时校验、应用并加密保存。 |
| `config.test` | 运行已保存配置的诊断。 |
| `ui.resize` | 调整配置 iframe 高度。 |
| `ui.notify` | 显示成功、错误或提示消息。 |

每条消息都必须带 `request_id`，并校验 `event.source`、消息来源标识和 Bridge Token。不要依赖 CDN、远程脚本、Cookie 或本地存储。页面需要兼容窄屏和明暗主题，并正确处理加载、保存、测试、超时和未保存状态。

详细信封格式见 `backend/pkg/pluginapi/docs/ui-bridge.md`。如果后续示例仓库提供可复用的 Bridge SDK，本文会在示例仓库章节补充对应路径和使用方式。

## 6. 编写包清单

只维护 `manifest.source.json`，不要手工编辑构建目录中的 `manifest.json`。至少需要填写：

```json
{
  "schema_version": 1,
  "id": "example.openai.transport",
  "name": "Example OpenAI Transport",
  "version": "0.1.0",
  "requires": {
    "sub2api": ">=0.1.179 <0.2.0",
    "recommended_sub2api_version": "0.1.179",
    "tested_sub2api_versions": ["0.1.179"],
    "plugin_protocol": 1,
    "transport_api": 1,
    "ui_bridge": 1
  },
  "capabilities": [
    {
      "id": "openai.oauth.outbound_transport.v1",
      "platform": "openai",
      "account_type": "oauth"
    }
  ],
  "runtimes": {},
  "ui": { "entrypoint": "ui/index.html" },
  "files": {}
}
```

打包器会自动填充目标平台运行时、UI 和运行时文件的 SHA-256。清单中的 `requires.sub2api` 是硬兼容范围；`tested_sub2api_versions` 应只填写真实验证过的版本；`recommended_sub2api_version` 用于管理页面展示。

### 纯请求处理包（schema v2）

声明式前置提示词使用 `schema_version: 2` 和 `request.instructions.prepend.v1`。纯请求包不包含运行时、UI 或文件哈希，宿主只解析签名清单并保存加密配置：

```json
{
  "schema_version": 2,
  "id": "example.prompt.stepfun",
  "name": "StepFun prompt",
  "version": "0.1.0",
  "requires": {
    "sub2api": ">=0.1.179 <0.2.0",
    "tested_sub2api_versions": ["0.1.179"],
    "plugin_protocol": 1,
    "transport_api": 1,
    "ui_bridge": 1
  },
  "capabilities": [
    {
      "id": "request.instructions.prepend.v1",
      "platform": "stepfun",
      "account_type": "oauth"
    }
  ]
}
```

管理页使用宿主提供的角色表单。名称和专长使用单行输入框，系统提示词及平台和账号类型的覆盖支持直接输入多行 Markdown。表单顶部列出已填写非空平台覆盖的平台，点击平台名会定位到对应的提示词输入框。管理 API 使用以下 JSON 配置格式：

```json
{
  "name": "技术助手",
  "description": "技术写作与故障排查",
  "prompt": "默认使用中文回答。",
  "group_ids": [12, 35],
  "platform_overrides": {"stepfun": "默认使用中文，保留产品英文名。"},
  "account_overrides": [
    {"platform": "stepfun", "account_type": "oauth", "text": "默认使用中文，保留 Step Plan 产品名。"}
  ]
}
```

`name`、`description` 和 `prompt` 分别为角色名称、专长和默认系统提示词，均可省略。选中的提示词非空且配置了名称时，宿主按 `【名称】`、换行、提示词正文的格式注入。专长作为角色资料保存在配置中。模型与账号沿用网关路由。

提示词取值优先级为精确平台+账号类型、非空平台覆盖、非空 `prompt`、旧字段 `default_text`。空的账号覆盖表示该账号类型不注入。同一插件只取一条文本，多个插件的非空文本按稳定的插件/绑定顺序拼接。文本只在最终协议组包点插入，不执行模板、不读取变量、不访问网络。清单声明的平台和账号类型必须具体；纯请求包不能声明可执行载荷或动态 UI。

声明式配置可通过 `group_ids` 限定提示词的生效分组，数组元素为不重复的正整数分组 ID。非空名单对通用、平台和账号类型提示词统一生效。编码小助手（`local.coding-assistant`）必须填写至少一个分组才会注入提示词，缺失或空名单时保存的文本只作为草稿。宿主按 API Key 鉴权确认的入口分组匹配，聚合 Key 使用本次鉴权绑定的分组，Composite 使用入口分组。此分组随请求和 Responses WebSocket 回合传递，调度回退与账号切换继续使用同一个入口分组。已有同 ID 的编码小助手配置在宿主升级后可通过选择分组恢复生效。

声明式请求绑定支持 `oauth`、`apikey`，以及 Antigravity 的 `upstream`、Anthropic 的 `bedrock` 和 Anthropic/Gemini 的 `service_account`。`setup-token` 使用同平台的 `oauth` 绑定。Composite 按实际凭据账户匹配。管理页统一启用纯请求包的绑定并分配灰度比例，空配置时请求原样转发。

文本在每次匹配的推理请求或原生 Responses `response.create` 回合中加入。已有系统指令、工具、媒体和客户端输入保留。Antigravity 在托管身份指令之后加入角色文字，再添加客户端系统指令。TypeSafe 在每道题的 `instructions` 中加入角色文字，具体合并见 [System One](providers/TYPESAFE.md#request-shape)。Bedrock 在签名之前完成注入。音频 Live、模型发现和 token 计数使用自身的协议路径。Gemini 引用显式 `cachedContent` 时，沿用缓存中的系统指令。

提示词可超过 16 KiB。默认提示词、平台覆盖和账号覆盖都计入整份配置 JSON 的 4 MiB 上限，文本不得包含 NUL。注入前的请求体超过 32 MiB 时跳过前置提示词。

### 多平台出站传输包（schema v2）

`outbound.transport.v1` 允许同一套传输协议服务项目平台目录中的 OAuth 和 API Key 推理路径。包仍需目标平台运行时、静态 UI 和文件哈希；宿主按本次凭据 owner 的 `platform + account_type` 选择发送者，同一组合最多一个活动传输槽。

```json
{
  "schema_version": 2,
  "id": "example.stepfun.transport",
  "name": "StepFun transport",
  "version": "0.1.0",
  "requires": {
    "sub2api": ">=0.1.179 <0.2.0",
    "tested_sub2api_versions": ["0.1.179"],
    "plugin_protocol": 1,
    "transport_api": 1,
    "ui_bridge": 1
  },
  "capabilities": [
    {"id": "outbound.transport.v1", "platform": "stepfun", "account_type": "oauth"}
  ],
  "runtimes": {"linux-arm64": {"path": "bin/plugin"}},
  "ui": {"entrypoint": "ui/index.html"},
  "files": {
    "bin/plugin": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    "ui/index.html": "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210"
  }
}
```

哈希值必须是包内实际文件的 SHA-256；上面的十六进制只是形状示例，不能直接发布。v1 `openai.oauth.outbound_transport.v1` 继续可用。v2 精确范围优先，未命中时回退 v1；不同平台/账号类型可以分别灰度。原生 Gemini/Antigravity 发送点、WebSocket 传输以及逐平台真实账号矩阵仍需在对应网关和部署环境单独验证，不能由通用 HTTP 单测代替。

### 混合包：传输 + 请求指令

同一 schema v2 清单可以同时声明 `outbound.transport.v1`（或 v1）与 `request.instructions.prepend.v1`。配置所有权是固定的：

- 运行时拥有除 `request_instructions` 之外的所有字段。宿主在校验、应用或回滚运行时配置前移除该节。
- 宿主拥有 `request_instructions`，其结构和取值规则与纯请求包相同。宿主在保存前校验该节，并与运行时字段一起持久化。
- 启用混合包会同时启用已声明的传输和指令绑定；配置保存成功后，新请求立即使用新的指令文本，传输继续使用同一份持久化配置。
- 迁移 `317_plugin_bindings_transport_exclusive.sql` 只让传输能力占用每个 `capability + platform + account_type` 的唯一槽位；多个纯指令包可以在同一范围共存，并按稳定的插件 ID/绑定顺序拼接。

## 7. 生成密钥并签名

生产包应始终签名，宿主默认拒绝未签名包。可以使用插件工程中的密钥生成工具生成一对 Ed25519 密钥；示例仓库发布后会提供标准工具和完整命令：

```bash
go run ./tools/keygen -out build/keys/my-publisher
```

生成的 `my-publisher.private` 只保存在受控的开发机或 CI Secret 中，不能提交到源码仓库、插件包或部署服务器。公钥是 Base64 文本，可以提供给部署者。

插件工程的 `build.sh` 应调用标准打包器。自定义发布者密钥时必须同时提供 `-signing-key` 和 `-key-id`：

```bash
./build.sh \
  -signing-key /安全目录/my-publisher.private \
  -key-id my-publisher-v1 \
  -output dist/my-openai-plugin.s2plugin
```

签名覆盖最终 `manifest.json` 的精确字节；清单中的文件哈希再覆盖运行时和 UI 文件。签名完成后不要重新格式化 `manifest.json`。

部署者在 Sub2API 配置文件中追加公钥：

```yaml
plugins:
  allow_unsigned: false
  trusted_publishers:
    my-publisher-v1: "BASE64_ED25519_PUBLIC_KEY"
```

`trusted_publishers` 是在宿主内置官方公钥之外追加的信任来源，不能覆盖内置公钥。`signature.json` 中的 `key_id` 必须与配置键完全一致。密钥轮换时先发布包含新公钥的宿主配置或版本，再发布新签名包，最后再停用旧密钥。

开发阶段如需使用未签名包，只应在隔离的本地环境临时设置 `plugins.allow_unsigned: true`，测试完成后立即恢复为 `false`。

## 8. 构建、测试和安装

在插件目录执行：

```bash
go test ./... -count=1
node --check ui/assets/bridge-v1.js
node --check ui/assets/app.js
./build.sh
unzip -t dist/*.s2plugin
```

回到 Sub2API 仓库根目录后，再使用真实构建包运行宿主集成测试：

```bash
SUB2API_TEST_PLUGIN_PACKAGE=/absolute/path/to/my-openai-plugin.s2plugin \
  go test -C backend -tags=integration ./internal/service \
    -run '^TestPluginRuntimeIntegration$' -count=1
```

`SUB2API_TEST_PLUGIN_PACKAGE` 必须是容器内可读的绝对路径；`go test -C backend` 会切换模块目录，测试进程还会使用包目录作为工作目录。以上命令需要兼容当前容器操作系统和架构的正式签名插件包，缺包时该外部兼容测试会明确跳过。

宿主自身的进程协议另有不依赖外部插件包的本地集成测试，在同一验证容器、仓库根目录执行：

```bash
go test -C backend -tags=integration ./internal/service \
  -run '^TestLocalSignedPluginRuntimeIntegration$' -count=1 -timeout=180s -v
```

该测试临时生成 Ed25519 发布者，仅在测试配置中明确信任其公钥；生产安装器仍要求签名，未受信任的同一个包会被拒绝。测试把当前测试可执行文件作为包内运行时，通过 SDK 的 magic cookie 进入独立插件子进程，验证签名安装、进程身份、健康/配置 RPC、实际本地 HTTP 转发、取消、请求是否已发送的分类、禁止重放及进程清理。普通集成测试仍运行完整测试集。测试不使用平台账号、不访问公网，也不覆盖内置官方发布者公钥。

这些结果证明宿主已实现的安装、进程和 RPC 行为，不能替代正式外部插件包的兼容测试。官方包缺失时，外部包测试的跳过状态仍须单独记录。

最低测试集应覆盖配置默认值和边界值、插件身份、请求和响应分块、流式响应、上下文取消、插件退出、代理开关、包哈希、签名、路径安全、目标平台运行时以及 UI Bridge 的加载、保存、测试、错误和超时。

安装后先保持停用，确认清单兼容性、签名和诊断结果，再按账号灰度启用。API Key 账号和未命中灰度的 OAuth 账号继续走 Sub2API 原有路径。

## 9. 发布前检查清单

- 插件版本与 `GetInfo` 返回值一致；
- `requires.sub2api` 覆盖范围经过验证，没有未经测试的破坏性版本；
- `tested_sub2api_versions` 与实际测试记录一致；
- 每个支持的平台和架构都有运行时文件；
- 生产包存在有效 `signature.json`，公钥已交付部署者；
- 包中没有私钥、源映射、测试数据、日志和临时文件；
- UI 不依赖外部资源，也不保存宿主会话信息；
- 配置切换、请求取消、响应关闭和错误重试语义经过测试；
- 发布说明包含升级、停用、回滚和兼容版本信息。

## 10. 常见问题

| 现象 | 排查方向 |
| --- | --- |
| 安装提示签名不受信任 | 检查 `signature.json.key_id`、Base64 公钥和配置键是否完全一致。 |
| 插件显示不兼容 | 检查 `requires.sub2api`、`plugin_protocol`、`transport_api` 和 `ui_bridge`。 |
| 插件进程无法启动 | 检查目标系统和架构对应的运行时路径、可执行权限和运行用户权限。 |
| 配置页无法加载 | 检查 `ui.entrypoint`、UI 文件哈希、Bridge Token 校验和 iframe 消息来源。 |
| 保存后配置未生效 | 查看 `ValidateConfig`、`ApplyConfig` 返回的规范化配置和诊断信息。 |
| 请求失败后重复执行 | 检查 `ForwardResponseError.request_sent` 是否准确反映请求是否可能已发出。 |

## 11. 需要扩展能力时

如果新插件需要支持其他 Provider、其他账号类型或新的消息字段，应先扩展并版本化公开协议，再由宿主增加能力匹配和生命周期处理。不要仅通过清单声明一个宿主尚未实现的能力。这样可以让旧插件继续运行，也能让新宿主明确拒绝不兼容的插件。

Sub2API 后续会持续补充更多 Provider 的插件适配说明，包括能力标识、请求和响应契约、配置字段、UI Bridge 使用方式、版本兼容要求以及测试清单。本文会随着这些能力的落地继续更新，Provider 专属章节会放在本节之后。

## 12. 示例仓库预留

后续计划提供独立的插件示例仓库，用于存放可复用的运行时骨架、UI 组件、打包工具和各 Provider 的最小实现。目前示例仓库尚未准备完成，因此暂不提供地址；正式发布后会在这里补充仓库地址、适用的 Sub2API 版本、示例插件版本和构建说明。

### Production dependency wiring

The shared plugin manager is attached to the Anthropic, Antigravity, and Gemini compatibility
services in `backend/internal/handler/wire.go` (`ProvideGatewayHandler`), and to
the OpenAI gateway and account tester through their owning providers. Regenerate
`backend/cmd/server/wire_gen.go` from those providers; generated-only setter
calls are lost on the next generation and must not carry production wiring.
