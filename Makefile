.PHONY: build build-backend build-frontend test test-backend test-frontend test-frontend-critical test-docs

PYTHON ?= python3

FRONTEND_CRITICAL_VITEST := \
	src/i18n/__tests__/localeKeyCompleteness.spec.ts \
	src/api/__tests__/client.spec.ts \
	src/api/__tests__/tokenRefresh.spec.ts \
	src/api/__tests__/keys.bulkUpdate.spec.ts \
	src/composables/__tests__/useModelWhitelist.spec.ts \
	src/constants/__tests__/platforms.spec.ts \
	src/components/account/__tests__/CreateAccountModal.spec.tsx \
	src/components/account/__tests__/EditAccountModal.spec.tsx \
	src/components/keys/__tests__/BulkEditKeysModal.test.tsx \
	src/features/user/__tests__/KeysPage.test.tsx \
	src/features/user/__tests__/ChannelStatusPage.mode.spec.tsx \
	src/features/user/__tests__/ProfilePage.test.tsx \
	src/features/admin-advanced/__tests__/SettingsPage.spec.tsx \
	src/features/channel-monitor-v2/__tests__/monitorFormat.spec.ts \
	src/features/channel-monitor-v2/__tests__/monitorZoom.spec.ts \
	src/i18n/__tests__

# 一键编译前后端
build: build-backend build-frontend

# 编译后端（复用 backend/Makefile）
build-backend:
	@$(MAKE) -C backend build

# 编译前端（需要已安装依赖）
build-frontend:
	@pnpm --dir frontend-react run build

# 运行测试（后端 + 前端）
test: test-backend test-frontend test-docs

test-backend:
	@$(MAKE) -C backend test

test-frontend:
	@pnpm --dir frontend-react run lint:check
	@pnpm --dir frontend-react run typecheck
	@$(MAKE) test-frontend-critical

test-frontend-critical:
	@pnpm --dir frontend-react exec vitest run $(FRONTEND_CRITICAL_VITEST)

test-docs:
	@$(PYTHON) skills/compress-cli/tests/test_compress_cli.py
	@node --test skills/sub2api-admin/tests/test_sub2api_admin.cjs
	@$(PYTHON) tools/test_release_policy.py
	@$(PYTHON) tools/check_openai_codex_identity.py
	@$(PYTHON) tools/check_readme_sync.py
	@$(PYTHON) tools/check_release.py
	@$(PYTHON) tools/check_new_migrations.py
	@$(PYTHON) tools/test_test_build_tags.py
	@$(PYTHON) tools/check_test_build_tags.py
