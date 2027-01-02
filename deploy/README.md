# Sub2API Plus Deployment Files

This directory contains deployment files for Linux, WSL2, and macOS with Colima.

## Release Version Mapping

Git tags and GitHub Releases use `vX.Y.Z+custom.NNN`. The release workflow
derives the OCI image tag by preserving the leading `v` and replacing only
`+` with `-`.

```text
Git/GitHub: v0.2.33+custom.001
GHCR:       ghcr.io/luckykuang/sub2api-plus:v0.2.33-custom.001
```

Pin the GHCR version tag for reproducible deployments. See
[`UPSTREAM.md`](../UPSTREAM.md) for iteration and upstream-baseline rules.

## Balance reservations and API-key creation limits

The v0.2.11 source integration adds the following configuration to
`config.example.yaml`. Nested YAML keys also map to uppercase environment
names with underscores, through the existing configuration loader. Supply
those environment values to the application process/container when using
environment configuration.

| YAML key | Environment variable | Default |
| --- | --- | --- |
| `api_key_create.max_active_per_user` | `API_KEY_CREATE_MAX_ACTIVE_PER_USER` | `200` |
| `api_key_create.max_per_user_per_hour` | `API_KEY_CREATE_MAX_PER_USER_PER_HOUR` | `60` |
| `billing.inflight_reservation.enabled` | `BILLING_INFLIGHT_RESERVATION_ENABLED` | `true` |
| `billing.inflight_reservation.ttl_seconds` | `BILLING_INFLIGHT_RESERVATION_TTL_SECONDS` | `900` |
| `billing.inflight_reservation.default_max_tokens` | `BILLING_INFLIGHT_RESERVATION_DEFAULT_MAX_TOKENS` | `8192` |
| `billing.inflight_reservation.max_output_tokens` | `BILLING_INFLIGHT_RESERVATION_MAX_OUTPUT_TOKENS` | `128000` |
| `billing.inflight_reservation.max_input_tokens` | `BILLING_INFLIGHT_RESERVATION_MAX_INPUT_TOKENS` | `200000` |
| `billing.inflight_reservation.max_reservation_usd` | `BILLING_INFLIGHT_RESERVATION_MAX_RESERVATION_USD` | `0` (no dollar cap) |
| `billing.inflight_reservation.fail_closed_on_unpriced` | `BILLING_INFLIGHT_RESERVATION_FAIL_CLOSED_ON_UNPRICED` | `false` |

Creation limits cover generated and custom keys. The active count includes
non-deleted keys; deleting a key frees that slot, but never refunds the
fixed-window creation counter. Zero disables each creation limit separately.
Count exhaustion returns `API_KEY_COUNT_EXCEEDED` (403); frequency exhaustion
returns `API_KEY_CREATE_RATE_LIMITED` (429). Redis failure does not block key
creation through the frequency limit.

Balance reservations are an admission estimate, not a billing charge or a
guaranteed spending cap. The first in-flight request is admitted after the
ordinary balance check; later concurrent requests compare estimated cost with
cached balance minus reservations. Text estimates use input bytes and requested
output tokens, with the configured caps. The default output estimate applies
when no token limit is specified. Image, video, HTTP voice and search paths use
their billing units. Redis failure and missing cache capabilities fail open;
unpriced requests fail open unless explicitly configured otherwise.

Reservations renew while the handler is active and remain referenced by queued
billing tasks until the cached balance deduction completes. Process failure or
abandoned work is bounded by the TTL. A failed synchronous cache deduction can
fall back to deferred deduction and weakens the admission guarantee. Simple
mode and subscription requests are excluded. Responses WebSocket sessions
reserve after first-turn audit and retain per-turn audit/billing checks. Grok
Realtime does not add the upstream pre-handshake reservation in this integration.

To restore prior admission behavior, set
`billing.inflight_reservation.enabled: false`. Existing API keys continue to
authenticate; creation limits affect new creations. All numeric values must
be non-negative, and the dollar cap must be finite. New tables or migrations
are not required.

## Deployment Methods

| Method | Best For | Setup Wizard |
|--------|----------|--------------|
| **Docker Compose** | Quick setup, all-in-one | Not needed (auto-setup) |
| **Colima + Docker Compose** | Local macOS deployment and builds | Not needed (auto-setup) |
| **Binary Install** | Production servers, systemd | Web-based wizard |

The optional [managed Codex CLI bridge and task modes](../docs/CODEX_CLI.md) work with
binary and Docker/Colima installations. Install its pinned runtime
through the running gateway's Outbound identity settings and retain the
application data volume. Runtime files and private task homes live under
`DATA_DIR/codex` (default `./data/codex`). The service user requires write and
execute access there plus HTTPS access to the pinned official GitHub release.
The initial Full Access/no-approval policy lets CLI tools use the service user's
permissions, including exposed container mounts. Per-account/task directories
provide logical state isolation; they are not an OS isolation boundary.
System or managed Codex configuration disables task mode; see its
[configuration environment requirements](../docs/CODEX_CLI.md#isolation-and-deployment).

Installation/detection does not enable bridging. After the official runtime is
verified, explicitly save **Enable bridge environment** in Outbound identity and
enable **Official Codex CLI** on each eligible OpenAI OAuth account, either while
creating it or in its editor. The global choice is stored in the existing
settings table as `openai_codex_cli_bridge_enabled` (default `false`, no YAML or
environment override). Account settings remain in
`accounts.credentials.codex_cli` as `enabled` and `config_toml`; no additional
credential copy, migration or volume is introduced. Existing application/DB
persistence retains both settings across container replacement. Disabling global
bridging preserves installed files, account settings and conversation routes;
new ordinary requests use existing native transports, and independent CLI tasks
are refused. Runtime readiness remains visible separately from global permission.

## Files

| File | Description |
|------|-------------|
| `docker-compose.yml` | Docker Compose configuration (named volumes) |
| `docker-compose.local.yml` | Docker Compose configuration (local directories, easy migration) |
| `docker-deploy.sh` | New Compose deployment initialization helper |
| `COLIMA.md` | macOS Colima/Docker deployment, builds and operations guide |
| `DEPLOYMENT_LIFECYCLE.md` | Cross-platform local deployment, recovery, and image-retention contract |
| `.env.example` | Container environment variables template |
| `DOCKER.md` | GHCR image and Docker deployment documentation |
| `install.sh` | One-click binary installation script |
| `install-datamanagementd.sh` | datamanagementd 一键安装脚本 |
| `sub2api.service` | Systemd service unit file |
| `sub2api-datamanagementd.service` | datamanagementd systemd service unit file |
| `DATAMANAGEMENTD_CN.md` | datamanagementd 部署与联动说明（中文） |
| `config.example.yaml` | Example configuration file |
| `EDGE_SECURITY.md` | Reverse proxy, CDN/WAF, trusted proxy, and ingress hardening guide |
| `CLOUDFLARE_IP_ACCESS_CONTROL_CN.md` | Cloudflare + Nginx binary deployment and global IP blocking tutorial (Chinese) |

---

## macOS Colima Deployment

Use Colima with its Docker runtime and Compose for macOS deployment, builds
and repository validation. Follow [COLIMA.md](COLIMA.md) to prepare the profile,
verify its Docker context, and use the shared Compose lifecycle. Version and
image mappings remain owned by [DOCKER.md](DOCKER.md).
For every Docker command below on macOS, use `docker --context colima` (or the
verified named profile's context); builds also require `--builder <context>`.

---

## Docker Deployment (Recommended)

### Method 1: Prepare a New Deployment

Use the initialization helper in a new deployment directory. For an existing
deployment, follow [the replacement lifecycle](DEPLOYMENT_LIFECYCLE.md).

```bash
# Download and run the preparation script
curl -sSL https://raw.githubusercontent.com/luckykuang/sub2api-plus/main/deploy/docker-deploy.sh | bash

# Or download first, then run
curl -sSL https://raw.githubusercontent.com/luckykuang/sub2api-plus/main/deploy/docker-deploy.sh -o docker-deploy.sh
chmod +x docker-deploy.sh
./docker-deploy.sh
```

**What the script does:**
- Downloads `docker-compose.local.yml` and `.env.example`
- Automatically generates secure secrets (JWT_SECRET, TOTP_ENCRYPTION_KEY, POSTGRES_PASSWORD)
- Creates `.env` file with generated secrets
- Creates necessary data directories (data/, postgres_data/, redis_data/)
- **Displays generated credentials** (POSTGRES_PASSWORD, JWT_SECRET, etc.)

**After running the script:**
```bash
# Start services
docker compose --env-file .env -f docker-compose.yml up -d

# View logs
docker compose --env-file .env -f docker-compose.yml logs -f sub2api

# If admin email/password were auto-generated, find them in logs:
docker compose --env-file .env -f docker-compose.yml logs sub2api | grep "Generated admin"

# Access Web UI
# http://localhost:8080
```

### Method 2: Manual Deployment

If you prefer manual control:

```bash
# Clone repository
git clone https://github.com/luckykuang/sub2api-plus.git
cd sub2api-plus/deploy

# Configure environment
cp .env.example .env
chmod 600 .env
nano .env  # Set POSTGRES_PASSWORD and other required variables

# Generate persistent secrets (required for durable TOTP, backup secrets, and Prompt Audit endpoint tokens)
JWT_SECRET=$(openssl rand -hex 32)
TOTP_ENCRYPTION_KEY=$(openssl rand -hex 32)
echo "JWT_SECRET=${JWT_SECRET}" >> .env
echo "TOTP_ENCRYPTION_KEY=${TOTP_ENCRYPTION_KEY}" >> .env

# Create data directories
mkdir -p data postgres_data redis_data

# Start all services using local directory version
docker compose -f docker-compose.local.yml up -d

# View logs (check for auto-generated admin email and password)
docker compose -f docker-compose.local.yml logs -f sub2api

# Access Web UI
# http://localhost:8080
```

### Deployment Version Comparison

| Version | Data Storage | Migration | Best For |
|---------|-------------|-----------|----------|
| **docker-compose.local.yml** | Local directories (./data, ./postgres_data, ./redis_data) | ✅ Easy (tar entire directory) | Production, need frequent backups/migration |
| **docker-compose.yml** | Named volumes (/var/lib/docker/volumes/) | ⚠️ Requires docker commands | Simple setup, don't need migration |

**Recommendation:** Use `docker-compose.local.yml` (deployed by `docker-deploy.sh`) for easier data management and migration.

### How Auto-Setup Works

When using Docker Compose with `AUTO_SETUP=true`:

1. On first run, the system automatically:
   - Connects to PostgreSQL and Redis
   - Applies database migrations (SQL files in `backend/migrations/*.sql`) and records them in `schema_migrations`
   - Generates JWT secret (if not provided)
   - Creates admin account (email and password auto-generated if not provided; a provided password must be 8-72 bytes)
   - Writes config.yaml

2. No manual Setup Wizard needed - just configure `.env` and start

3. If `ADMIN_EMAIL` / `ADMIN_PASSWORD` are not set, check logs for the generated admin email (login username) and password:
   ```bash
   docker compose logs sub2api | grep "Generated admin"
   ```

### Startup and Database Recovery

Sub2API applies database migrations during application startup. PostgreSQL can
remain in its recovery/startup phase briefly after a host or Docker daemon
restart. The application retries transient PostgreSQL startup and connection
errors with bounded exponential backoff, then starts automatically when the
database becomes ready. Authentication errors, migration checksum mismatches,
SQL errors, and other permanent configuration or data errors fail immediately.

The Compose example also uses a PostgreSQL health check that verifies both
server readiness and a simple SQL query. `depends_on: condition: service_healthy`
controls dependency ordering for a fresh Compose start, but it is not a
replacement for application-level retries when Docker restores existing
containers after a host restart.

For systemd deployments, keep `Restart=always` and `RestartSec` configured in
`sub2api.service`; the application retry covers transient database startup,
while systemd remains the supervisor for permanent process exits. For
Kubernetes, use a PostgreSQL readiness probe and retain the Sub2API startup
retry behavior; configure the application liveness probe separately so a
database recovery period is not treated as a permanent process failure.

### Database Migration Notes (PostgreSQL)

- Migrations are applied in lexicographic order (e.g. `001_...sql`, `002_...sql`).
- `schema_migrations` tracks applied migrations (filename + checksum).
- Migrations are forward-only; rollback requires a DB backup restore or a manual compensating SQL script.
- Published Plus `v0.1.178+custom.001` introduced migrations `224`, `225`, `226`,
  and `228` in lexical order. Migration `227` is intentionally unused; `228`
  is the next unique prefix for the platform-constraint correction.
- Upgrades from the latest published Plus release, `v0.1.178+custom.005`, to
  `v0.1.183+custom.001` additionally apply migrations `229` through `233`:
  usage-log indexes, Composite CN providers, channel pricing multipliers,
  OAuth transport plugins, and plugin artifacts.
- Before upgrading to a release that adds migrations, back up PostgreSQL. The
  application rollback commands below only change the application image or
  binary; they do not reverse schema, data, functions, or triggers. Restoring
  the previous database behavior requires a backup restore or an audited
  compensating SQL migration.

**Verify `users.allowed_groups` → `user_allowed_groups` backfill**

During the incremental GORM→Ent migration, `users.allowed_groups` (legacy `BIGINT[]`) is being replaced by a normalized join table `user_allowed_groups(user_id, group_id)`.

Run this query to compare the legacy data vs the join table:

```sql
WITH old_pairs AS (
  SELECT DISTINCT u.id AS user_id, x.group_id
  FROM users u
  CROSS JOIN LATERAL unnest(u.allowed_groups) AS x(group_id)
  WHERE u.allowed_groups IS NOT NULL
)
SELECT
  (SELECT COUNT(*) FROM old_pairs)           AS old_pair_count,
  (SELECT COUNT(*) FROM user_allowed_groups) AS new_pair_count;
```

### datamanagementd（数据管理）联动

如需启用管理后台“数据管理”功能，请额外部署宿主机 `datamanagementd`：

- 主进程固定探测 `/tmp/sub2api-datamanagement.sock`
- Docker 场景下需把宿主机 Socket 挂载到容器内同路径
- 详细步骤见：`deploy/DATAMANAGEMENTD_CN.md`

### Commands

For **local directory version** (docker-compose.local.yml):

```bash
# Start services
docker compose -f docker-compose.local.yml up -d

# Stop services
docker compose -f docker-compose.local.yml down

# View logs
docker compose -f docker-compose.local.yml logs -f sub2api

# Restart Sub2API Plus only
docker compose -f docker-compose.local.yml restart sub2api

# Update to latest version
docker compose -f docker-compose.local.yml pull
docker compose -f docker-compose.local.yml up -d

# Remove all data (caution!)
docker compose -f docker-compose.local.yml down
rm -rf data/ postgres_data/ redis_data/
```

For **named volumes version** (docker-compose.yml):

```bash
# Start services
docker compose up -d

# Stop services
docker compose down

# View logs
docker compose logs -f sub2api

# Restart Sub2API Plus only
docker compose restart sub2api

# Update to latest version
docker compose pull
docker compose up -d

# Remove all data (caution!)
docker compose down -v
```

### Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `POSTGRES_PASSWORD` | **Yes** | - | PostgreSQL password |
| `JWT_SECRET` | **Recommended** | *(auto-generated)* | JWT secret (fixed for persistent sessions) |
| `TOTP_ENCRYPTION_KEY` | **Required when using encrypted secrets** | *(auto-generated)* | Fixed encryption key for persistent 2FA, backup secrets, and Prompt Audit endpoint tokens. |
| `SKIP_SETUP` | No | `false` | Recovery-only bypass for first-run admin setup. Do not enable for a new or normal deployment. |
| `SERVER_PORT` | No | `8080` | Server port |
| `SERVER_FRONTEND_URL_ALLOWLIST` | No | *(unset)* | Comma-separated password-reset frontend base URLs. Unset preserves the YAML list; explicitly empty clears the deployment fallback. A saved System Settings list (including `[]`) takes precedence. See [authentication](../docs/AUTHENTICATION.md#multiple-frontend-origins). |
| `ADMIN_EMAIL` | No | *(auto-generated)* | Admin email (login username) |
| `ADMIN_PASSWORD` | No | *(auto-generated)* | Admin password (8-72 bytes) |
| `TZ` | No | `Asia/Shanghai` | Timezone |
| `UPDATE_GITHUB_TOKEN` | No | *(empty)* | Token for `api.github.com` release checks only; asset downloads remain anonymous. |
| `WEBAUTHN_ENABLED` | No | `false` | Enables the WebAuthn deployment boundary; Passkey remains off until an administrator enables it in System Settings. |
| `WEBAUTHN_RP_DISPLAY_NAME` | No | `Sub2API` | Relying-party name shown by the authenticator. |
| `WEBAUTHN_RP_ID` | When WebAuthn is enabled | *(empty)* | Exact relying-party domain without scheme or port. |
| `WEBAUTHN_RP_ORIGINS` | When WebAuthn is enabled | *(empty)* | Comma-separated allowed HTTPS origins; localhost HTTP is supported for local testing. |
| `SERVER_TRUSTED_PROXIES` | No | *(empty)* | Comma-separated direct reverse-proxy/container CIDRs trusted for client IP recovery. Never use a public CDN range or `/0`. |
| `SERVER_IP_ACCESS_EMERGENCY_ALLOWLIST` | No | *(empty)* | Fixed administrator egress CIDRs that can bypass global IP blocks during proxy recovery. |
| `SECURITY_TRUST_FORWARDED_IP_FOR_API_KEY_ACL` | No | `false` | Legacy raw forwarded-header compatibility. Keep disabled with `SERVER_TRUSTED_PROXIES`; an existing database setting can override the initial environment value. |
| `RECHARGE_BONUS_TIERS` | No | *(empty = disabled)* | Optional deployment override for the recharge-incentive tiers (JSON array of `min_amount`/`bonus_percent`). Blank keeps the Admin Settings value. |
| `RECHARGE_BONUS_MODE` | No | `bonus` | Optional deployment override for the tier mode (`bonus` or `discount`). Blank keeps the Admin Settings value. |
| `RECHARGE_BONUS_NOTICE` | No | *(empty)* | Optional deployment override for the Markdown promotion notice shown on the payment page. Blank keeps the Admin Settings value. |
| `GATEWAY_OPENAI_PROXY_STREAM_CIRCUIT_DISABLED` | No | `false` | Disables the bounded OpenAI proxy stream/transport-failure circuit only for incident diagnosis. |
| `GEMINI_OAUTH_CLIENT_ID` | No | *(builtin)* | Google OAuth client ID (Gemini OAuth). Leave empty to use the built-in Gemini CLI client. |
| `GEMINI_OAUTH_CLIENT_SECRET` | No | *(builtin)* | Google OAuth client secret (Gemini OAuth). Leave empty to use the built-in Gemini CLI client. |
| `GEMINI_OAUTH_SCOPES` | No | *(default)* | OAuth scopes (Gemini OAuth) |
| `GEMINI_QUOTA_POLICY` | No | *(empty)* | JSON overrides for Gemini local quota simulation (Code Assist only). |

See `.env.example` for all available options.

The v0.2.33 gateway knobs also accept optional Compose pass-through variables:
`GATEWAY_OPENAI_FIRST_OUTPUT_TIMEOUT_MAX_SWITCHES` (default 1, range 1–3),
`GATEWAY_ALPHA_SEARCH_MAX_CONCURRENT_PER_USER` (default 3; 0 disables),
`GATEWAY_ALPHA_SEARCH_WAIT_TIMEOUT_SECONDS` (default 15; positive when enabled),
and `GATEWAY_OPENAI_REQUEST_FILTERED_HOSTS` (default disabled, comma-separated
trusted relay hosts). Leave their commented examples unset to preserve mounted
`config.yaml` values. The host list is a security-sensitive opt-in, not a way
to retry moderation refusals; review the
[Responses routing contract](../docs/protocols/OPENAI_RESPONSES.md) before enabling it.

After changing a WebAuthn variable, recreate the application container. Once
the configuration is valid, explicitly enable Passkey in administrator System
Settings; deployment configuration alone never exposes Passkey login.

> **Note:** The `docker-deploy.sh` script automatically generates `JWT_SECRET`, `TOTP_ENCRYPTION_KEY`, and `POSTGRES_PASSWORD` for you. Keep the generated `TOTP_ENCRYPTION_KEY` stable: saving a Prompt Audit endpoint token without a fixed key is rejected, because it would be unreadable after restart.

### Reverse Proxy and Upstream Egress Hardening

For a reverse-proxy deployment, list only the IP/CIDR of the proxy that connects
directly to Sub2API Plus in `SERVER_TRUSTED_PROXIES`, then keep
`SECURITY_TRUST_FORWARDED_IP_FOR_API_KEY_ACL=false`. This makes API-key ACL and
session client-IP handling use the explicit trusted-proxy chain instead of raw
client headers. A direct deployment should leave `SERVER_TRUSTED_PROXIES` empty.
Use `SERVER_IP_ACCESS_EMERGENCY_ALLOWLIST` only for fixed administrator egress
addresses while repairing a proxy chain; it is not a general bypass list.

URL allowlist is an additional egress control, not a replacement for the
Responses/Gemini upstream path validation in the application. Before enabling
it in production, inventory every upstream hostname and configure the complete
`SECURITY_URL_ALLOWLIST_UPSTREAM_HOSTS` list. A configured list replaces the
built-in defaults. Then set `SECURITY_URL_ALLOWLIST_ENABLED=true`,
`SECURITY_URL_ALLOWLIST_ALLOW_INSECURE_HTTP=false`, and
`SECURITY_URL_ALLOWLIST_ALLOW_PRIVATE_HOSTS=false` unless the deployment has an
intentional, separately reviewed private relay.

### Pricing Release

Model pricing affects billing. It is not refreshed from a mutable repository
branch. With the default configuration, the application first loads a
validated local cache or the bundled repository pricing, then automatically
checks the latest GitHub Release manifest. The manifest binds the Release
version, immutable pricing asset URL, and SHA-256. No pricing key or additional
deployment variable is required.

The sole-maintainer GitHub Release publication boundary is the source of trust;
SHA-256 provides manifest-to-data integrity, not an independent authenticity
guarantee. Keep `github.com`, `release-assets.githubusercontent.com`, and
`objects.githubusercontent.com` in `security.url_allowlist.pricing_hosts`.
Pricing always checks this dedicated list and rejects HTTP, private hosts,
oversized responses, invalid JSON, version rollback, and redirects outside the
list even when the general URL allowlist is disabled. A failed refresh keeps
the last validated cache, or the bundled pricing when no cache exists.

### Content Security Policy

The default CSP permits local, `data:`, `blob:`, and HTTPS images. It does not
permit arbitrary HTTP images. Deployments that know their image CDN origins may
replace the broad `https:` item in `security.csp.policy` with explicit HTTPS
origins. CSP is a deployment boundary and intentionally has no administrator
system-setting control.

Compose enables `no-new-privileges:true` for the application service on Colima,
WSL2 Docker and Linux Docker. Its entrypoint drops to the `sub2api` user.

### Easy Migration (Local Directory Version)

When using `docker-compose.local.yml`, all data is stored in local directories, making migration simple:

```bash
# On source server: Stop services and create archive
cd /path/to/deployment
docker compose -f docker-compose.local.yml down
cd ..
tar czf sub2api-complete.tar.gz deployment/

# Transfer to new server
scp sub2api-complete.tar.gz user@new-server:/path/to/destination/

# On new server: Extract and start
tar xzf sub2api-complete.tar.gz
cd deployment/
docker compose -f docker-compose.local.yml up -d
```

Your entire deployment (configuration + data) is migrated!

---

## Gemini OAuth Configuration

Sub2API Plus supports three methods to connect to Gemini:

### Method 1: Code Assist OAuth (Recommended for GCP Users)

**No configuration needed** - always uses the built-in Gemini CLI OAuth client (public).

1. Leave `GEMINI_OAUTH_CLIENT_ID` and `GEMINI_OAUTH_CLIENT_SECRET` empty
2. In the Admin UI, create a Gemini OAuth account and select **"Code Assist"** type
3. Complete the OAuth flow in your browser

> Note: Even if you configure `GEMINI_OAUTH_CLIENT_ID` / `GEMINI_OAUTH_CLIENT_SECRET` for AI Studio OAuth,
> Code Assist OAuth will still use the built-in Gemini CLI client.

**Requirements:**
- Google account with access to Google Cloud Platform
- A GCP project (auto-detected or manually specified)

**How to get Project ID (if auto-detection fails):**
1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Click the project dropdown at the top of the page
3. Copy the Project ID (not the project name) from the list
4. Common formats: `my-project-123456` or `cloud-ai-companion-xxxxx`

### Method 2: AI Studio OAuth (For Regular Google Accounts)

Requires your own OAuth client credentials.

**Step 1: Create OAuth Client in Google Cloud Console**

1. Go to [Google Cloud Console - Credentials](https://console.cloud.google.com/apis/credentials)
2. Create a new project or select an existing one
3. **Enable the Generative Language API:**
   - Go to "APIs & Services" → "Library"
   - Search for "Generative Language API"
   - Click "Enable"
4. **Configure OAuth Consent Screen** (if not done):
   - Go to "APIs & Services" → "OAuth consent screen"
   - Choose "External" user type
   - Fill in app name, user support email, developer contact
   - Add scopes: `https://www.googleapis.com/auth/generative-language.retriever` (and optionally `https://www.googleapis.com/auth/cloud-platform`)
   - Add test users (your Google account email)
5. **Create OAuth 2.0 credentials:**
   - Go to "APIs & Services" → "Credentials"
   - Click "Create Credentials" → "OAuth client ID"
   - Application type: **Web application** (or **Desktop app**)
   - Name: e.g., "Sub2API Plus Gemini"
   - Authorized redirect URIs: Add `http://localhost:1455/auth/callback`
6. Copy the **Client ID** and **Client Secret**
7. **⚠️ Publish to Production (IMPORTANT):**
   - Go to "APIs & Services" → "OAuth consent screen"
   - Click "PUBLISH APP" to move from Testing to Production
   - **Testing mode limitations:**
     - Only manually added test users can authenticate (max 100 users)
     - Refresh tokens expire after 7 days
     - Users must be re-added periodically
   - **Production mode:** Any Google user can authenticate, tokens don't expire
   - Note: For sensitive scopes, Google may require verification (demo video, privacy policy)

**Step 2: Configure Environment Variables**

```bash
GEMINI_OAUTH_CLIENT_ID=your-client-id.apps.googleusercontent.com
GEMINI_OAUTH_CLIENT_SECRET=GOCSPX-your-client-secret

# 可选：如需使用 Gemini CLI 内置 OAuth Client（Code Assist / Google One）
# 安全说明：本仓库不会内置该 client_secret，请在运行环境通过环境变量注入。
# GEMINI_CLI_OAUTH_CLIENT_SECRET=GOCSPX-your-built-in-secret
```

**Step 3: Create Account in Admin UI**

1. Create a Gemini OAuth account and select **"AI Studio"** type
2. Complete the OAuth flow
   - After consent, your browser will be redirected to `http://localhost:1455/auth/callback?code=...&state=...`
   - Copy the full callback URL (recommended) or just the `code` and paste it back into the Admin UI

### Method 3: API Key (Simplest)

1. Go to [Google AI Studio](https://aistudio.google.com/app/apikey)
2. Click "Create API key"
3. In Admin UI, create a Gemini **API Key** account
4. Paste your API key (starts with `AIza...`)

### Comparison Table

| Feature | Code Assist OAuth | AI Studio OAuth | API Key |
|---------|-------------------|-----------------|---------|
| Setup Complexity | Easy (no config) | Medium (OAuth client) | Easy |
| GCP Project Required | Yes | No | No |
| Custom OAuth Client | No (built-in) | Yes (required) | N/A |
| Rate Limits | GCP quota | Standard | Standard |
| Best For | GCP developers | Regular users needing OAuth | Quick testing |

---

## Binary Installation

For production servers using systemd.

### One-Line Installation

```bash
curl -sSL https://raw.githubusercontent.com/luckykuang/sub2api-plus/main/deploy/install.sh | sudo bash
```

### Manual Installation

1. Download the latest release from [GitHub Releases](https://github.com/luckykuang/sub2api-plus/releases)
2. Extract and copy the binary and the entire `resources/` directory to
   `/opt/sub2api/`. The bundled pricing file must be a readable regular file at
   `/opt/sub2api/resources/model-pricing/model_prices_and_context_window.json`;
   `resources/model-pricing` is a directory. Keep the resource directories
   traversable by the `sub2api` service user.
3. Copy `sub2api.service` to `/etc/systemd/system/`
4. Run:
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable sub2api
   sudo systemctl start sub2api
   ```
5. Open the Setup Wizard in your browser to complete configuration

The installer installs and updates the bundled resources with the binary. The
systemd service runs from `/opt/sub2api`, so the default relative
`pricing.fallback_file` resolves to the path above. This catalog allows pricing
to initialize with an empty runtime cache when the remote pricing service is
unavailable. Updating the bundled catalog preserves existing configuration,
runtime cache, data, and locally added resource files. Archives with a missing,
empty, or incorrectly laid out pricing file are rejected before replacing the
installed binary; use a corrected release archive.

### Installer Commands

The streamed form works without keeping a local copy of the script. Use a tag
reported by `list-versions`; the installer accepts only the canonical
`vX.Y.Z+custom.NNN` release format.

```bash
curl -sSL https://raw.githubusercontent.com/LuckyKuang/sub2api-plus/main/deploy/install.sh | sudo bash
```

List available published versions:

```bash
curl -sSL https://raw.githubusercontent.com/LuckyKuang/sub2api-plus/main/deploy/install.sh | bash -s -- list-versions
```

Fresh-install or switch an existing installation to the shown exact version.
Replace the immutable tag with another value reported by `list-versions` when
needed:

```bash
curl -sSL https://raw.githubusercontent.com/LuckyKuang/sub2api-plus/main/deploy/install.sh | sudo bash -s -- install --version 'v0.2.33+custom.001'
```

Roll back an existing binary installation to an earlier published version:

```bash
curl -sSL https://raw.githubusercontent.com/LuckyKuang/sub2api-plus/main/deploy/install.sh | sudo bash -s -- rollback 'v0.2.32+custom.003'
```

Upgrade to the latest release:

```bash
curl -sSL https://raw.githubusercontent.com/LuckyKuang/sub2api-plus/main/deploy/install.sh | sudo bash -s -- upgrade
```

Remove the service and binary while preserving `/etc/sub2api`:

```bash
curl -sSL https://raw.githubusercontent.com/LuckyKuang/sub2api-plus/main/deploy/install.sh | sudo bash -s -- uninstall --yes
```

Also remove `/etc/sub2api`. Back up required configuration first:

```bash
curl -sSL https://raw.githubusercontent.com/LuckyKuang/sub2api-plus/main/deploy/install.sh | sudo bash -s -- uninstall --yes --purge
```

For a downloaded `install.sh`, invoke one operation at a time. For example:

```bash
sudo ./install.sh install --version 'v0.2.33+custom.001'
```

Roll back a downloaded-script installation one operation at a time:

```bash
sudo ./install.sh rollback 'v0.2.32+custom.003'
```

Or uninstall while preserving `/etc/sub2api`:

```bash
sudo ./install.sh uninstall
```

Without `--purge`, uninstall removes the systemd unit, `/opt/sub2api`, and the
service user but preserves `/etc/sub2api`. With `--purge`, it also removes that
configuration directory and any data stored there; this is not reversible.

### Nginx Reverse Proxy

For Nginx on the same host, select `127.0.0.1` as the server listen address
during binary installation. Configure only the Nginx peer in
`server.trusted_proxies`, overwrite forwarded client-IP headers, and preserve
SSE/WebSocket behavior by disabling proxy buffering and excluding
`text/event-stream` from gzip. Start from the complete
[Nginx baseline](EDGE_SECURITY.md#nginx-baseline).

For a complete Cloudflare orange-cloud, same-host Nginx, systemd binary, and
global IP access-control walkthrough, see the
[Chinese Cloudflare IP blocking tutorial](CLOUDFLARE_IP_ACCESS_CONTROL_CN.md).

Current Codex clients send `session-id`; legacy Codex and CRS-compatible clients
may still send `session_id`. Nginx drops underscore headers by default, which
breaks sticky session routing for those clients in multi-account setups. Add
this directive to the Nginx `http` block:

```nginx
underscores_in_headers on;
```

Then validate the complete configuration:

```bash
sudo nginx -t
```

Reload only after validation succeeds:

```bash
sudo systemctl reload nginx
```

### Service Management

```bash
# Start the service
sudo systemctl start sub2api

# Stop the service
sudo systemctl stop sub2api

# Restart the service
sudo systemctl restart sub2api

# Check status
sudo systemctl status sub2api

# View logs
sudo journalctl -u sub2api -f

# Enable auto-start on boot
sudo systemctl enable sub2api
```

### Configuration

#### Server Address and Port

During installation, you will be prompted to configure the server listen address and port. These settings are stored in the systemd service file as environment variables.

To change after installation:

1. Edit the systemd service:
   ```bash
   sudo systemctl edit sub2api
   ```

2. Add or modify:
   ```ini
   [Service]
   Environment=SERVER_HOST=0.0.0.0
   Environment=SERVER_PORT=3000
   ```

3. Reload and restart:
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl restart sub2api
   ```

#### Gemini OAuth Configuration

If you need to use AI Studio OAuth for Gemini accounts, add the OAuth client credentials to the systemd service file:

1. Edit the service file:
   ```bash
   sudo nano /etc/systemd/system/sub2api.service
   ```

2. Add your OAuth credentials in the `[Service]` section (after the existing `Environment=` lines):
   ```ini
   Environment=GEMINI_OAUTH_CLIENT_ID=your-client-id.apps.googleusercontent.com
   Environment=GEMINI_OAUTH_CLIENT_SECRET=GOCSPX-your-client-secret
   ```

   如需使用“内置 Gemini CLI OAuth Client”（Code Assist / Google One），还需要注入：
   ```ini
   Environment=GEMINI_CLI_OAUTH_CLIENT_SECRET=GOCSPX-your-built-in-secret
   ```

3. Reload and restart:
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl restart sub2api
   ```

> **Note:** Code Assist OAuth does not require any configuration - it uses the built-in Gemini CLI client.
> See the [Gemini OAuth Configuration](#gemini-oauth-configuration) section above for detailed setup instructions.

#### Application Configuration

The main config file is at `/etc/sub2api/config.yaml` (created by Setup Wizard).

### Prerequisites

- Linux server (Ubuntu 20.04+, Debian 11+, CentOS 8+, etc.)
- PostgreSQL 14+
- Redis 6+
- systemd

### Directory Structure

```
/opt/sub2api/
├── sub2api              # Main binary
├── sub2api.backup       # Backup (after upgrade)
└── data/                # Runtime data

/etc/sub2api/
└── config.yaml          # Configuration file
```

---

## Troubleshooting

### Docker

For **local directory version**:

```bash
# Check container status
docker compose -f docker-compose.local.yml ps

# View detailed logs
docker compose -f docker-compose.local.yml logs --tail=100 sub2api

# Check database connection
docker compose -f docker-compose.local.yml exec postgres pg_isready

# Check Redis connection
docker compose -f docker-compose.local.yml exec redis sh -c 'if [ -z "${REDISCLI_AUTH:-}" ]; then unset REDISCLI_AUTH; fi; exec redis-cli -e --raw ping'

# Restart all services
docker compose -f docker-compose.local.yml restart

# Check data directories
ls -la data/ postgres_data/ redis_data/
```

For **named volumes version**:

```bash
# Check container status
docker compose ps

# View detailed logs
docker compose logs --tail=100 sub2api

# Check database connection
docker compose exec postgres pg_isready

# Check Redis connection
docker compose exec redis sh -c 'if [ -z "${REDISCLI_AUTH:-}" ]; then unset REDISCLI_AUTH; fi; exec redis-cli -e --raw ping'

# Restart all services
docker compose restart
```

Redis health checks accept only a successful command with the exact `PONG`
reply. Plain `redis-cli ping` can exit zero after an authentication or server
error; use `-e` for scripts and check the response as well as the exit status.
The examples clear an empty `REDISCLI_AUTH` for passwordless Redis, since an
empty exported value still makes the CLI attempt authentication.

### Binary Install

```bash
# Check service status
sudo systemctl status sub2api

# View recent logs
sudo journalctl -u sub2api -n 50

# Check config file
sudo cat /etc/sub2api/config.yaml

# Check PostgreSQL
sudo systemctl status postgresql

# Check Redis
sudo systemctl status redis
```

### Common Issues

1. **Port already in use**: Change `SERVER_PORT` in `.env` or systemd config
2. **Database connection failed**: Check PostgreSQL is running and credentials are correct
3. **Redis connection failed**: Check Redis is running and password is correct
4. **Permission denied**: Ensure proper file ownership for binary install

---

## TLS Fingerprint Configuration

Sub2API Plus supports TLS fingerprint simulation to make requests appear as if they come from the official Claude CLI (Node.js client).

### Default Behavior

- The built-in default uses the captured Node.js 24.x ClientHello parameters in
  [dialer.go](../backend/internal/pkg/tlsfingerprint/dialer.go).
- Default JA3 hash: `44f88fca027f27bab4bb08d4af15f23e`.
- Default JA4: `t13d1714h1_5b57614c22b0_7baf387fc6ff` (domain-name variant).
- TLS fingerprinting is opt-in for Anthropic OAuth/setup-token accounts through
  `extra.enable_tls_fingerprint`. An explicit profile ID selects a stored
  template; `-1` selects a random stored template. An unbound/missing template
  falls back to the built-in default. See
  [profile resolution](../backend/internal/service/tls_fingerprint_profile_service.go).

### Configuration

Account templates are managed in the administrator UI or through the
`/api/v1/admin/tls-fingerprint-profiles` CRUD API, then bound to the account
through `extra.tls_fingerprint_profile_id`. The historical
`gateway.tls_fingerprint` YAML block has been removed: it is no longer decoded
and cannot enable accounts or populate stored templates. See
[TLS fingerprint compatibility](../docs/TLS_FINGERPRINT.md) for the transport contract
and the official-client baselines.

Example template body for `POST /api/v1/admin/tls-fingerprint-profiles`:

```json
{
  "name": "Custom Profile",
  "cipher_suites": [4866, 4867, 4865, 49199, 49195, 49200, 49196],
  "curves": [29, 23, 24],
  "point_formats": [0]
}
```

### Profile Fields

| Field | Type | Description |
|-------|------|-------------|
| `name` | string | Display name (required) |
| `cipher_suites` | []uint16 | Cipher suites in decimal. Empty = default |
| `curves` | []uint16 | Elliptic curves in decimal. Empty = default |
| `point_formats` | []uint16 | EC point formats. Empty = default |

The complete template schema, including extension order, ALPN and signature
algorithms, is defined by the
[admin request types](../backend/internal/handler/admin/tls_fingerprint_profile_handler.go).

### Common Values Reference

**Cipher Suites (TLS 1.3):** `4865` (AES_128_GCM), `4866` (AES_256_GCM), `4867` (CHACHA20)

**Cipher Suites (TLS 1.2):** `49195`, `49196`, `49199`, `49200` (ECDHE variants)

**Curves:** `29` (X25519), `23` (P-256), `24` (P-384), `25` (P-521)
