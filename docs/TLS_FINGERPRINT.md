# TLS 指纹兼容（官方 Codex CLI 客户端）

本文件是 TLS / HTTP/2 出站兼容层的权威说明：基线来源、生成方式、默认语义、
当前残余差异与验证门禁。身份头（User-Agent / Originator / Version）的契约在
[出站身份](OUTBOUND_IDENTITY.md)，本文件只覆盖传输层。

## 基线

基线是**数据**，来自官方二进制的真实连接，不用手写常量。

| 项 | 值 |
| --- | --- |
| 官方版本 | `rust-v0.180.0`（commit `cc8ab2ea5654c15673ca3095fee461c88429a0c3`） |
| 实测制品 | `codex-x86_64-unknown-linux-musl`（WSL2 Docker，4 次独立运行） |
| 基线文件 | [`backend/internal/pkg/tlsfingerprint/testdata/codex-0.180.0-tls-baseline.json`](../backend/internal/pkg/tlsfingerprint/testdata/codex-0.180.0-tls-baseline.json) |
| JA4 | `t13d1011h2_b9b30c653583_d0f89c11dd05` |
| ALPN | `h2`, `http/1.1` |
| GREASE | 无 |
| 扩展集合 | `0,5,10,11,13,16,23,35,43,45,51`（**顺序每次连接随机**） |
| 客户端 SETTINGS | `2=0`, `4=2097152`, `5=16384`, `6=16384`（顺序 `2,4,5,6`） |
| 连接级 WINDOW_UPDATE | `5177345` |
| 请求伪头顺序 | `:method`, `:scheme`, `:authority`, `:path` |

本次采集只覆盖 Linux amd64。Linux arm64 与两种 macOS 制品均已核对归档和可执行文件摘要，未实测握手。

### 扩展顺序是随机的（读这一节再改 profile）

官方客户端**每次连接都置换扩展顺序**：连续 4 次连接得到 4 个不同的 JA3，
而 cipher 顺序、curves、sigalgs、ALPN、key share、PSK modes、扩展集合全部稳定。
因此：

- 「JA3 与某次抓包相等」不是可满足的验收条件——官方自己也做不到第二次相等。
- 正确契约是**扩展集合相等 + 每次连接都置换**，JA4 因此保持稳定。
- `CodexCLIProfile.PermuteExtensions = true` 让 uTLS 写端在每次拨号时洗牌；
  `TestCodexProfilePermutesExtensionOrderPerConnection` 用 24 次真实编码的握手套
  验证「集合不变、顺序至少出现两种」。
- 历史文档里的 JA3 `c4e3bd7b…` 只是某一次抓包的随机排列，已不再作为门禁。

## 采集与生成

```bash
# 1. 采集基线（macOS 使用 docker --context colima；不需要真实账号或上游）
#    models 查询与 Responses 请求可能走不同连接。
#    保存各连接上的 HEADERS 块，由 Go 回归解码并选择 POST 样本。
docker --context colima run --rm --network none --add-host chatgpt.com:127.0.0.1 \
  -v "$PWD":/src -w /src -v <dir-with-binary>:/work \
  <validation-image> sh -c \
  'python3 tools/capture_codex_clienthello.py \
     --binary /work/codex-aarch64-unknown-linux-musl \
     --out /src/backend/internal/pkg/tlsfingerprint/testdata/codex-0.180.0-tls-baseline.json \
     --version 0.180.0 --samples 4'

# 2. 以下两步均在项目验证容器内，从仓库根目录执行。
#    由基线生成 ClientHello profile（禁止手抄常量）
python3 tools/gen_codex_tls_profile.py \
  --baseline backend/internal/pkg/tlsfingerprint/testdata/codex-0.180.0-tls-baseline.json \
  --out backend/internal/pkg/tlsfingerprint/codex_profile.go

# 3. 由基线生成请求头顺序表（同样禁止手抄）
go test -C backend -tags=unit ./internal/pkg/tlsfingerprint \
  -run TestCodexHeaderOrderMatchesCapturedBaseline -update
```

采集器会先检查二进制自报版本与必填的 `--version` 精确一致，不一致时退出且不写文件。
采集只用一次性 CA 和 `SSL_CERT_FILE`，不改系统信任库。基线保留可解码的 HTTP/2
HEADERS 帧，必须使用合成数据；由此生成的顺序表只包含头名。
`--samples N` 执行 N 次独立运行（每次可能建立多个连接）：脚本会校验除扩展顺序以外的稳定字段
逐项相等，扩展集合也必须一致，否则直接失败，不产出基线。

生成物里固定写入基线文档的 SHA-256，任何一侧漂移都会让回归失败。
HPACK 解码后按 `:method` 与 `:path` 确认至少两条样本属于 Responses POST；
模型 GET、其他 POST 或仅有 HEADERS 都不计入。

## 请求头顺序

`tlsfingerprint.CodexHeaderOrder` 是从 Responses POST 的 HEADERS 块 HPACK 解码出的
头名顺序（20 项，含 4 个伪头）：`authorization`、`originator`、`user-agent`、`accept`、
`content-type` 之外还包括 `x-codex-exclude-stream-fields`、`x-codex-exclude`、
`x-codex-beta-features`、`x-codex-window-id`、`x-codex-turn-metadata`、`x-codex-installation-id`、
`x-client-request-id`、`session-id`、`thread-id`。

排序规则（`internal/h2compat/internal/httpcommon/header_order.go`）：

1. 表内头按表的相对顺序；
2. 表外头排在后面，按小写头名字典序（保证同一请求每次出站字节稳定）；
3. `content-length` 与自动补的 `accept-encoding` 仍由 h2 写端在末尾追加，
   与抓包一致。

## HTTP/2 客户端首帧

官方 ALPN 首选 `h2`，且首帧与伪头都带指纹。标准库（`net/http` 的 h2 实现，以及
`x/net/http2` 在 Go 1.27 下的包装层）无法表达 SETTINGS 序列、连接窗口
增量与伪头顺序，因此按既定决策引入 vendored fork：`backend/internal/h2compat`。

- 来源与补丁集：[`backend/internal/h2compat/PATCHES.md`](../backend/internal/h2compat/PATCHES.md)
- 只在 Codex 兼容 profile 下启用（`tlsfingerprint.IsCodexCLIProfile`），其余
  profile 仍走原有 HTTP/1.1 指纹 transport。
- 声明 `h2` 就必须走 h2：ALPN 协商结果不是 `h2` 时请求失败，与官方客户端一致，
  不静默降级到 HTTP/1.1。
- HTTPS 代理无法在隧道内复刻 ClientHello，此时回退到普通 transport（无指纹）；
  SOCKS5 / SOCKS5H / HTTP CONNECT 隧道内仍是同一份 ClientHello，已用真实隧道回归
  （`TestCodexProfileClientHelloThroughProxies`）。

### h2 写端的连接池语义

h2 多路复用一个连接，HTTP/1.1 那套 per-host 池参数在这里不适用：

- `MaxIdleConnsPerHost` 不参与：h2 写端只维护一条到该 host 的连接，空闲与否由
  `IdleConnTimeout` 判定。
- 连接数上限由 `MaxConnsPerHost`（fork 保留了上游字段）与粘性账号共同决定；
  当前仓库代码不设置它，实际是「每个账号池一条连接」，并发靠流复用。
- 死连接靠 `ReadIdleTimeout` + `PingTimeout` 摘除（值为 `openAIHTTP2*` 常量，
  与既有 `openai_h2` 模式一致），而不是 HTTP/1.1 的空闲连接回收。
- 因此调 pool 的 `maxIdleConnsPerHost` 不会改变 h2 侧的并发能力；需要限制并发
  时应改账号级 RPM/并发上限，而不是连接池。

## 默认语义

`TLSFingerprintProfileService.ResolveTLSProfile` 的解析顺序：

1. 账号不具备兼容资格（非 Anthropic OAuth/SetupToken，也非 OpenAI
   OAuth/SetupToken/APIKey）→ 不启用。
2. 账号显式 `extra.enable_tls_fingerprint = false` → 不启用（显式关闭优先）。
3. `extra.tls_fingerprint_profile_id > 0` → 使用该模板。
4. `= -1` 且为 Anthropic → 随机模板（保持既有行为；OpenAI 忽略该值）。
5. OpenAI Codex 可用账号 → 内置 `tlsfingerprint.CodexCLIProfile`（**默认开启**）。
6. 其余 Anthropic 账号 → 内置 Node.js 24.x 模板（与历史行为一致，默认关闭）。

平台默认差异来自 `Account.IsTLSFingerprintEnabled`：OpenAI 账号默认开启，
Anthropic 账号默认关闭；两者都可以用 `extra.enable_tls_fingerprint` 覆盖。

管理端新增/编辑表单把指纹控件放在独立区块，范围与后端
`Account.IsTLSFingerprintEligible` 一致：Anthropic OAuth/SetupToken 与 OpenAI
OAuth/SetupToken/APIKey。`agent_identity` 与 `codex_pat` 输入方式建立的是 OpenAI
OAuth 账号，因此照常显示并默认开启；相邻的 Codex CLI 任务模式区块
（`CodexCLICreateSettings`）对这两种输入方式隐藏，那是任务模式配置的适用范围，
不是指纹适用范围。相邻但不同层的开关是「仅执行 Codex CLI 任务」
（`extra.codex_cli_task_only`，调度资格），两者互不引用。

## 已完成的传输层修正

- **OpenAI 主转发接入指纹**：`doOpenAIPreparedTransport` 统一走
  `DoWithTLS(..., s.resolveTLSProfile(owner))`；profile 为 nil 时 `DoWithTLS`
  与 `Do` 等价，因此 `/v1/responses` 这类真实流量不再悄悄使用标准库握手。
- 指纹 transport 补 `TLSHandshakeTimeout`，与普通 transport 一致。
- 直连分支的 TCP dialer 改为与 `newUpstreamDialer()` 等价（建连超时、keepalive、
  Control 钩子），不再退化成零值 `net.Dialer{}`。
- h2 fork 补 `ResponseHeaderTimeout`：上游接受请求却不回 HEADERS 时按配置超时，
  不再等调用方 ctx 耗尽；写超时保持上游默认（禁用），与 HTTP/1.1 行为一致。
- 客户端池缓存键加入 profile 摘要（`buildTLSCacheKey`）：更换模板或默认 profile
  会重建连接，不再静默复用旧握手。
- 代理分支的隧道 dialer 仍由 `tlsfingerprint` 包内构造，尚未纳入上述参数；记为待办。

## 验证门禁

- `TestCodexProfileReproducesOfficialClientHello`：真实 uTLS 写端逐项比对基线
  （cipher、versions、groups、point formats、sigalgs、ALPN、key share、PSK modes、
  扩展集合、JA4）。
- `TestCodexProfilePermutesExtensionOrderPerConnection`：24 次握手中扩展集合不变、
  顺序出现多种。
- `TestCodexProfileBaselinePinMatchesDocument`：基线文档 SHA-256 必须等于生成物固定值。
- `TestCodexHeaderOrderMatchesCapturedBaseline`：基线里每个 Responses POST 的头序
  必须与首个样本在「去掉条件缺省头」后一致，且等于 `CodexHeaderOrder`。
- `TestClaudeDefaultProfileUnchanged`：Anthropic 默认模板与既有 JA3/JA4 常量不变。
- `TestCodexClientPrefaceMatchesBaseline`：fork 写出的 SETTINGS 顺序/值与首个
  `WINDOW_UPDATE` 必须等于基线。
- `TestCodexClientPseudoHeaderOrderMatchesBaseline` / `TestCodexRequestHeaderOrderMatchesCapturedBaseline`：
  伪头与完整请求头顺序必须等于抓包。
- `TestCodexClientResponseHeaderTimeout`：对端不回 HEADERS 时按超时返回。
- `TestCodexCompatibleProfileUsesCapturedHTTP2TransportForEveryOpenAIType`：OAuth /
  SetupToken / APIKey 三类账号都拿到同一个 h2 写端，且表已接线。
- `TestCodexCompatibleCacheKeySeparatesAccountsAndProfiles`：同账号粘性复用同一池，
  换账号或换 profile 必换池。
- 上述检查在平台验证容器内执行，不在宿主运行。

## 适用范围与残余差异台账

- 适用范围：官方 Linux musl 制品的直连握手。经 HTTP/SOCKS 代理的隧道由代理自身
  决定下层参数，本层只保证隧道内的 ClientHello；HTTPS 代理不做指纹握手。
- TLS 层：扩展集合、各字段与 JA4 对齐；扩展顺序按官方行为随机，不做逐次比对。
- HTTP/2 层：SETTINGS、连接窗口、伪头顺序与请求头顺序与基线一致。
- 已知边界：基线只在 `chatgpt.com`（OAuth/Codex 后端）取证；APIKey 账号走同一段
  官方代码，SNI 随目标 host 变为 `api.openai.com`，其余字段相同，但未单独抓包取证。
- 已知边界：基线取自 api-key 认证路径（`requires_openai_auth = false`）；
  OAuth 路径在同一连接上会因 `thread-id` / turn 相关头变化而出现不同头集合，
  其相对顺序未单独纳入门禁。
