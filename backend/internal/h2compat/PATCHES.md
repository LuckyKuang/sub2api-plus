# h2compat：官方 Codex CLI HTTP/2 客户端 fork

`backend/internal/h2compat` 是 `golang.org/x/net/http2` 的最小 vendored fork，
只为复刻官方 Codex CLI 的 HTTP/2 客户端首帧与伪头顺序。除下列补丁外，代码与
上游逐字相同（Go 1.27 会把 `x/net/http2` 改成 `net/http.Transport` 的包装层，
标准库无法表达这些字段，因此必须保留 legacy 客户端实现）。

## 格式与 lint

副本按仓库的 `golangci-lint fmt` 归一化（gofmt + `interface{}` → `any` 重写），
因此与上游的差异只包含空白与该重写。同步更新上游后需重新执行
`golangci-lint fmt ./internal/h2compat/...`。

`backend/.golangci.yml` 对该路径豁免 `errcheck`、`staticcheck`、`ineffassign`：
上游沿用标准库惯用法，逐点改写会掩盖真正的补丁差异。`unused` 仍对本目录新增的
文件生效。

## 来源

| 项 | 值 |
| --- | --- |
| 上游模块 | `golang.org/x/net` |
| 上游版本 | `v0.64.0`（`backend/go.mod` 的固定版本） |
| 复制范围 | 客户端 + 其编译所需的 server/common 文件、`internal/httpcommon`、`internal/httpsfv` |
| 基线 | `backend/internal/pkg/tlsfingerprint/testdata/codex-0.174.0-tls-baseline.json` |

已移除的构建约束：除 `client_priority_go126.go` / `client_priority_go127.go`
这对互斥实现外，所有文件去掉了 `//go:build !(go1.27 && !http2legacy)`，让 legacy
实现始终参与编译。`transport_wrap.go`、`server_wrap.go`、`h2c`、`h2i` 未复制。

## 同步记录

| 上游版本 | 原因 | 代码变化 |
| --- | --- | --- |
| `v0.62.0` → `v0.64.0` | GO-2026-7051（`golang.org/x/net/idna` 的 IDNA 处理 CPU 耗尽）在本仓库可达，`v0.64.0` 是唯一修复版本 | 仅 `server.go`：`declareTrailer` 去掉重复判断直接追加，`writeChunk` 在写出前用 `slices.Sort` + `slices.Compact` 去重排序，`promoteUndeclaredTrailers` 移除 `sorterPool` 排序。`internal/httpcommon`、`internal/httpsfv` 无差异 |

## 补丁集

所有改动都带 `Codex compatibility fork` 注释，可直接 `grep` 定位。

1. `codex_compat.go`（新增）：基线常量
   `codexStreamUploadBuffer=2097152`、`codexMaxFrameSize=16384`、
   `codexMaxHeaderListSize=16384`、`codexConnUploadBuffer=5242880-65535`。
2. `config.go` `setConfigDefaults` 客户端分支：默认连接窗口改为
   `codexConnUploadBuffer`、默认流窗口改为 `codexStreamUploadBuffer`、
   默认 `MaxReadFrameSize` 改为 `codexMaxFrameSize`。
3. `transport.go` `newClientConn`：客户端 SETTINGS 固定为
   `2=0,4=2097152,5=16384,6=16384`，顺序固定，且不再发送 id=1。
   首个连接级 `WINDOW_UPDATE` 沿用 `conf.MaxUploadBufferPerConnection`，
   即 `5177345`。
4. `transport.go` `maxHeaderListSize`：未显式配置时返回 `16384`，与发出的
   `SETTINGS_MAX_HEADER_LIST_SIZE` 一致。
5. `internal/httpcommon/request.go` `EncodeHeaders`：请求伪头顺序改为
   `:method, :scheme, :authority, :path`（上游是 `:authority, :method,
   :path, :scheme`），普通请求头按 `EncodeHeadersParam.HeaderOrder` 排序，
   表外头按小写名典序排在后面（`internal/httpcommon/header_order.go`）。
6. `transport_common.go` + `transport.go`：新增 `Transport.HeaderOrder` 与
   `Transport.ResponseHeaderTimeout`（后者在上游没有任何等价配置），并用
   `errors_compat.go` 的 `errResponseHeaderTimeout` 报告超时。

## 同步上游

```bash
# 1. 提升 go.mod 的 golang.org/x/net 版本后，重新复制文件集
SRC="$(go env GOMODCACHE)/golang.org/x/net@<new>/http2"
DST=backend/internal/h2compat
for f in ascii.go ciphers.go client_conn_pool.go client_priority_go126.go \
         client_priority_go127.go clientconn.go config.go config_go125.go \
         config_go126.go databuffer.go errors.go flow.go frame.go gotrack.go \
         http2.go pipe.go server.go server_common.go transport.go \
         transport_common.go unencrypted.go write.go writesched.go \
         writesched_common.go writesched_priority_rfc7540.go \
         writesched_priority_rfc9218.go writesched_random.go \
         writesched_roundrobin.go; do cp "$SRC/$f" "$DST/"; done
cp "$(go env GOMODCACHE)/golang.org/x/net@<new>/internal/httpcommon/"{ascii,headermap,gzip,request}.go \
   "$DST/internal/httpcommon/"
cp "$(go env GOMODCACHE)/golang.org/x/net@<new>/internal/httpsfv/httpsfv.go" \
   "$DST/internal/httpsfv/"

# 2. 重放补丁（grep "Codex compatibility fork" 逐条核对），确认
#    `git diff` 只含 codex_compat.go 与这五处注释块。

# 3. 更新本文件的「上游版本」，并在容器内验证
docker run --rm -v "$PWD":/src -w /src/backend <validation-image> \
  go test ./internal/h2compat/ -run TestCodex -count=1
```

验证门禁：

- `TestCodexClientPrefaceMatchesBaseline`：SETTINGS 顺序/值与
  `WINDOW_UPDATE` 增量必须等于基线 JSON。
- `TestCodexClientPseudoHeaderOrderMatchesBaseline`：请求伪头顺序必须是
  `:method, :scheme, :authority, :path`。
- `TestCodexRequestHeaderOrderMatchesCapturedBaseline`：与抓包一致的请求头集
  必须按基线顺序发出。
- `TestCodexRequestHeaderOrderPutsUnknownHeadersLast`：表外头排在表内头之后且稳定。
- `TestCodexClientResponseHeaderTimeout`：对端不回 HEADERS 时在上界内返回错误。
- `TestCodexClientRoundTripAgainstServer`：改动流控参数后仍能与真实 h2
  服务端完成请求/响应。
