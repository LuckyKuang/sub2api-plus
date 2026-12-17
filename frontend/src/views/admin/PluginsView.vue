<template>
  <AppLayout workspace>
    <div class="workspace-page">
      <section
        class="card workspace-fixed flex flex-col gap-3 px-4 py-3"
      >
        <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div class="min-w-0">
            <h2 class="text-base font-semibold text-gray-900 dark:text-white">
              {{ t("admin.plugins.title") }}
            </h2>
            <p class="mt-0.5 max-w-3xl text-[13px] surface-muted">
              {{ t("admin.plugins.description") }}
            </p>
            <div
              class="mt-2 flex flex-wrap items-center gap-1.5 text-xs surface-muted"
            >
              <span class="rounded-md surface-inset px-2 py-0.5">{{
                t("admin.plugins.onlyOpenAI")
              }}</span>
              <span class="rounded-md surface-inset px-2 py-0.5">{{
                t("admin.plugins.noAccountCoupling")
              }}</span>
              <span class="text-xs surface-muted">{{
                t("admin.plugins.uploadHint")
              }}</span>
            </div>
          </div>

          <div class="flex flex-shrink-0 items-center gap-2">
            <input
              ref="fileInput"
              class="hidden"
              type="file"
              accept=".s2plugin,application/zip"
              @change="handleFileSelected"
            />
            <button
              type="button"
              class="btn btn-primary"
              :disabled="uploading"
              @click="fileInput?.click()"
            >
              <Icon name="upload" size="sm" />
              {{ uploading ? t("common.processing") : t("admin.plugins.upload") }}
            </button>
            <button
              type="button"
              class="btn btn-secondary"
              :disabled="loading"
              :title="t('common.refresh')"
              @click="loadPlugins"
            >
              <Icon name="refresh" size="sm" />
              <span class="sr-only">{{ t("common.refresh") }}</span>
            </button>
          </div>
        </div>

        <div
          class="rounded-lg border border-blue-200/80 bg-blue-50/[0.15] px-3 py-2 text-xs leading-relaxed text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-200"
        >
          <p>{{ t("admin.plugins.runtimeNotice") }}</p>
          <p class="mt-0.5">{{ t("admin.plugins.menuNotice") }}</p>
        </div>
      </section>

      <div class="workspace-shell workspace-scroll" data-test="plugin-list-scroll">
      <div
        v-if="loading"
        class="flex min-h-40 items-center justify-center text-[13px] surface-muted"
      >
        {{ t("common.loading") }}
      </div>

      <div
        v-else-if="plugins.length === 0"
        class="flex min-h-48 flex-col items-center justify-center rounded-lg border border-dashed border-[var(--surface-edge)] surface-inset px-4 text-center"
      >
        <Icon name="cube" size="lg" class="text-gray-400" />
        <p class="mt-2.5 font-medium text-gray-800 dark:text-gray-200">
          {{ t("admin.plugins.empty") }}
        </p>
        <p class="mt-1 max-w-lg text-[13px] surface-muted">
          {{ t("admin.plugins.emptyHint") }}
        </p>
      </div>

      <div v-else class="grid grid-cols-1 items-start gap-3 md:grid-cols-2 2xl:grid-cols-3">
        <article
          v-for="plugin in plugins"
          :key="plugin.id"
          class="surface-subcard overflow-hidden"
        >
          <div
            class="flex flex-wrap items-start justify-between gap-2.5 border-b border-[var(--surface-edge)] p-3.5"
          >
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5">
                <h3
                  class="truncate text-[15px] font-semibold text-gray-900 dark:text-white"
                >
                  {{ plugin.name }}
                </h3>
                <span class="font-mono text-xs surface-muted"
                  >v{{ plugin.version }}</span
                >
                <span
                  class="whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium"
                  :class="stateClass(plugin.state)"
                >
                  {{ t(`admin.plugins.${plugin.state}`) }}
                </span>
              </div>
              <p class="mt-0.5 text-xs surface-muted">
                {{ plugin.plugin_key
                }}<span v-if="plugin.author"> · {{ plugin.author }}</span>
              </p>
              <p
                v-if="plugin.description"
                class="mt-1.5 text-[13px] surface-muted"
              >
                {{ plugin.description }}
              </p>
            </div>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              @click="openConfiguration(plugin)"
            >
              <Icon name="cog" size="sm" />
              {{ t("admin.plugins.configure") }}
            </button>
          </div>

          <div class="grid grid-cols-1 gap-x-4 gap-y-3 p-3.5 md:grid-cols-2">
            <div>
              <p class="text-[11px] font-medium uppercase surface-muted">
                {{ t("admin.plugins.compatibility") }}
              </p>
              <div class="mt-1.5 flex items-center gap-1.5">
                <span
                  class="whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium"
                  :class="compatibilityClass(plugin.compatibility.status)"
                >
                  {{ t(`admin.plugins.${plugin.compatibility.status}`) }}
                </span>
                <span class="text-xs surface-muted">{{
                  plugin.compatibility.message
                }}</span>
              </div>
              <dl
                class="mt-2 grid grid-cols-[auto,1fr] gap-x-2.5 gap-y-0.5 text-xs"
              >
                <dt class="text-gray-500">
                  {{ t("admin.plugins.currentVersion") }}
                </dt>
                <dd class="font-mono text-gray-800 dark:text-gray-200">
                  {{ plugin.compatibility.current_sub2api_version }}
                </dd>
                <dt class="text-gray-500">
                  {{ t("admin.plugins.requiredVersion") }}
                </dt>
                <dd class="font-mono text-gray-800 dark:text-gray-200">
                  {{ plugin.compatibility.required_sub2api_version }}
                </dd>
                <dt class="text-gray-500">
                  {{ t("admin.plugins.recommendedVersion") }}
                </dt>
                <dd class="font-mono text-gray-800 dark:text-gray-200">
                  {{ plugin.compatibility.recommended_sub2api_version || "-" }}
                </dd>
              </dl>
            </div>

            <div>
              <p class="text-[11px] font-medium uppercase surface-muted">
                {{ t("admin.plugins.runtime") }}
              </p>
              <div class="mt-1.5 flex flex-wrap gap-1.5 text-xs">
                <span
                  class="whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px]"
                  :class="
                    plugin.runtime_healthy
                      ? 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                      : 'surface-inset text-gray-600 dark:text-gray-300'
                  "
                >
                  {{
                    plugin.runtime_healthy
                      ? t("admin.plugins.healthy")
                      : t("admin.plugins.unhealthy")
                  }}
                </span>
                <span
                  class="rounded surface-inset px-1.5 py-0.5 text-[11px] surface-muted"
                >
                  {{ t("admin.plugins.signature") }}:
                  {{ t(`admin.plugins.${plugin.signature_status}`) }}
                </span>
              </div>
              <p
                v-if="plugin.last_error"
                class="mt-2 break-words text-xs text-red-600 dark:text-red-400"
              >
                {{ plugin.last_error }}
              </p>
              <p
                v-else-if="plugin.runtime_message"
                class="mt-2 break-words text-xs surface-muted"
              >
                {{ plugin.runtime_message }}
              </p>
            </div>

            <div class="md:col-span-2">
              <label
                class="flex items-center justify-between gap-3 text-xs font-medium surface-muted"
              >
                <span>{{ t("admin.plugins.rollout") }}</span>
                <span class="w-11 text-right font-mono"
                  >{{
                    rolloutValues[plugin.id] ?? currentRollout(plugin)
                  }}%</span
                >
              </label>
              <input
                :value="rolloutValues[plugin.id] ?? currentRollout(plugin)"
                type="range"
                min="1"
                max="100"
                step="1"
                class="mt-1.5 w-full accent-primary-600"
                :disabled="hasEnabledBinding(plugin)"
                @input="setRollout(plugin.id, $event)"
              />
            </div>
          </div>

          <div
            class="flex flex-wrap justify-end gap-1.5 border-t border-[var(--surface-edge)] px-3.5 py-2.5"
          >
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              :disabled="busyID === plugin.id"
              @click="testPlugin(plugin)"
            >
              <Icon name="beaker" size="sm" />
              {{ t("admin.plugins.test") }}
            </button>
            <button
              v-if="hasEnabledBinding(plugin)"
              type="button"
              class="btn btn-secondary btn-sm"
              :disabled="busyID === plugin.id"
              @click="disablePlugin(plugin)"
            >
              <Icon name="ban" size="sm" />
              {{ t("admin.plugins.disable") }}
            </button>
            <button
              v-else
              type="button"
              class="btn btn-primary btn-sm"
              :disabled="
                busyID === plugin.id ||
                plugin.state === 'starting' ||
                !plugin.compatibility.compatible
              "
              @click="enablePlugin(plugin)"
            >
              <Icon name="play" size="sm" />
              {{ t("admin.plugins.enable") }}
            </button>
            <button
              type="button"
              class="btn btn-danger btn-sm"
              :disabled="busyID === plugin.id || hasEnabledBinding(plugin)"
              @click="uninstallPlugin(plugin)"
            >
              <Icon name="trash" size="sm" />
              {{ t("admin.plugins.uninstall") }}
            </button>
          </div>
        </article>
      </div>
      </div>

      <BaseDialog
        :show="configPlugin !== null"
        :title="
          t('admin.plugins.configTitle', { name: configPlugin?.name || '' })
        "
        :width="isRequestOnlyPlugin(configPlugin) ? 'wide' : 'full'"
        @close="closeConfiguration"
      >
        <div v-if="isRequestOnlyPlugin(configPlugin)" class="space-y-3">
          <p v-if="requestConfigLoading" class="text-xs surface-muted" data-testid="plugin-request-config-loading">
            {{ t("admin.plugins.requestConfigLoading") }}
          </p>
          <p v-else-if="uiError" class="flex flex-wrap items-center gap-2 text-xs text-rose-500" data-testid="plugin-request-config-error">
            <span>{{ uiError }}</span>
            <button type="button" class="table-action" @click="configPlugin && openConfiguration(configPlugin)">
              {{ t("common.retry") }}
            </button>
          </p>
          <form v-else-if="requestConfigLoaded" class="space-y-4" @submit.prevent="saveRequestConfig">
            <fieldset class="space-y-3" :disabled="requestConfigSaving">
              <div
                v-if="requestPlatforms.length"
                role="group"
                aria-labelledby="plugin-role-configured-platforms"
                class="border-b border-[var(--surface-edge)] pb-3"
                data-testid="plugin-role-configured-platforms"
              >
                <p id="plugin-role-configured-platforms" class="input-label">
                  {{ t("admin.plugins.roleConfiguredPlatforms") }}
                </p>
                <div v-if="configuredRequestPlatforms.length" class="flex flex-wrap gap-2">
                  <button
                    v-for="platform in configuredRequestPlatforms"
                    :key="platform.value"
                    type="button"
                    class="btn btn-sm"
                    :class="requestPlatform === platform.value && !requestAccountType ? 'btn-primary' : 'btn-secondary'"
                    :aria-pressed="requestPlatform === platform.value && !requestAccountType"
                    @click="editRequestPlatformPrompt(platform.value)"
                  >
                    {{ platform.label }}
                  </button>
                </div>
                <p v-else class="text-xs surface-muted">{{ t("admin.plugins.roleNoConfiguredPlatforms") }}</p>
              </div>
              <label class="block">
                <span class="input-label">{{ t("admin.plugins.roleName") }}</span>
                <input v-model="requestConfig.name" type="text" class="input w-full" data-testid="plugin-role-name" />
              </label>
              <label class="block">
                <span class="input-label">{{ t("admin.plugins.roleExpertise") }}</span>
                <input v-model="requestConfig.description" type="text" class="input w-full" data-testid="plugin-role-expertise" />
              </label>
              <div v-if="isCodingAssistantPlugin" data-testid="plugin-role-group-whitelist">
                <p class="input-label">{{ t("admin.plugins.roleGroupWhitelist") }}</p>
                <CheckboxDropdown
                  :model-value="requestConfig.group_ids ?? []"
                  :options="requestGroupOptions"
                  :label="t('admin.plugins.roleSelectGroups')"
                  :disabled="requestConfigSaving"
                  searchable
                  @update:model-value="requestConfig.group_ids = $event"
                />
                <p class="mt-1 text-xs surface-muted" aria-live="polite">
                  {{ t(requestConfig.group_ids?.length ? "admin.plugins.roleGroupWhitelistHint" : "admin.plugins.roleGroupWhitelistEmpty") }}
                </p>
                <p v-if="requestGroupsLoadFailed" class="mt-1 text-xs text-rose-500">
                  {{ t("admin.plugins.roleGroupCatalogError") }}
                </p>
              </div>
              <label class="block">
                <span class="input-label">{{ t("admin.plugins.rolePrompt") }}</span>
                <textarea
                  v-model="requestDefaultPrompt"
                  class="input min-h-40 w-full resize-y"
                  rows="7"
                  aria-describedby="plugin-role-prompt-hint"
                  data-testid="plugin-role-prompt"
                />
                <span id="plugin-role-prompt-hint" class="mt-1 block text-xs surface-muted">
                  {{ t("admin.plugins.rolePromptHint") }}
                </span>
              </label>
              <div v-if="requestPlatforms.length" class="space-y-3 border-t border-[var(--surface-edge)] pt-3">
                <div class="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label for="plugin-role-platform" class="input-label">{{ t("admin.plugins.rolePlatform") }}</label>
                    <Select
                      id="plugin-role-platform"
                      :model-value="requestPlatform"
                      :options="requestPlatforms"
                      :placeholder="t('admin.plugins.roleSelectPlatform')"
                      :disabled="requestConfigSaving"
                      @update:model-value="selectRequestPlatform"
                    />
                  </div>
                  <div v-if="requestPlatform && requestScopes.length > 1">
                    <label for="plugin-role-scope" class="input-label">{{ t("admin.plugins.roleScope") }}</label>
                    <Select
                      id="plugin-role-scope"
                      :model-value="requestAccountType ?? 'platform'"
                      :options="requestScopes"
                      :searchable="false"
                      :disabled="requestConfigSaving"
                      @update:model-value="requestAccountType = typeof $event === 'string' && $event !== 'platform' ? $event : null"
                    />
                  </div>
                </div>
                <template v-if="requestPlatform">
                  <label v-if="requestAccountType" class="flex items-center gap-2 text-sm">
                    <input v-model="requestAccountOverrideEnabled" type="checkbox" class="checkbox" />
                    {{ t("admin.plugins.roleAccountOverride") }}
                  </label>
                  <label v-if="!requestAccountType || requestAccountOverrideEnabled" class="block">
                    <span class="input-label">
                      {{ t(requestAccountType ? "admin.plugins.roleAccountPrompt" : "admin.plugins.rolePlatformPrompt") }}
                    </span>
                    <textarea
                      ref="requestScopedPromptInput"
                      v-model="requestScopedPrompt"
                      class="input min-h-32 w-full resize-y"
                      rows="5"
                      aria-describedby="plugin-role-scope-hint"
                      data-testid="plugin-role-scoped-prompt"
                    />
                    <span id="plugin-role-scope-hint" class="mt-1 block text-xs surface-muted">
                      {{ t(requestAccountType ? "admin.plugins.roleAccountPromptHint" : "admin.plugins.rolePlatformPromptHint") }}
                    </span>
                  </label>
                </template>
              </div>
            </fieldset>
            <div class="flex justify-end gap-2">
              <button type="button" class="btn btn-secondary" @click="closeConfiguration">
                {{ t("common.cancel") }}
              </button>
              <button type="submit" class="btn btn-primary" :disabled="requestConfigSaving" data-testid="plugin-request-config-save">
                {{ requestConfigSaving ? t("common.saving") : t("common.save") }}
              </button>
            </div>
          </form>
        </div>
        <div
          v-else
          class="relative min-h-[520px] overflow-hidden surface-inset"
          :style="{ height: `${iframeHeight}px` }"
        >
          <div
            v-if="uiLoading"
            class="absolute inset-0 z-10 flex items-center justify-center text-sm surface-muted"
          >
            {{ t("admin.plugins.loadingUI") }}
          </div>
          <div
            v-if="uiError"
            class="absolute inset-0 z-20 flex flex-col items-center justify-center p-8 text-center"
          >
            <Icon name="exclamationTriangle" size="xl" class="text-amber-500" />
            <p class="mt-3 font-medium text-gray-800 dark:text-gray-200">
              {{ t("admin.plugins.uiUnavailable") }}
            </p>
            <p class="mt-1 max-w-xl text-sm surface-muted">{{ uiError }}</p>
          </div>
          <iframe
            v-if="uiSession"
            ref="pluginFrame"
            :src="uiSession.url"
            sandbox="allow-scripts"
            referrerpolicy="no-referrer"
            class="h-full w-full border-0 bg-white dark:bg-dark-900"
            :title="
              t('admin.plugins.configTitle', { name: configPlugin?.name || '' })
            "
            @load="handlePluginFrameLoad"
          />
        </div>
      </BaseDialog>

      <TotpStepUpDialog :controller="pluginStepUp" />
    </div>
  </AppLayout>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import {
  adminAPI,
  type PluginInstallation,
  type PluginUISession,
} from "@/api/admin";
import { useAppStore } from "@/stores";
import AppLayout from "@/components/layout/AppLayout.vue";
import BaseDialog from "@/components/common/BaseDialog.vue";
import CheckboxDropdown from "@/components/common/CheckboxDropdown.vue";
import Select, { type SelectOption } from "@/components/common/Select.vue";
import Icon from "@/components/icons/Icon.vue";
import TotpStepUpDialog from "@/components/auth/TotpStepUpDialog.vue";
import { platformLabel } from "@/utils/platformColors";
import {
  isStepUpBlocked,
  isStepUpCancelled,
  stepUpBlockReason,
  useStepUp,
} from "@/composables/useStepUp";

interface PluginBridgeMessage {
  source?: string;
  bridge_token?: string;
  type?: string;
  request_id?: string;
  config?: unknown;
  height?: unknown;
  level?: unknown;
  message?: unknown;
}

interface PluginRequestAccountOverride {
  platform: string;
  account_type: string;
  text: string;
}

interface PluginRequestConfig {
  name?: string;
  description?: string;
  prompt?: string;
  default_text?: string;
  group_ids?: number[];
  platform_overrides?: Record<string, string>;
  account_overrides?: PluginRequestAccountOverride[];
}

const { t } = useI18n();
const appStore = useAppStore();
const pluginStepUp = useStepUp();
const plugins = ref<PluginInstallation[]>([]);
const loading = ref(false);
const uploading = ref(false);
const busyID = ref<number | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);
const rolloutValues = ref<Record<number, number>>({});
const configPlugin = ref<PluginInstallation | null>(null);
const uiSession = ref<PluginUISession | null>(null);
const requestConfig = ref<PluginRequestConfig>({});
const requestGroupCatalog = ref<{ value: number; label: string }[]>([]);
const requestGroupsLoadFailed = ref(false);
const requestPlatform = ref<string | null>(null);
const requestAccountType = ref<string | null>(null);
const requestScopedPromptInput = ref<HTMLTextAreaElement | null>(null);
const requestConfigSaving = ref(false);
const requestConfigLoading = ref(false);
const requestConfigLoaded = ref(false);
let requestConfigVersion = 0;
const pluginFrame = ref<HTMLIFrameElement | null>(null);
const uiLoading = ref(false);
const uiError = ref("");
const iframeHeight = ref(640);
const pluginFrameLoaded = ref(false);
const pendingBridgeRequests = new Map<string, number>();
let uiSessionVersion = 0;

const isCodingAssistantPlugin = computed(() => configPlugin.value?.plugin_key === "local.coding-assistant");

const requestGroupOptions = computed(() => {
  const catalog = requestGroupCatalog.value;
  const knownIDs = new Set(catalog.map(({ value }) => value));
  const missing = (requestConfig.value.group_ids ?? []).filter((id) => !knownIDs.has(id));
  return [
    ...catalog,
    ...missing.map((id) => ({ value: id, label: t("admin.plugins.roleGroupUnavailable", { id }) })),
  ];
});

const requestCapabilities = computed(() => (configPlugin.value?.manifest.capabilities ?? []).filter(
  (capability) => capability.id === "request.instructions.prepend.v1",
));

const requestPlatforms = computed(() => Array.from(new Set([
  ...requestCapabilities.value.map((capability) => capability.platform),
  ...Object.keys(requestConfig.value.platform_overrides ?? {}),
  ...(requestConfig.value.account_overrides ?? []).map((override) => override.platform),
])).map((platform) => ({ value: platform, label: platformLabel(platform) })));

const configuredRequestPlatforms = computed(() => requestPlatforms.value.filter(
  ({ value }) => requestConfig.value.platform_overrides?.[value]?.trim(),
));

const requestScopes = computed(() => {
  const platform = requestPlatform.value;
  const types = new Set([
    ...requestCapabilities.value.filter((capability) => capability.platform === platform).map((capability) => capability.account_type),
    ...(requestConfig.value.account_overrides ?? []).filter((override) => override.platform === platform).map((override) => override.account_type),
  ]);
  return [
    { value: "platform", label: t("admin.plugins.rolePlatformAccounts") },
    ...Array.from(types, (type) => ({ value: type, label: t(`admin.plugins.roleAccountTypes.${type}`, type) })),
  ];
});

function selectRequestPlatform(value: SelectOption["value"]): void {
  requestPlatform.value = typeof value === "string" ? value : null;
  requestAccountType.value = null;
}

async function editRequestPlatformPrompt(platform: string): Promise<void> {
  selectRequestPlatform(platform);
  await nextTick();
  requestScopedPromptInput.value?.focus();
}

const requestDefaultPrompt = computed({
  get: () => {
    const { prompt, default_text } = requestConfig.value;
    return prompt?.trim() ? prompt : (default_text ?? prompt ?? "");
  },
  set: (prompt: string) => {
    requestConfig.value.prompt = prompt;
    delete requestConfig.value.default_text;
  },
});
const selectedRequestAccountOverride = computed(() => requestConfig.value.account_overrides?.find(
  (override) => override.platform === requestPlatform.value && override.account_type === requestAccountType.value,
));

const requestAccountOverrideEnabled = computed({
  get: () => selectedRequestAccountOverride.value !== undefined,
  set: (enabled: boolean) => {
    const platform = requestPlatform.value;
    const account_type = requestAccountType.value;
    if (!platform || !account_type) return;
    const current = requestConfig.value.account_overrides ?? [];
    requestConfig.value.account_overrides = enabled
      ? [...current, { platform, account_type, text: "" }]
      : current.filter((override) => override !== selectedRequestAccountOverride.value);
  },
});

const requestScopedPrompt = computed({
  get: () => requestAccountType.value
    ? (selectedRequestAccountOverride.value?.text ?? "")
    : (requestConfig.value.platform_overrides?.[requestPlatform.value ?? ""] ?? ""),
  set: (text: string) => {
    const platform = requestPlatform.value;
    if (!platform) return;
    if (requestAccountType.value) {
      requestConfig.value.account_overrides = requestConfig.value.account_overrides?.map(
        (override) => override === selectedRequestAccountOverride.value ? { ...override, text } : override,
      );
      return;
    }
    requestConfig.value.platform_overrides = { ...requestConfig.value.platform_overrides, [platform]: text };
  },
});

function errorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "message" in error) {
    return String(
      (error as { message?: unknown }).message || t("common.unknownError"),
    );
  }
  return t("common.unknownError");
}

function reportSensitiveActionError(error: unknown): void {
  if (isStepUpCancelled(error)) return;
  if (isStepUpBlocked(error)) {
    appStore.showError(
      stepUpBlockReason(error) === "STEP_UP_ADMIN_API_KEY_FORBIDDEN"
        ? t("stepUp.adminApiKeyForbidden")
        : t("stepUp.notEnabled"),
    );
    return;
  }
  appStore.showError(errorMessage(error));
}

async function loadPlugins(): Promise<void> {
  loading.value = true;
  try {
    plugins.value = await adminAPI.plugins.list();
    for (const plugin of plugins.value) {
      rolloutValues.value[plugin.id] = currentRollout(plugin);
    }
  } catch (error: unknown) {
    appStore.showError(errorMessage(error));
  } finally {
    loading.value = false;
  }
}

async function handleFileSelected(event: Event): Promise<void> {
  const target = event.target as HTMLInputElement;
  const file = target.files?.[0];
  target.value = "";
  if (uploading.value || busyID.value !== null) return;
  if (!file || !file.name.toLowerCase().endsWith(".s2plugin")) {
    appStore.showError(t("admin.plugins.fileRequired"));
    return;
  }
  uploading.value = true;
  try {
    await pluginStepUp.run(() => adminAPI.plugins.upload(file));
    appStore.showSuccess(t("admin.plugins.uploadSuccess"));
    await loadPlugins();
  } catch (error: unknown) {
    reportSensitiveActionError(error);
  } finally {
    uploading.value = false;
  }
}

function currentRollout(plugin: PluginInstallation): number {
  const enabled = plugin.bindings.find((binding) => binding.enabled);
  if (enabled) return enabled.rollout_percent;
  for (const capability of [
    "openai.oauth.outbound_transport.v1",
    "outbound.transport.v1",
    "request.instructions.prepend.v1",
  ]) {
    const binding = plugin.bindings.find((item) => item.capability === capability);
    if (binding) return binding.rollout_percent;
  }
  return 100;
}

function hasEnabledBinding(plugin: PluginInstallation): boolean {
  return plugin.bindings.some((binding) => binding.enabled);
}

function setRollout(id: number, event: Event): void {
  const value = Number((event.target as HTMLInputElement).value);
  rolloutValues.value[id] = Math.min(100, Math.max(1, value));
}

async function enablePlugin(plugin: PluginInstallation): Promise<void> {
  if (uploading.value || busyID.value !== null) return;
  let acceptUntested = false;
  if (!plugin.compatibility.tested) {
    acceptUntested = window.confirm(t("admin.plugins.confirmUntested"));
    if (!acceptUntested) return;
  }
  busyID.value = plugin.id;
  try {
    await pluginStepUp.run(() =>
      adminAPI.plugins.enable(
        plugin.id,
        rolloutValues.value[plugin.id] || 100,
        acceptUntested,
      ),
    );
    appStore.showSuccess(t("admin.plugins.enableSuccess"));
    await loadPlugins();
  } catch (error: unknown) {
    reportSensitiveActionError(error);
  } finally {
    busyID.value = null;
  }
}

async function disablePlugin(plugin: PluginInstallation): Promise<void> {
  if (uploading.value || busyID.value !== null) return;
  if (!window.confirm(t("admin.plugins.confirmDisable"))) return;
  busyID.value = plugin.id;
  try {
    await pluginStepUp.run(() => adminAPI.plugins.disable(plugin.id));
    appStore.showSuccess(t("admin.plugins.disableSuccess"));
    await loadPlugins();
  } catch (error: unknown) {
    reportSensitiveActionError(error);
  } finally {
    busyID.value = null;
  }
}

async function uninstallPlugin(plugin: PluginInstallation): Promise<void> {
  if (uploading.value || busyID.value !== null) return;
  if (!window.confirm(t("admin.plugins.confirmUninstall"))) return;
  busyID.value = plugin.id;
  try {
    await pluginStepUp.run(() => adminAPI.plugins.remove(plugin.id));
    appStore.showSuccess(t("admin.plugins.uninstallSuccess"));
    await loadPlugins();
  } catch (error: unknown) {
    reportSensitiveActionError(error);
  } finally {
    busyID.value = null;
  }
}

async function testPlugin(plugin: PluginInstallation): Promise<void> {
  if (uploading.value || busyID.value !== null) return;
  busyID.value = plugin.id;
  try {
    const result = await pluginStepUp.run(() =>
      adminAPI.plugins.test(plugin.id),
    );
    if (result.success)
      appStore.showSuccess(result.message || t("admin.plugins.testSuccess"));
    else appStore.showError(result.message || t("common.error"));
  } catch (error: unknown) {
    reportSensitiveActionError(error);
  } finally {
    busyID.value = null;
  }
}

function isRequestOnlyPlugin(plugin: PluginInstallation | null): boolean {
  if (!plugin) return false;
  const capabilities = plugin.manifest.capabilities || [];
  const hasRequest = capabilities.some(
    (capability) => capability.id === "request.instructions.prepend.v1",
  );
  // Any transport capability (legacy or v2) makes the package mixed. Mixed
  // packages use their runtime configuration UI.
  const hasTransport = capabilities.some(
    (capability) =>
      capability.id === "openai.oauth.outbound_transport.v1" ||
      capability.id === "outbound.transport.v1",
  );
  return hasRequest && !hasTransport;
}

async function openConfiguration(plugin: PluginInstallation): Promise<void> {
  if (isRequestOnlyPlugin(plugin)) {
    const version = ++requestConfigVersion;
    configPlugin.value = plugin;
    uiSession.value = null;
    uiError.value = "";
    requestConfig.value = {};
    selectRequestPlatform(null);
    requestConfigSaving.value = false;
    requestConfigLoaded.value = false;
    requestConfigLoading.value = true;
    try {
      const [config, groups] = await Promise.all([
        adminAPI.plugins.getConfig(plugin.id),
        isCodingAssistantPlugin.value ? adminAPI.groups.getAllIncludingInactive().catch(() => null) : [],
      ]);
      if (version !== requestConfigVersion || configPlugin.value?.id !== plugin.id) return;
      requestConfig.value = (config ?? {}) as PluginRequestConfig;
      requestGroupCatalog.value = (groups ?? []).map((group) => ({ value: group.id, label: group.name }));
      requestGroupsLoadFailed.value = groups === null;
      const platform = Object.entries(requestConfig.value.platform_overrides ?? {})
        .find(([, prompt]) => prompt?.trim())?.[0] ?? requestConfig.value.account_overrides?.[0]?.platform ?? null;
      selectRequestPlatform(platform);
      requestConfigLoaded.value = true;
    } catch (error: unknown) {
      if (version !== requestConfigVersion) return;
      uiError.value = errorMessage(error);
    } finally {
      if (version === requestConfigVersion) requestConfigLoading.value = false;
    }
    return;
  }
	requestConfigVersion++;
	const version = ++uiSessionVersion;
  configPlugin.value = plugin;
  uiSession.value = null;
  pluginFrameLoaded.value = false;
  clearPendingBridgeRequests();
  uiLoading.value = true;
  uiError.value = "";
  iframeHeight.value = 640;
  try {
    const session = await adminAPI.plugins.createUISession(plugin.id);
    if (version !== uiSessionVersion) return;
    uiSession.value = session;
  } catch (error: unknown) {
    if (version !== uiSessionVersion) return;
    uiLoading.value = false;
    uiError.value = errorMessage(error);
  }
}

async function saveRequestConfig(): Promise<void> {
  if (!configPlugin.value || !requestConfigLoaded.value || requestConfigSaving.value) return;
  const pluginID = configPlugin.value.id;
  const version = requestConfigVersion;
  const config = { ...requestConfig.value };
  requestConfigSaving.value = true;
  try {
    await pluginStepUp.run(async () => {
      // The dialog may have been switched or closed while step-up was open.
      if (version !== requestConfigVersion || configPlugin.value?.id !== pluginID) {
        throw new Error(t("admin.plugins.configSessionChanged"));
      }
      await adminAPI.plugins.saveConfig(pluginID, config);
    });
    if (version !== requestConfigVersion) return;
    appStore.showSuccess(t("admin.plugins.requestConfigSaved"));
    closeConfiguration();
    await loadPlugins();
  } catch (error: unknown) {
    reportSensitiveActionError(error);
  } finally {
    if (version === requestConfigVersion) requestConfigSaving.value = false;
  }
}

function closeConfiguration(): void {
	requestConfigVersion++;
	uiSessionVersion++;
  clearPendingBridgeRequests();
  pluginFrameLoaded.value = false;
  configPlugin.value = null;
  uiSession.value = null;
  uiLoading.value = false;
  uiError.value = "";
  requestConfigLoading.value = false;
  requestConfigLoaded.value = false;
  requestConfigSaving.value = false;
}

function clearPendingBridgeRequests(): void {
  for (const timeout of pendingBridgeRequests.values()) window.clearTimeout(timeout);
  pendingBridgeRequests.clear();
}

function handlePluginFrameLoad(): void {
  // A load can also be caused by a plugin navigating its iframe. Drop all
  // outstanding responses so a late config response is never sent to the new document.
  if (pluginFrameLoaded.value) clearPendingBridgeRequests();
  pluginFrameLoaded.value = true;
  uiLoading.value = false;
}

function registerBridgeRequest(requestID: string): void {
  const timeout = window.setTimeout(() => {
    pendingBridgeRequests.delete(requestID);
  }, 30_000);
  pendingBridgeRequests.set(requestID, timeout);
}

function postBridgeResult(
  request: PluginBridgeMessage,
  payload: Record<string, unknown>,
): void {
  if (!pluginFrame.value?.contentWindow || !uiSession.value) return;
  const requestID = typeof request.request_id === "string" ? request.request_id.trim() : "";
  const timeout = pendingBridgeRequests.get(requestID);
  if (!requestID || timeout === undefined) return;
  window.clearTimeout(timeout);
  pendingBridgeRequests.delete(requestID);
  pluginFrame.value.contentWindow.postMessage(
    {
      source: "sub2api-plugin-host",
      bridge_token: uiSession.value.bridge_token,
      type: `${request.type}.result`,
      request_id: requestID,
      ...payload,
    },
    // The sandboxed iframe has an opaque origin, so no fixed target origin exists.
    // Pending request tracking plus load invalidation prevents cross-navigation leaks.
    "*",
  );
}

async function handleBridgeMessage(event: MessageEvent): Promise<void> {
  if (
    !uiSession.value ||
    !configPlugin.value ||
    event.source !== pluginFrame.value?.contentWindow ||
    event.origin !== "null"
  )
    return;
  const message = event.data as PluginBridgeMessage;
  if (
    !message ||
    message.source !== "sub2api-plugin-ui" ||
    message.bridge_token !== uiSession.value.bridge_token
  )
    return;

  const requestID = typeof message.request_id === "string" ? message.request_id.trim() : "";
  const expectsResponse =
    message.type === "config.load" ||
    message.type === "config.save" ||
    message.type === "config.test" ||
    message.type === "plugin.status";
  if (expectsResponse) {
    if (!requestID || pendingBridgeRequests.has(requestID)) return;
    registerBridgeRequest(requestID);
  }

  try {
    switch (message.type) {
      case "sub2api.plugin.ready":
        uiLoading.value = false;
        break;
      case "config.load": {
        const config = await adminAPI.plugins.getConfig(configPlugin.value.id);
        postBridgeResult(message, { ok: true, config });
        break;
      }
      case "config.save": {
        if (
          !message.config ||
          typeof message.config !== "object" ||
          Array.isArray(message.config)
        ) {
          throw new Error(t("admin.plugins.bridgeRejected"));
        }
        const config = await pluginStepUp.run(() =>
          adminAPI.plugins.saveConfig(
            configPlugin.value!.id,
            message.config as Record<string, unknown>,
          ),
        );
        postBridgeResult(message, { ok: true, config });
        appStore.showSuccess(t("common.saved"));
        break;
      }
      case "config.test": {
        const result = await pluginStepUp.run(() =>
          adminAPI.plugins.test(configPlugin.value!.id),
        );
        postBridgeResult(message, { ok: result.success, result });
        // A successful result is delivered back to the plugin UI, which owns how it
        // presents it (inline status, or an explicit ui.notify). Only force a host
        // toast on failure so genuine errors are never silently dropped — plugins
        // may call config.test for lightweight status polling, not just as an
        // explicit "test" action, and those must not spam a success toast.
        if (!result.success)
          appStore.showError(result.message || t("common.error"));
        break;
      }
      case "plugin.status": {
        // Read-only runtime status (the plugin's Health snapshot). It has no side
        // effects, so it is intentionally NOT step-up gated and never raises a host
        // toast — the plugin UI renders it however it likes. This is the generic
        // channel for any plugin to surface live state without abusing config.test.
        const result = await adminAPI.plugins.status(configPlugin.value!.id);
        postBridgeResult(message, { ok: true, result });
        break;
      }
      case "ui.resize": {
        const height = Number(message.height);
        if (Number.isFinite(height))
          iframeHeight.value = Math.min(960, Math.max(520, Math.round(height)));
        break;
      }
      case "ui.notify": {
        const text =
          typeof message.message === "string"
            ? message.message.slice(0, 500)
            : "";
        if (!text) break;
        if (message.level === "error") appStore.showError(text);
        else if (message.level === "success") appStore.showSuccess(text);
        else appStore.showInfo(text);
        break;
      }
    }
  } catch (error: unknown) {
    if (isStepUpBlocked(error)) reportSensitiveActionError(error);
    postBridgeResult(message, {
      ok: false,
      error: isStepUpCancelled(error) ? t("common.cancel") : errorMessage(error),
    });
  }
}

function stateClass(state: PluginInstallation["state"]): string {
  if (state === "enabled")
    return "bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300";
  if (state === "error" || state === "incompatible")
    return "bg-red-100/[0.15] text-red-700 dark:bg-red-900/30 dark:text-red-300";
  if (state === "starting")
    return "bg-amber-100/[0.15] text-amber-700 dark:bg-amber-900/30 dark:text-amber-300";
  return "surface-inset surface-muted";
}

function compatibilityClass(
  status: PluginInstallation["compatibility"]["status"],
): string {
  if (status === "compatible")
    return "bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300";
  if (status === "untested")
    return "bg-amber-100/[0.15] text-amber-700 dark:bg-amber-900/30 dark:text-amber-300";
  return "bg-red-100/[0.15] text-red-700 dark:bg-red-900/30 dark:text-red-300";
}

onMounted(() => {
  window.addEventListener("message", handleBridgeMessage);
  void loadPlugins();
});

onBeforeUnmount(() => {
  window.removeEventListener("message", handleBridgeMessage);
  closeConfiguration();
});
</script>
