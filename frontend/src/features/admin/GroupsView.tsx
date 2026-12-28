/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// Ported 1:1 from frontend/src/views/admin/GroupsView.vue
import { useSetup, ref, reactive, computed, watch, onMounted, onUnmounted, useI18n, cls, vFor, toNumber, chkChecked, chkNext } from '@/lib/vueCompat'
import { Fragment } from 'react'
import type { ComponentRef } from 'react'
import { useRoute } from '@/lib/vueCompatServices';
import { useAppStore } from '@/lib/vueCompatServices';
import { useAuthStore } from '@/lib/vueCompatServices';
import { useOnboardingStore } from '@/lib/vueCompatServices';
import { adminAPI } from "@/api/admin";
import type {
  Account,
  AdminGroup,
  CodexModelsManifestConfig,
  CompositeModelRoute,
  CompositeModelRouteInput,
  CompositeRouteDecision,
  CompositeRouteEndpoint,
  CompositeRouteMatchType,
  GroupI18n,
  GroupPlatform,
  SubscriptionType,
} from "@/types";
import {
  CONCRETE_PLATFORM_OPTIONS,
  GROUP_PLATFORM_OPTIONS,
} from "@/constants/platforms";
import { platformLabel } from "@/utils/platformColors";
import { hasGroupPriceOverride, modelRateCardKeys, removeModelCardRates } from "@/components/admin/group/modelRateCards";
import type { BillingRatePolicy } from "@/types/billingRate";
import { cloneBillingRatePolicy } from "@/utils/billingRate";
import type { PricingFormEntry } from "@/components/admin/channel/types";
import {
  apiIntervalsToForm,
  createDefaultTimePricingForm,
  formIntervalsToAPI,
  formReasoningEffortMultipliersToAPI,
  mTokToPerToken,
  perTokenToMTok,
  toNullableNumber,
} from "@/components/admin/channel/types";
import type { ChannelModelPricing } from "@/api/admin/channels";
import { createStableObjectKeyResolver } from "@/utils/stableObjectKey";
import { extractApiErrorMessage } from "@/utils/apiError";
import { createKeyedDebouncedSearch } from '@/composables/useKeyedDebouncedSearch';
import { getPersistedPageSize } from '@/composables/usePersistedPageSize';
import {
  createDefaultMessagesDispatchFormState,
  messagesDispatchConfigToFormState,
  messagesDispatchFormStateToConfig,
  resetMessagesDispatchFormState,
  supportsMessagesDispatchPlatform,
  type MessagesDispatchMappingRow,
} from "./groupsMessagesDispatch";
import {
  normalizeGroupOpenAIFast,
  supportsGroupOpenAIFast,
} from "./groupsOpenAIFast";
import {
  addCustomModelAllowlistItem,
  buildModelAllowlistConfig,
  createModelAllowlistState as createInitialModelAllowlistState,
  invertModelAllowlistSelection,
  moveModelAllowlistItem,
  selectAllModelAllowlistItems,
  setModelAllowlistCandidates,
} from "./groupModelAllowlist";
import { createModelAllowlistCandidatesTracker } from "./modelAllowlistCandidates";
import { normalizeSupportedModelScopesForPlatform } from "./groupsSupportedModelScopes";
import {
  isProfitControlPlatform,
  profitPercentToDecimal,
  profitDecimalToPercent,
  validateProfitControlFormState,
  type ProfitControlFormState,
} from "./groupsProfitControl";
import {
  normalizeReasoningEffortForPlatform,
  normalizeReasoningEffortOverLimit,
  reasoningEffortMappingsToAPI,
  reasoningEffortMappingsToRows,
  reasoningEffortOverLimitDowngrade,
  supportsReasoningEffortPolicyPlatform,
  type ReasoningEffortMappingRow,
} from "./groupsReasoningEffort";
import {
  defaultAllowImageGenerationForPlatform,
  getDefaultImagePreviewPrice,
  getDefaultVideoPreviewPrice,
  getImagePricePlaceholder,
  getVideoPricePlaceholder,
  imagePricingI18nKey,
  supportsImagePricingPlatform,
  supportsVideoPricingPlatform,
  videoPricingI18nKey,
} from "./groupsImagePricing";
import {
  createVideoModelPricesForm,
  grokVideoPriceResolutions,
  serializeVideoModelPrices,
  videoModelPriceFamilyRows,
} from "./groupsVideoModelPricing";
import { TablePageLayout } from '@/components/layout/TablePageLayout'
import { Icon } from '@/components/common/Icon'
import { Select } from '@/components/common/Select'
import { DataTable, type DataColumn as Column } from '@/components/common/DataTable'
import PlatformIcon from '@/components/common/PlatformIcon'
import { GroupCapacityBadge } from '@/components/common/GroupCapacityBadge'
import { ActionMenu, type ActionMenuItem } from '@/components/common/ActionMenu'
import VueEmptyState from '@/components/common/VueEmptyState'
import { Pagination } from '@/components/common/Pagination'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { GroupI18nField } from '@/components/admin/group/GroupI18nField'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import { BillingRatePolicyFields } from '@/components/admin/group/BillingRatePolicyFields'
import { ReasoningEffortPolicyFields } from '@/components/admin/group/ReasoningEffortPolicyFields'
import { Toggle } from '@/components/common/Toggle'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { LongContextPolicyFields } from '@/components/admin/group/LongContextPolicyFields'
import PricingEntryCard from '@/components/admin/channel/PricingEntryCard'
import { GroupModelRateFields } from '@/components/admin/group/GroupModelRateFields'
import { CodexManifestAccountsField } from '@/components/admin/group/CodexManifestAccountsField'
import { ConfirmDialog } from '@/components/common/overlay'
import { VueDraggable } from '@/components/common/VueDraggable'
import GroupRateMultipliersModal from '@/components/admin/group/GroupRateMultipliersModal'
import GroupRPMOverridesModal from '@/components/admin/group/GroupRPMOverridesModal'

type GroupUsageSummary = {
  today_cost: number;
  yesterday_cost: number;
  total_cost: number;
};

type ConcreteGroupPlatform = Exclude<GroupPlatform, "composite">;

type CompositeRouteFormState = {
  public_model: string;
  match_type: CompositeRouteMatchType;
  target_platform: ConcreteGroupPlatform;
  upstream_model: string;
  endpoint: CompositeRouteEndpoint;
  priority: number;
  enabled: boolean;
  notes: string;
};

type ReasoningEffortPolicyFieldsExpose = {
  validate: () => boolean;
  resetValidation: () => void;
};

type CodexManifestAccountsFieldExpose = {
  validate: () => boolean;
  resetValidation: () => void;
};

interface SimpleAccount {
  id: number;
  name: string;
}

interface ModelRoutingRule {
  pattern: string;
  accounts: SimpleAccount[]; // 选中的账号对象数组
}

type ImagePricingFormState = {
  platform: GroupPlatform;
  subscription_type: SubscriptionType;
  allow_image_generation: boolean;
  allow_batch_image_generation: boolean;
  image_count_billing: boolean;
  rate_multiplier: number;
  image_rate_independent: boolean;
  image_rate_multiplier: number;
  batch_image_discount_multiplier: number;
  batch_image_hold_multiplier: number;
  image_price_1k: number | string | null;
  image_price_2k: number | string | null;
  image_price_4k: number | string | null;
  image_price_8k: number | string | null;
  peak_rate_enabled: boolean;
  peak_start: string;
  peak_end: string;
  peak_rate_multiplier: number;
};

type VideoPricingFormState = {
  platform: GroupPlatform;
  rate_multiplier: number;
  video_rate_independent: boolean;
  video_rate_multiplier: number;
  video_price_480p: number | string | null;
  video_price_720p: number | string | null;
  video_price_1080p: number | string | null;
};

const __refCache = new WeakMap<object, (el: any) => void>()
function __refSetter(refObj: any) { let fn = __refCache.get(refObj); if (!fn) { fn = (el: any) => { if (refObj && typeof refObj === 'object' && '_v' in refObj) refObj._v = el; else refObj.value = el }; __refCache.set(refObj, fn) } return fn }

export default function GroupsView() {
  const $s = useSetup(function useSetupState() {


    const supportsLivePlatform = (platform: string): boolean =>
      platform === "openai" || platform === "composite";

    const emptyGroupPricing = (): PricingFormEntry => ({
      models: [],
      billing_mode: "token",
      input_price: null,
      output_price: null,
      cache_write_price: null,
      cache_write_1h_price: null,
      cache_write_12h_price: null,
      cache_read_price: null,
      reasoning_effort_multipliers: null,
      image_input_price: null,
      image_output_price: null,
      per_request_price: null,
      intervals: [],
      time_pricing: createDefaultTimePricingForm(),
    });

    const addGroupPricing = (entries: PricingFormEntry[]) =>
      entries.push(emptyGroupPricing());

    function removeGroupPricing(form: { model_pricing: PricingFormEntry[]; billing_rate_policy: BillingRatePolicy; platform: string }, index: number) {
      const entry = form.model_pricing[index];
      if (!entry) return;
      form.billing_rate_policy = removeModelCardRates(form.billing_rate_policy, entry, form.platform);
      form.model_pricing.splice(index, 1);
    }

    function updateGroupPricing(form: { model_pricing: PricingFormEntry[]; billing_rate_policy: BillingRatePolicy; platform: string }, index: number, next: PricingFormEntry) {
      const previous = form.model_pricing[index];
      if (previous) {
        const remaining = new Set(next.models.map(model => model.toLowerCase()));
        const removed = { ...previous, models: previous.models.filter(model => !remaining.has(model.toLowerCase())) };
        form.billing_rate_policy = removeModelCardRates(form.billing_rate_policy, removed, form.platform);
      }
      form.model_pricing[index] = next;
    }

    const groupPricingFromAPI = (
      pricing: ChannelModelPricing[] | undefined,
    ): PricingFormEntry[] =>
      (pricing || []).map((entry) => ({
        platform: entry.platform,
        models: entry.models || [],
        billing_mode: entry.billing_mode || "token",
        input_price: perTokenToMTok(entry.input_price),
        output_price: perTokenToMTok(entry.output_price),
        cache_write_price: perTokenToMTok(entry.cache_write_price),
        cache_write_1h_price: perTokenToMTok(entry.cache_write_1h_price),
        cache_write_12h_price: perTokenToMTok(entry.cache_write_12h_price),
        cache_read_price: perTokenToMTok(entry.cache_read_price),
        fast_multiplier: entry.fast_multiplier,
        flex_multiplier: entry.flex_multiplier,
        reasoning_effort_multipliers: entry.reasoning_effort_multipliers
          ? { ...entry.reasoning_effort_multipliers }
          : null,
        image_input_price: perTokenToMTok(entry.image_input_price),
        image_output_price: perTokenToMTok(entry.image_output_price),
        per_request_price: entry.per_request_price,
        intervals: apiIntervalsToForm(entry.intervals || []),
        time_pricing: createDefaultTimePricingForm(),
      }));

    const groupPricingToAPI = (
      pricing: PricingFormEntry[],
      platform: string,
    ): ChannelModelPricing[] =>
      pricing
        .filter((entry) => entry.models.length > 0 && hasGroupPriceOverride(entry))
        .map((entry) => ({
          platform: platform === "composite" ? (entry.platform || platform) : platform,
          models: entry.models,
          billing_mode: entry.billing_mode,
          input_price: mTokToPerToken(entry.input_price),
          output_price: mTokToPerToken(entry.output_price),
          cache_write_price: mTokToPerToken(entry.cache_write_price),
          cache_write_1h_price: mTokToPerToken(entry.cache_write_1h_price),
          cache_write_12h_price: mTokToPerToken(entry.cache_write_12h_price),
          cache_read_price: mTokToPerToken(entry.cache_read_price),
          fast_multiplier: toNullableNumber(entry.fast_multiplier),
          flex_multiplier: toNullableNumber(entry.flex_multiplier),
          reasoning_effort_multipliers: formReasoningEffortMultipliersToAPI(
            entry.reasoning_effort_multipliers,
          ),
          image_input_price: mTokToPerToken(entry.image_input_price),
          image_output_price: mTokToPerToken(entry.image_output_price),
          per_request_price: toNullableNumber(entry.per_request_price),
          intervals:
            entry.billing_mode === "token"
              ? []
              : formIntervalsToAPI(entry.intervals || []),
          time_pricing: null,
        }));

    const { t } = useI18n();
    const appStore = useAppStore();
    const authStore = useAuthStore();
    const onboardingStore = useOnboardingStore();

    const ALWAYS_VISIBLE_COLUMNS = new Set(["name", "actions"]);
    // Default hidden columns (hidden on first load / after schema bumps).
    const DEFAULT_HIDDEN_COLUMNS = ["id"];
    const HIDDEN_COLUMNS_KEY = "group-hidden-columns";
    // Bump when adding new default-hidden columns so existing admins pick them up once.
    const COLUMN_SETTINGS_VERSION_KEY = "group-column-settings-version";
    const COLUMN_SETTINGS_VERSION = 2;
    const VERSION_NEW_HIDDEN_COLUMNS: Record<number, string[]> = {
      2: ["id"],
    };

    const allColumns = computed<Column<AdminGroup>[]>(() => {
      const basic: Column<AdminGroup>[] = [
        { key: "name", label: t("admin.groups.columns.name"), sortable: true },
        { key: "id", label: t("admin.groups.columns.id"), sortable: true },
        { key: "platform", label: t("admin.groups.columns.platform"), sortable: true },
        { key: "account_count", label: t("admin.groups.columns.accounts"), sortable: true },
        { key: "status", label: t("admin.groups.columns.status"), sortable: true },
        { key: "actions", label: t("admin.groups.columns.actions"), sortable: false },
      ];
      if (authStore.isSimpleMode) return basic;
      return [
        ...basic.slice(0, 3),
        { key: "billing_type", label: t("admin.groups.columns.billingType"), sortable: true },
        { key: "rate_multiplier", label: t("admin.groups.columns.rateMultiplier"), sortable: true },
        { key: "is_exclusive", label: t("admin.groups.columns.type"), sortable: true },
        basic[3],
        { key: "capacity", label: t("admin.groups.columns.capacity"), sortable: false },
        { key: "usage", label: t("admin.groups.columns.usage"), sortable: false },
        ...basic.slice(4),
      ];
    });

    const toggleableColumns = computed(() =>
      allColumns.value.filter((col) => !ALWAYS_VISIBLE_COLUMNS.has(col.key)),
    );
    const hiddenColumns = reactive<Set<string>>(new Set());
    const showColumnDropdown = ref(false);
    const columnDropdownRef = ref<HTMLElement | null>(null);

    const getValidHiddenColumnKeys = () =>
      new Set(toggleableColumns.value.map((col) => col.key));

    const loadSavedColumns = () => {
      hiddenColumns.clear();
      try {
        const saved = localStorage.getItem(HIDDEN_COLUMNS_KEY);
        const validKeys = getValidHiddenColumnKeys();

        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            parsed
              .filter(
                (key): key is string =>
                  typeof key === "string" && validKeys.has(key),
              )
              .forEach((key) => hiddenColumns.add(key));
          }

          // Existing admins: auto-hide columns newly added as default-hidden.
          const storedVersion = Number(
            localStorage.getItem(COLUMN_SETTINGS_VERSION_KEY) ?? "1",
          );
          if (storedVersion < COLUMN_SETTINGS_VERSION) {
            let mutated = false;
            for (let v = storedVersion + 1; v <= COLUMN_SETTINGS_VERSION; v++) {
              for (const key of VERSION_NEW_HIDDEN_COLUMNS[v] ?? []) {
                if (validKeys.has(key) && !hiddenColumns.has(key)) {
                  hiddenColumns.add(key);
                  mutated = true;
                }
              }
            }
            if (mutated) {
              saveColumnsToStorage();
            } else {
              localStorage.setItem(
                COLUMN_SETTINGS_VERSION_KEY,
                String(COLUMN_SETTINGS_VERSION),
              );
            }
          }
        } else {
          DEFAULT_HIDDEN_COLUMNS.forEach((key) => {
            if (validKeys.has(key)) hiddenColumns.add(key);
          });
          saveColumnsToStorage();
        }
      } catch (error) {
        console.error("Failed to load group column settings:", error);
        DEFAULT_HIDDEN_COLUMNS.forEach((key) => hiddenColumns.add(key));
      }
    };

    const saveColumnsToStorage = () => {
      try {
        const validKeys = getValidHiddenColumnKeys();
        const keys = [...hiddenColumns].filter((key) => validKeys.has(key));
        localStorage.setItem(HIDDEN_COLUMNS_KEY, JSON.stringify(keys));
        localStorage.setItem(
          COLUMN_SETTINGS_VERSION_KEY,
          String(COLUMN_SETTINGS_VERSION),
        );
      } catch (error) {
        console.error("Failed to save group column settings:", error);
      }
    };

    const isColumnVisible = (key: string) => !hiddenColumns.has(key);
    const hasVisibleUsageSummaryConsumer = computed(
      () => !authStore.isSimpleMode && (isColumnVisible("usage") || isColumnVisible("billing_type")),
    );
    const hasVisibleCapacityColumn = computed(() => !authStore.isSimpleMode && isColumnVisible("capacity"));

    const toggleColumn = (key: string) => {
      const validKeys = getValidHiddenColumnKeys();
      if (!validKeys.has(key)) return;

      const wasHidden = hiddenColumns.has(key);
      if (wasHidden) {
        hiddenColumns.delete(key);
      } else {
        hiddenColumns.add(key);
      }
      saveColumnsToStorage();

      if (wasHidden && (key === "usage" || key === "billing_type")) {
        loadUsageSummary();
      }
      if (wasHidden && key === "capacity") {
        loadCapacitySummary();
      }
    };

    const columns = computed<Column<AdminGroup>[]>(() =>
      allColumns.value.filter(
        (col) => ALWAYS_VISIBLE_COLUMNS.has(col.key) || !hiddenColumns.has(col.key),
      ),
    );

    if (typeof window !== "undefined") {
      loadSavedColumns();
    }

    // Filter options
    const statusOptions = computed(() => [
      { value: "", label: t("admin.groups.allStatus") },
      { value: "active", label: t("admin.accounts.status.active") },
      { value: "inactive", label: t("admin.accounts.status.inactive") },
    ]);

    const exclusiveOptions = computed(() => [
      { value: "", label: t("admin.groups.allGroups") },
      { value: "true", label: t("admin.groups.exclusive") },
      { value: "false", label: t("admin.groups.nonExclusive") },
    ]);

    const platformOptions = computed(() =>
      GROUP_PLATFORM_OPTIONS.filter(
        (option) => !authStore.isSimpleMode || option.value !== "composite",
      ),
    );

    const platformFilterOptions = computed(() => [
      { value: "", label: t("admin.groups.allPlatforms") },
      ...GROUP_PLATFORM_OPTIONS,
    ]);

    const compositeRoutePlatformOptions = computed(() => [
      ...CONCRETE_PLATFORM_OPTIONS,
    ]);

    const compositeRouteEndpointOptions = computed(() => [
      { value: "any", label: t("admin.groups.compositeRoutes.endpoints.any") },
      {
        value: "messages",
        label: t("admin.groups.compositeRoutes.endpoints.messages"),
      },
      {
        value: "count_tokens",
        label: t("admin.groups.compositeRoutes.endpoints.countTokens"),
      },
      {
        value: "responses",
        label: t("admin.groups.compositeRoutes.endpoints.responses"),
      },
      {
        value: "chat_completions",
        label: t("admin.groups.compositeRoutes.endpoints.chatCompletions"),
      },
      {
        value: "embeddings",
        label: t("admin.groups.compositeRoutes.endpoints.embeddings"),
      },
      { value: "images", label: t("admin.groups.compositeRoutes.endpoints.images") },
      { value: "gemini", label: t("admin.groups.compositeRoutes.endpoints.gemini") },
    ]);

    const compositeRouteMatchOptions = computed(() => [
      { value: "exact", label: t("admin.groups.compositeRoutes.match.exact") },
      { value: "prefix", label: t("admin.groups.compositeRoutes.match.prefix") },
    ]);

    const editStatusOptions = computed(() => [
      { value: "active", label: t("admin.accounts.status.active") },
      { value: "inactive", label: t("admin.accounts.status.inactive") },
    ]);

    const subscriptionTypeOptions = computed(() => [
      { value: "standard", label: t("admin.groups.subscription.standard") },
      { value: "subscription", label: t("admin.groups.subscription.subscription") },
    ]);

    // 降级分组选项（创建时）- 仅包含 anthropic 平台且未启用 claude_code_only 的分组
    const fallbackGroupOptions = computed(() => {
      const options: { value: number | null; label: string }[] = [
        { value: null, label: t("admin.groups.claudeCode.noFallback") },
      ];
      const eligibleGroups = groups.value.filter(
        (g) =>
          g.platform === "anthropic" &&
          !g.claude_code_only &&
          g.status === "active",
      );
      eligibleGroups.forEach((g) => {
        options.push({ value: g.id, label: g.name });
      });
      return options;
    });

    // 降级分组选项（编辑时）- 排除自身
    const fallbackGroupOptionsForEdit = computed(() => {
      const options: { value: number | null; label: string }[] = [
        { value: null, label: t("admin.groups.claudeCode.noFallback") },
      ];
      const currentId = editingGroup.value?.id;
      const eligibleGroups = groups.value.filter(
        (g) =>
          g.platform === "anthropic" &&
          !g.claude_code_only &&
          g.status === "active" &&
          g.id !== currentId,
      );
      eligibleGroups.forEach((g) => {
        options.push({ value: g.id, label: g.name });
      });
      return options;
    });

    // 无效请求兜底分组选项（创建时）- 仅包含 anthropic 平台、非订阅且未配置兜底的分组
    const invalidRequestFallbackOptions = computed(() => {
      const options: { value: number | null; label: string }[] = [
        { value: null, label: t("admin.groups.invalidRequestFallback.noFallback") },
      ];
      const eligibleGroups = groups.value.filter(
        (g) =>
          g.platform === "anthropic" &&
          g.status === "active" &&
          g.subscription_type !== "subscription" &&
          g.fallback_group_id_on_invalid_request === null,
      );
      eligibleGroups.forEach((g) => {
        options.push({ value: g.id, label: g.name });
      });
      return options;
    });

    // 无效请求兜底分组选项（编辑时）- 排除自身
    const invalidRequestFallbackOptionsForEdit = computed(() => {
      const options: { value: number | null; label: string }[] = [
        { value: null, label: t("admin.groups.invalidRequestFallback.noFallback") },
      ];
      const currentId = editingGroup.value?.id;
      const eligibleGroups = groups.value.filter(
        (g) =>
          g.platform === "anthropic" &&
          g.status === "active" &&
          g.subscription_type !== "subscription" &&
          g.fallback_group_id_on_invalid_request === null &&
          g.id !== currentId,
      );
      eligibleGroups.forEach((g) => {
        options.push({ value: g.id, label: g.name });
      });
      return options;
    });

    const canCopyAccountsFromGroup = (targetPlatform: GroupPlatform, sourcePlatform: GroupPlatform) =>
      targetPlatform === "composite" || sourcePlatform === targetPlatform;

    const copyAccountsGroupLabel = (g: AdminGroup) => {
      const count = g.account_count || 0;
      const platform = t("admin.groups.platforms." + g.platform, platformLabel(g.platform));
      return `${g.name} - ${platform} (${t("admin.groups.accountsCount", { count })})`;
    };

    // 复制账号的源分组选项（创建时）- 相同平台；composite 分组可汇总各平台账号
    const copyAccountsGroupOptions = computed(() => {
      const eligibleGroups = groups.value.filter(
        (g) =>
          canCopyAccountsFromGroup(createForm.platform, g.platform) &&
          (g.account_count || 0) > 0,
      );
      return eligibleGroups.map((g) => ({
        value: g.id,
        label: copyAccountsGroupLabel(g),
      }));
    });

    // 复制账号的源分组选项（编辑时）- 相同平台；composite 分组可汇总各平台账号，排除自身
    const copyAccountsGroupOptionsForEdit = computed(() => {
      const currentId = editingGroup.value?.id;
      const eligibleGroups = groups.value.filter(
        (g) =>
          canCopyAccountsFromGroup(editForm.platform, g.platform) &&
          (g.account_count || 0) > 0 &&
          g.id !== currentId,
      );
      return eligibleGroups.map((g) => ({
        value: g.id,
        label: copyAccountsGroupLabel(g),
      }));
    });

    const groups = ref<AdminGroup[]>([]);
    const loading = ref(false);
    const quotaResetSourceAccounts = ref<Account[]>([]);
    const quotaResetSourcesLoading = ref(false);
    let quotaResetSourcesRequestID = 0;

    const usageMap = ref<Map<number, GroupUsageSummary>>(new Map());
    const usageLoading = ref(false);
    const capacityMap = ref<
      Map<
        number,
        {
          concurrencyUsed: number;
          concurrencyMax: number;
          sessionsUsed: number;
          sessionsMax: number;
          rpmUsed: number;
          rpmMax: number;
        }
      >
    >(new Map());
    const searchQuery = ref("");
    const filters = reactive({
      platform: "",
      status: "",
      is_exclusive: "",
    });
    const pagination = reactive({
      page: 1,
      page_size: getPersistedPageSize(),
      total: 0,
      pages: 0,
    });
    const sortState = reactive({
      sort_by: "sort_order",
      sort_order: "asc" as "asc" | "desc",
    });

    let abortController: AbortController | null = null;

    const showCreateModal = ref(false);
    const showEditModal = ref(false);
    const showDeleteDialog = ref(false);
    const pendingLiveForm = ref<"create" | "edit" | null>(null);
    const showUnsupportedLiveConfirm = computed(
      () => pendingLiveForm.value !== null,
    );
    const liveCapability = ref<{ supported: boolean; reason?: string } | null>(null);
    let liveCapabilityRequest: Promise<{
      supported: boolean;
      reason?: string;
    }> | null = null;
    const showSortModal = ref(false);
    let sortSnapshot: AdminGroup[] = [];
    const submitting = ref(false);
    const sortSubmitting = ref(false);
    const editingGroup = ref<AdminGroup | null>(null);
    const deletingGroup = ref<AdminGroup | null>(null);
    const duplicatingGroupIds = reactive(new Set<number>());
    const showRateMultipliersModal = ref(false);
    const rateMultipliersGroup = ref<AdminGroup | null>(null);
    const showRPMOverridesModal = ref(false);
    const rpmOverridesGroup = ref<AdminGroup | null>(null);
    const sortableGroups = ref<AdminGroup[]>([]);

    const showCompositeRoutesModal = ref(false);
    const compositeRoutesGroup = ref<AdminGroup | null>(null);
    const compositeRoutes = ref<CompositeModelRoute[]>([]);
    const compositeRoutesLoading = ref(false);
    const compositeRouteSaving = ref(false);
    const compositeRouteEditingId = ref<number | null>(null);
    const compositePreviewModel = ref("");
    const compositePreviewEndpoint = ref<CompositeRouteEndpoint>("any");
    const compositePreviewLoading = ref(false);
    const compositePreviewDecision = ref<CompositeRouteDecision | null>(null);
    const compositeRouteForm = reactive<CompositeRouteFormState>({
      public_model: "",
      match_type: "exact",
      target_platform: "openai",
      upstream_model: "",
      endpoint: "any",
      priority: 100,
      enabled: true,
      notes: "",
    });
    const createMessagesDispatchDefaults = createDefaultMessagesDispatchFormState();
    const editMessagesDispatchDefaults = createDefaultMessagesDispatchFormState();
    const createModelAllowlistState = reactive(createInitialModelAllowlistState());
    const editModelAllowlistState = reactive(createInitialModelAllowlistState());
    const createModelAllowlistLoading = ref(false);
    const editModelAllowlistLoading = ref(false);

    const createReasoningEffortPolicyRef = ref<ReasoningEffortPolicyFieldsExpose | null>(null);
    const editReasoningEffortPolicyRef = ref<ReasoningEffortPolicyFieldsExpose | null>(null);

    // 固定账号获取 Codex Model Manifest（仅 openai 分组编辑对话框）

    const editCodexManifestRef = ref<CodexManifestAccountsFieldExpose | null>(null);
    const createCodexManifestDefaults = (): CodexModelsManifestConfig => ({
      enabled: false,
      account_ids: [],
      fallback_to_scheduler: false,
    });
    const editCodexManifestConfig = ref<CodexModelsManifestConfig>(createCodexManifestDefaults());
    const editCodexManifestAccountNames = ref<Record<number, string>>({});
    const modelAllowlistCandidatesTracker = createModelAllowlistCandidatesTracker();
    const createModelAllowlistSelectedCount = computed(
      () => createModelAllowlistState.items.filter((item) => item.selected).length,
    );
    const editModelAllowlistSelectedCount = computed(
      () => editModelAllowlistState.items.filter((item) => item.selected).length,
    );
    const createAllowlistCustomEntry = ref("");
    const editAllowlistCustomEntry = ref("");
    const createAllowlistCustomErrorKey = ref<string | null>(null);
    const editAllowlistCustomErrorKey = ref<string | null>(null);
    const submitCreateAllowlistCustomEntry = () => {
      const error = addCustomModelAllowlistItem(
        createModelAllowlistState,
        createAllowlistCustomEntry.value,
      );
      if (error === null) {
        createAllowlistCustomEntry.value = "";
        createAllowlistCustomErrorKey.value = null;
      } else {
        createAllowlistCustomErrorKey.value = `admin.groups.modelAllowlist.errors.${error}`;
      }
    };
    const submitEditAllowlistCustomEntry = () => {
      const error = addCustomModelAllowlistItem(
        editModelAllowlistState,
        editAllowlistCustomEntry.value,
      );
      if (error === null) {
        editAllowlistCustomEntry.value = "";
        editAllowlistCustomErrorKey.value = null;
      } else {
        editAllowlistCustomErrorKey.value = `admin.groups.modelAllowlist.errors.${error}`;
      }
    };

    const createLongContextRef = ref<ComponentRef<typeof LongContextPolicyFields> | null>(null);
    const createBillingRatePolicyRef = ref<ComponentRef<typeof BillingRatePolicyFields> | null>(null);
    const editLongContextRef = ref<ComponentRef<typeof LongContextPolicyFields> | null>(null);
    const editBillingRatePolicyRef = ref<ComponentRef<typeof BillingRatePolicyFields> | null>(null);
    const createModelBillingRatePolicyRef = ref<ComponentRef<typeof BillingRatePolicyFields> | null>(null);
    const editModelBillingRatePolicyRef = ref<ComponentRef<typeof BillingRatePolicyFields> | null>(null);
    const createForm = reactive({
      name: "",
      description: "",
      i18n: {} as GroupI18n,
      platform: "anthropic" as GroupPlatform,
      rate_multiplier: 1.0,
      billing_rate_policy: cloneBillingRatePolicy(),
      is_exclusive: false,
      subscription_type: "standard" as SubscriptionType,
      daily_limit_usd: null as number | null,
      weekly_limit_usd: null as number | null,
      monthly_limit_usd: null as number | null,
      five_hour_limit_usd: null as number | null,
      quota_reset_source_account_id: null as number | null,
      quota_reset_include_monthly: false,
      long_context_pricing_enabled: true,
      force_openai_fast: false,
      force_openai_ultrafast: false,
      free_openai_fast: false,
      model_pricing: [] as PricingFormEntry[],
      // 图片生成计费配置
      allow_image_generation: false,
      allow_batch_image_generation: false,
      image_count_billing: false,
      image_rate_independent: false,
      image_rate_multiplier: 1,
      batch_image_discount_multiplier: 0.5,
      batch_image_hold_multiplier: 0.6,
      image_price_1k: null as number | null,
      image_price_2k: null as number | null,
      image_price_4k: null as number | null,
      image_price_8k: null as number | null,
      // 视频生成计费配置（仅 Grok 平台）
      video_rate_independent: false,
      video_rate_multiplier: 1,
      video_price_480p: null as number | null,
      video_price_720p: null as number | null,
      video_price_1080p: null as number | null,
      video_model_prices: createVideoModelPricesForm(),
      // Codex 网页搜索按次计费（仅 openai 平台使用）；null = 使用默认价 0.01
      web_search_price_per_call: null as number | null,
      search_price_per_1k: null as number | null,
      audio_realtime_price_per_min: null as number | null,
      audio_tts_price_per_million_chars: null as number | null,
      audio_stt_price_per_hour: null as number | null,
      // 高峰时段倍率配置
      peak_rate_enabled: false,
      peak_start: "",
      peak_end: "",
      peak_rate_multiplier: 1.0,
      // 分组利润控制（五个 token 平台）；界面按百分比输入，提交时转小数
      profit_control_enabled: false,
      profit_min_margin_percent: 0,
      profit_safety_buffer_percent: 0,
      // Claude Code 客户端限制（仅 anthropic 平台使用）
      claude_code_only: false,
      fallback_group_id: null as number | null,
      fallback_group_id_on_invalid_request: null as number | null,
      // OpenAI Messages 调度配置（仅 openai 平台使用）
      allow_messages_dispatch: false,
      allow_live: false,
      opus_mapped_model: createMessagesDispatchDefaults.opus_mapped_model,
      sonnet_mapped_model: createMessagesDispatchDefaults.sonnet_mapped_model,
      haiku_mapped_model: createMessagesDispatchDefaults.haiku_mapped_model,
      exact_model_mappings: [] as MessagesDispatchMappingRow[],
      // 账号过滤控制（OpenAI/Antigravity 平台）
      require_oauth_only: false,
      require_privacy_set: false,
      // 模型路由开关
      model_routing_enabled: false,
      // 支持的模型系列（仅 antigravity 平台）
      supported_model_scopes: ["claude", "gemini_text", "gemini_image"] as string[],
      // MCP XML 协议注入开关（仅 antigravity 平台）
      mcp_xml_inject: true,
      // 从分组复制账号
      copy_accounts_from_group_ids: [] as number[],
      // 分组级 RPM 限制（每用户每分钟最大请求数；0 = 不限制）
      rpm_limit: 0 as number,
      max_reasoning_effort: "",
      max_reasoning_effort_over_limit: reasoningEffortOverLimitDowngrade,
      reasoning_effort_mappings: [] as ReasoningEffortMappingRow[],
    });

    // 简单账号类型（用于模型路由选择）

    // 模型路由规则类型

    // 创建表单的模型路由规则
    const createModelRoutingRules = ref<ModelRoutingRule[]>([]);

    // 编辑表单的模型路由规则
    const editModelRoutingRules = ref<ModelRoutingRule[]>([]);

    // 规则对象稳定 key（避免使用 index 导致状态错位）
    const resolveCreateRuleKey =
      createStableObjectKeyResolver<ModelRoutingRule>("create-rule");
    const resolveEditRuleKey =
      createStableObjectKeyResolver<ModelRoutingRule>("edit-rule");
    const resolveCreateMessagesDispatchRowKey =
      createStableObjectKeyResolver<MessagesDispatchMappingRow>(
        "create-messages-dispatch-row",
      );
    const resolveEditMessagesDispatchRowKey =
      createStableObjectKeyResolver<MessagesDispatchMappingRow>(
        "edit-messages-dispatch-row",
      );

    const getCreateRuleRenderKey = (rule: ModelRoutingRule) =>
      resolveCreateRuleKey(rule);
    const getEditRuleRenderKey = (rule: ModelRoutingRule) =>
      resolveEditRuleKey(rule);
    const getCreateMessagesDispatchRowKey = (row: MessagesDispatchMappingRow) =>
      resolveCreateMessagesDispatchRowKey(row);
    const getEditMessagesDispatchRowKey = (row: MessagesDispatchMappingRow) =>
      resolveEditMessagesDispatchRowKey(row);

    const getCreateRuleSearchKey = (rule: ModelRoutingRule) =>
      `create-${resolveCreateRuleKey(rule)}`;
    const getEditRuleSearchKey = (rule: ModelRoutingRule) =>
      `edit-${resolveEditRuleKey(rule)}`;

    const getRuleSearchKey = (rule: ModelRoutingRule, isEdit: boolean = false) => {
      return isEdit ? getEditRuleSearchKey(rule) : getCreateRuleSearchKey(rule);
    };

    // 账号搜索相关状态
    const accountSearchKeyword = ref<Record<string, string>>({});
    const accountSearchResults = ref<Record<string, SimpleAccount[]>>({});
    const showAccountDropdown = ref<Record<string, boolean>>({});

    const clearAccountSearchStateByKey = (key: string) => {
      delete accountSearchKeyword.value[key];
      delete accountSearchResults.value[key];
      delete showAccountDropdown.value[key];
    };

    const clearAllAccountSearchState = () => {
      accountSearchKeyword.value = {};
      accountSearchResults.value = {};
      showAccountDropdown.value = {};
    };

    const accountSearchRunner = createKeyedDebouncedSearch<SimpleAccount[]>(() => ({
      delay: 300,
      search: async (keyword, { signal }) => {
        const res = await adminAPI.accounts.list(
          1,
          20,
          {
            search: keyword,
            platform: "anthropic",
          },
          { signal },
        );
        return res.items.map((account) => ({ id: account.id, name: account.name }));
      },
      onSuccess: (key, result) => {
        accountSearchResults.value[key] = result;
      },
      onError: (key) => {
        accountSearchResults.value[key] = [];
      },
    }));

    // 搜索账号（仅限 anthropic 平台）
    const searchAccounts = (key: string, keyword?: string) => {
      accountSearchRunner.trigger(key, keyword ?? accountSearchKeyword.value[key] ?? "");
    };

    const searchAccountsByRule = (
      rule: ModelRoutingRule,
      isEdit: boolean = false,
      keyword?: string,
    ) => {
      searchAccounts(getRuleSearchKey(rule, isEdit), keyword);
    };

    // 选择账号
    const selectAccount = (
      rule: ModelRoutingRule,
      account: SimpleAccount,
      isEdit: boolean = false,
    ) => {
      if (!rule) return;

      // 检查是否已选择
      if (!rule.accounts.some((a) => a.id === account.id)) {
        rule.accounts.push(account);
      }

      // 清空搜索
      const key = getRuleSearchKey(rule, isEdit);
      accountSearchKeyword.value[key] = "";
      showAccountDropdown.value[key] = false;
    };

    // 移除已选账号
    const removeSelectedAccount = (
      rule: ModelRoutingRule,
      accountId: number,
      _isEdit: boolean = false,
    ) => {
      if (!rule) return;

      rule.accounts = rule.accounts.filter((a) => a.id !== accountId);
    };

    // 切换创建表单的模型系列选择
    const toggleCreateScope = (scope: string) => {
      const idx = createForm.supported_model_scopes.indexOf(scope);
      if (idx === -1) {
        createForm.supported_model_scopes.push(scope);
      } else {
        createForm.supported_model_scopes.splice(idx, 1);
      }
    };

    // 切换编辑表单的模型系列选择
    const toggleEditScope = (scope: string) => {
      const idx = editForm.supported_model_scopes.indexOf(scope);
      if (idx === -1) {
        editForm.supported_model_scopes.push(scope);
      } else {
        editForm.supported_model_scopes.splice(idx, 1);
      }
    };

    // 处理账号搜索输入框聚焦
    const onAccountSearchFocus = (
      rule: ModelRoutingRule,
      isEdit: boolean = false,
    ) => {
      const key = getRuleSearchKey(rule, isEdit);
      showAccountDropdown.value[key] = true;
      // 如果没有搜索结果，触发一次搜索
      if (!accountSearchResults.value[key]?.length) {
        searchAccounts(key);
      }
    };

    // 添加创建表单的路由规则
    const addCreateRoutingRule = () => {
      createModelRoutingRules.value.push({ pattern: "", accounts: [] });
    };

    // 删除创建表单的路由规则
    const removeCreateRoutingRule = (rule: ModelRoutingRule) => {
      const index = createModelRoutingRules.value.indexOf(rule);
      if (index === -1) return;

      const key = getCreateRuleSearchKey(rule);
      accountSearchRunner.clearKey(key);
      clearAccountSearchStateByKey(key);
      createModelRoutingRules.value.splice(index, 1);
    };

    // 添加编辑表单的路由规则
    const addEditRoutingRule = () => {
      editModelRoutingRules.value.push({ pattern: "", accounts: [] });
    };

    // 删除编辑表单的路由规则
    const removeEditRoutingRule = (rule: ModelRoutingRule) => {
      const index = editModelRoutingRules.value.indexOf(rule);
      if (index === -1) return;

      const key = getEditRuleSearchKey(rule);
      accountSearchRunner.clearKey(key);
      clearAccountSearchStateByKey(key);
      editModelRoutingRules.value.splice(index, 1);
    };

    const resetModelAllowlistState = (
      state: typeof createModelAllowlistState,
      config?: Parameters<typeof createInitialModelAllowlistState>[0],
    ) => {
      const fresh = createInitialModelAllowlistState(config);
      state.enabled = fresh.enabled;
      state.savedModels = fresh.savedModels;
      state.items = fresh.items;
    };

    const loadModelAllowlistCandidates = async (
      mode: "create" | "edit",
      groupID: number,
      platform: GroupPlatform,
    ) => {
      if (authStore.isSimpleMode) return;
      const request = { mode, groupID, platform };
      const requestID = modelAllowlistCandidatesTracker.next(request);
      const state = mode === "create" ? createModelAllowlistState : editModelAllowlistState;
      const loadingRef = mode === "create" ? createModelAllowlistLoading : editModelAllowlistLoading;
      loadingRef.value = true;
      try {
        const models = await adminAPI.groups.getModelAllowlistCandidates(groupID, platform);
        if (!modelAllowlistCandidatesTracker.isCurrent(requestID, request)) {
          return;
        }
        setModelAllowlistCandidates(state, models);
      } catch (error) {
        if (!modelAllowlistCandidatesTracker.isCurrent(requestID, request)) {
          return;
        }
        console.error("Error loading group models list candidates:", error);
      } finally {
        if (modelAllowlistCandidatesTracker.isCurrent(requestID, request)) {
          loadingRef.value = false;
        }
      }
    };

    const moveCreateModelAllowlistItem = (fromIndex: number, toIndex: number) => {
      moveModelAllowlistItem(createModelAllowlistState, fromIndex, toIndex);
    };

    const moveEditModelAllowlistItem = (fromIndex: number, toIndex: number) => {
      moveModelAllowlistItem(editModelAllowlistState, fromIndex, toIndex);
    };

    // 将 UI 格式的路由规则转换为 API 格式
    const convertRoutingRulesToApiFormat = (
      rules: ModelRoutingRule[],
    ): Record<string, number[]> | null => {
      const result: Record<string, number[]> = {};
      let hasValidRules = false;

      for (const rule of rules) {
        const pattern = rule.pattern.trim();
        if (!pattern) continue;

        const accountIds = rule.accounts.map((a) => a.id).filter((id) => id > 0);

        if (accountIds.length > 0) {
          result[pattern] = accountIds;
          hasValidRules = true;
        }
      }

      return hasValidRules ? result : null;
    };

    // 将 API 格式的路由规则转换为 UI 格式（需要加载账号名称）
    const convertApiFormatToRoutingRules = async (
      apiFormat: Record<string, number[]> | null,
    ): Promise<ModelRoutingRule[]> => {
      if (!apiFormat) return [];

      const rules: ModelRoutingRule[] = [];
      for (const [pattern, accountIds] of Object.entries(apiFormat)) {
        // 加载账号信息
        const accounts: SimpleAccount[] = [];
        for (const id of accountIds) {
          try {
            const account = await adminAPI.accounts.getById(id);
            accounts.push({ id: account.id, name: account.name });
          } catch {
            // 如果账号不存在，仍然显示 ID
            accounts.push({ id, name: `#${id}` });
          }
        }
        rules.push({ pattern, accounts });
      }
      return rules;
    };

    const editForm = reactive({
      name: "",
      description: "",
      i18n: {} as GroupI18n,
      platform: "anthropic" as GroupPlatform,
      rate_multiplier: 1.0,
      billing_rate_policy: cloneBillingRatePolicy(),
      expected_billing_policy_version: undefined as number | undefined,
      is_exclusive: false,
      status: "active" as "active" | "inactive",
      subscription_type: "standard" as SubscriptionType,
      daily_limit_usd: null as number | null,
      weekly_limit_usd: null as number | null,
      monthly_limit_usd: null as number | null,
      five_hour_limit_usd: null as number | null,
      quota_reset_source_account_id: null as number | null,
      quota_reset_include_monthly: false,
      long_context_pricing_enabled: true,
      force_openai_fast: false,
      force_openai_ultrafast: false,
      free_openai_fast: false,
      model_pricing: [] as PricingFormEntry[],
      // 图片生成计费配置
      allow_image_generation: false,
      allow_batch_image_generation: false,
      image_count_billing: false,
      image_rate_independent: false,
      image_rate_multiplier: 1,
      batch_image_discount_multiplier: 0.5,
      batch_image_hold_multiplier: 0.6,
      image_price_1k: null as number | null,
      image_price_2k: null as number | null,
      image_price_4k: null as number | null,
      image_price_8k: null as number | null,
      // 视频生成计费配置（仅 Grok 平台）
      video_rate_independent: false,
      video_rate_multiplier: 1,
      video_price_480p: null as number | null,
      video_price_720p: null as number | null,
      video_price_1080p: null as number | null,
      video_model_prices: createVideoModelPricesForm(),
      // Codex 网页搜索按次计费（仅 openai 平台使用）；null = 使用默认价 0.01
      web_search_price_per_call: null as number | null,
      search_price_per_1k: null as number | null,
      audio_realtime_price_per_min: null as number | null,
      audio_tts_price_per_million_chars: null as number | null,
      audio_stt_price_per_hour: null as number | null,
      // 高峰时段倍率配置
      peak_rate_enabled: false,
      peak_start: "",
      peak_end: "",
      peak_rate_multiplier: 1.0,
      // 分组利润控制（五个 token 平台）；界面按百分比输入，提交时转小数
      profit_control_enabled: false,
      profit_min_margin_percent: 0,
      profit_safety_buffer_percent: 0,
      // Claude Code 客户端限制（仅 anthropic 平台使用）
      claude_code_only: false,
      fallback_group_id: null as number | null,
      fallback_group_id_on_invalid_request: null as number | null,
      // OpenAI Messages 调度配置（仅 openai 平台使用）
      allow_messages_dispatch: false,
      allow_live: false,
      default_mapped_model: '',
      opus_mapped_model: editMessagesDispatchDefaults.opus_mapped_model,
      sonnet_mapped_model: editMessagesDispatchDefaults.sonnet_mapped_model,
      haiku_mapped_model: editMessagesDispatchDefaults.haiku_mapped_model,
      exact_model_mappings: [] as MessagesDispatchMappingRow[],
      // 账号过滤控制（OpenAI/Antigravity 平台）
      require_oauth_only: false,
      require_privacy_set: false,
      // 模型路由开关
      model_routing_enabled: false,
      // 支持的模型系列（仅 antigravity 平台）
      supported_model_scopes: ["claude", "gemini_text", "gemini_image"] as string[],
      // MCP XML 协议注入开关（仅 antigravity 平台）
      mcp_xml_inject: true,
      // 从分组复制账号
      copy_accounts_from_group_ids: [] as number[],
      // 分组级 RPM 限制（每用户每分钟最大请求数；0 = 不限制）
      rpm_limit: 0 as number,
      max_reasoning_effort: "",
      max_reasoning_effort_over_limit: reasoningEffortOverLimitDowngrade,
      reasoning_effort_mappings: [] as ReasoningEffortMappingRow[],
    });

    const quotaResetSourceOptions = computed(() => [
      {
        value: null,
        label: t("admin.groups.subscription.quotaFollowReset.disabled"),
      },
      ...quotaResetSourceAccounts.value.map((account) => ({
        value: account.id,
        label: `${account.name} (#${account.id})`,
      })),
    ]);

    const createQuotaResetSourceOptions = computed(
      () => quotaResetSourceOptions.value,
    );

    const editQuotaResetSourceOptions = computed(() => {
      const options = [...quotaResetSourceOptions.value];
      const sourceID = editingGroup.value?.quota_reset_source_account_id;
      if (
        sourceID &&
        editForm.copy_accounts_from_group_ids.length === 0 &&
        !quotaResetSourceAccounts.value.some((account) => account.id === sourceID)
      ) {
        options.push({
          value: sourceID,
          label: t("admin.groups.subscription.quotaFollowReset.invalidSourceOption", {
            name:
              editingGroup.value?.quota_reset_source_account_name || `#${sourceID}`,
            id: sourceID,
          }),
        });
      }
      return options;
    });

    const oauthResetSourceFromAccount = (account: Account): boolean =>
      account.platform === "openai" &&
      account.type === "oauth" &&
      !account.parent_account_id;

    const acceptQuotaResetSourceAccounts = (accounts: Account[]) => {
      quotaResetSourceAccounts.value = accounts;
      const ids = new Set(accounts.map((account) => account.id));
      if (
        showCreateModal.value &&
        createForm.quota_reset_source_account_id &&
        !ids.has(createForm.quota_reset_source_account_id)
      ) {
        createForm.quota_reset_source_account_id = null;
      }
      if (
        showEditModal.value &&
        editForm.quota_reset_source_account_id &&
        !ids.has(editForm.quota_reset_source_account_id) &&
        (editForm.quota_reset_source_account_id !== editingGroup.value?.quota_reset_source_account_id ||
          editForm.copy_accounts_from_group_ids.length > 0)
      ) {
        editForm.quota_reset_source_account_id = null;
      }
    };

    const loadQuotaResetSourceAccountsForGroups = async (groupIDs: number[]) => {
      const requestID = ++quotaResetSourcesRequestID;
      const uniqueGroupIDs = [...new Set(groupIDs.filter((id) => id > 0))];
      if (uniqueGroupIDs.length === 0) {
        acceptQuotaResetSourceAccounts([]);
        quotaResetSourcesLoading.value = false;
        return;
      }
      quotaResetSourcesLoading.value = true;
      try {
        const accountsByID = new Map<number, Account>();
        for (const groupID of uniqueGroupIDs) {
          const pageSize = 100;
          let page = 1;
          let total = 0;
          do {
            const response = await adminAPI.accounts.list(page, pageSize, {
              platform: "openai",
              type: "oauth",
              group: String(groupID),
            });
            if (requestID !== quotaResetSourcesRequestID) return;
            for (const account of response.items) {
              if (oauthResetSourceFromAccount(account)) {
                accountsByID.set(account.id, account);
              }
            }
            total = response.total;
            page += 1;
            if (response.items.length === 0) break;
          } while ((page - 1) * pageSize < total);
        }
        acceptQuotaResetSourceAccounts([...accountsByID.values()]);
      } catch (error) {
        if (requestID !== quotaResetSourcesRequestID) return;
        quotaResetSourceAccounts.value = [];
        console.error("Error loading OpenAI OAuth quota reset sources:", error);
      } finally {
        if (requestID === quotaResetSourcesRequestID) {
          quotaResetSourcesLoading.value = false;
        }
      }
    };

    const canIncludeMonthlyReset = (form: {
      quota_reset_source_account_id: number | null;
      monthly_limit_usd: number | string | null;
    }) =>
      !!form.quota_reset_source_account_id &&
      normalizeOptionalLimit(form.monthly_limit_usd) !== null;

    const formatQuotaResetTime = (value: string) =>
      new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "medium",
      }).format(new Date(value));

    const quotaResetStatusLabel = (group: AdminGroup) => {
      const source =
        group.quota_reset_source_account_name ||
        `#${group.quota_reset_source_account_id}`;
      return t(
        `admin.groups.subscription.quotaFollowReset.status.${group.quota_reset_source_status || "waiting"}`,
        { source },
      );
    };

    const imagePricingTiers = [
      { key: "image_price_1k", label: "1K", optional: false },
      { key: "image_price_2k", label: "2K", optional: false },
      { key: "image_price_4k", label: "4K", optional: false },
      { key: "image_price_8k", label: "8K", optional: true },
    ] as const;

    const videoPricingTiers = [
      { key: "video_price_480p", label: "480p" },
      { key: "video_price_720p", label: "720p" },
      { key: "video_price_1080p", label: "1080p" },
    ] as const;

    const normalizePreviewNumber = (value: number | string | null | undefined, fallback = 0) => {
      if (value === null || value === undefined || value === "") {
        return fallback;
      }
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : fallback;
    };

    const parsePreviewPrice = (value: number | string | null | undefined) => {
      if (value === null || value === undefined || value === "") {
        return null;
      }
      const parsed = Number(value);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
    };

    const formatImagePricePreview = (value: number | string | null | undefined) => {
      if (value === null || value === undefined || value === "") {
        return t("admin.groups.imagePricing.notConfigured");
      }
      const price = Number(value);
      if (!Number.isFinite(price) || price < 0) {
        return t("admin.groups.imagePricing.notConfigured");
      }
      return `$${price.toFixed(6).replace(/0+$/, "").replace(/\.$/, "")}`;
    };

    const formatVideoPricePreview = (value: number | string | null | undefined) => {
      if (value === null || value === undefined || value === "") {
        return t("admin.groups.videoPricing.notConfigured");
      }
      const price = Number(value);
      if (!Number.isFinite(price) || price < 0) {
        return t("admin.groups.videoPricing.notConfigured");
      }
      return `$${price.toFixed(6).replace(/0+$/, "").replace(/\.$/, "")}`;
    };

    const buildImageBasePricePreview = (form: ImagePricingFormState) => {
      const imageMultiplier = form.image_rate_independent
        ? normalizePreviewNumber(form.image_rate_multiplier, 1)
        : normalizePreviewNumber(form.rate_multiplier, 1);
      const multiplier = imageMultiplier;
      return imagePricingTiers.flatMap((tier) => {
        const basePrice =
          parsePreviewPrice(form[tier.key]) ??
          getDefaultImagePreviewPrice(form.platform, tier.key);
        if (tier.optional && basePrice === null) {
          return [];
        }
        return [
          {
            label: tier.label,
            value: basePrice !== null
              ? formatImagePricePreview(basePrice * multiplier)
              : t("admin.groups.imagePricing.notConfigured"),
          },
        ];
      });
    };

    const buildVideoBasePricePreview = (form: VideoPricingFormState) => {
      const multiplier = form.video_rate_independent
        ? normalizePreviewNumber(form.video_rate_multiplier, 1)
        : normalizePreviewNumber(form.rate_multiplier, 1);
      return videoPricingTiers.map((tier) => {
        const basePrice =
          parsePreviewPrice(form[tier.key]) ??
          getDefaultVideoPreviewPrice(form.platform, tier.key);
        return {
          label: tier.label,
          value: basePrice !== null
            ? formatVideoPricePreview(basePrice * multiplier)
            : t("admin.groups.videoPricing.notConfigured"),
        };
      });
    };

    const createImageBasePricePreview = computed(() =>
      buildImageBasePricePreview(createForm),
    );
    const editImageBasePricePreview = computed(() =>
      buildImageBasePricePreview(editForm),
    );
    const createVideoBasePricePreview = computed(() =>
      buildVideoBasePricePreview(createForm),
    );
    const editVideoBasePricePreview = computed(() =>
      buildVideoBasePricePreview(editForm),
    );

    // Codex 网页搜索单次默认价（与后端 defaultWebSearchPricePerCall 一致，官方 $10/1000 次）
    const DEFAULT_WEB_SEARCH_PRICE_PER_CALL = 0.01;

    const buildWebSearchBasePricePreview = (form: {
      web_search_price_per_call: number | string | null;
      rate_multiplier: number | string | null;
    }) => {
      const basePrice =
        parsePreviewPrice(form.web_search_price_per_call) ??
        DEFAULT_WEB_SEARCH_PRICE_PER_CALL;
      const multiplier = normalizePreviewNumber(form.rate_multiplier, 1);
      return formatImagePricePreview(basePrice * multiplier);
    };

    const createWebSearchBasePricePreview = computed(() =>
      buildWebSearchBasePricePreview(createForm),
    );
    const editWebSearchBasePricePreview = computed(() =>
      buildWebSearchBasePricePreview(editForm),
    );

    const resetDisabledBatchImagePricing = (
      form: Pick<
        ImagePricingFormState,
        "platform" | "subscription_type" | "image_count_billing" | "allow_image_generation" | "allow_batch_image_generation" | "batch_image_discount_multiplier" | "batch_image_hold_multiplier"

      >,
    ) => {
      if (form.platform !== "gemini" || form.subscription_type === "subscription" || !form.allow_image_generation) {
        form.allow_batch_image_generation = false;
      }
      if (!form.allow_batch_image_generation) {
        form.batch_image_discount_multiplier = 0.5;
        form.batch_image_hold_multiplier = 0.6;
      }
      if (
        !form.allow_image_generation ||
        (form.platform !== "composite" && form.platform !== "openai")
      ) {
        form.image_count_billing = false;
      }
    };

    // 根据分组类型返回不同的删除确认消息
    const deleteConfirmMessage = computed(() => {
      if (!deletingGroup.value) {
        return "";
      }
      if (deletingGroup.value.subscription_type === "subscription") {
        return t("admin.groups.deleteConfirmSubscription", {
          name: deletingGroup.value.name,
        });
      }
      return t("admin.groups.deleteConfirm", { name: deletingGroup.value.name });
    });

    const loadLiveCapability = async () => {
      if (liveCapability.value) return liveCapability.value;
      if (!liveCapabilityRequest) {
        liveCapabilityRequest = adminAPI.groups
          .getLiveCapability()
          .catch(() => ({ supported: false }))
          .finally(() => {
            liveCapabilityRequest = null;
          });
      }
      liveCapability.value = await liveCapabilityRequest;
      return liveCapability.value ?? { supported: false };
    };

    const toggleLive = async (target: "create" | "edit") => {
      const form = target === "create" ? createForm : editForm;
      if (form.allow_live) {
        form.allow_live = false;
        return;
      }
      const capability = await loadLiveCapability();
      if (capability.supported) {
        form.allow_live = true;
        return;
      }
      pendingLiveForm.value = target;
    };

    const confirmUnsupportedLive = () => {
      if (pendingLiveForm.value === "create") createForm.allow_live = true;
      if (pendingLiveForm.value === "edit") editForm.allow_live = true;
      pendingLiveForm.value = null;
    };

    const cancelUnsupportedLive = () => {
      pendingLiveForm.value = null;
    };

    const loadGroups = async () => {
      if (abortController) {
        abortController.abort();
      }
      const currentController = new AbortController();
      abortController = currentController;
      const { signal } = currentController;
      loading.value = true;
      try {
        const response = await adminAPI.groups.list(
          pagination.page,
          pagination.page_size,
          {
            platform: (filters.platform as GroupPlatform) || undefined,
            status: filters.status as any,
            is_exclusive: !authStore.isSimpleMode && filters.is_exclusive
              ? filters.is_exclusive === "true"
              : undefined,
            search: searchQuery.value.trim() || undefined,
            sort_by: sortState.sort_by,
            sort_order: sortState.sort_order,
          },
          { signal },
        );
        if (signal.aborted) return;
        groups.value = response.items;
        pagination.total = response.total;
        pagination.pages = response.pages;
        if (hasVisibleUsageSummaryConsumer.value) {
          loadUsageSummary();
        } else {
          usageLoading.value = false;
        }
        if (hasVisibleCapacityColumn.value) {
          loadCapacitySummary();
        }
      } catch (error: any) {
        if (
          signal.aborted ||
          error?.name === "AbortError" ||
          error?.code === "ERR_CANCELED"
        ) {
          return;
        }
        appStore.showError(t("admin.groups.failedToLoad"));
        console.error("Error loading groups:", error);
      } finally {
        if (abortController === currentController && !signal.aborted) {
          loading.value = false;
        }
      }
    };

    const formatCost = (cost: number): string => {
      if (cost >= 1000) return cost.toFixed(0);
      if (cost >= 100) return cost.toFixed(1);
      return cost.toFixed(2);
    };

    const formatUsd = (cost: number | null | undefined): string =>
      `$${formatCost(cost ?? 0)}`;

    const getQuotaUsageClass = (
      used: number,
      limit: number | null | undefined,
    ): string => {
      if (!limit || limit <= 0) {
        return "font-medium surface-muted";
      }
      const ratio = used / limit;
      if (ratio >= 1) {
        return "font-semibold text-red-600 dark:text-red-400";
      }
      if (ratio >= 0.8) {
        return "font-semibold text-amber-600 dark:text-amber-400";
      }
      return "font-medium surface-muted";
    };

    const loadUsageSummary = async () => {
      if (!hasVisibleUsageSummaryConsumer.value) {
        usageLoading.value = false;
        return;
      }
      usageLoading.value = true;
      try {
        const data = await adminAPI.groups.getUsageSummary();
        const map = new Map<number, GroupUsageSummary>();
        for (const item of data) {
          map.set(item.group_id, {
            today_cost: item.today_cost,
            yesterday_cost: item.yesterday_cost,
            total_cost: item.total_cost,
          });
        }
        usageMap.value = map;
      } catch (error) {
        console.error("Error loading group usage summary:", error);
      } finally {
        usageLoading.value = false;
      }
    };

    const loadCapacitySummary = async () => {
      if (!hasVisibleCapacityColumn.value) {
        return;
      }
      try {
        const data = await adminAPI.groups.getCapacitySummary();
        const map = new Map<
          number,
          {
            concurrencyUsed: number;
            concurrencyMax: number;
            sessionsUsed: number;
            sessionsMax: number;
            rpmUsed: number;
            rpmMax: number;
          }
        >();
        for (const item of data) {
          map.set(item.group_id, {
            concurrencyUsed: item.concurrency_used,
            concurrencyMax: item.concurrency_max,
            sessionsUsed: item.sessions_used,
            sessionsMax: item.sessions_max,
            rpmUsed: item.rpm_used,
            rpmMax: item.rpm_max,
          });
        }
        capacityMap.value = map;
      } catch (error) {
        console.error("Error loading group capacity summary:", error);
      }
    };

    let searchTimeout: ReturnType<typeof setTimeout>;
    const handleSearch = () => {
      clearTimeout(searchTimeout);
      searchTimeout = setTimeout(() => {
        pagination.page = 1;
        loadGroups();
      }, 300);
    };

    const handlePageChange = (page: number) => {
      pagination.page = page;
      loadGroups();
    };

    const handlePageSizeChange = (pageSize: number) => {
      pagination.page_size = pageSize;
      pagination.page = 1;
      loadGroups();
    };

    const handleSort = (key: string, order: 'asc' | 'desc') => {
      sortState.sort_by = key;
      sortState.sort_order = order;
      pagination.page = 1;
      loadGroups();
    };

    const openCreateModal = () => {
      showCreateModal.value = true;
      void loadQuotaResetSourceAccountsForGroups(createForm.copy_accounts_from_group_ids);
      loadModelAllowlistCandidates("create", 0, createForm.platform);
    };

    const closeCreateModal = () => {
      showCreateModal.value = false;
      createModelRoutingRules.value.forEach((rule) => {
        accountSearchRunner.clearKey(getCreateRuleSearchKey(rule));
      });
      clearAllAccountSearchState();
      createForm.name = "";
      createForm.description = "";
      createForm.i18n = {};
      createForm.platform = "anthropic";
      createForm.rate_multiplier = 1.0;
      createForm.billing_rate_policy = cloneBillingRatePolicy();
      createForm.is_exclusive = false;
      createForm.subscription_type = "standard";
      createForm.daily_limit_usd = null;
      createForm.weekly_limit_usd = null;
      createForm.monthly_limit_usd = null;
      createForm.five_hour_limit_usd = null;
      createForm.quota_reset_source_account_id = null;
      createForm.quota_reset_include_monthly = false;
      createForm.allow_image_generation = false;
      createForm.allow_batch_image_generation = false;
      createForm.image_count_billing = false;
      createForm.image_rate_independent = false;
      createForm.image_rate_multiplier = 1;
      createForm.batch_image_discount_multiplier = 0.5;
      createForm.batch_image_hold_multiplier = 0.6;
      createForm.image_price_1k = null;
      createForm.image_price_2k = null;
      createForm.image_price_4k = null;
      createForm.image_price_8k = null;
      createForm.video_rate_independent = false;
      createForm.video_rate_multiplier = 1;
      createForm.video_price_480p = null;
      createForm.video_price_720p = null;
      createForm.video_price_1080p = null;
      createForm.video_model_prices = createVideoModelPricesForm();
      createForm.long_context_pricing_enabled = true;
      createForm.force_openai_fast = false;
      createForm.force_openai_ultrafast = false;
      createForm.free_openai_fast = false;
      createForm.model_pricing = [];
      createForm.web_search_price_per_call = null;
      createForm.search_price_per_1k = null;
      createForm.audio_realtime_price_per_min = null;
      createForm.audio_tts_price_per_million_chars = null;
      createForm.audio_stt_price_per_hour = null;
      createForm.peak_rate_enabled = false;
      createForm.peak_start = "";
      createForm.peak_end = "";
      createForm.peak_rate_multiplier = 1.0;
      createForm.profit_control_enabled = false;
      createForm.profit_min_margin_percent = 0;
      createForm.profit_safety_buffer_percent = 0;
      createForm.claude_code_only = false;
      createForm.fallback_group_id = null;
      createForm.fallback_group_id_on_invalid_request = null;
      resetMessagesDispatchFormState(createForm);
      createForm.allow_live = false;
      createForm.require_oauth_only = false;
      createForm.require_privacy_set = false;
      createForm.supported_model_scopes = ["claude", "gemini_text", "gemini_image"];
      createForm.mcp_xml_inject = true;
      createForm.copy_accounts_from_group_ids = [];
      createForm.rpm_limit = 0;
      createForm.max_reasoning_effort = "";
      createForm.max_reasoning_effort_over_limit = reasoningEffortOverLimitDowngrade;
      createForm.reasoning_effort_mappings = [];
      createReasoningEffortPolicyRef.value?.resetValidation();
      resetModelAllowlistState(createModelAllowlistState);
      createModelRoutingRules.value = [];
    };

    const normalizeOptionalLimit = (
      value: number | string | null | undefined,
    ): number | null => {
      if (value === null || value === undefined) {
        return null;
      }

      if (typeof value === "string") {
        const trimmed = value.trim();
        if (!trimmed) {
          return null;
        }
        const parsed = Number(trimmed);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
      }

      return Number.isFinite(value) && value > 0 ? value : null;
    };

    const normalizeRateMultiplier = (
      value: number | string | null | undefined,
    ): number => {
      if (value === null || value === undefined || value === "") {
        return 1;
      }
      const parsed = Number(value);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : 1;
    };

    // 利润控制表单辅助（换算与校验逻辑见 groupsProfitControl.ts，便于单测）。
    const percentToDecimal = profitPercentToDecimal;
    const decimalToPercent = profitDecimalToPercent;

    const validateProfitControlForm = (form: ProfitControlFormState): boolean => {
      const errorKey = validateProfitControlFormState(form);
      if (errorKey) {
        appStore.showError(t(`admin.groups.profitControl.${errorKey}`));
        return false;
      }
      return true;
    };

    const handleCreateGroup = async () => {
      if (!authStore.isSimpleMode && createLongContextRef.value && !createLongContextRef.value.validate()) return;
      if (!authStore.isSimpleMode && createModelBillingRatePolicyRef.value && !createModelBillingRatePolicyRef.value.validate()) return;
      if (!authStore.isSimpleMode && createBillingRatePolicyRef.value && !createBillingRatePolicyRef.value.validate()) return;
      if (!createForm.name.trim()) {
        appStore.showError(t("admin.groups.nameRequired"));
        return;
      }
      if (
        supportsReasoningEffortPolicyPlatform(createForm.platform) &&
        createReasoningEffortPolicyRef.value &&
        !createReasoningEffortPolicyRef.value.validate()
      ) {
        return;
      }
      if (!validateProfitControlForm(createForm)) {
        return;
      }
      // 模型白名单：开启且没有任何条目时阻止提交，与后端 400 对齐。
      if (
        createModelAllowlistState.enabled &&
        createModelAllowlistSelectedCount.value === 0
      ) {
        appStore.showError(t("admin.groups.modelAllowlist.emptySelectionError"));
        return;
      }
      submitting.value = true;
      try {
        const {
          video_model_prices: _createFormVideoModelPrices,
          ...createGroupForm
        } = createForm;
        const videoModelPrices = serializeVideoModelPrices(
          createForm.video_model_prices,
        );
        // 构建请求数据，包含模型路由配置
        const requestData = {
          ...createGroupForm,
          force_openai_fast: normalizeGroupOpenAIFast(
            createForm.platform,
            createForm.force_openai_fast,
          ),
          force_openai_ultrafast: normalizeGroupOpenAIFast(
            createForm.platform,
            createForm.force_openai_ultrafast,
          ),
          free_openai_fast: normalizeGroupOpenAIFast(
            createForm.platform,
            createForm.free_openai_fast,
          ),
          model_pricing: groupPricingToAPI(
            createForm.model_pricing,
            createForm.platform,
          ),
          daily_limit_usd: normalizeOptionalLimit(
            createForm.daily_limit_usd as number | string | null,
          ),
          weekly_limit_usd: normalizeOptionalLimit(
            createForm.weekly_limit_usd as number | string | null,
          ),
          monthly_limit_usd: normalizeOptionalLimit(
            createForm.monthly_limit_usd as number | string | null,
          ),
          five_hour_limit_usd: normalizeOptionalLimit(
            createForm.five_hour_limit_usd as number | string | null,
          ),
          quota_reset_source_account_id:
            createForm.platform === "openai" &&
            createForm.subscription_type === "subscription"
              ? createForm.quota_reset_source_account_id
              : null,
          quota_reset_include_monthly:
            createForm.platform === "openai" &&
            createForm.subscription_type === "subscription" &&
            canIncludeMonthlyReset(createForm) &&
            createForm.quota_reset_include_monthly,
          ...(Object.keys(videoModelPrices).length > 0
            ? { video_model_prices: videoModelPrices }
            : {}),
          model_routing: convertRoutingRulesToApiFormat(
            createModelRoutingRules.value,
          ),
          model_allowlist: buildModelAllowlistConfig(createModelAllowlistState),
          // 创建时固定账号 manifest 固定发送关闭状态（后端创建路径禁止开启）
          codex_models_manifest_config: createCodexManifestDefaults(),
          supported_model_scopes: normalizeSupportedModelScopesForPlatform(
            createForm.platform,
            createForm.supported_model_scopes,
          ),
          messages_dispatch_model_config:
            createForm.platform === "openai"
              ? messagesDispatchFormStateToConfig({
                  allow_messages_dispatch: createForm.allow_messages_dispatch,
                  opus_mapped_model: createForm.opus_mapped_model,
                  sonnet_mapped_model: createForm.sonnet_mapped_model,
                  haiku_mapped_model: createForm.haiku_mapped_model,
                  exact_model_mappings: createForm.exact_model_mappings,
                })
              : undefined,
          reasoning_effort_mappings: reasoningEffortMappingsToAPI(
            createForm.reasoning_effort_mappings,
          ),
          // 利润控制：界面百分比转小数提交；仅五个 token 平台可启用
          profit_control_enabled:
            isProfitControlPlatform(createForm.platform) &&
            createForm.profit_control_enabled,
          profit_min_margin: percentToDecimal(createForm.profit_min_margin_percent),
          profit_safety_buffer: percentToDecimal(
            createForm.profit_safety_buffer_percent,
          ),
        };
        delete (requestData as Record<string, unknown>).profit_min_margin_percent;
        delete (requestData as Record<string, unknown>).profit_safety_buffer_percent;
        // v-model.number 清空输入框时产生 ""，转为 null 让后端设为无限制
        const emptyToNull = (v: any) => (v === "" ? null : v);
        requestData.daily_limit_usd = emptyToNull(requestData.daily_limit_usd);
        requestData.weekly_limit_usd = emptyToNull(requestData.weekly_limit_usd);
        requestData.monthly_limit_usd = emptyToNull(requestData.monthly_limit_usd);
        requestData.five_hour_limit_usd = emptyToNull(requestData.five_hour_limit_usd);
        requestData.image_rate_multiplier = normalizeRateMultiplier(
          requestData.image_rate_multiplier,
        );
        resetDisabledBatchImagePricing(requestData);
        requestData.batch_image_discount_multiplier = normalizeRateMultiplier(
          requestData.batch_image_discount_multiplier,
        );
        requestData.batch_image_hold_multiplier = normalizeRateMultiplier(
          requestData.batch_image_hold_multiplier,
        );
        requestData.video_rate_multiplier = normalizeRateMultiplier(
          requestData.video_rate_multiplier,
        );
        // 媒体价格输入清空时 v-model.number 产生 ""，直接提交会被后端 *float64 反序列化拒绝（400），
        // 创建时按"未配置"（null）处理。
        requestData.image_price_1k = emptyToNull(requestData.image_price_1k);
        requestData.image_price_2k = emptyToNull(requestData.image_price_2k);
        requestData.image_price_4k = emptyToNull(requestData.image_price_4k);
        requestData.image_price_8k = emptyToNull(requestData.image_price_8k);
        requestData.video_price_480p = emptyToNull(requestData.video_price_480p);
        requestData.video_price_720p = emptyToNull(requestData.video_price_720p);
        requestData.video_price_1080p = emptyToNull(requestData.video_price_1080p);
        requestData.search_price_per_1k = emptyToNull(
          requestData.search_price_per_1k,
        );
        requestData.audio_realtime_price_per_min = emptyToNull(
          requestData.audio_realtime_price_per_min,
        );
        requestData.audio_tts_price_per_million_chars = emptyToNull(
          requestData.audio_tts_price_per_million_chars,
        );
        requestData.audio_stt_price_per_hour = emptyToNull(
          requestData.audio_stt_price_per_hour,
        );
        requestData.web_search_price_per_call = emptyToNull(
          requestData.web_search_price_per_call,
        );
        requestData.peak_rate_enabled = createForm.peak_rate_enabled;
        requestData.peak_start = createForm.peak_start;
        requestData.peak_end = createForm.peak_end;
        requestData.peak_rate_multiplier = normalizeRateMultiplier(
          createForm.peak_rate_multiplier,
        );
        const payload = authStore.isSimpleMode
          ? {
              name: createForm.name,
              description: createForm.description,
              i18n: createForm.i18n,
              platform: createForm.platform,
            }
          : requestData;
        await adminAPI.groups.create(payload);
        appStore.showSuccess(t("admin.groups.groupCreated"));
        closeCreateModal();
        loadGroups();
        // Only advance tour if active, on submit step, and creation succeeded
        if (onboardingStore.isCurrentStep('[data-tour="group-form-submit"]')) {
          onboardingStore.nextStep(500);
        }
      } catch (error: any) {
        appStore.showError(
          extractApiErrorMessage(error, t("admin.groups.failedToCreate")),
        );
        console.error("Error creating group:", error);
        // Don't advance tour on error
      } finally {
        submitting.value = false;
      }
    };

    let editLoadSequence = 0;
    const handleEdit = async (group: AdminGroup) => {
      const sequence = ++editLoadSequence;
      try {
        group = await adminAPI.groups.getById(group.id);
      } catch {
        if (sequence === editLoadSequence) appStore.showError(t("admin.groups.failedToLoad"));
        return;
      }
      if (sequence !== editLoadSequence) return;
      editingGroup.value = group;
      editForm.name = group.name;
      editForm.description = group.description || "";
      editForm.i18n = Object.fromEntries(
        Object.entries(group.i18n ?? {}).map(([locale, text]) => [
          locale,
          { ...text },
        ]),
      );
      editForm.platform = group.platform;
      editForm.rate_multiplier = group.rate_multiplier;
      editForm.billing_rate_policy = {
        ...(group.billing_rate_policy ?? {}),
        ...cloneBillingRatePolicy(group.billing_rate_policy),
      };
      editForm.expected_billing_policy_version = group.billing_policy_version;
      editForm.is_exclusive = group.is_exclusive;
      editForm.status = group.status;
      editForm.subscription_type = group.subscription_type || "standard";
      editForm.daily_limit_usd = group.daily_limit_usd;
      editForm.weekly_limit_usd = group.weekly_limit_usd;
      editForm.monthly_limit_usd = group.monthly_limit_usd;
      editForm.five_hour_limit_usd = group.five_hour_limit_usd;
      editForm.quota_reset_source_account_id =
        group.quota_reset_source_account_id ?? null;
      editForm.quota_reset_include_monthly =
        group.quota_reset_include_monthly ?? false;
      editForm.long_context_pricing_enabled =
        group.long_context_pricing_enabled ?? true;
      editForm.force_openai_fast = group.force_openai_fast ?? false;
      editForm.force_openai_ultrafast = group.force_openai_ultrafast ?? false;
      editForm.free_openai_fast = group.free_openai_fast ?? false;
      editForm.model_pricing = groupPricingFromAPI(group.model_pricing);
      editForm.allow_image_generation = group.allow_image_generation ?? false;
      editForm.allow_batch_image_generation =
        group.allow_batch_image_generation ?? false;
      editForm.image_count_billing = group.image_count_billing ?? false;
      editForm.image_rate_independent = group.image_rate_independent ?? false;
      editForm.image_rate_multiplier = group.image_rate_multiplier ?? 1;
      editForm.batch_image_discount_multiplier =
        group.batch_image_discount_multiplier ?? 0.5;
      editForm.batch_image_hold_multiplier = group.batch_image_hold_multiplier ?? 0.6;
      editForm.image_price_1k = group.image_price_1k;
      editForm.image_price_2k = group.image_price_2k;
      editForm.image_price_4k = group.image_price_4k;
      editForm.image_price_8k = group.image_price_8k;
      editForm.video_rate_independent = group.video_rate_independent ?? false;
      editForm.video_rate_multiplier = group.video_rate_multiplier ?? 1;
      editForm.video_price_480p = group.video_price_480p;
      editForm.video_price_720p = group.video_price_720p;
      editForm.video_price_1080p = group.video_price_1080p;
      editForm.video_model_prices = createVideoModelPricesForm(
        group.video_model_prices,
      );
      editForm.web_search_price_per_call = group.web_search_price_per_call ?? null;
      editForm.search_price_per_1k = group.search_price_per_1k ?? null;
      editForm.audio_realtime_price_per_min = group.audio_realtime_price_per_min ?? null;
      editForm.audio_tts_price_per_million_chars = group.audio_tts_price_per_million_chars ?? null;
      editForm.audio_stt_price_per_hour = group.audio_stt_price_per_hour ?? null;
      editForm.peak_rate_enabled = group.peak_rate_enabled ?? false;
      editForm.peak_start = group.peak_start ?? "";
      editForm.peak_end = group.peak_end ?? "";
      editForm.peak_rate_multiplier = group.peak_rate_multiplier ?? 1.0;
      editForm.profit_control_enabled = group.profit_control_enabled ?? false;
      editForm.profit_min_margin_percent = decimalToPercent(
        group.profit_min_margin ?? 0,
      );
      editForm.profit_safety_buffer_percent = decimalToPercent(
        group.profit_safety_buffer ?? 0,
      );
      editForm.claude_code_only = group.claude_code_only || false;
      editForm.fallback_group_id = group.fallback_group_id;
      editForm.fallback_group_id_on_invalid_request =
        group.fallback_group_id_on_invalid_request;
      const messagesDispatchFormState = messagesDispatchConfigToFormState(
        group.messages_dispatch_model_config,
      );
      editForm.allow_messages_dispatch =
        group.allow_messages_dispatch ||
        messagesDispatchFormState.allow_messages_dispatch;
      editForm.allow_live = group.allow_live ?? false;
      editForm.opus_mapped_model = messagesDispatchFormState.opus_mapped_model;
      editForm.sonnet_mapped_model = messagesDispatchFormState.sonnet_mapped_model;
      editForm.haiku_mapped_model = messagesDispatchFormState.haiku_mapped_model;
      editForm.exact_model_mappings =
        messagesDispatchFormState.exact_model_mappings;
      editForm.require_oauth_only = group.require_oauth_only ?? false;
      editForm.require_privacy_set = group.require_privacy_set ?? false;
      editForm.model_routing_enabled = group.model_routing_enabled || false;
      editForm.supported_model_scopes = group.supported_model_scopes || [
        "claude",
        "gemini_text",
        "gemini_image",
      ];
      editForm.mcp_xml_inject = group.mcp_xml_inject ?? true;
      editForm.copy_accounts_from_group_ids = []; // 复制账号字段每次编辑时重置为空
      editForm.rpm_limit = group.rpm_limit ?? 0;
      editForm.max_reasoning_effort = normalizeReasoningEffortForPlatform(
        group.platform,
        group.max_reasoning_effort,
      );
      editForm.max_reasoning_effort_over_limit = normalizeReasoningEffortOverLimit(
        group.max_reasoning_effort_over_limit,
      );
      editForm.reasoning_effort_mappings = reasoningEffortMappingsToRows(
        group.reasoning_effort_mappings,
        group.platform,
      );
      resetModelAllowlistState(editModelAllowlistState, group.model_allowlist);
      // 固定账号 manifest 配置：回显配置并异步解析已存账号名称（失败显示 #<id>）
      const savedCodexManifestConfig =
        group.codex_models_manifest_config ?? createCodexManifestDefaults();
      editCodexManifestConfig.value = {
        enabled: savedCodexManifestConfig.enabled ?? false,
        account_ids: [...(savedCodexManifestConfig.account_ids ?? [])],
        fallback_to_scheduler: savedCodexManifestConfig.fallback_to_scheduler ?? false,
      };
      editCodexManifestAccountNames.value = {};
      for (const id of editCodexManifestConfig.value.account_ids) {
        adminAPI.accounts
          .getById(id)
          .then((account) => {
            if (sequence !== editLoadSequence) return;
            editCodexManifestAccountNames.value = {
              ...editCodexManifestAccountNames.value,
              [id]: account.name,
            };
          })
          .catch(() => {
            // 无法解析名称时由组件回退展示 #<id>，提示管理员清理脏 ID。
          });
      }
      // 加载模型路由规则（异步加载账号名称）
      const routingRules = await convertApiFormatToRoutingRules(
        group.model_routing,
      );
      if (sequence !== editLoadSequence) return;
      editModelRoutingRules.value = routingRules;
      loadModelAllowlistCandidates("edit", group.id, group.platform);
      void loadQuotaResetSourceAccountsForGroups([group.id]);
      showEditModal.value = true;
    };

    watch(showEditModal, (open, _previous, onCleanup) => {
      if (!open) return;
      let active = true;
      let refreshing = false;
      const timer = setInterval(async () => {
        const current = editingGroup.value;
        if (refreshing || !current?.quota_reset_source_account_id) return;
        refreshing = true;
        try {
          const fresh = await adminAPI.groups.getById(current.id);
          if (!active || editingGroup.value?.id !== current.id ||
              fresh.quota_reset_source_account_id !== current.quota_reset_source_account_id) return;
          editingGroup.value = {
            ...editingGroup.value,
            quota_reset_source_reset_at: fresh.quota_reset_source_reset_at,
            quota_reset_source_status: fresh.quota_reset_source_status,
            quota_reset_source_account_name: fresh.quota_reset_source_account_name,
          };
        } catch {
          // Keep the last known baseline and retry; never overwrite unsaved fields.
        } finally {
          refreshing = false;
        }
      }, 15_000);
      onCleanup?.(() => {
        active = false;
        clearInterval(timer);
      });
    });

    const closeEditModal = () => {
      editLoadSequence++;
      editModelRoutingRules.value.forEach((rule) => {
        accountSearchRunner.clearKey(getEditRuleSearchKey(rule));
      });
      clearAllAccountSearchState();
      showEditModal.value = false;
      editingGroup.value = null;
      editForm.max_reasoning_effort = "";
      editForm.max_reasoning_effort_over_limit = reasoningEffortOverLimitDowngrade;
      editForm.reasoning_effort_mappings = [];
      editReasoningEffortPolicyRef.value?.resetValidation();
      editModelRoutingRules.value = [];
      editForm.copy_accounts_from_group_ids = [];
      editForm.peak_rate_enabled = false;
      editForm.peak_start = "";
      editForm.peak_end = "";
      editForm.peak_rate_multiplier = 1.0;
      editForm.profit_control_enabled = false;
      editForm.profit_min_margin_percent = 0;
      editForm.profit_safety_buffer_percent = 0;
      editForm.video_rate_independent = false;
      editForm.video_rate_multiplier = 1;
      editForm.video_price_480p = null;
      editForm.video_price_720p = null;
      editForm.video_price_1080p = null;
      editForm.video_model_prices = createVideoModelPricesForm();
      editForm.quota_reset_source_account_id = null;
      editForm.quota_reset_include_monthly = false;
      editForm.long_context_pricing_enabled = true;
      editForm.force_openai_fast = false;
      editForm.force_openai_ultrafast = false;
      editForm.free_openai_fast = false;
      editForm.model_pricing = [];
      editForm.web_search_price_per_call = null;
      editForm.search_price_per_1k = null;
      editForm.audio_realtime_price_per_min = null;
      editForm.audio_tts_price_per_million_chars = null;
      editForm.audio_stt_price_per_hour = null;
      resetMessagesDispatchFormState(editForm);
      editForm.allow_live = false;
      resetModelAllowlistState(editModelAllowlistState);
      editCodexManifestConfig.value = createCodexManifestDefaults();
      editCodexManifestAccountNames.value = {};
      editCodexManifestRef.value?.resetValidation?.();
    };

    const handleUpdateGroup = async () => {
      if (!authStore.isSimpleMode && editLongContextRef.value && !editLongContextRef.value.validate()) return;
      if (!authStore.isSimpleMode && editModelBillingRatePolicyRef.value && !editModelBillingRatePolicyRef.value.validate()) return;
      if (!authStore.isSimpleMode && editBillingRatePolicyRef.value && !editBillingRatePolicyRef.value.validate()) return;
      if (!editingGroup.value) return;
      if (!editForm.name.trim()) {
        appStore.showError(t("admin.groups.nameRequired"));
        return;
      }
      if (
        supportsReasoningEffortPolicyPlatform(editForm.platform) &&
        editReasoningEffortPolicyRef.value &&
        !editReasoningEffortPolicyRef.value.validate()
      ) {
        return;
      }
      if (!validateProfitControlForm(editForm)) {
        return;
      }
      // 模型白名单：开启且没有任何条目时阻止提交，与后端 400 对齐。
      if (
        editModelAllowlistState.enabled &&
        editModelAllowlistSelectedCount.value === 0
      ) {
        appStore.showError(t("admin.groups.modelAllowlist.emptySelectionError"));
        return;
      }
      // 固定账号 manifest：开启后至少一个账号，前端阻止提交并提示。
      if (
        editForm.platform === "openai" &&
        editCodexManifestConfig.value.enabled &&
        editCodexManifestConfig.value.account_ids.length === 0
      ) {
        appStore.showError(t("admin.groups.codexModelsManifest.selectAtLeastOne"));
        editCodexManifestRef.value?.validate();
        return;
      }

      submitting.value = true;
      try {
        // 转换 fallback_group_id: null -> 0 (后端使用 0 表示清除)
        const payload = {
          ...Object.fromEntries(
            Object.entries(editingGroup.value ?? {}).filter(
              ([key]) => !['id', 'created_at', 'updated_at'].includes(key),
            ),
          ),
          ...editForm,
          force_openai_fast: normalizeGroupOpenAIFast(
            editForm.platform,
            editForm.force_openai_fast,
          ),
          force_openai_ultrafast: normalizeGroupOpenAIFast(
            editForm.platform,
            editForm.force_openai_ultrafast,
          ),
          free_openai_fast: normalizeGroupOpenAIFast(
            editForm.platform,
            editForm.free_openai_fast,
          ),
          model_pricing: groupPricingToAPI(
            editForm.model_pricing,
            editForm.platform,
          ),
          daily_limit_usd: normalizeOptionalLimit(
            editForm.daily_limit_usd as number | string | null,
          ),
          weekly_limit_usd: normalizeOptionalLimit(
            editForm.weekly_limit_usd as number | string | null,
          ),
          monthly_limit_usd: normalizeOptionalLimit(
            editForm.monthly_limit_usd as number | string | null,
          ),
          five_hour_limit_usd: normalizeOptionalLimit(
            editForm.five_hour_limit_usd as number | string | null,
          ),
          quota_reset_source_account_id:
            editForm.platform === "openai" &&
            editForm.subscription_type === "subscription"
              ? editForm.quota_reset_source_account_id
              : null,
          quota_reset_include_monthly:
            editForm.platform === "openai" &&
            editForm.subscription_type === "subscription" &&
            canIncludeMonthlyReset(editForm) &&
            editForm.quota_reset_include_monthly,
          video_model_prices: serializeVideoModelPrices(
            editForm.video_model_prices,
          ),
          fallback_group_id:
            editForm.fallback_group_id === null ? 0 : editForm.fallback_group_id,
          fallback_group_id_on_invalid_request:
            editForm.fallback_group_id_on_invalid_request === null
              ? 0
              : editForm.fallback_group_id_on_invalid_request,
          model_routing: convertRoutingRulesToApiFormat(
            editModelRoutingRules.value,
          ),
          model_allowlist: buildModelAllowlistConfig(editModelAllowlistState),
          // 非 openai 平台提交关闭状态，与后端归一化一致
          codex_models_manifest_config:
            editForm.platform === "openai"
              ? {
                  enabled: editCodexManifestConfig.value.enabled,
                  account_ids: [...editCodexManifestConfig.value.account_ids],
                  fallback_to_scheduler: editCodexManifestConfig.value.fallback_to_scheduler,
                }
              : createCodexManifestDefaults(),
          supported_model_scopes: normalizeSupportedModelScopesForPlatform(
            editForm.platform,
            editForm.supported_model_scopes,
          ),
          messages_dispatch_model_config:
            editForm.platform === "openai"
              ? messagesDispatchFormStateToConfig({
                  allow_messages_dispatch: editForm.allow_messages_dispatch,
                  opus_mapped_model: editForm.opus_mapped_model,
                  sonnet_mapped_model: editForm.sonnet_mapped_model,
                  haiku_mapped_model: editForm.haiku_mapped_model,
                  exact_model_mappings: editForm.exact_model_mappings,
                })
              : undefined,
          reasoning_effort_mappings: reasoningEffortMappingsToAPI(
            editForm.reasoning_effort_mappings,
          ),
          // 利润控制：界面百分比转小数提交；仅五个 token 平台可启用
          profit_control_enabled:
            isProfitControlPlatform(editForm.platform) &&
            editForm.profit_control_enabled,
          profit_min_margin: percentToDecimal(editForm.profit_min_margin_percent),
          profit_safety_buffer: percentToDecimal(
            editForm.profit_safety_buffer_percent,
          ),
        };
        delete (payload as Record<string, unknown>).profit_min_margin_percent;
        delete (payload as Record<string, unknown>).profit_safety_buffer_percent;
        // v-model.number 清空输入框时产生 ""，转为 null 让后端设为无限制
        const emptyToNull = (v: any) => (v === "" ? null : v);
        payload.daily_limit_usd = emptyToNull(payload.daily_limit_usd);
        payload.weekly_limit_usd = emptyToNull(payload.weekly_limit_usd);
        payload.monthly_limit_usd = emptyToNull(payload.monthly_limit_usd);
        payload.five_hour_limit_usd = emptyToNull(payload.five_hour_limit_usd);
        payload.image_rate_multiplier = normalizeRateMultiplier(
          payload.image_rate_multiplier,
        );
        resetDisabledBatchImagePricing(payload);
        payload.batch_image_discount_multiplier = normalizeRateMultiplier(
          payload.batch_image_discount_multiplier,
        );
        payload.batch_image_hold_multiplier = normalizeRateMultiplier(
          payload.batch_image_hold_multiplier,
        );
        payload.video_rate_multiplier = normalizeRateMultiplier(
          payload.video_rate_multiplier,
        );
        // 媒体价格输入清空时 v-model.number 产生 ""，直接提交会被后端 *float64 反序列化拒绝（400）。
        // 更新语义中 null 表示"不修改"，因此清空后的字段发送 -1：后端 normalizePrice 将负价归一为
        // NULL，从而真正清除已配置的价格。
        const emptyPriceToClear = (v: any) => (v === "" || v === null ? -1 : v);
        payload.image_price_1k = emptyPriceToClear(payload.image_price_1k);
        payload.image_price_2k = emptyPriceToClear(payload.image_price_2k);
        payload.image_price_4k = emptyPriceToClear(payload.image_price_4k);
        payload.image_price_8k = emptyPriceToClear(payload.image_price_8k);
        payload.video_price_480p = emptyPriceToClear(payload.video_price_480p);
        payload.video_price_720p = emptyPriceToClear(payload.video_price_720p);
        payload.video_price_1080p = emptyPriceToClear(payload.video_price_1080p);
        payload.search_price_per_1k = emptyPriceToClear(
          payload.search_price_per_1k,
        );
        payload.audio_realtime_price_per_min = emptyPriceToClear(
          payload.audio_realtime_price_per_min,
        );
        payload.audio_tts_price_per_million_chars = emptyPriceToClear(
          payload.audio_tts_price_per_million_chars,
        );
        payload.audio_stt_price_per_hour = emptyPriceToClear(
          payload.audio_stt_price_per_hour,
        );
        payload.web_search_price_per_call = emptyPriceToClear(
          payload.web_search_price_per_call,
        );
        payload.peak_rate_enabled = editForm.peak_rate_enabled;
        payload.peak_start = editForm.peak_start;
        payload.peak_end = editForm.peak_end;
        payload.peak_rate_multiplier = normalizeRateMultiplier(
          editForm.peak_rate_multiplier,
        );
        const requestData = authStore.isSimpleMode
          ? {
              name: editForm.name,
              description: editForm.description,
              i18n: editForm.i18n,
            }
          : payload;
        await adminAPI.groups.update(editingGroup.value.id, requestData);
        appStore.showSuccess(t("admin.groups.groupUpdated"));
        closeEditModal();
        loadGroups();
      } catch (error: any) {
        appStore.showError(
          error?.reason === "GROUP_CONFIGURATION_CHANGED"
            ? t("billingRates.editConflict")
            : extractApiErrorMessage(error, t("admin.groups.failedToUpdate")),
        );
        console.error("Error updating group:", error);
      } finally {
        submitting.value = false;
      }
    };

    const addCreateMessagesDispatchMapping = () => {
      createForm.exact_model_mappings.push({ claude_model: "", target_model: "" });
    };

    const removeCreateMessagesDispatchMapping = (
      row: MessagesDispatchMappingRow,
    ) => {
      const index = createForm.exact_model_mappings.indexOf(row);
      if (index !== -1) {
        createForm.exact_model_mappings.splice(index, 1);
      }
    };

    const addEditMessagesDispatchMapping = () => {
      editForm.exact_model_mappings.push({ claude_model: "", target_model: "" });
    };

    const removeEditMessagesDispatchMapping = (row: MessagesDispatchMappingRow) => {
      const index = editForm.exact_model_mappings.indexOf(row);
      if (index !== -1) {
        editForm.exact_model_mappings.splice(index, 1);
      }
    };

    const handleRateMultipliers = (group: AdminGroup) => {
      rateMultipliersGroup.value = group;
      showRateMultipliersModal.value = true;
    };

    const handleRPMOverrides = (group: AdminGroup) => {
      rpmOverridesGroup.value = group;
      showRPMOverridesModal.value = true;
    };

    const handleDuplicate = async (group: AdminGroup) => {
      if (duplicatingGroupIds.has(group.id)) return;

      duplicatingGroupIds.add(group.id);
      try {
        const duplicate = await adminAPI.groups.duplicate(group.id);
        appStore.showSuccess(
          t("admin.groups.duplicateSuccess", { name: duplicate.name }),
        );
        await loadGroups();
      } catch (error: unknown) {
        appStore.showError(
          extractApiErrorMessage(error, t("admin.groups.duplicateFailed")),
        );
      } finally {
        duplicatingGroupIds.delete(group.id);
      }
    };

    const compositeRouteMatchLabel = (matchType: CompositeRouteMatchType) =>
      compositeRouteMatchOptions.value.find((option) => option.value === matchType)
        ?.label || matchType;

    const formatCompositeEndpoint = (endpoint: CompositeRouteEndpoint) =>
      compositeRouteEndpointOptions.value.find((option) => option.value === endpoint)
        ?.label || endpoint;

    const formatCompositePlatform = (platform: string) => {
      if (!platform) return "—";
      return t(`admin.groups.platforms.${platform}`, platformLabel(platform));
    };

    const compositeRouteSourceLabel = (source: string) => {
      if (source === "route") return t("admin.groups.compositeRoutes.sources.route");
      if (source === "account_model") {
        return t("admin.groups.compositeRoutes.sources.accountModel");
      }
      if (source === "account_pool") {
        return t("admin.groups.compositeRoutes.sources.accountPool");
      }
      if (source === "detector") {
        return t("admin.groups.compositeRoutes.sources.detector");
      }
      return source || "—";
    };

    const resetCompositeRouteForm = () => {
      compositeRouteEditingId.value = null;
      compositeRouteForm.public_model = "";
      compositeRouteForm.match_type = "exact";
      compositeRouteForm.target_platform = "openai";
      compositeRouteForm.upstream_model = "";
      compositeRouteForm.endpoint = "any";
      compositeRouteForm.priority = 100;
      compositeRouteForm.enabled = true;
      compositeRouteForm.notes = "";
    };

    const toCompositeRouteInput = (): CompositeModelRouteInput => ({
      public_model: compositeRouteForm.public_model.trim(),
      match_type: compositeRouteForm.match_type,
      target_platform: compositeRouteForm.target_platform,
      upstream_model: compositeRouteForm.upstream_model.trim(),
      endpoint: compositeRouteForm.endpoint,
      priority: Number(compositeRouteForm.priority) || 100,
      enabled: compositeRouteForm.enabled,
      notes: compositeRouteForm.notes.trim(),
    });

    const loadCompositeRoutes = async () => {
      if (!compositeRoutesGroup.value) return;
      compositeRoutesLoading.value = true;
      try {
        const routes = await adminAPI.groups.listCompositeRoutes(
          compositeRoutesGroup.value.id,
        );
        compositeRoutes.value = routes.sort((a, b) => {
          if (a.priority !== b.priority) return a.priority - b.priority;
          return a.id - b.id;
        });
      } catch (error: any) {
        appStore.showError(
          error.response?.data?.detail ||
            error.response?.data?.message ||
            t("admin.groups.compositeRoutes.failedToLoad"),
        );
        console.error("Error loading composite routes:", error);
      } finally {
        compositeRoutesLoading.value = false;
      }
    };

    const handleCompositeRoutes = async (group: AdminGroup) => {
      compositeRoutesGroup.value = group;
      compositePreviewModel.value = "";
      compositePreviewEndpoint.value = "any";
      compositePreviewDecision.value = null;
      resetCompositeRouteForm();
      showCompositeRoutesModal.value = true;
      await loadCompositeRoutes();
    };

    const closeCompositeRoutesModal = () => {
      showCompositeRoutesModal.value = false;
      compositeRoutesGroup.value = null;
      compositeRoutes.value = [];
      compositePreviewDecision.value = null;
      resetCompositeRouteForm();
    };

    const editCompositeRoute = (route: CompositeModelRoute) => {
      compositeRouteEditingId.value = route.id;
      compositeRouteForm.public_model = route.public_model;
      compositeRouteForm.match_type = route.match_type;
      compositeRouteForm.target_platform = route.target_platform;
      compositeRouteForm.upstream_model = route.upstream_model;
      compositeRouteForm.endpoint = route.endpoint;
      compositeRouteForm.priority = route.priority || 100;
      compositeRouteForm.enabled = route.enabled;
      compositeRouteForm.notes = route.notes || "";
    };

    const saveCompositeRoute = async () => {
      if (!compositeRoutesGroup.value) return;
      if (!compositeRouteForm.public_model.trim()) {
        appStore.showError(t("admin.groups.compositeRoutes.publicModelRequired"));
        return;
      }
      compositeRouteSaving.value = true;
      try {
        const payload = toCompositeRouteInput();
        if (compositeRouteEditingId.value) {
          await adminAPI.groups.updateCompositeRoute(
            compositeRoutesGroup.value.id,
            compositeRouteEditingId.value,
            payload,
          );
          appStore.showSuccess(t("admin.groups.compositeRoutes.routeUpdated"));
        } else {
          await adminAPI.groups.createCompositeRoute(
            compositeRoutesGroup.value.id,
            payload,
          );
          appStore.showSuccess(t("admin.groups.compositeRoutes.routeCreated"));
        }
        resetCompositeRouteForm();
        await loadCompositeRoutes();
      } catch (error: any) {
        appStore.showError(
          error.response?.data?.detail ||
            error.response?.data?.message ||
            t("admin.groups.compositeRoutes.failedToSave"),
        );
        console.error("Error saving composite route:", error);
      } finally {
        compositeRouteSaving.value = false;
      }
    };

    const deleteCompositeRoute = async (route: CompositeModelRoute) => {
      if (!compositeRoutesGroup.value) return;
      if (!window.confirm(t("admin.groups.compositeRoutes.deleteConfirm"))) return;
      try {
        await adminAPI.groups.deleteCompositeRoute(
          compositeRoutesGroup.value.id,
          route.id,
        );
        if (compositeRouteEditingId.value === route.id) {
          resetCompositeRouteForm();
        }
        appStore.showSuccess(t("admin.groups.compositeRoutes.routeDeleted"));
        await loadCompositeRoutes();
      } catch (error: any) {
        appStore.showError(
          error.response?.data?.detail ||
            error.response?.data?.message ||
            t("admin.groups.compositeRoutes.failedToDelete"),
        );
        console.error("Error deleting composite route:", error);
      }
    };

    const previewCompositeRoute = async () => {
      if (!compositeRoutesGroup.value || !compositePreviewModel.value.trim()) {
        return;
      }
      compositePreviewLoading.value = true;
      try {
        compositePreviewDecision.value = await adminAPI.groups.previewCompositeRoute(
          compositeRoutesGroup.value.id,
          {
            model: compositePreviewModel.value.trim(),
            endpoint: compositePreviewEndpoint.value,
          },
        );
      } catch (error: any) {
        appStore.showError(
          error.response?.data?.detail ||
            error.response?.data?.message ||
            t("admin.groups.compositeRoutes.failedToPreview"),
        );
        console.error("Error previewing composite route:", error);
      } finally {
        compositePreviewLoading.value = false;
      }
    };

    // Each row shows edit and duplicate; the rest live in one "more" menu.
    const groupRowActions = (group: AdminGroup): ActionMenuItem[] => [
      {
        key: "composite-routes",
        label: t("admin.groups.compositeRoutes.action"),
        icon: "swap",
        hidden: !(!authStore.isSimpleMode && group.platform === "composite"),
      },
      {
        key: "rate-multipliers",
        label: t("admin.groups.rateMultipliers"),
        icon: "dollar",
        hidden: !!authStore.isSimpleMode,
      },
      {
        key: "rpm-overrides",
        label: t("admin.groups.rpmOverrides"),
        icon: "bolt",
        tone: "warning",
        hidden: !!authStore.isSimpleMode,
      },
      {
        key: "delete",
        label: t("common.delete"),
        icon: "trash",
        tone: "danger",
      },
    ];

    const handleGroupRowAction = (group: AdminGroup, action: string) => {
      if (action === "composite-routes") handleCompositeRoutes(group);
      else if (action === "rate-multipliers") handleRateMultipliers(group);
      else if (action === "rpm-overrides") handleRPMOverrides(group);
      else if (action === "delete") handleDelete(group);
    };

    const handleDelete = (group: AdminGroup) => {
      deletingGroup.value = group;
      showDeleteDialog.value = true;
    };

    const confirmDelete = async () => {
      if (!deletingGroup.value) return;

      try {
        await adminAPI.groups.delete(deletingGroup.value.id);
        appStore.showSuccess(t("admin.groups.groupDeleted"));
        showDeleteDialog.value = false;
        deletingGroup.value = null;
        loadGroups();
      } catch (error: any) {
        appStore.showError(
          error.response?.data?.detail || t("admin.groups.failedToDelete"),
        );
        console.error("Error deleting group:", error);
      }
    };

    // 监听 subscription_type 变化，订阅模式时 is_exclusive 默认为 true；标准模式清空高峰配置
    watch(
      () => createForm.subscription_type,
      (newVal) => {
        if (newVal === "subscription") {
          createForm.is_exclusive = true;
          createForm.fallback_group_id_on_invalid_request = null;
          resetDisabledBatchImagePricing(createForm);
        } else {
          createForm.peak_rate_enabled = false;
          createForm.peak_start = "";
          createForm.peak_end = "";
          createForm.peak_rate_multiplier = 1.0;
        }
      },
    );

    // 编辑表单：切回标准模式时清空高峰配置，避免残留随更新请求提交被后端拒绝
    watch(
      () => editForm.subscription_type,
      (newVal) => {
        if (newVal === "subscription") {
          resetDisabledBatchImagePricing(editForm);
        }
        if (newVal !== "subscription") {
          editForm.peak_rate_enabled = false;
          editForm.peak_start = "";
          editForm.peak_end = "";
          editForm.peak_rate_multiplier = 1.0;
        }
      },
    );

    watch(
      () => [
        createForm.platform,
        createForm.subscription_type,
        createForm.quota_reset_source_account_id,
        createForm.monthly_limit_usd,
      ],
      () => {
        if (
          createForm.platform !== "openai" ||
          createForm.subscription_type !== "subscription"
        ) {
          createForm.quota_reset_source_account_id = null;
        }
        if (!canIncludeMonthlyReset(createForm)) {
          createForm.quota_reset_include_monthly = false;
        }
      },
    );

    watch(
      () => createForm.copy_accounts_from_group_ids,
      (groupIDs) => {
        if (showCreateModal.value) {
          void loadQuotaResetSourceAccountsForGroups(groupIDs);
        }
      },
      { deep: true },
    );

    watch(
      () => [
        editForm.platform,
        editForm.subscription_type,
        editForm.quota_reset_source_account_id,
        editForm.monthly_limit_usd,
      ],
      () => {
        if (
          editForm.platform !== "openai" ||
          editForm.subscription_type !== "subscription"
        ) {
          editForm.quota_reset_source_account_id = null;
        }
        if (!canIncludeMonthlyReset(editForm)) {
          editForm.quota_reset_include_monthly = false;
        }
      },
    );

    watch(
      () => editForm.copy_accounts_from_group_ids,
      (groupIDs) => {
        if (!showEditModal.value || !editingGroup.value) {
          return;
        }
        void loadQuotaResetSourceAccountsForGroups(
          groupIDs.length > 0 ? groupIDs : [editingGroup.value.id],
        );
      },
      { deep: true },
    );

    watch(
      () => createForm.platform,
      (newVal) => {
        if (!["anthropic", "antigravity"].includes(newVal)) {
          createForm.fallback_group_id_on_invalid_request = null;
        }
        if (!supportsMessagesDispatchPlatform(newVal)) {
          resetMessagesDispatchFormState(createForm);
        }
        if (!supportsLivePlatform(newVal)) {
          createForm.allow_live = false;
        }
        if (!isProfitControlPlatform(newVal)) {
          createForm.profit_control_enabled = false;
          createForm.profit_min_margin_percent = 0;
          createForm.profit_safety_buffer_percent = 0;
        }
        createForm.max_reasoning_effort = normalizeReasoningEffortForPlatform(
          newVal,
          createForm.max_reasoning_effort,
        );
        createForm.max_reasoning_effort_over_limit = supportsReasoningEffortPolicyPlatform(
          newVal,
        )
          ? normalizeReasoningEffortOverLimit(
              createForm.max_reasoning_effort_over_limit,
            )
          : reasoningEffortOverLimitDowngrade;
        createForm.reasoning_effort_mappings = reasoningEffortMappingsToRows(
          reasoningEffortMappingsToAPI(createForm.reasoning_effort_mappings),
          newVal,
        );
        createReasoningEffortPolicyRef.value?.resetValidation();
        if (!["openai", "antigravity", "anthropic", "gemini"].includes(newVal)) {
          createForm.require_oauth_only = false;
          createForm.require_privacy_set = false;
        }
        createForm.allow_image_generation = defaultAllowImageGenerationForPlatform(newVal);
        resetDisabledBatchImagePricing(createForm);
        resetModelAllowlistState(createModelAllowlistState);
        loadModelAllowlistCandidates("create", 0, newVal);
      },
    );

    watch(
      () => createForm.allow_image_generation,
      () => {
        resetDisabledBatchImagePricing(createForm);
      },
    );

    watch(
      () => createForm.allow_batch_image_generation,
      () => {
        resetDisabledBatchImagePricing(createForm);
      },
    );

    watch(
      () => editForm.platform,
      (newVal) => {
        if (!["anthropic", "antigravity"].includes(newVal)) {
          editForm.fallback_group_id_on_invalid_request = null;
        }
        if (!supportsMessagesDispatchPlatform(newVal)) {
          resetMessagesDispatchFormState(editForm);
        }
        if (!supportsLivePlatform(newVal)) {
          editForm.allow_live = false;
        }
        if (!isProfitControlPlatform(newVal)) {
          editForm.profit_control_enabled = false;
          editForm.profit_min_margin_percent = 0;
          editForm.profit_safety_buffer_percent = 0;
        }
        editForm.max_reasoning_effort = normalizeReasoningEffortForPlatform(
          newVal,
          editForm.max_reasoning_effort,
        );
        editForm.max_reasoning_effort_over_limit = supportsReasoningEffortPolicyPlatform(
          newVal,
        )
          ? normalizeReasoningEffortOverLimit(
              editForm.max_reasoning_effort_over_limit,
            )
          : reasoningEffortOverLimitDowngrade;
        editForm.reasoning_effort_mappings = reasoningEffortMappingsToRows(
          reasoningEffortMappingsToAPI(editForm.reasoning_effort_mappings),
          newVal,
        );
        editReasoningEffortPolicyRef.value?.resetValidation();
        if (!["openai", "antigravity", "anthropic", "gemini"].includes(newVal)) {
          editForm.require_oauth_only = false;
          editForm.require_privacy_set = false;
        }
        resetDisabledBatchImagePricing(editForm);
        if (editingGroup.value) {
          resetModelAllowlistState(editModelAllowlistState, editForm.platform === editingGroup.value.platform ? editingGroup.value.model_allowlist : undefined);
          loadModelAllowlistCandidates("edit", editingGroup.value.id, newVal);
        }
      },
    );

    watch(
      () => editForm.allow_image_generation,
      () => {
        resetDisabledBatchImagePricing(editForm);
      },
    );

    watch(
      () => editForm.allow_batch_image_generation,
      () => {
        resetDisabledBatchImagePricing(editForm);
      },
    );

    watch(
      () => editForm.platform,
      (newVal) => {
        if (!['anthropic', 'antigravity'].includes(newVal)) {
          editForm.fallback_group_id_on_invalid_request = null
        }
        if (!supportsMessagesDispatchPlatform(newVal)) {
          editForm.allow_messages_dispatch = false
          editForm.default_mapped_model = ''
        }
        if (!supportsLivePlatform(newVal)) {
          editForm.allow_live = false
        }
      }
    )

    // 点击外部关闭账号搜索下拉框
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      // 检查是否点击在下拉框或输入框内
      if (!target.closest(".account-search-container")) {
        Object.keys(showAccountDropdown.value).forEach((key) => {
          showAccountDropdown.value[key] = false;
        });
      }
      if (columnDropdownRef.value && !columnDropdownRef.value.contains(target)) {
        showColumnDropdown.value = false;
      }
    };

    // 打开排序弹窗
    const openSortModal = async () => {
      try {
        // 获取所有分组（不分页）
        const allGroups = await adminAPI.groups.getAll();
        // 按 sort_order 排序
        sortableGroups.value = [...allGroups].sort(
          (a, b) => a.sort_order - b.sort_order,
        );
        sortSnapshot = [...sortableGroups.value];
        showSortModal.value = true;
      } catch (error) {
        appStore.showError(t("admin.groups.failedToLoad"));
        console.error("Error loading groups for sorting:", error);
      }
    };

    // 关闭排序弹窗
    const closeSortModal = () => {
      showSortModal.value = false;
      sortableGroups.value = [];
    };

    // 保存排序
    const saveSortOrder = async () => {
      sortSubmitting.value = true;
      try {
        const updates = sortableGroups.value.map((g, index) => ({
          id: g.id,
          sort_order: index * 10,
        }));
        await adminAPI.groups.updateSortOrder(updates);
        appStore.showSuccess(t("admin.groups.sortOrderUpdated"));
        closeSortModal();
        loadGroups();
      } catch (error: any) {
        sortableGroups.value = [...sortSnapshot];
        appStore.showError(
          error.response?.data?.detail || t("admin.groups.failedToUpdateSortOrder"),
        );
        console.error("Error updating sort order:", error);
      } finally {
        sortSubmitting.value = false;
      }
    };

    onMounted(() => {
      loadGroups();
      const requestedGroup = Number(useRoute().query.edit_group_id);
      if (Number.isSafeInteger(requestedGroup) && requestedGroup > 0) void handleEdit({ id: requestedGroup } as AdminGroup);
      if (!authStore.isSimpleMode) {
        void loadLiveCapability();
        loadModelAllowlistCandidates("create", 0, createForm.platform);
      }
      document.addEventListener("click", handleClickOutside);
    });

    onUnmounted(() => {
      editLoadSequence++;
      document.removeEventListener("click", handleClickOutside);
      accountSearchRunner.clearAll();
      clearAllAccountSearchState();
    });

    return { t, handleSearch, loadGroups, filters, authStore, toggleColumn, isColumnVisible, openSortModal, openCreateModal, handleSort, getQuotaUsageClass, formatUsd, quotaResetStatusLabel, formatCost, handleEdit, duplicatingGroupIds, handleDuplicate, groupRowActions, handleGroupRowAction, pagination, handlePageChange, handlePageSizeChange, closeCreateModal, handleCreateGroup, createForm, canIncludeMonthlyReset, createModelAllowlistState, moveCreateModelAllowlistItem, submitCreateAllowlistCustomEntry, toggleCreateScope, addGroupPricing, updateGroupPricing, removeGroupPricing, toggleLive, supportsLivePlatform, addCreateMessagesDispatchMapping, getCreateMessagesDispatchRowKey, removeCreateMessagesDispatchMapping, getCreateRuleRenderKey, removeSelectedAccount, searchAccountsByRule, onAccountSearchFocus, getCreateRuleSearchKey, selectAccount, removeCreateRoutingRule, addCreateRoutingRule, closeEditModal, handleUpdateGroup, editForm, formatQuotaResetTime, editModelAllowlistState, moveEditModelAllowlistItem, submitEditAllowlistCustomEntry, toggleEditScope, addEditMessagesDispatchMapping, getEditMessagesDispatchRowKey, removeEditMessagesDispatchMapping, getEditRuleRenderKey, getEditRuleSearchKey, removeEditRoutingRule, addEditRoutingRule, confirmDelete, confirmUnsupportedLive, cancelUnsupportedLive, closeSortModal, saveSortOrder, closeCompositeRoutesModal, loadCompositeRoutes, compositeRouteMatchLabel, formatCompositePlatform, formatCompositeEndpoint, editCompositeRoute, deleteCompositeRoute, saveCompositeRoute, resetCompositeRouteForm, compositeRouteForm, previewCompositeRoute, compositeRouteSourceLabel, searchQuery, platformFilterOptions, statusOptions, exclusiveOptions, loading, columnDropdownRef, showColumnDropdown, toggleableColumns, columns, groups, usageLoading, usageMap, capacityMap, showCreateModal, submitting, platformOptions, copyAccountsGroupOptions, createBillingRatePolicyRef, createReasoningEffortPolicyRef, subscriptionTypeOptions, createQuotaResetSourceOptions, quotaResetSourceAccounts, quotaResetSourcesLoading, convertRoutingRulesToApiFormat, convertApiFormatToRoutingRules, createModelAllowlistSelectedCount, createModelAllowlistLoading, createAllowlistCustomEntry, createAllowlistCustomErrorKey, createImageBasePricePreview, createVideoBasePricePreview, fallbackGroupOptions, createWebSearchBasePricePreview, createLongContextRef, createModelBillingRatePolicyRef, invalidRequestFallbackOptions, createModelRoutingRules, accountSearchKeyword, accountSearchResults, showAccountDropdown, showEditModal, copyAccountsGroupOptionsForEdit, editBillingRatePolicyRef, editReasoningEffortPolicyRef, editStatusOptions, editQuotaResetSourceOptions, editingGroup, editModelAllowlistSelectedCount, editModelAllowlistLoading, editAllowlistCustomEntry, editAllowlistCustomErrorKey, editImageBasePricePreview, editVideoBasePricePreview, fallbackGroupOptionsForEdit, editWebSearchBasePricePreview, editCodexManifestRef, editCodexManifestConfig, editCodexManifestAccountNames, editLongContextRef, editModelBillingRatePolicyRef, invalidRequestFallbackOptionsForEdit, editModelRoutingRules, showDeleteDialog, deleteConfirmMessage, showUnsupportedLiveConfirm, showSortModal, sortSubmitting, sortableGroups, showCompositeRoutesModal, compositeRoutesGroup, compositeRoutesLoading, compositeRoutes, compositeRouteEditingId, compositeRouteMatchOptions, compositeRouteEndpointOptions, compositeRoutePlatformOptions, compositeRouteSaving, compositePreviewModel, compositePreviewEndpoint, compositePreviewLoading, compositePreviewDecision, showRateMultipliersModal, rateMultipliersGroup, showRPMOverridesModal, rpmOverridesGroup }
  })
  const { t, handleSearch, loadGroups, filters, authStore, toggleColumn, isColumnVisible, openSortModal, openCreateModal, handleSort, getQuotaUsageClass, formatUsd, quotaResetStatusLabel, formatCost, handleEdit, duplicatingGroupIds, handleDuplicate, groupRowActions, handleGroupRowAction, pagination, handlePageChange, handlePageSizeChange, closeCreateModal, handleCreateGroup, createForm, canIncludeMonthlyReset, createModelAllowlistState, moveCreateModelAllowlistItem, submitCreateAllowlistCustomEntry, toggleCreateScope, addGroupPricing, updateGroupPricing, removeGroupPricing, toggleLive, supportsLivePlatform, addCreateMessagesDispatchMapping, getCreateMessagesDispatchRowKey, removeCreateMessagesDispatchMapping, getCreateRuleRenderKey, removeSelectedAccount, searchAccountsByRule, onAccountSearchFocus, getCreateRuleSearchKey, selectAccount, removeCreateRoutingRule, addCreateRoutingRule, closeEditModal, handleUpdateGroup, editForm, formatQuotaResetTime, editModelAllowlistState, moveEditModelAllowlistItem, submitEditAllowlistCustomEntry, toggleEditScope, addEditMessagesDispatchMapping, getEditMessagesDispatchRowKey, removeEditMessagesDispatchMapping, getEditRuleRenderKey, getEditRuleSearchKey, removeEditRoutingRule, addEditRoutingRule, confirmDelete, confirmUnsupportedLive, cancelUnsupportedLive, closeSortModal, saveSortOrder, closeCompositeRoutesModal, loadCompositeRoutes, compositeRouteMatchLabel, formatCompositePlatform, formatCompositeEndpoint, editCompositeRoute, deleteCompositeRoute, saveCompositeRoute, resetCompositeRouteForm, compositeRouteForm, previewCompositeRoute, compositeRouteSourceLabel, searchQuery, platformFilterOptions, statusOptions, exclusiveOptions, loading, columnDropdownRef, showColumnDropdown, toggleableColumns, columns, groups, usageLoading, usageMap, capacityMap, showCreateModal, submitting, platformOptions, copyAccountsGroupOptions, createBillingRatePolicyRef, createReasoningEffortPolicyRef, subscriptionTypeOptions, createQuotaResetSourceOptions, quotaResetSourcesLoading, createModelAllowlistSelectedCount, createModelAllowlistLoading, createAllowlistCustomEntry, createAllowlistCustomErrorKey, createImageBasePricePreview, createVideoBasePricePreview, fallbackGroupOptions, createWebSearchBasePricePreview, createLongContextRef, createModelBillingRatePolicyRef, invalidRequestFallbackOptions, createModelRoutingRules, accountSearchKeyword, accountSearchResults, showAccountDropdown, showEditModal, copyAccountsGroupOptionsForEdit, editBillingRatePolicyRef, editReasoningEffortPolicyRef, editStatusOptions, editQuotaResetSourceOptions, editingGroup, editModelAllowlistSelectedCount, editModelAllowlistLoading, editAllowlistCustomEntry, editAllowlistCustomErrorKey, editImageBasePricePreview, editVideoBasePricePreview, fallbackGroupOptionsForEdit, editWebSearchBasePricePreview, editCodexManifestRef, editCodexManifestConfig, editCodexManifestAccountNames, editLongContextRef, editModelBillingRatePolicyRef, invalidRequestFallbackOptionsForEdit, editModelRoutingRules, showDeleteDialog, deleteConfirmMessage, showUnsupportedLiveConfirm, showSortModal, sortSubmitting, sortableGroups, showCompositeRoutesModal, compositeRoutesGroup, compositeRoutesLoading, compositeRoutes, compositeRouteEditingId, compositeRouteMatchOptions, compositeRouteEndpointOptions, compositeRoutePlatformOptions, compositeRouteSaving, compositePreviewModel, compositePreviewEndpoint, compositePreviewLoading, compositePreviewDecision, showRateMultipliersModal, rateMultipliersGroup, showRPMOverridesModal, rpmOverridesGroup } = $s
  return (
    <>
      <TablePageLayout filters={<Fragment><div className="filter-bar">
                  <div className="filter-bar filter-bar--inline">
                    <div className="filter-field filter-field--search relative">
                      <Icon className="absolute left-3 top-1/2 -translate-y-1/2 surface-muted" name="search" size="md" />
                      <input className="input pl-10"
                        type="text"
                        placeholder={t('admin.groups.searchGroups')}
                        onInput={handleSearch}
                        value={searchQuery.value ?? ''}
                        onChange={($event: any) => { searchQuery.value = $event.target.value }} />
                    </div>
                    <div className="filter-field">
                      <Select options={platformFilterOptions.value}
                        placeholder={t('admin.groups.allPlatforms')}
                        value={filters.platform}
                        onChange={(v: any) => { filters.platform = v; loadGroups() }} />
                    </div>
                    <div className="filter-field">
                      <Select options={statusOptions.value}
                        placeholder={t('admin.groups.allStatus')}
                        value={filters.status}
                        onChange={(v: any) => { filters.status = v; loadGroups() }} />
                    </div>
                    {!authStore.isSimpleMode ? <div className="filter-field">
                        <Select options={exclusiveOptions.value}
                          placeholder={t('admin.groups.allGroups')}
                          value={filters.is_exclusive}
                          onChange={(v: any) => { filters.is_exclusive = v; loadGroups() }} />
                      </div> : null}
                  </div>
                  <div className="filter-actions">
                    <button className="btn btn-secondary" onClick={loadGroups} disabled={loading.value} title={t('common.refresh')}><Icon className={cls(loading.value ? 'animate-spin' : '')} name="refresh" size="md" /></button>
                    <div className="relative" ref={__refSetter(columnDropdownRef)}>
                      <button className="btn btn-secondary"
                        onClick={() => showColumnDropdown.value = !showColumnDropdown.value}
                        title={t('admin.groups.columnSettings')}>
                        <Icon className="mr-2" name="grid" size="md" />
                        <span className="hidden md:inline">{t("admin.groups.columnSettings")}</span>
                      </button>
                      {showColumnDropdown.value ? <div className="absolute right-0 top-full z-50 mt-1 max-h-80 w-48 space-y-0.5 overflow-y-auto border border-[var(--surface-edge)] p-1 shadow-lg surface-panel">
                          {vFor(toggleableColumns.value, (col) => (<button className="flex w-full items-center justify-between rounded-[var(--surface-radius-item)] px-3 py-2 text-left text-sm hover:surface-hover surface-control surface-muted"
                              onClick={() => toggleColumn(col.key)}
                              key={col.key}>
                              <span>{col.label}</span>
                              {isColumnVisible(col.key) ? <Icon className="text-primary-500" name="check" size="sm" strokeWidth={2} /> : null}
                            </button>))}
                        </div> : null}
                    </div>
                    {!authStore.isSimpleMode ? <button className="btn btn-secondary" onClick={openSortModal} title={t('admin.groups.sortOrder')}><Icon className="mr-2" name="arrowsUpDown" size="md" />{" "}{t("admin.groups.sortOrder")}</button> : null}
                    <button className="btn btn-primary" onClick={openCreateModal} data-tour="groups-create-btn"><Icon className="mr-2" name="plus" size="md" />{" "}{t("admin.groups.createGroup")}</button>
                  </div>
                </div></Fragment>}
              table={<Fragment><DataTable columns={columns.value}
                  data={groups.value}
                  loading={loading.value}
                  serverSideSort={true}
                  defaultSortKey="sort_order"
                  defaultSortOrder="asc"
                  onSortChange={handleSort}
                  slots={{ "cell-name": ({ value }: any) => (<Fragment><span className="font-medium text-gray-900 dark:text-white">{value}</span></Fragment>), "cell-id": ({ value }: any) => (<Fragment><span className="font-mono text-xs surface-muted">#{value}</span></Fragment>), "cell-platform": ({ value }: any) => (<Fragment><span className={cls([
                      'inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-medium',
                      value === 'anthropic'
                        ? 'bg-orange-100/[0.15] text-orange-700 dark:bg-orange-900/30 dark:text-orange-400'
                        : value === 'openai'
                          ? 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
                          : value === 'antigravity'
                            ? 'bg-purple-100/[0.15] text-purple-700 dark:bg-purple-900/30 dark:text-purple-400'
                            : value === 'grok'
                              ? 'bg-zinc-200 text-zinc-800 dark:bg-zinc-700 dark:text-zinc-100'
                              : value === 'kimi'
                                ? 'bg-pink-100/[0.15] text-pink-700 dark:bg-pink-900/30 dark:text-pink-400'
                                : value === 'zhipu'
                                  ? 'bg-indigo-100/[0.15] text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400'
                                  : value === 'deepseek'
                                    ? 'bg-teal-100/[0.15] text-teal-700 dark:bg-teal-900/30 dark:text-teal-400'
                                    : value === 'minimax'
                                      ? 'bg-rose-100/[0.15] text-rose-700 dark:bg-rose-900/30 dark:text-rose-400'
                                    : value === 'opencode_go'
                                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300'
                                    : value === 'ollama_cloud'
                                      ? 'bg-stone-100 text-stone-800 dark:bg-stone-900/30 dark:text-stone-300'
                                      : 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
                    ])}>
                      <PlatformIcon platform={value} size="xs" />
                      {" "}
                      {t("admin.groups.platforms." + value, platformLabel(value))}
                    </span></Fragment>), "cell-billing_type": ({ row }: any) => (<Fragment><div className="space-y-1">
                      <span className={cls([
                        'inline-block rounded-md px-2 py-0.5 text-xs font-medium',
                        row.subscription_type === 'subscription'
                          ? 'bg-violet-100/[0.15] text-violet-700 dark:bg-violet-900/30 dark:text-violet-400'
                          : 'surface-inset text-gray-600 dark:text-gray-300',
                      ])}>
                        {row.subscription_type === "subscription"
                          ? t("admin.groups.subscription.subscription")
                          : t("admin.groups.subscription.standard")}
                      </span>
                      {row.subscription_type === 'subscription' ? <div className="space-y-0.5 text-xs surface-muted">
                          {row.daily_limit_usd ||
                          row.weekly_limit_usd ||
                          row.monthly_limit_usd ||
                          row.five_hour_limit_usd ? <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5">
                              {row.daily_limit_usd ? <span className="whitespace-nowrap">
                                  {usageLoading.value ? <span className="font-medium surface-muted">—</span> : <span className={cls(getQuotaUsageClass(
                                usageMap.value.get(row.id)?.today_cost ?? 0,
                                row.daily_limit_usd
                              ))}>{formatUsd(usageMap.value.get(row.id)?.today_cost ?? 0)}</span>}
                                  <span className="surface-muted">{" / "}{formatUsd(row.daily_limit_usd)}/{t("admin.groups.limitDay")}</span>
                                </span> : null}
                              {row.daily_limit_usd &&
                            (row.weekly_limit_usd || row.monthly_limit_usd || row.five_hour_limit_usd) ? <span className="mx-1 text-gray-300 dark:text-gray-600">·</span> : null}
                              {row.weekly_limit_usd ? <span className="whitespace-nowrap">{formatUsd(row.weekly_limit_usd)}/{t("admin.groups.limitWeek")}</span> : null}
                              {row.weekly_limit_usd && (row.monthly_limit_usd || row.five_hour_limit_usd) ? <span className="mx-1 text-gray-300 dark:text-gray-600">·</span> : null}
                              {row.monthly_limit_usd ? <span className="whitespace-nowrap">{formatUsd(row.monthly_limit_usd)}/{t("admin.groups.limitMonth")}</span> : null}
                              {row.monthly_limit_usd && row.five_hour_limit_usd ? <span className="mx-1 text-gray-300 dark:text-gray-600">·</span> : null}
                              {row.five_hour_limit_usd ? <span className="whitespace-nowrap">{formatUsd(row.five_hour_limit_usd)}/{t("admin.groups.limitFiveHours")}</span> : null}
                            </div> : <span className="surface-muted">{t("admin.groups.subscription.noLimit")}</span>}
                          <div className="surface-muted">
                            {t("admin.groups.usageTotal")}
                            {" "}
                            <span className="ml-1 font-medium surface-muted">
                              {usageLoading.value
                              ? "—"
                              : formatUsd(usageMap.value.get(row.id)?.total_cost ?? 0)}
                            </span>
                          </div>
                          {row.platform === 'openai' && row.quota_reset_source_account_id ? <div className={cls([
                          'flex items-center gap-1',
                          row.quota_reset_source_status === 'invalid'
                            ? 'text-red-600 dark:text-red-400'
                            : 'surface-muted',
                        ])}>
                              <Icon name={row.quota_reset_source_status === 'invalid' ? 'exclamationTriangle' : 'refresh'} size="xs" />
                              <span>{quotaResetStatusLabel(row)}</span>
                            </div> : null}
                        </div> : null}
                    </div></Fragment>), "cell-rate_multiplier": ({ value }: any) => (<Fragment><span className="text-sm surface-muted">{value}x</span></Fragment>), "cell-is_exclusive": ({ value }: any) => (<Fragment><span className={cls(['badge', value ? 'badge-primary' : 'badge-gray'])}>{value ? t("admin.groups.exclusive") : t("admin.groups.public")}</span></Fragment>), "cell-account_count": ({ row }: any) => (<Fragment><div className="space-y-0.5 text-xs">
                      <div>
                        <span className="surface-muted">{t("admin.groups.accountsAvailable")}</span>
                        <span className="ml-1 font-medium text-emerald-600 dark:text-emerald-400">{row.active_account_count || 0}</span>
                        <span className="ml-1 inline-flex items-center rounded surface-inset px-1.5 py-0.5 font-medium text-gray-800 dark:text-gray-300">{t("admin.groups.accountsUnit")}</span>
                      </div>
                      {row.rate_limited_account_count ? <div>
                          <span className="surface-muted">{t("admin.groups.accountsRateLimited")}</span>
                          <span className="ml-1 font-medium text-amber-600 dark:text-amber-400">{row.rate_limited_account_count}</span>
                          <span className="ml-1 inline-flex items-center rounded surface-inset px-1.5 py-0.5 font-medium text-gray-800 dark:text-gray-300">{t("admin.groups.accountsUnit")}</span>
                        </div> : null}
                      <div>
                        <span className="surface-muted">{t("admin.groups.accountsTotal")}</span>
                        <span className="ml-1 font-medium surface-muted">{row.account_count || 0}</span>
                        <span className="ml-1 inline-flex items-center rounded surface-inset px-1.5 py-0.5 font-medium text-gray-800 dark:text-gray-300">{t("admin.groups.accountsUnit")}</span>
                      </div>
                    </div></Fragment>), "cell-capacity": ({ row }: any) => (<Fragment>{capacityMap.value.get(row.id) ? <GroupCapacityBadge concurrencyUsed={capacityMap.value.get(row.id)!.concurrencyUsed}
                        concurrencyMax={capacityMap.value.get(row.id)!.concurrencyMax}
                        sessionsUsed={capacityMap.value.get(row.id)!.sessionsUsed}
                        sessionsMax={capacityMap.value.get(row.id)!.sessionsMax}
                        rpmUsed={capacityMap.value.get(row.id)!.rpmUsed}
                        rpmMax={capacityMap.value.get(row.id)!.rpmMax} /> : <span className="text-xs surface-muted">—</span>}</Fragment>), "cell-usage": ({ row }: any) => (<Fragment>{usageLoading.value ? <div className="text-xs surface-muted">—</div> : <div className="space-y-0.5 text-xs">
                        <div className="surface-muted">
                          <span className="surface-muted">{t("admin.groups.usageToday")}</span>
                          <span className="ml-1 font-medium surface-muted">${formatCost(usageMap.value.get(row.id)?.today_cost ?? 0)}</span>
                        </div>
                        <div className="surface-muted">
                          <span className="surface-muted">{t("admin.groups.usageYesterday")}</span>
                          <span className="ml-1 font-medium surface-muted">${formatCost(usageMap.value.get(row.id)?.yesterday_cost ?? 0)}</span>
                        </div>
                        <div className="surface-muted">
                          <span className="surface-muted">{t("admin.groups.usageTotal")}</span>
                          <span className="ml-1 font-medium surface-muted">${formatCost(usageMap.value.get(row.id)?.total_cost ?? 0)}</span>
                        </div>
                      </div>}</Fragment>), "cell-status": ({ value }: any) => (<Fragment><span className={cls([
                      'badge',
                      value === 'active' ? 'badge-success' : 'badge-danger',
                    ])}>{t("admin.accounts.status." + value)}</span></Fragment>), "cell-actions": ({ row }: any) => (<Fragment><div className="table-actions">
                      <button className="table-action" onClick={() => handleEdit(row)}><Icon name="edit" size="sm" /><span className="text-xs">{t("common.edit")}</span></button>
                      {!authStore.isSimpleMode ? <button className="table-action"
                          data-testid="group-duplicate"
                          title={duplicatingGroupIds.has(row.id)
                          ? t('admin.groups.duplicating')
                          : t('admin.groups.duplicate')}
                          disabled={duplicatingGroupIds.has(row.id)}
                          onClick={() => handleDuplicate(row)}>
                          <Icon name="copy" size="sm" />
                          <span className="text-xs">
                            {duplicatingGroupIds.has(row.id)
                            ? t("admin.groups.duplicating")
                            : t("admin.groups.duplicate")}
                          </span>
                        </button> : null}
                      <ActionMenu items={groupRowActions(row)} onSelect={($event: any) => handleGroupRowAction(row, $event)} />
                    </div></Fragment>), "empty": () => (<Fragment><VueEmptyState title={t('admin.groups.noGroupsYet')}
                      description={t('admin.groups.createFirstGroup')}
                      actionText={t('admin.groups.createGroup')}
                      onAction={openCreateModal} /></Fragment>) }} /></Fragment>}
              pagination={<Fragment>{pagination.total > 0 ? <Pagination page={pagination.page}
                    total={pagination.total}
                    pageSize={pagination.page_size}
                    onPageChange={handlePageChange}
                    onPageSizeChange={handlePageSizeChange} /> : null}</Fragment>} />
      <BaseDialog open={showCreateModal.value}
              title={t('admin.groups.createGroup')}
              width="wide"
              onClose={closeCreateModal}
              footer={<Fragment><div className="flex justify-end gap-3 pt-4">
                  <button className="btn btn-secondary" onClick={closeCreateModal} type="button">{t("common.cancel")}</button>
                  <button className="btn btn-primary"
                    type="submit"
                    form="create-group-form"
                    disabled={submitting.value}
                    data-tour="group-form-submit">
                    {submitting.value ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg> : null}
                    {submitting.value ? t("admin.groups.creating") : t("common.create")}
                  </button>
                </div></Fragment>}>
              <form className="space-y-5"
                id="create-group-form"
                onSubmit={($event: any) => { $event.preventDefault(); handleCreateGroup() }}>
                <div>
                  <GroupI18nField label={t('admin.groups.form.name')}
                    field="name"
                    required
                    aria-label={t('admin.groups.form.name')}
                    placeholder={t('admin.groups.enterGroupName')}
                    data-tour="group-form-name"
                    value={createForm.name}
                    onChange={(v: any) => { createForm.name = v }}
                    i18n={createForm.i18n}
                    onI18nChange={(v: any) => { createForm.i18n = v }} />
                </div>
                <div>
                  <GroupI18nField label={t('admin.groups.form.description')}
                    field="description"
                    multiline
                    rows={3}
                    placeholder={t('admin.groups.optionalDescription')}
                    value={createForm.description}
                    onChange={(v: any) => { createForm.description = v }}
                    i18n={createForm.i18n}
                    onI18nChange={(v: any) => { createForm.i18n = v }} />
                </div>
                <div>
                  <label className="input-label">{t("admin.groups.form.platform")}</label>
                  <Select options={platformOptions.value}
                    data-tour="group-form-platform"
                    value={createForm.platform}
                    onChange={(v: any) => { createForm.platform = v; createForm.copy_accounts_from_group_ids = [] }} />
                  <p className="input-hint">{t("admin.groups.platformHint")}</p>
                </div>
                {!authStore.isSimpleMode && copyAccountsGroupOptions.value.length > 0 ? <div>
                    <div className="mb-1.5 flex items-center gap-1">
                      <label className="text-sm font-medium surface-muted">{t("admin.groups.copyAccounts.title")}</label>
                      <HelpTooltip widthClass="w-72">
                        <p className="text-xs leading-relaxed surface-muted">{t("admin.groups.copyAccounts.tooltip")}</p>
                      </HelpTooltip>
                    </div>
                    {createForm.copy_accounts_from_group_ids.length > 0 ? <div className="flex flex-wrap gap-1.5 mb-2">
                        {vFor(createForm.copy_accounts_from_group_ids, (groupId) => (<span className="inline-flex items-center gap-1 rounded-md bg-primary-100/[0.15] px-2.5 py-1 text-xs font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-300"
                            key={groupId}>
                            {copyAccountsGroupOptions.value.find((o) => o.value === groupId)
                        ?.label || `#${groupId}`}
                            {" "}
                            <button className="ml-0.5 text-primary-500 hover:text-primary-700 dark:hover:text-primary-200 surface-control"
                              type="button"
                              onClick={() => createForm.copy_accounts_from_group_ids =
                          createForm.copy_accounts_from_group_ids.filter(
                            (id) => id !== groupId,
                          )}><Icon name="x" size="xs" /></button>
                          </span>))}
                      </div> : null}
                    <Select value={''}
                      onChange={value => { const val = Number(value); if (val && !createForm.copy_accounts_from_group_ids.includes(val)) { createForm.copy_accounts_from_group_ids.push(val); } }}
                      searchable={false}
                      options={[{ value: '', label: t('admin.groups.copyAccounts.selectPlaceholder') }, ...copyAccountsGroupOptions.value.map(opt => ({ value: opt.value, label: opt.label, disabled: createForm.copy_accounts_from_group_ids.includes(opt.value) }))]} />
                    <p className="input-hint">{t("admin.groups.copyAccounts.hint")}</p>
                  </div> : null}
                {!authStore.isSimpleMode ? <Fragment><div>
                      <label className="input-label">{t("admin.groups.form.rateMultiplier")}</label>
                      <input className="input"
                        type="number"
                        step="0.001"
                        min="0.001"
                        required
                        data-tour="group-form-multiplier"
                        value={createForm.rate_multiplier ?? ''}
                        onChange={($event: any) => { createForm.rate_multiplier = toNumber($event.target.value) }} />
                      <p className="input-hint">{t("admin.groups.rateMultiplierHint")}</p>
                    </div><BillingRatePolicyFields platform={createForm.platform}
                      showModels={false}
                      idPrefix="create-billing-rate"
                      value={createForm.billing_rate_policy}
                      onChange={(v: any) => { createForm.billing_rate_policy = { ...createForm.billing_rate_policy, ...v } }}
                      ref={__refSetter(createBillingRatePolicyRef)} /><div>
                      <label className="input-label">{t("admin.groups.form.rpmLimit")}</label>
                      <input className="input"
                        type="number"
                        min="0"
                        step="1"
                        placeholder={t('admin.groups.form.rpmLimitPlaceholder')}
                        value={createForm.rpm_limit ?? ''}
                        onChange={($event: any) => { createForm.rpm_limit = toNumber($event.target.value) }} />
                      <p className="input-hint">{t("admin.groups.form.rpmLimitHint")}</p>
                    </div>{supportsReasoningEffortPolicyPlatform(createForm.platform) ? <ReasoningEffortPolicyFields idPrefix="create-group-reasoning"
                        platform={createForm.platform}
                        maxEffort={createForm.max_reasoning_effort}
                        overLimit={createForm.max_reasoning_effort_over_limit}
                        mappings={createForm.reasoning_effort_mappings}
                        onMaxEffortChange={(v: any) => { createForm.max_reasoning_effort = v }}
                        onOverLimitChange={(v: any) => { createForm.max_reasoning_effort_over_limit = v }}
                        onMappingsChange={(v: any) => { createForm.reasoning_effort_mappings = v }}
                        ref={__refSetter(createReasoningEffortPolicyRef)} /> : null}<div data-tour="group-form-exclusive">
                      <div className="mb-1.5 flex items-center gap-1">
                        <label className="text-sm font-medium surface-muted">{t("admin.groups.form.exclusive")}</label>
                        <HelpTooltip widthClass="w-72">
                          <p className="mb-2 text-xs font-medium">{t("admin.groups.exclusiveTooltip.title")}</p>
                          <p className="mb-2 text-xs leading-relaxed surface-muted">{t("admin.groups.exclusiveTooltip.description")}</p>
                          <div className="rounded-[var(--surface-radius-item)] surface-inset p-2">
                            <p className="text-xs leading-relaxed surface-muted">
                              <span className="inline-flex items-center gap-1 text-primary-400"><Icon name="lightbulb" size="xs" />{" "}{t("admin.groups.exclusiveTooltip.example")}</span>
                              {" "}
                              {t("admin.groups.exclusiveTooltip.exampleContent")}
                            </p>
                          </div>
                        </HelpTooltip>
                      </div>
                      <div className="flex items-center gap-3">
                        <Toggle aria-label={t('admin.groups.form.exclusive')}
                          modelValue={createForm.is_exclusive}
                          onChange={(v: any) => { createForm.is_exclusive = v }} />
                        <span className="text-sm surface-muted">
                          {createForm.is_exclusive
                        ? t("admin.groups.exclusive")
                        : t("admin.groups.public")}
                        </span>
                      </div>
                    </div><div className="mt-4 border-t pt-4">
                      <div>
                        <label className="input-label">{t("admin.groups.subscription.type")}</label>
                        <Select options={subscriptionTypeOptions.value}
                          value={createForm.subscription_type}
                          ariaLabel={t('admin.groups.subscription.type')}
                          onChange={(v: any) => { createForm.subscription_type = v }} />
                        <p className="input-hint">{t("admin.groups.subscription.typeHint")}</p>
                      </div>
                      {createForm.subscription_type === 'subscription' ? <div className="space-y-4 border-l-2 border-primary-200 pl-4 dark:border-primary-800">
                          <div>
                            <label className="input-label">{t("admin.groups.subscription.dailyLimit")}</label>
                            <input className="input"
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder={t('admin.groups.subscription.noLimit')}
                              value={createForm.daily_limit_usd ?? ''}
                              aria-label={t('admin.groups.subscription.dailyLimit')}
                              onChange={($event: any) => { createForm.daily_limit_usd = toNumber($event.target.value) }} />
                          </div>
                          <div>
                            <label className="input-label">{t("admin.groups.subscription.weeklyLimit")}</label>
                            <input className="input"
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder={t('admin.groups.subscription.noLimit')}
                              value={createForm.weekly_limit_usd ?? ''}
                              aria-label={t('admin.groups.subscription.weeklyLimit')}
                              onChange={($event: any) => { createForm.weekly_limit_usd = toNumber($event.target.value) }} />
                          </div>
                          <div>
                            <label className="input-label">{t("admin.groups.subscription.monthlyLimit")}</label>
                            <input className="input"
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder={t('admin.groups.subscription.noLimit')}
                              value={createForm.monthly_limit_usd ?? ''}
                              onChange={($event: any) => { createForm.monthly_limit_usd = toNumber($event.target.value) }} />
                          </div>
                          <div>
                            <label className="input-label">{t("admin.groups.subscription.fiveHourLimit")}</label>
                            <input className="input"
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder={t('admin.groups.subscription.noLimit')}
                              value={createForm.five_hour_limit_usd ?? ''}
                              onChange={($event: any) => { createForm.five_hour_limit_usd = toNumber($event.target.value) }} />
                          </div>
                          {createForm.platform === 'openai' ? <div className="space-y-3 rounded-lg border border-[var(--surface-edge)] surface-inset p-3">
                              <div>
                                <label className="input-label">{t("admin.groups.subscription.quotaFollowReset.source")}</label>
                                <Select data-testid="create-quota-reset-source"
                                  options={createQuotaResetSourceOptions.value}
                                  disabled={quotaResetSourcesLoading.value}
                                  searchable
                                  searchPlaceholder={t('admin.groups.subscription.quotaFollowReset.searchSource')}
                                  emptyText={t('admin.groups.subscription.quotaFollowReset.noSources')}
                                  value={createForm.quota_reset_source_account_id}
                                  onChange={(v: any) => { createForm.quota_reset_source_account_id = v }} />
                                <p className="input-hint">{t("admin.groups.subscription.quotaFollowReset.hint")}</p>
                              </div>
                              <label className="flex items-start gap-2 text-sm surface-muted">
                                <input className="mt-0.5 h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500 dark:bg-dark-700"
                                  data-testid="create-quota-reset-monthly"
                                  type="checkbox"
                                  disabled={!canIncludeMonthlyReset(createForm)}
                                  checked={chkChecked(createForm.quota_reset_include_monthly, undefined, undefined)}
                                  onChange={($event: any) => { createForm.quota_reset_include_monthly = chkNext(createForm.quota_reset_include_monthly, undefined, $event.target.checked, undefined, undefined) as any }} />
                                <span>
                                  {t("admin.groups.subscription.quotaFollowReset.includeMonthly")}
                                  {" "}
                                  <span className="mt-0.5 block text-xs surface-muted">{t("admin.groups.subscription.quotaFollowReset.includeMonthlyHint")}</span>
                                </span>
                              </label>
                            </div> : null}
                        </div> : null}
                    </div><div className="border-t pt-4">
                      <div className="mb-3 flex items-center justify-between gap-3">
                        <div>
                          <label className="text-sm font-medium surface-muted">{t("admin.groups.modelAllowlist.title")}</label>
                          <p className="mt-1 text-xs surface-muted">{t("admin.groups.modelAllowlist.hint")}</p>
                        </div>
                        <Toggle aria-label={t('admin.groups.modelAllowlist.title')} modelValue={createModelAllowlistState.enabled} onChange={(v: any) => { createModelAllowlistState.enabled = v }} />
                      </div>
                      {createModelAllowlistState.enabled ? <div className="overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-inset">
                          {!createModelAllowlistLoading.value && createModelAllowlistState.items.length > 0 ? <div className="flex items-center justify-between gap-2 border-b border-[var(--surface-edge)] surface-inset px-3 py-2 text-xs">
                              <span className="surface-muted">
                                {t("admin.groups.modelAllowlist.selectedSummary", {
                          selected: createModelAllowlistSelectedCount.value,
                          total: createModelAllowlistState.items.length,
                        })}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button className="rounded px-2 py-1 font-medium text-primary-600 transition-colors hover:bg-primary-50/25 dark:text-primary-400 dark:hover:bg-primary-900/20 surface-control"
                                  type="button"
                                  onClick={() => selectAllModelAllowlistItems(createModelAllowlistState)}>{t("admin.groups.modelAllowlist.selectAll")}</button>
                                <button className="rounded px-2 py-1 font-medium transition-colors hover:surface-hover surface-control surface-muted"
                                  type="button"
                                  onClick={() => invertModelAllowlistSelection(createModelAllowlistState)}>{t("admin.groups.modelAllowlist.invertSelection")}</button>
                              </div>
                            </div> : null}
                          <div className="max-h-64 space-y-2 overflow-y-auto p-2">
                            {createModelAllowlistLoading.value ? <p className="text-xs surface-muted">{t("admin.groups.modelAllowlist.loading")}</p> : createModelAllowlistState.items.length === 0 ? <p className="text-xs surface-muted">{t("admin.groups.modelAllowlist.empty")}</p> : null}
                            {vFor(createModelAllowlistState.items, (item, index) => (<div className="flex items-center gap-2 rounded border border-[var(--surface-edge)] surface-inset px-3 py-2" key={item.id}>
                                <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                                  type="checkbox"
                                  checked={chkChecked(item.selected, undefined, undefined)}
                                  onChange={($event: any) => { item.selected = chkNext(item.selected, undefined, $event.target.checked, undefined, undefined) as any }} />
                                <span className="min-w-0 flex-1 break-all text-sm surface-muted">
                                  {item.id}
                                  {" "}
                                  {item.id.includes('*') ? <span className="ml-1 rounded bg-primary-50/[0.15] px-1.5 py-0.5 text-[10px] font-medium text-primary-600 dark:bg-primary-900/30 dark:text-primary-400">{t("admin.groups.modelAllowlist.wildcardTag")}</span> : null}
                                </span>
                                <button className="rounded p-1 hover:surface-hover hover:text-gray-700 disabled:opacity-40 dark:hover:text-gray-200 surface-control surface-muted"
                                  type="button"
                                  disabled={index === 0}
                                  onClick={() => moveCreateModelAllowlistItem(index, index - 1)}><Icon name="arrowUp" size="sm" /></button>
                                <button className="rounded p-1 hover:surface-hover hover:text-gray-700 disabled:opacity-40 dark:hover:text-gray-200 surface-control surface-muted"
                                  type="button"
                                  disabled={index === createModelAllowlistState.items.length - 1}
                                  onClick={() => moveCreateModelAllowlistItem(index, index + 1)}><Icon name="arrowDown" size="sm" /></button>
                              </div>))}
                          </div>
                          <div className="border-t border-[var(--surface-edge)] px-3 py-2">
                            <div className="flex items-center gap-2">
                              <input className="min-w-0 flex-1 rounded border border-[var(--surface-edge)] surface-inset px-2 py-1.5 text-sm focus:border-primary-500 focus:outline-hidden surface-muted"
                                type="text"
                                placeholder={t('admin.groups.modelAllowlist.customPlaceholder')}
                                aria-label={t('admin.groups.modelAllowlist.customPlaceholder')}
                                onKeyDown={($event: any) => { if ($event.key !== "Enter") return; $event.preventDefault(); submitCreateAllowlistCustomEntry() }}
                                value={createAllowlistCustomEntry.value ?? ''}
                                onChange={($event: any) => { createAllowlistCustomEntry.value = $event.target.value }} />
                              <button className="rounded bg-primary-600 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-primary-700"
                                type="button"
                                onClick={submitCreateAllowlistCustomEntry}>{t("admin.groups.modelAllowlist.addCustom")}</button>
                            </div>
                            {createAllowlistCustomErrorKey.value ? <p className="mt-1 text-xs text-red-500">{t(createAllowlistCustomErrorKey.value)}</p> : null}
                          </div>
                        </div> : null}
                    </div>{supportsImagePricingPlatform(createForm.platform) ? <div className="border-t pt-4">
                        <label className="block mb-2 font-medium surface-muted">{t(imagePricingI18nKey(createForm.platform, "title"))}</label>
                        <p className="text-xs mb-3 surface-muted">{t(imagePricingI18nKey(createForm.platform, "description"))}</p>
                        <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                          <label className="flex items-center gap-2 text-sm surface-muted">
                            <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                              type="checkbox"
                              checked={chkChecked(createForm.allow_image_generation, undefined, undefined)}
                              onChange={($event: any) => { createForm.allow_image_generation = chkNext(createForm.allow_image_generation, undefined, $event.target.checked, undefined, undefined) as any }} />
                            {" "}
                            {t(imagePricingI18nKey(createForm.platform, "allowImageGeneration"))}
                          </label>
                          <label className="flex items-center gap-2 text-sm surface-muted">
                            <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                              type="checkbox"
                              checked={chkChecked(createForm.image_rate_independent, undefined, undefined)}
                              onChange={($event: any) => { createForm.image_rate_independent = chkNext(createForm.image_rate_independent, undefined, $event.target.checked, undefined, undefined) as any }} />
                            {" "}
                            {t(imagePricingI18nKey(createForm.platform, "independentMultiplier"))}
                          </label>
                          {createForm.allow_image_generation &&
                      (createForm.platform === 'composite' || createForm.platform === 'openai') ? <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                              <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                                type="checkbox"
                                checked={chkChecked(createForm.image_count_billing, undefined, undefined)}
                                onChange={($event: any) => { createForm.image_count_billing = chkNext(createForm.image_count_billing, undefined, $event.target.checked, undefined, undefined) as any }} />
                              {" "}
                              {t("admin.groups.imagePricing.perImageBilling")}
                            </label> : null}
                        </div>
                        {createForm.image_rate_independent ? <div className="mb-4">
                            <label className="input-label">{t(imagePricingI18nKey(createForm.platform, "imageMultiplier"))}</label>
                            <input className="input"
                              type="number"
                              step="0.0001"
                              min="0"
                              placeholder="1"
                              value={createForm.image_rate_multiplier ?? ''}
                              onChange={($event: any) => { createForm.image_rate_multiplier = toNumber($event.target.value) }} />
                          </div> : null}
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                          <div>
                            <label className="input-label">1K ($)</label>
                            <input className="input"
                              type="number"
                              step="0.001"
                              min="0"
                              placeholder={getImagePricePlaceholder(createForm.platform, 'image_price_1k')}
                              value={createForm.image_price_1k ?? ''}
                              onChange={($event: any) => { createForm.image_price_1k = toNumber($event.target.value) }} />
                          </div>
                          <div>
                            <label className="input-label">2K ($)</label>
                            <input className="input"
                              type="number"
                              step="0.001"
                              min="0"
                              placeholder={getImagePricePlaceholder(createForm.platform, 'image_price_2k')}
                              value={createForm.image_price_2k ?? ''}
                              onChange={($event: any) => { createForm.image_price_2k = toNumber($event.target.value) }} />
                          </div>
                          <div>
                            <label className="input-label">4K ($)</label>
                            <input className="input"
                              type="number"
                              step="0.001"
                              min="0"
                              placeholder={getImagePricePlaceholder(createForm.platform, 'image_price_4k')}
                              value={createForm.image_price_4k ?? ''}
                              onChange={($event: any) => { createForm.image_price_4k = toNumber($event.target.value) }} />
                          </div>
                          <div>
                            <label className="input-label">8K ($)</label>
                            <input className="input"
                              type="number"
                              step="0.001"
                              min="0"
                              placeholder={getImagePricePlaceholder(createForm.platform, 'image_price_8k')}
                              value={createForm.image_price_8k ?? ''}
                              onChange={($event: any) => { createForm.image_price_8k = toNumber($event.target.value) }} />
                          </div>
                        </div>
                        <p className="mt-3 text-xs surface-muted">{t(imagePricingI18nKey(createForm.platform, "modeHint"))}</p>
                        <div className="mt-2 rounded-lg surface-inset p-3 text-xs surface-muted">
                          <div className="mb-1 font-medium">{t(imagePricingI18nKey(createForm.platform, "basePricePreview"))}</div>
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            {vFor(createImageBasePricePreview.value, (item) => (<div key={item.label}>{item.label}{": "}{item.value}</div>))}
                          </div>
                          <p className="mt-2">{t("admin.groups.pricingReferenceHint")}</p>
                        </div>
                        {createForm.platform === 'gemini' && createForm.allow_image_generation && createForm.subscription_type !== 'subscription' ? <div className="mt-4 border-t border-dashed border-[var(--surface-edge)] pt-4">
                            <label className="flex items-center gap-2 text-sm font-medium surface-muted">
                              <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                                type="checkbox"
                                checked={chkChecked(createForm.allow_batch_image_generation, undefined, undefined)}
                                onChange={($event: any) => { createForm.allow_batch_image_generation = chkNext(createForm.allow_batch_image_generation, undefined, $event.target.checked, undefined, undefined) as any }} />
                              {" "}
                              {t("admin.groups.imagePricing.allowBatchImageGeneration")}
                            </label>
                            <p className="mt-2 text-xs surface-muted">{t("admin.groups.imagePricing.batchSectionHint")}</p>
                            {createForm.allow_batch_image_generation ? <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                                <div>
                                  <label className="input-label">{t("admin.groups.imagePricing.batchDiscountMultiplier")}</label>
                                  <input className="input"
                                    type="number"
                                    step="0.0001"
                                    min="0"
                                    placeholder="0.5"
                                    value={createForm.batch_image_discount_multiplier ?? ''}
                                    onChange={($event: any) => { createForm.batch_image_discount_multiplier = toNumber($event.target.value) }} />
                                </div>
                                <div>
                                  <label className="input-label">{t("admin.groups.imagePricing.batchHoldMultiplier")}</label>
                                  <input className="input"
                                    type="number"
                                    step="0.0001"
                                    min="0"
                                    placeholder="0.6"
                                    value={createForm.batch_image_hold_multiplier ?? ''}
                                    onChange={($event: any) => { createForm.batch_image_hold_multiplier = toNumber($event.target.value) }} />
                                </div>
                              </div> : null}
                          </div> : createForm.platform !== 'gemini' ? <p className="mt-4 border-t border-dashed border-[var(--surface-edge)] pt-4 text-xs surface-muted">{t("admin.groups.imagePricing.batchGeminiOnlyHint")}</p> : null}
                      </div> : null}{supportsVideoPricingPlatform(createForm.platform) ? <div className="border-t pt-4">
                        <label className="block mb-2 font-medium surface-muted">{t(videoPricingI18nKey("title"))}</label>
                        <p className="text-xs mb-3 surface-muted">{t(videoPricingI18nKey("description"))}</p>
                        <div className="mb-4">
                          <label className="flex items-center gap-2 text-sm surface-muted">
                            <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                              type="checkbox"
                              checked={chkChecked(createForm.video_rate_independent, undefined, undefined)}
                              onChange={($event: any) => { createForm.video_rate_independent = chkNext(createForm.video_rate_independent, undefined, $event.target.checked, undefined, undefined) as any }} />
                            {" "}
                            {t(videoPricingI18nKey("independentMultiplier"))}
                          </label>
                        </div>
                        {createForm.video_rate_independent ? <div className="mb-4">
                            <label className="input-label">{t(videoPricingI18nKey("videoMultiplier"))}</label>
                            <input className="input"
                              type="number"
                              step="0.0001"
                              min="0"
                              placeholder="1"
                              value={createForm.video_rate_multiplier ?? ''}
                              onChange={($event: any) => { createForm.video_rate_multiplier = toNumber($event.target.value) }} />
                          </div> : null}
                        <div className="grid grid-cols-3 gap-3">
                          <div>
                            <label className="input-label">480p ($/s)</label>
                            <input className="input"
                              type="number"
                              step="0.001"
                              min="0"
                              placeholder={getVideoPricePlaceholder(createForm.platform, 'video_price_480p')}
                              value={createForm.video_price_480p ?? ''}
                              onChange={($event: any) => { createForm.video_price_480p = toNumber($event.target.value) }} />
                          </div>
                          <div>
                            <label className="input-label">720p ($/s)</label>
                            <input className="input"
                              type="number"
                              step="0.001"
                              min="0"
                              placeholder={getVideoPricePlaceholder(createForm.platform, 'video_price_720p')}
                              value={createForm.video_price_720p ?? ''}
                              onChange={($event: any) => { createForm.video_price_720p = toNumber($event.target.value) }} />
                          </div>
                          <div>
                            <label className="input-label">1080p ($/s)</label>
                            <input className="input"
                              type="number"
                              step="0.001"
                              min="0"
                              placeholder={getVideoPricePlaceholder(createForm.platform, 'video_price_1080p')}
                              value={createForm.video_price_1080p ?? ''}
                              onChange={($event: any) => { createForm.video_price_1080p = toNumber($event.target.value) }} />
                          </div>
                        </div>
                        <div className="mt-4 border-t border-dashed border-[var(--surface-edge)] pt-4" data-testid="create-grok-video-model-prices">
                          <p className="text-sm font-medium surface-muted">{t("admin.groups.videoPricing.modelOverridesTitle")}</p>
                          <p className="mt-1 text-xs surface-muted">{t("admin.groups.videoPricing.modelOverridesDescription")}</p>
                          <div className="mt-3 space-y-3">
                            {vFor(videoModelPriceFamilyRows(createForm.video_model_prices), (family) => (<div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_repeat(3,minmax(0,7rem))] sm:items-end" key={family.key}>
                                <div className="min-w-0 pb-1 font-mono text-xs surface-muted">{family.label}</div>
                                {vFor(grokVideoPriceResolutions, (resolution) => (<label className="block" key={resolution.key}>
                                    <span className="mb-1 block text-xs surface-muted">{resolution.label}{" ($/s) "}</span>
                                    <input className="input"
                                      type="number"
                                      step="0.001"
                                      min="0"
                                      data-testid={`create-grok-video-price-${family.key}-${resolution.key}`}
                                      value={createForm.video_model_prices[family.key][resolution.key] ?? ''}
                                      onChange={($event: any) => { createForm.video_model_prices[family.key][resolution.key] = $event.target.value === '' ? null : toNumber($event.target.value) }} />
                                  </label>))}
                              </div>))}
                          </div>
                        </div>
                        <p className="mt-3 text-xs surface-muted">{t(videoPricingI18nKey("modeHint"))}</p>
                        <div className="mt-2 rounded-lg surface-inset p-3 text-xs surface-muted">
                          <div className="mb-1 font-medium">{t(videoPricingI18nKey("basePricePreview"))}</div>
                          <div className="grid grid-cols-3 gap-2">
                            {vFor(createVideoBasePricePreview.value, (item) => (<div key={item.label}>{item.label}{": "}{item.value}</div>))}
                          </div>
                          <p className="mt-2">{t("admin.groups.pricingReferenceHint")}</p>
                        </div>
                      </div> : null}{createForm.subscription_type === 'subscription' ? <div className="border-t pt-4">
                        <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                          <label className="flex items-center gap-2 text-sm surface-muted">
                            <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                              type="checkbox"
                              checked={chkChecked(createForm.peak_rate_enabled, undefined, undefined)}
                              onChange={($event: any) => { createForm.peak_rate_enabled = chkNext(createForm.peak_rate_enabled, undefined, $event.target.checked, undefined, undefined) as any }} />
                            <span>{t("admin.groups.peakRate.enable")}</span>
                          </label>
                        </div>
                        {createForm.peak_rate_enabled ? <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div>
                              <label className="input-label">{t("admin.groups.peakRate.peakStart")}</label>
                              <DateTimePicker className="input"
                                aria-label={t('admin.groups.peakRate.peakStart')}
                                type="time"
                                value={createForm.peak_start}
                                onChange={(v: any) => { createForm.peak_start = v }} />
                            </div>
                            <div>
                              <label className="input-label">{t("admin.groups.peakRate.peakEnd")}</label>
                              <DateTimePicker className="input"
                                aria-label={t('admin.groups.peakRate.peakEnd')}
                                type="time"
                                value={createForm.peak_end}
                                onChange={(v: any) => { createForm.peak_end = v }} />
                            </div>
                            <div>
                              <label className="input-label">{t("admin.groups.peakRate.peakMultiplier")}</label>
                              <input className="input"
                                type="number"
                                step="0.001"
                                min="0"
                                placeholder="1"
                                title={t('admin.groups.peakRate.multiplierHint')}
                                value={createForm.peak_rate_multiplier ?? ''}
                                onChange={($event: any) => { createForm.peak_rate_multiplier = toNumber($event.target.value) }} />
                            </div>
                          </div> : null}
                      </div> : null}{isProfitControlPlatform(createForm.platform) ? <div className="border-t pt-4">
                        <label className="flex items-center gap-2 text-sm surface-muted">
                          <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                            type="checkbox"
                            checked={chkChecked(createForm.profit_control_enabled, undefined, undefined)}
                            onChange={($event: any) => { createForm.profit_control_enabled = chkNext(createForm.profit_control_enabled, undefined, $event.target.checked, undefined, undefined) as any }} />
                          <span>{t("admin.groups.profitControl.enable")}</span>
                        </label>
                        <p className="mb-3 mt-1.5 text-xs surface-muted">
                          {createForm.profit_control_enabled
                      ? t("admin.groups.profitControl.enabledHint")
                      : t("admin.groups.profitControl.disabledHint")}
                        </p>
                        {createForm.profit_control_enabled ? <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <label className="input-label">{t("admin.groups.profitControl.minMargin")}</label>
                              <input className="input"
                                type="number"
                                step="0.1"
                                min="0"
                                max="99.99"
                                placeholder="0"
                                title={t('admin.groups.profitControl.minMarginHint')}
                                value={createForm.profit_min_margin_percent ?? ''}
                                onChange={($event: any) => { createForm.profit_min_margin_percent = toNumber($event.target.value) }} />
                            </div>
                            <div>
                              <label className="input-label">{t("admin.groups.profitControl.safetyBuffer")}</label>
                              <input className="input"
                                type="number"
                                step="0.1"
                                min="0"
                                max="99.99"
                                placeholder="0"
                                title={t('admin.groups.profitControl.safetyBufferHint')}
                                value={createForm.profit_safety_buffer_percent ?? ''}
                                onChange={($event: any) => { createForm.profit_safety_buffer_percent = toNumber($event.target.value) }} />
                            </div>
                          </div> : null}
                      </div> : null}{createForm.platform === 'antigravity' ? <div className="border-t pt-4">
                        <div className="mb-1.5 flex items-center gap-1">
                          <label className="text-sm font-medium surface-muted">{t("admin.groups.supportedScopes.title")}</label>
                          <HelpTooltip widthClass="w-72">
                            <p className="text-xs leading-relaxed surface-muted">{t("admin.groups.supportedScopes.tooltip")}</p>
                          </HelpTooltip>
                        </div>
                        <div className="space-y-2">
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500 dark:bg-dark-700"
                              type="checkbox"
                              checked={createForm.supported_model_scopes.includes('claude')}
                              onChange={() => toggleCreateScope('claude')} />
                            <span className="text-sm surface-muted">{t("admin.groups.supportedScopes.claude")}</span>
                          </label>
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500 dark:bg-dark-700"
                              type="checkbox"
                              checked={createForm.supported_model_scopes.includes('gemini_text')}
                              onChange={() => toggleCreateScope('gemini_text')} />
                            <span className="text-sm surface-muted">{t("admin.groups.supportedScopes.geminiText")}</span>
                          </label>
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500 dark:bg-dark-700"
                              type="checkbox"
                              checked={createForm.supported_model_scopes.includes('gemini_image')}
                              onChange={() => toggleCreateScope('gemini_image')} />
                            <span className="text-sm surface-muted">{t("admin.groups.supportedScopes.geminiImage")}</span>
                          </label>
                        </div>
                        <p className="mt-2 text-xs surface-muted">{t("admin.groups.supportedScopes.hint")}</p>
                      </div> : null}{createForm.platform === 'antigravity' ? <div className="border-t pt-4">
                        <div className="mb-1.5 flex items-center gap-1">
                          <label className="text-sm font-medium surface-muted">{t("admin.groups.mcpXml.title")}</label>
                          <HelpTooltip widthClass="w-72">
                            <p className="text-xs leading-relaxed surface-muted">{t("admin.groups.mcpXml.tooltip")}</p>
                          </HelpTooltip>
                        </div>
                        <div className="flex items-center gap-3">
                          <Toggle modelValue={createForm.mcp_xml_inject} onChange={(v: any) => { createForm.mcp_xml_inject = v }} />
                          <span className="text-sm surface-muted">
                            {createForm.mcp_xml_inject
                        ? t("admin.groups.mcpXml.enabled")
                        : t("admin.groups.mcpXml.disabled")}
                          </span>
                        </div>
                      </div> : null}{createForm.platform === 'anthropic' ? <div className="border-t pt-4">
                        <div className="mb-1.5 flex items-center gap-1">
                          <label className="text-sm font-medium surface-muted">{t("admin.groups.claudeCode.title")}</label>
                          <HelpTooltip widthClass="w-72">
                            <p className="text-xs leading-relaxed surface-muted">{t("admin.groups.claudeCode.tooltip")}</p>
                          </HelpTooltip>
                        </div>
                        <div className="flex items-center gap-3">
                          <Toggle modelValue={createForm.claude_code_only} onChange={(v: any) => { createForm.claude_code_only = v }} />
                          <span className="text-sm surface-muted">
                            {createForm.claude_code_only
                        ? t("admin.groups.claudeCode.enabled")
                        : t("admin.groups.claudeCode.disabled")}
                          </span>
                        </div>
                        {createForm.claude_code_only ? <div className="mt-3">
                            <label className="input-label">{t("admin.groups.claudeCode.fallbackGroup")}</label>
                            <Select options={fallbackGroupOptions.value}
                              placeholder={t('admin.groups.claudeCode.noFallback')}
                              value={createForm.fallback_group_id}
                              onChange={(v: any) => { createForm.fallback_group_id = v }} />
                            <p className="input-hint">{t("admin.groups.claudeCode.fallbackHint")}</p>
                          </div> : null}
                      </div> : null}{createForm.platform === 'openai' ? <div className="border-t border-[var(--surface-edge)] dark:border-dark-400 pt-4 mt-4">
                        <h4 className="text-sm font-medium mb-3 surface-muted">{t("admin.groups.webSearchPricing.title")}</h4>
                        <div>
                          <label className="input-label">{t("admin.groups.webSearchPricing.pricePerCall")}</label>
                          <input className="input"
                            type="number"
                            step="0.001"
                            min="0"
                            placeholder="0.01"
                            value={createForm.web_search_price_per_call ?? ''}
                            onChange={($event: any) => { createForm.web_search_price_per_call = toNumber($event.target.value) }} />
                          <p className="input-hint">{t("admin.groups.webSearchPricing.pricePerCallHint")}</p>
                          <div className="mt-2 rounded-lg surface-inset p-3 text-xs surface-muted">
                            {t("admin.groups.webSearchPricing.basePricePreview", {
                        price: createWebSearchBasePricePreview.value,
                      })}
                            {" "}
                            <p className="mt-2">{t("admin.groups.pricingReferenceHint")}</p>
                          </div>
                        </div>
                      </div> : null}<div className="border-t border-[var(--surface-edge)] pt-4 mt-4 dark:border-dark-400">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <h4 className="text-sm font-medium surface-muted">{t("admin.groups.modelPricing.title")}</h4>
                          <p className="mt-1 text-xs surface-muted">{t("admin.groups.modelPricing.description")}</p>
                        </div>
                        <button className="btn btn-secondary shrink-0 whitespace-nowrap"
                          type="button"
                          onClick={() => addGroupPricing(createForm.model_pricing)}><Icon className="mr-1" name="plus" size="sm" />{t("admin.groups.modelPricing.add")}</button>
                      </div>
                      <LongContextPolicyFields platform={createForm.platform}
                        value={createForm.billing_rate_policy}
                        onChange={(v: any) => { createForm.billing_rate_policy = { ...createForm.billing_rate_policy, ...v } }}
                        ref={__refSetter(createLongContextRef)} />
                      {createForm.platform !== 'composite' ? <label className="mt-3 flex items-start gap-2">
                          <input className="mt-0.5"
                            type="checkbox"
                            checked={chkChecked(createForm.long_context_pricing_enabled, undefined, undefined)}
                            onChange={($event: any) => { createForm.long_context_pricing_enabled = chkNext(createForm.long_context_pricing_enabled, undefined, $event.target.checked, undefined, undefined) as any }} />
                          <span>
                            <span className="block text-sm surface-muted">{t("admin.groups.modelPricing.longContext")}</span>
                            <span className="block text-xs surface-muted">{t("admin.groups.modelPricing.longContextHint")}</span>
                          </span>
                        </label> : null}
                      <div className="mt-3 space-y-2">
                        {vFor(createForm.model_pricing, (entry, index) => (<PricingEntryCard entry={entry}
                            platform={createForm.platform === 'composite' ? entry.platform : createForm.platform}
                            autoFillPricing={false}
                            splitNewModels={false}
                            onUpdate={($event: any) => updateGroupPricing(createForm, index, $event)}
                            onRemove={() => removeGroupPricing(createForm, index)}
                            key={index}
                            sellingRates={<Fragment><GroupModelRateFields models={entry.models}
                                platform={createForm.platform === 'composite' ? (entry.platform || 'composite') : createForm.platform}
                                selectablePlatform={createForm.platform === 'composite'}
                                idPrefix={`create-model-rate-${index}`}
                                onPlatformChange={($event: any) => entry.platform = $event}
                                onRateOnly={() => createForm.model_pricing.splice(index, 1)}
                                value={createForm.billing_rate_policy}
                                onChange={(v: any) => { createForm.billing_rate_policy = { ...createForm.billing_rate_policy, ...v } }} /></Fragment>} />))}
                        <BillingRatePolicyFields platform={createForm.platform}
                          showPlatforms={false}
                          cardModelKeys={modelRateCardKeys(createForm.model_pricing, createForm.platform)}
                          idPrefix="create-model-billing-rate"
                          value={createForm.billing_rate_policy}
                          onChange={(v: any) => { createForm.billing_rate_policy = { ...createForm.billing_rate_policy, ...v } }}
                          ref={__refSetter(createModelBillingRatePolicyRef)} />
                      </div>
                    </div>{['gemini', 'grok'].includes(createForm.platform) ? <div className="border-t border-[var(--surface-edge)] dark:border-dark-400 pt-4 mt-4">
                        <h4 className="text-sm font-medium mb-1 surface-muted">{t(createForm.platform === "gemini" ? "admin.groups.geminiGroundingPricing.title" : "admin.groups.explicitPricing.title")}</h4>
                        <p className="text-xs mb-3 surface-muted">{t(createForm.platform === "gemini" ? "admin.groups.geminiGroundingPricing.description" : "admin.groups.explicitPricing.description")}</p>
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                          <div>
                            <label className="input-label">{t(createForm.platform === "gemini" ? "admin.groups.geminiGroundingPricing.price" : "admin.groups.explicitPricing.searchPricePer1k")}</label>
                            <input className="input"
                              type="number"
                              step="0.000001"
                              min="0"
                              placeholder={t('admin.groups.explicitPricing.pricePlaceholder')}
                              data-testid="create-search-price"
                              value={createForm.search_price_per_1k ?? ''}
                              onChange={($event: any) => { createForm.search_price_per_1k = toNumber($event.target.value) }} />
                          </div>
                          {createForm.platform === 'grok' ? <div>
                            <label className="input-label">{t("admin.groups.voicePricing.audioRealtimePerMin")}</label>
                            <input className="input"
                              type="number"
                              step="0.000001"
                              min="0"
                              placeholder={t('admin.groups.voicePricing.pricePlaceholder')}
                              data-testid="create-audio-realtime-price"
                              value={createForm.audio_realtime_price_per_min ?? ''}
                              onChange={($event: any) => { createForm.audio_realtime_price_per_min = toNumber($event.target.value) }} />
                          </div> : null}
                          {createForm.platform === 'grok' ? <div>
                            <label className="input-label">{t("admin.groups.voicePricing.audioTtsPerMillionChars")}</label>
                            <input className="input"
                              type="number"
                              step="0.000001"
                              min="0"
                              placeholder={t('admin.groups.voicePricing.pricePlaceholder')}
                              data-testid="create-audio-tts-price"
                              value={createForm.audio_tts_price_per_million_chars ?? ''}
                              onChange={($event: any) => { createForm.audio_tts_price_per_million_chars = toNumber($event.target.value) }} />
                          </div> : null}
                          {createForm.platform === 'grok' ? <div>
                            <label className="input-label">{t("admin.groups.voicePricing.audioSttPerHour")}</label>
                            <input className="input"
                              type="number"
                              step="0.000001"
                              min="0"
                              placeholder={t('admin.groups.voicePricing.pricePlaceholder')}
                              data-testid="create-audio-stt-price"
                              value={createForm.audio_stt_price_per_hour ?? ''}
                              onChange={($event: any) => { createForm.audio_stt_price_per_hour = toNumber($event.target.value) }} />
                          </div> : null}
                        </div>
                      </div> : null}{supportsGroupOpenAIFast(createForm.platform) ? <div className="border-t border-[var(--surface-edge)] dark:border-dark-400 pt-4 mt-4">
                        <h4 className="text-sm font-medium mb-3 surface-muted">{t("admin.groups.openaiFast.title")}</h4>
                        <div className="flex items-center justify-between gap-4">
                          <label className="text-sm surface-muted">{t("admin.groups.openaiFast.force")}</label>
                          <Toggle aria-label={t('admin.groups.openaiFast.force')}
                            data-testid="create-force-openai-fast"
                            modelValue={createForm.force_openai_fast}
                            onChange={(v: any) => { createForm.force_openai_fast = v }} />
                        </div>
                        <p className="text-xs mt-1 surface-muted">{t("admin.groups.openaiFast.hint")}</p>
                        <div className="flex items-center justify-between gap-4 mt-4">
                          <label className="text-sm surface-muted">{t("admin.groups.openaiFast.forceUltrafast")}</label>
                          <Toggle data-testid="create-force-openai-ultrafast"
                            aria-label={t('admin.groups.openaiFast.forceUltrafast')}
                            modelValue={createForm.force_openai_ultrafast}
                            onChange={(v: any) => { createForm.force_openai_ultrafast = v }} />
                        </div>
                        <p className="text-xs mt-1 surface-muted">{t("admin.groups.openaiFast.ultrafastHint")}</p>
                        <div className="flex items-center justify-between gap-4 mt-4">
                          <label className="text-sm surface-muted">{t("admin.groups.openaiFast.free")}</label>
                          <Toggle aria-label={t('admin.groups.openaiFast.free')}
                            data-testid="create-free-openai-fast"
                            modelValue={createForm.free_openai_fast}
                            onChange={(v: any) => { createForm.free_openai_fast = v }} />
                        </div>
                        <p className="text-xs mt-1 surface-muted">{t("admin.groups.openaiFast.freeHint")}</p>
                      </div> : null}{supportsLivePlatform(createForm.platform) ? <div className="border-t border-[var(--surface-edge)] dark:border-dark-400 pt-4 mt-4">
                        <h4 className="text-sm font-medium mb-3 surface-muted">{t("admin.groups.openaiLive.title")}</h4>
                        <div className="flex items-center justify-between">
                          <label className="text-sm surface-muted">{t("admin.groups.openaiLive.allow")}</label>
                          <Toggle modelValue={!!createForm.allow_live} onChange={() => toggleLive('create')} />
                        </div>
                        <p className="text-xs mt-1 surface-muted">{t("admin.groups.openaiLive.hint")}</p>
                      </div> : null}{supportsMessagesDispatchPlatform(createForm.platform) ? <div className="border-t border-[var(--surface-edge)] dark:border-dark-400 pt-4 mt-4">
                        <h4 className="text-sm font-medium mb-3 surface-muted">{t("admin.groups.openaiMessages.title")}</h4>
                        <div className="flex items-center justify-between">
                          <label className="text-sm surface-muted">{t("admin.groups.openaiMessages.allowDispatch")}</label>
                          <Toggle modelValue={createForm.allow_messages_dispatch} onChange={(v: any) => { createForm.allow_messages_dispatch = v }} />
                        </div>
                        <p className="text-xs mt-1 surface-muted">{t("admin.groups.openaiMessages.allowDispatchHint")}</p>
                        {createForm.platform === 'openai' &&
                    createForm.allow_messages_dispatch ? <div className="mt-3">
                            <div className="relative overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-inset shadow-sm">
                              <div className="border-b border-[var(--surface-edge)] surface-inset px-4 py-3">
                                <div className="flex items-center gap-2">
                                  <div className="h-2 w-2 rounded-full bg-blue-500"></div>
                                  <label className="text-sm font-medium text-gray-900 dark:text-white">{t("admin.groups.openaiMessages.familyMappingTitle")}</label>
                                </div>
                                <p className="mt-1 text-xs surface-muted">{t("admin.groups.openaiMessages.familyMappingHint")}</p>
                              </div>
                              <div className="p-4">
                                <div className="grid gap-4 md:grid-cols-3">
                                  <div>
                                    <label className="input-label">{t("admin.groups.openaiMessages.opusModel")}</label>
                                    <input className="input"
                                      type="text"
                                      placeholder={t('admin.groups.openaiMessages.opusModelPlaceholder')}
                                      value={createForm.opus_mapped_model ?? ''}
                                      onChange={($event: any) => { createForm.opus_mapped_model = $event.target.value }} />
                                  </div>
                                  <div>
                                    <label className="input-label">{t("admin.groups.openaiMessages.sonnetModel")}</label>
                                    <input className="input"
                                      type="text"
                                      placeholder={t('admin.groups.openaiMessages.sonnetModelPlaceholder')}
                                      value={createForm.sonnet_mapped_model ?? ''}
                                      onChange={($event: any) => { createForm.sonnet_mapped_model = $event.target.value }} />
                                  </div>
                                  <div>
                                    <label className="input-label">{t("admin.groups.openaiMessages.haikuModel")}</label>
                                    <input className="input"
                                      type="text"
                                      placeholder={t('admin.groups.openaiMessages.haikuModelPlaceholder')}
                                      value={createForm.haiku_mapped_model ?? ''}
                                      onChange={($event: any) => { createForm.haiku_mapped_model = $event.target.value }} />
                                  </div>
                                </div>
                              </div>
                            </div>
                            <div className="mt-5 relative overflow-hidden rounded-lg border border-primary-200 surface-inset shadow-sm dark:border-primary-900/50">
                              <div className="border-b border-primary-100 bg-primary-50/80 px-4 py-3 dark:border-primary-900/40 dark:bg-primary-900/20">
                                <div className="flex items-start justify-between gap-3">
                                  <div>
                                    <div className="flex items-center gap-2">
                                      <div className="h-2 w-2 rounded-full bg-primary-500"></div>
                                      <label className="text-sm font-medium text-primary-900 dark:text-primary-100">{t("admin.groups.openaiMessages.exactMappingTitle")}</label>
                                    </div>
                                    <p className="mt-1 text-xs text-primary-600/90 dark:text-primary-400/90">{t("admin.groups.openaiMessages.exactMappingHint")}</p>
                                  </div>
                                </div>
                              </div>
                              <div className="p-4 surface-inset">
                                {createForm.exact_model_mappings.length === 0 ? <div className="flex items-center justify-between gap-3 rounded-lg border-2 border-dashed border-primary-200 surface-inset px-5 py-4 text-sm text-primary-700 transition-colors hover:border-primary-300 dark:border-primary-900/40 dark:text-primary-300 dark:hover:border-primary-800">
                                    <span>{t("admin.groups.openaiMessages.noExactMappings")}</span>
                                    <button className="flex items-center gap-1.5 text-sm font-medium text-primary-600 transition-colors hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300 surface-control"
                                      type="button"
                                      onClick={addCreateMessagesDispatchMapping}><Icon name="plus" size="sm" />{" "}{t("admin.groups.openaiMessages.addExactMapping")}</button>
                                  </div> : <div className="space-y-3">
                                    {vFor(createForm.exact_model_mappings, (row) => (<div className="group relative rounded-lg border border-[var(--surface-edge)] surface-inset p-4 shadow-sm transition-all hover:border-primary-300 hover:shadow-md dark:hover:border-primary-700"
                                        key={getCreateMessagesDispatchRowKey(row)}>
                                        <div className="flex items-center gap-4">
                                          <div className="grid flex-1 gap-4 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:items-start">
                                            <div>
                                              <label className="input-label">{t("admin.groups.openaiMessages.claudeModel")}</label>
                                              <input className="input"
                                                type="text"
                                                placeholder={t(
                                      'admin.groups.openaiMessages.claudeModelPlaceholder',
                                    )}
                                                value={row.claude_model ?? ''}
                                                onChange={($event: any) => { row.claude_model = $event.target.value }} />
                                            </div>
                                            <div className="hidden md:flex md:justify-center md:pt-7 text-primary-300 dark:text-primary-700">
                                              <Icon className="transition-transform group-hover:translate-x-1" name="arrowRight" size="sm" />
                                            </div>
                                            <div>
                                              <label className="input-label">{t("admin.groups.openaiMessages.targetModel")}</label>
                                              <input className="input"
                                                type="text"
                                                placeholder={t(
                                      'admin.groups.openaiMessages.targetModelPlaceholder',
                                    )}
                                                value={row.target_model ?? ''}
                                                onChange={($event: any) => { row.target_model = $event.target.value }} />
                                            </div>
                                          </div>
                                          <button className="mt-6 flex h-9 w-9 items-center justify-center rounded-lg transition-colors hover:bg-red-50/25 hover:text-red-500 dark:hover:bg-red-900/20 dark:hover:text-red-400 surface-control surface-muted"
                                            type="button"
                                            onClick={() => removeCreateMessagesDispatchMapping(row)}
                                            title={t('admin.groups.openaiMessages.removeExactMapping')}><Icon name="trash" size="sm" /></button>
                                        </div>
                                      </div>))}
                                    <button className="flex w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-[var(--surface-edge)] py-3 text-sm font-medium transition-all hover:border-primary-300 hover:bg-primary-50/50 hover:text-primary-600 dark:hover:border-primary-800 dark:hover:bg-primary-900/20 dark:hover:text-primary-400 surface-control surface-muted"
                                      type="button"
                                      onClick={addCreateMessagesDispatchMapping}><Icon name="plus" size="sm" />{" "}{t("admin.groups.openaiMessages.addExactMapping")}</button>
                                  </div>}
                              </div>
                            </div>
                          </div> : null}
                      </div> : null}{['openai', 'antigravity', 'anthropic', 'gemini'].includes(
                    createForm.platform,
                  ) ? <div className="border-t border-[var(--surface-edge)] dark:border-dark-400 pt-4 mt-4 space-y-4">
                        <h4 className="text-sm font-medium mb-3 surface-muted">{t("admin.groups.accountFilters.title")}</h4>
                        <div className="flex items-center justify-between">
                          <div>
                            <label className="text-sm surface-muted">{t("admin.groups.accountFilters.oauthOnly")}</label>
                            <p className="text-xs mt-0.5 surface-muted">
                              {createForm.require_oauth_only
                          ? t("admin.groups.accountFilters.oauthOnlyEnabled")
                          : t("admin.groups.accountFilters.disabled")}
                            </p>
                          </div>
                          <Toggle aria-label={t('admin.groups.accountFilters.oauthOnly')}
                            modelValue={createForm.require_oauth_only}
                            onChange={(v: any) => { createForm.require_oauth_only = v }} />
                        </div>
                        <div className="flex items-center justify-between">
                          <div>
                            <label className="text-sm surface-muted">{t("admin.groups.accountFilters.privacySetOnly")}</label>
                            <p className="text-xs mt-0.5 surface-muted">
                              {createForm.require_privacy_set
                          ? t("admin.groups.accountFilters.privacySetOnlyEnabled")
                          : t("admin.groups.accountFilters.disabled")}
                            </p>
                          </div>
                          <Toggle aria-label={t('admin.groups.accountFilters.privacySetOnly')}
                            modelValue={createForm.require_privacy_set}
                            onChange={(v: any) => { createForm.require_privacy_set = v }} />
                        </div>
                      </div> : null}{['anthropic', 'antigravity'].includes(createForm.platform) &&
                  createForm.subscription_type !== 'subscription' ? <div className="border-t pt-4">
                        <label className="input-label">{t("admin.groups.invalidRequestFallback.title")}</label>
                        <Select options={invalidRequestFallbackOptions.value}
                          placeholder={t('admin.groups.invalidRequestFallback.noFallback')}
                          value={createForm.fallback_group_id_on_invalid_request}
                          onChange={(v: any) => { createForm.fallback_group_id_on_invalid_request = v }} />
                        <p className="input-hint">{t("admin.groups.invalidRequestFallback.hint")}</p>
                      </div> : null}{createForm.platform === 'anthropic' ? <div className="border-t pt-4">
                        <div className="mb-1.5 flex items-center gap-1">
                          <label className="text-sm font-medium surface-muted">{t("admin.groups.modelRouting.title")}</label>
                          <HelpTooltip widthClass="w-80">
                            <p className="text-xs leading-relaxed surface-muted">{t("admin.groups.modelRouting.tooltip")}</p>
                          </HelpTooltip>
                        </div>
                        <div className="flex items-center gap-3 mb-3">
                          <Toggle aria-label={t('admin.groups.modelRouting.title')} modelValue={createForm.model_routing_enabled} onChange={(v: any) => { createForm.model_routing_enabled = v }} />
                          <span className="text-sm surface-muted">
                            {createForm.model_routing_enabled
                        ? t("admin.groups.modelRouting.enabled")
                        : t("admin.groups.modelRouting.disabled")}
                          </span>
                        </div>
                        {!createForm.model_routing_enabled ? <p className="text-xs mb-3 surface-muted">{t("admin.groups.modelRouting.disabledHint")}</p> : <p className="text-xs mb-3 surface-muted">{t("admin.groups.modelRouting.noRulesHint")}</p>}
                        {createForm.model_routing_enabled ? <div className="space-y-3">
                            {vFor(createModelRoutingRules.value, (rule) => (<div className="rounded-lg border border-[var(--surface-edge)] p-3" key={getCreateRuleRenderKey(rule)}>
                                <div className="flex items-start gap-3">
                                  <div className="flex-1 space-y-2">
                                    <div>
                                      <label className="input-label text-xs">{t("admin.groups.modelRouting.modelPattern")}</label>
                                      <input className="input text-sm"
                                        type="text"
                                        placeholder={t('admin.groups.modelRouting.modelPatternPlaceholder')}
                                        aria-label={t('admin.groups.modelRouting.modelPattern')}
                                        value={rule.pattern ?? ''}
                                        onChange={($event: any) => { rule.pattern = $event.target.value }} />
                                    </div>
                                    <div>
                                      <label className="input-label text-xs">{t("admin.groups.modelRouting.accounts")}</label>
                                      {rule.accounts.length > 0 ? <div className="flex flex-wrap gap-1.5 mb-2">
                                          {vFor(rule.accounts, (account) => (<span className="inline-flex items-center gap-1 rounded-md bg-primary-100/[0.15] px-2.5 py-1 text-xs font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-300"
                                              key={account.id}>
                                              {account.name}
                                              {" "}
                                              <button className="ml-0.5 text-primary-500 hover:text-primary-700 dark:hover:text-primary-200 surface-control"
                                                type="button"
                                                onClick={() => removeSelectedAccount(rule, account.id)}><Icon name="x" size="xs" /></button>
                                            </span>))}
                                        </div> : null}
                                      <div className="relative account-search-container">
                                        <input className="input text-sm"
                                          type="text"
                                          placeholder={t(
                                  'admin.groups.modelRouting.searchAccountPlaceholder',
                                )}
                                          aria-label={t('admin.groups.modelRouting.searchAccountPlaceholder')}
                                          onInput={($event: any) => searchAccountsByRule(rule, false, $event.target.value)}
                                          onFocus={() => onAccountSearchFocus(rule)}
                                          value={accountSearchKeyword.value[getCreateRuleSearchKey(rule)] ?? ''}
                                          onChange={($event: any) => { accountSearchKeyword.value[getCreateRuleSearchKey(rule)] = $event.target.value }} />
                                        {showAccountDropdown.value[getCreateRuleSearchKey(rule)] &&
                                accountSearchResults.value[getCreateRuleSearchKey(rule)]
                                  ?.length > 0 ? <div className="absolute z-50 mt-1 max-h-48 w-full space-y-0.5 overflow-auto border p-1 shadow-lg border-[var(--surface-edge)] surface-panel">
                                            {vFor(accountSearchResults.value[
                                  getCreateRuleSearchKey(rule)
                                ], (account) => (<button className={cls("w-full rounded-[var(--surface-radius-item)] px-3 py-2 text-left text-sm hover:surface-hover surface-control", {
                                  'opacity-50': rule.accounts.some(
                                    (a) => a.id === account.id,
                                  ),
                                })}
                                                type="button"
                                                onClick={() => selectAccount(rule, account)}
                                                disabled={rule.accounts.some((a) => a.id === account.id)}
                                                key={account.id}>
                                                <span>{account.name}</span>
                                                <span className="ml-2 text-xs surface-muted">#{account.id}</span>
                                              </button>))}
                                          </div> : null}
                                      </div>
                                      <p className="text-xs mt-1 surface-muted">{t("admin.groups.modelRouting.accountsHint")}</p>
                                    </div>
                                  </div>
                                  <button className="mt-5 p-1.5 hover:text-red-500 transition-colors surface-control surface-muted"
                                    type="button"
                                    onClick={() => removeCreateRoutingRule(rule)}
                                    title={t('admin.groups.modelRouting.removeRule')}><Icon name="trash" size="sm" /></button>
                                </div>
                              </div>))}
                          </div> : null}
                        {createForm.model_routing_enabled ? <button className="mt-3 flex items-center gap-1.5 text-sm text-primary-600 hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300 surface-control"
                            type="button"
                            onClick={addCreateRoutingRule}><Icon name="plus" size="sm" />{" "}{t("admin.groups.modelRouting.addRule")}</button> : null}
                      </div> : null}</Fragment> : null}
              </form>
            </BaseDialog>
      <BaseDialog open={showEditModal.value}
              title={t('admin.groups.editGroup')}
              width="wide"
              onClose={closeEditModal}
              footer={<Fragment><div className="flex justify-end gap-3 pt-4">
                  <button className="btn btn-secondary" onClick={closeEditModal} type="button">{t("common.cancel")}</button>
                  <button className="btn btn-primary"
                    type="submit"
                    form="edit-group-form"
                    disabled={submitting.value}
                    data-tour="group-form-submit">
                    {submitting.value ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg> : null}
                    {submitting.value ? t("admin.groups.updating") : t("common.update")}
                  </button>
                </div></Fragment>}>
              {editingGroup.value ? <form className="space-y-5"
                  id="edit-group-form"
                  onSubmit={($event: any) => { $event.preventDefault(); handleUpdateGroup() }}>
                  <div>
                    <GroupI18nField label={t('admin.groups.form.name')}
                      field="name"
                      required
                      aria-label={t('admin.groups.form.name')}
                      data-tour="edit-group-form-name"
                      value={editForm.name}
                      onChange={(v: any) => { editForm.name = v }}
                      i18n={editForm.i18n}
                      onI18nChange={(v: any) => { editForm.i18n = v }} />
                  </div>
                  <div>
                    <GroupI18nField label={t('admin.groups.form.description')}
                      field="description"
                      multiline
                      rows={3}
                      value={editForm.description}
                      onChange={(v: any) => { editForm.description = v }}
                      i18n={editForm.i18n}
                      onI18nChange={(v: any) => { editForm.i18n = v }} />
                  </div>
                  <div>
                    <label className="input-label">{t("admin.groups.form.platform")}</label>
                    <Select options={platformOptions.value}
                      disabled={true}
                      data-tour="group-form-platform"
                      value={editForm.platform}
                      onChange={(v: any) => { editForm.platform = v }} />
                    <p className="input-hint">{t("admin.groups.platformNotEditable")}</p>
                  </div>
                  {!authStore.isSimpleMode ? <Fragment>{copyAccountsGroupOptionsForEdit.value.length > 0 ? <div>
                          <div className="mb-1.5 flex items-center gap-1">
                            <label className="text-sm font-medium surface-muted">{t("admin.groups.copyAccounts.title")}</label>
                            <HelpTooltip widthClass="w-72">
                              <p className="text-xs leading-relaxed surface-muted">{t("admin.groups.copyAccounts.tooltipEdit")}</p>
                            </HelpTooltip>
                          </div>
                          {editForm.copy_accounts_from_group_ids.length > 0 ? <div className="flex flex-wrap gap-1.5 mb-2">
                              {vFor(editForm.copy_accounts_from_group_ids, (groupId) => (<span className="inline-flex items-center gap-1 rounded-md bg-primary-100/[0.15] px-2.5 py-1 text-xs font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-300"
                                  key={groupId}>
                                  {copyAccountsGroupOptionsForEdit.value.find((o) => o.value === groupId)
                        ?.label || `#${groupId}`}
                                  {" "}
                                  <button className="ml-0.5 text-primary-500 hover:text-primary-700 dark:hover:text-primary-200 surface-control"
                                    type="button"
                                    onClick={() => editForm.copy_accounts_from_group_ids =
                          editForm.copy_accounts_from_group_ids.filter(
                            (id) => id !== groupId,
                          )}><Icon name="x" size="xs" /></button>
                                </span>))}
                            </div> : null}
                          <Select value={''}
                            onChange={value => { const val = Number(value); if (val && !editForm.copy_accounts_from_group_ids.includes(val)) { editForm.copy_accounts_from_group_ids.push(val); } }}
                            searchable={false}
                            options={[{ value: '', label: t('admin.groups.copyAccounts.selectPlaceholder') }, ...copyAccountsGroupOptionsForEdit.value.map(opt => ({ value: opt.value, label: opt.label, disabled: editForm.copy_accounts_from_group_ids.includes(opt.value) }))]} />
                          <p className="input-hint">{t("admin.groups.copyAccounts.hintEdit")}</p>
                        </div> : null}<div>
                        <label className="input-label">{t("admin.groups.form.rateMultiplier")}</label>
                        <input className="input"
                          type="number"
                          step="0.001"
                          min="0.001"
                          required
                          data-tour="group-form-multiplier"
                          value={editForm.rate_multiplier ?? ''}
                          onChange={($event: any) => { editForm.rate_multiplier = toNumber($event.target.value) }} />
                      </div><BillingRatePolicyFields platform={editForm.platform}
                        showModels={false}
                        idPrefix="edit-billing-rate"
                        value={editForm.billing_rate_policy}
                        onChange={(v: any) => { editForm.billing_rate_policy = { ...editForm.billing_rate_policy, ...v } }}
                        ref={__refSetter(editBillingRatePolicyRef)} /><div>
                        <label className="input-label">{t("admin.groups.form.rpmLimit")}</label>
                        <input className="input"
                          type="number"
                          min="0"
                          step="1"
                          placeholder={t('admin.groups.form.rpmLimitPlaceholder')}
                          value={editForm.rpm_limit ?? ''}
                          onChange={($event: any) => { editForm.rpm_limit = toNumber($event.target.value) }} />
                        <p className="input-hint">{t("admin.groups.form.rpmLimitHint")}</p>
                      </div>{supportsReasoningEffortPolicyPlatform(editForm.platform) ? <ReasoningEffortPolicyFields idPrefix="edit-group-reasoning"
                          platform={editForm.platform}
                          maxEffort={editForm.max_reasoning_effort}
                          overLimit={editForm.max_reasoning_effort_over_limit}
                          mappings={editForm.reasoning_effort_mappings}
                          onMaxEffortChange={(v: any) => { editForm.max_reasoning_effort = v }}
                          onOverLimitChange={(v: any) => { editForm.max_reasoning_effort_over_limit = v }}
                          onMappingsChange={(v: any) => { editForm.reasoning_effort_mappings = v }}
                          ref={__refSetter(editReasoningEffortPolicyRef)} /> : null}<div>
                        <div className="mb-1.5 flex items-center gap-1">
                          <label className="text-sm font-medium surface-muted">{t("admin.groups.form.exclusive")}</label>
                          <HelpTooltip widthClass="w-72">
                            <p className="mb-2 text-xs font-medium">{t("admin.groups.exclusiveTooltip.title")}</p>
                            <p className="mb-2 text-xs leading-relaxed surface-muted">{t("admin.groups.exclusiveTooltip.description")}</p>
                            <div className="rounded-[var(--surface-radius-item)] surface-inset p-2">
                              <p className="text-xs leading-relaxed surface-muted">
                                <span className="inline-flex items-center gap-1 text-primary-400"><Icon name="lightbulb" size="xs" />{" "}{t("admin.groups.exclusiveTooltip.example")}</span>
                                {" "}
                                {t("admin.groups.exclusiveTooltip.exampleContent")}
                              </p>
                            </div>
                          </HelpTooltip>
                        </div>
                        <div className="flex items-center gap-3">
                          <Toggle aria-label={t('admin.groups.form.exclusive')}
                            modelValue={editForm.is_exclusive}
                            onChange={(v: any) => { editForm.is_exclusive = v }} />
                          <span className="text-sm surface-muted">
                            {editForm.is_exclusive
                        ? t("admin.groups.exclusive")
                        : t("admin.groups.public")}
                          </span>
                        </div>
                      </div><div>
                        <label className="input-label">{t("admin.groups.form.status")}</label>
                        <Select options={editStatusOptions.value} value={editForm.status} onChange={(v: any) => { editForm.status = v }} />
                      </div><div className="mt-4 border-t pt-4">
                        <div>
                          <label className="input-label">{t("admin.groups.subscription.type")}</label>
                          <Select options={subscriptionTypeOptions.value}
                            disabled={true}
                            value={editForm.subscription_type}
                            ariaLabel={t('admin.groups.subscription.type')}
                            onChange={(v: any) => { editForm.subscription_type = v }} />
                          <p className="input-hint">{t("admin.groups.subscription.typeNotEditable")}</p>
                        </div>
                        {editForm.subscription_type === 'subscription' ? <div className="space-y-4 border-l-2 border-primary-200 pl-4 dark:border-primary-800">
                            <div>
                              <label className="input-label">{t("admin.groups.subscription.dailyLimit")}</label>
                              <input className="input"
                                type="number"
                                step="0.01"
                                min="0"
                                placeholder={t('admin.groups.subscription.noLimit')}
                                value={editForm.daily_limit_usd ?? ''}
                                aria-label={t('admin.groups.subscription.dailyLimit')}
                                onChange={($event: any) => { editForm.daily_limit_usd = toNumber($event.target.value) }} />
                            </div>
                            <div>
                              <label className="input-label">{t("admin.groups.subscription.weeklyLimit")}</label>
                              <input className="input"
                                type="number"
                                step="0.01"
                                min="0"
                                placeholder={t('admin.groups.subscription.noLimit')}
                                value={editForm.weekly_limit_usd ?? ''}
                                aria-label={t('admin.groups.subscription.weeklyLimit')}
                                onChange={($event: any) => { editForm.weekly_limit_usd = toNumber($event.target.value) }} />
                            </div>
                            <div>
                              <label className="input-label">{t("admin.groups.subscription.monthlyLimit")}</label>
                              <input className="input"
                                type="number"
                                step="0.01"
                                min="0"
                                placeholder={t('admin.groups.subscription.noLimit')}
                                value={editForm.monthly_limit_usd ?? ''}
                                onChange={($event: any) => { editForm.monthly_limit_usd = toNumber($event.target.value) }} />
                            </div>
                            <div>
                              <label className="input-label">{t("admin.groups.subscription.fiveHourLimit")}</label>
                              <input className="input"
                                type="number"
                                step="0.01"
                                min="0"
                                placeholder={t('admin.groups.subscription.noLimit')}
                                value={editForm.five_hour_limit_usd ?? ''}
                                onChange={($event: any) => { editForm.five_hour_limit_usd = toNumber($event.target.value) }} />
                            </div>
                            {editForm.platform === 'openai' ? <div className="space-y-3 rounded-lg border border-[var(--surface-edge)] surface-inset p-3">
                                <div>
                                  <label className="input-label">{t("admin.groups.subscription.quotaFollowReset.source")}</label>
                                  <Select data-testid="edit-quota-reset-source"
                                    options={editQuotaResetSourceOptions.value}
                                    disabled={quotaResetSourcesLoading.value}
                                    searchable
                                    searchPlaceholder={t('admin.groups.subscription.quotaFollowReset.searchSource')}
                                    emptyText={t('admin.groups.subscription.quotaFollowReset.noSources')}
                                    value={editForm.quota_reset_source_account_id}
                                    onChange={(v: any) => { editForm.quota_reset_source_account_id = v }} />
                                  <p className="input-hint">{t("admin.groups.subscription.quotaFollowReset.hint")}</p>
                                  {editingGroup.value?.quota_reset_source_status === 'invalid' && editForm.quota_reset_source_account_id === editingGroup.value.quota_reset_source_account_id ? <p className="mt-2 text-xs text-red-600 dark:text-red-400">
                                      {t("admin.groups.subscription.quotaFollowReset.invalidSource", {
                            name: editingGroup.value.quota_reset_source_account_name || `#${editingGroup.value.quota_reset_source_account_id}`,
                            id: editingGroup.value.quota_reset_source_account_id,
                          })}
                                    </p> : editForm.quota_reset_source_account_id === editingGroup.value?.quota_reset_source_account_id && editingGroup.value?.quota_reset_source_status === 'waiting' ? <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">{t("admin.groups.subscription.quotaFollowReset.waitingBaseline")}</p> : editForm.quota_reset_source_account_id === editingGroup.value?.quota_reset_source_account_id && editingGroup.value?.quota_reset_source_reset_at ? <p className="mt-2 text-xs surface-muted">
                                      {t("admin.groups.subscription.quotaFollowReset.currentBaseline", {
                            time: formatQuotaResetTime(editingGroup.value.quota_reset_source_reset_at),
                          })}
                                    </p> : null}
                                </div>
                                <label className="flex items-start gap-2 text-sm surface-muted">
                                  <input className="mt-0.5 h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500 dark:bg-dark-700"
                                    data-testid="edit-quota-reset-monthly"
                                    type="checkbox"
                                    disabled={!canIncludeMonthlyReset(editForm)}
                                    checked={chkChecked(editForm.quota_reset_include_monthly, undefined, undefined)}
                                    onChange={($event: any) => { editForm.quota_reset_include_monthly = chkNext(editForm.quota_reset_include_monthly, undefined, $event.target.checked, undefined, undefined) as any }} />
                                  <span>
                                    {t("admin.groups.subscription.quotaFollowReset.includeMonthly")}
                                    {" "}
                                    <span className="mt-0.5 block text-xs surface-muted">{t("admin.groups.subscription.quotaFollowReset.includeMonthlyHint")}</span>
                                  </span>
                                </label>
                              </div> : null}
                          </div> : null}
                      </div><div className="border-t pt-4">
                        <div className="mb-3 flex items-center justify-between gap-3">
                          <div>
                            <label className="text-sm font-medium surface-muted">{t("admin.groups.modelAllowlist.title")}</label>
                            <p className="mt-1 text-xs surface-muted">{t("admin.groups.modelAllowlist.hint")}</p>
                          </div>
                          <Toggle aria-label={t('admin.groups.modelAllowlist.title')} modelValue={editModelAllowlistState.enabled} onChange={(v: any) => { editModelAllowlistState.enabled = v }} />
                        </div>
                        {editModelAllowlistState.enabled ? <div className="overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-inset">
                            {!editModelAllowlistLoading.value && editModelAllowlistState.items.length > 0 ? <div className="flex items-center justify-between gap-2 border-b border-[var(--surface-edge)] surface-inset px-3 py-2 text-xs">
                                <span className="surface-muted">
                                  {t("admin.groups.modelAllowlist.selectedSummary", {
                          selected: editModelAllowlistSelectedCount.value,
                          total: editModelAllowlistState.items.length,
                        })}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <button className="rounded px-2 py-1 font-medium text-primary-600 transition-colors hover:bg-primary-50/25 dark:text-primary-400 dark:hover:bg-primary-900/20 surface-control"
                                    type="button"
                                    onClick={() => selectAllModelAllowlistItems(editModelAllowlistState)}>{t("admin.groups.modelAllowlist.selectAll")}</button>
                                  <button className="rounded px-2 py-1 font-medium transition-colors hover:surface-hover surface-control surface-muted"
                                    type="button"
                                    onClick={() => invertModelAllowlistSelection(editModelAllowlistState)}>{t("admin.groups.modelAllowlist.invertSelection")}</button>
                                </div>
                              </div> : null}
                            <div className="max-h-64 space-y-2 overflow-y-auto p-2">
                              {editModelAllowlistLoading.value ? <p className="text-xs surface-muted">{t("admin.groups.modelAllowlist.loading")}</p> : editModelAllowlistState.items.length === 0 ? <p className="text-xs surface-muted">{t("admin.groups.modelAllowlist.empty")}</p> : null}
                              {vFor(editModelAllowlistState.items, (item, index) => (<div className="flex items-center gap-2 rounded border border-[var(--surface-edge)] surface-inset px-3 py-2" key={item.id}>
                                  <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                                    type="checkbox"
                                    checked={chkChecked(item.selected, undefined, undefined)}
                                    onChange={($event: any) => { item.selected = chkNext(item.selected, undefined, $event.target.checked, undefined, undefined) as any }} />
                                  <span className="min-w-0 flex-1 break-all text-sm surface-muted">
                                    {item.id}
                                    {" "}
                                    {item.id.includes('*') ? <span className="ml-1 rounded bg-primary-50/[0.15] px-1.5 py-0.5 text-[10px] font-medium text-primary-600 dark:bg-primary-900/30 dark:text-primary-400">{t("admin.groups.modelAllowlist.wildcardTag")}</span> : null}
                                  </span>
                                  <button className="rounded p-1 hover:surface-hover hover:text-gray-700 disabled:opacity-40 dark:hover:text-gray-200 surface-control surface-muted"
                                    type="button"
                                    disabled={index === 0}
                                    onClick={() => moveEditModelAllowlistItem(index, index - 1)}><Icon name="arrowUp" size="sm" /></button>
                                  <button className="rounded p-1 hover:surface-hover hover:text-gray-700 disabled:opacity-40 dark:hover:text-gray-200 surface-control surface-muted"
                                    type="button"
                                    disabled={index === editModelAllowlistState.items.length - 1}
                                    onClick={() => moveEditModelAllowlistItem(index, index + 1)}><Icon name="arrowDown" size="sm" /></button>
                                </div>))}
                            </div>
                            <div className="border-t border-[var(--surface-edge)] px-3 py-2">
                              <div className="flex items-center gap-2">
                                <input className="min-w-0 flex-1 rounded border border-[var(--surface-edge)] surface-inset px-2 py-1.5 text-sm focus:border-primary-500 focus:outline-hidden surface-muted"
                                  type="text"
                                  placeholder={t('admin.groups.modelAllowlist.customPlaceholder')}
                                aria-label={t('admin.groups.modelAllowlist.customPlaceholder')}
                                  onKeyDown={($event: any) => { if ($event.key !== "Enter") return; $event.preventDefault(); submitEditAllowlistCustomEntry() }}
                                  value={editAllowlistCustomEntry.value ?? ''}
                                  onChange={($event: any) => { editAllowlistCustomEntry.value = $event.target.value }} />
                                <button className="rounded bg-primary-600 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-primary-700"
                                  type="button"
                                  onClick={submitEditAllowlistCustomEntry}>{t("admin.groups.modelAllowlist.addCustom")}</button>
                              </div>
                              {editAllowlistCustomErrorKey.value ? <p className="mt-1 text-xs text-red-500">{t(editAllowlistCustomErrorKey.value)}</p> : null}
                            </div>
                          </div> : null}
                      </div>{supportsImagePricingPlatform(editForm.platform) ? <div className="border-t pt-4">
                          <label className="block mb-2 font-medium surface-muted">{t(imagePricingI18nKey(editForm.platform, "title"))}</label>
                          <p className="text-xs mb-3 surface-muted">{t(imagePricingI18nKey(editForm.platform, "description"))}</p>
                          <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                            <label className="flex items-center gap-2 text-sm surface-muted">
                              <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                                type="checkbox"
                                checked={chkChecked(editForm.allow_image_generation, undefined, undefined)}
                                onChange={($event: any) => { editForm.allow_image_generation = chkNext(editForm.allow_image_generation, undefined, $event.target.checked, undefined, undefined) as any }} />
                              {" "}
                              {t(imagePricingI18nKey(editForm.platform, "allowImageGeneration"))}
                            </label>
                            <label className="flex items-center gap-2 text-sm surface-muted">
                              <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                                type="checkbox"
                                checked={chkChecked(editForm.image_rate_independent, undefined, undefined)}
                                onChange={($event: any) => { editForm.image_rate_independent = chkNext(editForm.image_rate_independent, undefined, $event.target.checked, undefined, undefined) as any }} />
                              {" "}
                              {t(imagePricingI18nKey(editForm.platform, "independentMultiplier"))}
                            </label>
                            {editForm.allow_image_generation &&
                      (editForm.platform === 'composite' || editForm.platform === 'openai') ? <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                                <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                                  type="checkbox"
                                  checked={chkChecked(editForm.image_count_billing, undefined, undefined)}
                                  onChange={($event: any) => { editForm.image_count_billing = chkNext(editForm.image_count_billing, undefined, $event.target.checked, undefined, undefined) as any }} />
                                {" "}
                                {t("admin.groups.imagePricing.perImageBilling")}
                              </label> : null}
                          </div>
                          {editForm.image_rate_independent ? <div className="mb-4">
                              <label className="input-label">{t(imagePricingI18nKey(editForm.platform, "imageMultiplier"))}</label>
                              <input className="input"
                                type="number"
                                step="0.0001"
                                min="0"
                                placeholder="1"
                                value={editForm.image_rate_multiplier ?? ''}
                                onChange={($event: any) => { editForm.image_rate_multiplier = toNumber($event.target.value) }} />
                            </div> : null}
                          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                            <div>
                              <label className="input-label">1K ($)</label>
                              <input className="input"
                                type="number"
                                step="0.001"
                                min="0"
                                placeholder={getImagePricePlaceholder(editForm.platform, 'image_price_1k')}
                                value={editForm.image_price_1k ?? ''}
                                onChange={($event: any) => { editForm.image_price_1k = toNumber($event.target.value) }} />
                            </div>
                            <div>
                              <label className="input-label">2K ($)</label>
                              <input className="input"
                                type="number"
                                step="0.001"
                                min="0"
                                placeholder={getImagePricePlaceholder(editForm.platform, 'image_price_2k')}
                                value={editForm.image_price_2k ?? ''}
                                onChange={($event: any) => { editForm.image_price_2k = toNumber($event.target.value) }} />
                            </div>
                            <div>
                              <label className="input-label">4K ($)</label>
                              <input className="input"
                                type="number"
                                step="0.001"
                                min="0"
                                placeholder={getImagePricePlaceholder(editForm.platform, 'image_price_4k')}
                                value={editForm.image_price_4k ?? ''}
                                onChange={($event: any) => { editForm.image_price_4k = toNumber($event.target.value) }} />
                            </div>
                            <div>
                              <label className="input-label">8K ($)</label>
                              <input className="input"
                                type="number"
                                step="0.001"
                                min="0"
                                placeholder={getImagePricePlaceholder(editForm.platform, 'image_price_8k')}
                                value={editForm.image_price_8k ?? ''}
                                onChange={($event: any) => { editForm.image_price_8k = toNumber($event.target.value) }} />
                            </div>
                          </div>
                          <p className="mt-3 text-xs surface-muted">{t(imagePricingI18nKey(editForm.platform, "modeHint"))}</p>
                          <div className="mt-2 rounded-lg surface-inset p-3 text-xs surface-muted">
                            <div className="mb-1 font-medium">{t(imagePricingI18nKey(editForm.platform, "basePricePreview"))}</div>
                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                              {vFor(editImageBasePricePreview.value, (item) => (<div key={item.label}>{item.label}{": "}{item.value}</div>))}
                            </div>
                            <p className="mt-2">{t("admin.groups.pricingReferenceHint")}</p>
                          </div>
                          {editForm.platform === 'gemini' && editForm.allow_image_generation && editForm.subscription_type !== 'subscription' ? <div className="mt-4 border-t border-dashed border-[var(--surface-edge)] pt-4">
                              <label className="flex items-center gap-2 text-sm font-medium surface-muted">
                                <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                                  type="checkbox"
                                  checked={chkChecked(editForm.allow_batch_image_generation, undefined, undefined)}
                                  onChange={($event: any) => { editForm.allow_batch_image_generation = chkNext(editForm.allow_batch_image_generation, undefined, $event.target.checked, undefined, undefined) as any }} />
                                {" "}
                                {t("admin.groups.imagePricing.allowBatchImageGeneration")}
                              </label>
                              <p className="mt-2 text-xs surface-muted">{t("admin.groups.imagePricing.batchSectionHint")}</p>
                              {editForm.allow_batch_image_generation ? <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                                  <div>
                                    <label className="input-label">{t("admin.groups.imagePricing.batchDiscountMultiplier")}</label>
                                    <input className="input"
                                      type="number"
                                      step="0.0001"
                                      min="0"
                                      placeholder="0.5"
                                      value={editForm.batch_image_discount_multiplier ?? ''}
                                      onChange={($event: any) => { editForm.batch_image_discount_multiplier = toNumber($event.target.value) }} />
                                  </div>
                                  <div>
                                    <label className="input-label">{t("admin.groups.imagePricing.batchHoldMultiplier")}</label>
                                    <input className="input"
                                      type="number"
                                      step="0.0001"
                                      min="0"
                                      placeholder="0.6"
                                      value={editForm.batch_image_hold_multiplier ?? ''}
                                      onChange={($event: any) => { editForm.batch_image_hold_multiplier = toNumber($event.target.value) }} />
                                  </div>
                                </div> : null}
                            </div> : editForm.platform !== 'gemini' ? <p className="mt-4 border-t border-dashed border-[var(--surface-edge)] pt-4 text-xs surface-muted">{t("admin.groups.imagePricing.batchGeminiOnlyHint")}</p> : null}
                        </div> : null}{supportsVideoPricingPlatform(editForm.platform) ? <div className="border-t pt-4">
                          <label className="block mb-2 font-medium surface-muted">{t(videoPricingI18nKey("title"))}</label>
                          <p className="text-xs mb-3 surface-muted">{t(videoPricingI18nKey("description"))}</p>
                          <div className="mb-4">
                            <label className="flex items-center gap-2 text-sm surface-muted">
                              <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                                type="checkbox"
                                checked={chkChecked(editForm.video_rate_independent, undefined, undefined)}
                                onChange={($event: any) => { editForm.video_rate_independent = chkNext(editForm.video_rate_independent, undefined, $event.target.checked, undefined, undefined) as any }} />
                              {" "}
                              {t(videoPricingI18nKey("independentMultiplier"))}
                            </label>
                          </div>
                          {editForm.video_rate_independent ? <div className="mb-4">
                              <label className="input-label">{t(videoPricingI18nKey("videoMultiplier"))}</label>
                              <input className="input"
                                type="number"
                                step="0.0001"
                                min="0"
                                placeholder="1"
                                value={editForm.video_rate_multiplier ?? ''}
                                onChange={($event: any) => { editForm.video_rate_multiplier = toNumber($event.target.value) }} />
                            </div> : null}
                          <div className="grid grid-cols-3 gap-3">
                            <div>
                              <label className="input-label">480p ($/s)</label>
                              <input className="input"
                                type="number"
                                step="0.001"
                                min="0"
                                placeholder={getVideoPricePlaceholder(editForm.platform, 'video_price_480p')}
                                value={editForm.video_price_480p ?? ''}
                                onChange={($event: any) => { editForm.video_price_480p = toNumber($event.target.value) }} />
                            </div>
                            <div>
                              <label className="input-label">720p ($/s)</label>
                              <input className="input"
                                type="number"
                                step="0.001"
                                min="0"
                                placeholder={getVideoPricePlaceholder(editForm.platform, 'video_price_720p')}
                                value={editForm.video_price_720p ?? ''}
                                onChange={($event: any) => { editForm.video_price_720p = toNumber($event.target.value) }} />
                            </div>
                            <div>
                              <label className="input-label">1080p ($/s)</label>
                              <input className="input"
                                type="number"
                                step="0.001"
                                min="0"
                                placeholder={getVideoPricePlaceholder(editForm.platform, 'video_price_1080p')}
                                value={editForm.video_price_1080p ?? ''}
                                onChange={($event: any) => { editForm.video_price_1080p = toNumber($event.target.value) }} />
                            </div>
                          </div>
                          <div className="mt-4 border-t border-dashed border-[var(--surface-edge)] pt-4" data-testid="edit-grok-video-model-prices">
                            <p className="text-sm font-medium surface-muted">{t("admin.groups.videoPricing.modelOverridesTitle")}</p>
                            <p className="mt-1 text-xs surface-muted">{t("admin.groups.videoPricing.modelOverridesDescription")}</p>
                            <div className="mt-3 space-y-3">
                              {vFor(videoModelPriceFamilyRows(editForm.video_model_prices), (family) => (<div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_repeat(3,minmax(0,7rem))] sm:items-end" key={family.key}>
                                  <div className="min-w-0 pb-1 font-mono text-xs surface-muted">{family.label}</div>
                                  {vFor(grokVideoPriceResolutions, (resolution) => (<label className="block" key={resolution.key}>
                                      <span className="mb-1 block text-xs surface-muted">{resolution.label}{" ($/s) "}</span>
                                      <input className="input"
                                        type="number"
                                        step="0.001"
                                        min="0"
                                        data-testid={`edit-grok-video-price-${family.key}-${resolution.key}`}
                                        value={editForm.video_model_prices[family.key][resolution.key] ?? ''}
                                        onChange={($event: any) => { editForm.video_model_prices[family.key][resolution.key] = $event.target.value === '' ? null : toNumber($event.target.value) }} />
                                    </label>))}
                                </div>))}
                            </div>
                          </div>
                          <p className="mt-3 text-xs surface-muted">{t(videoPricingI18nKey("modeHint"))}</p>
                          <div className="mt-2 rounded-lg surface-inset p-3 text-xs surface-muted">
                            <div className="mb-1 font-medium">{t(videoPricingI18nKey("basePricePreview"))}</div>
                            <div className="grid grid-cols-3 gap-2">
                              {vFor(editVideoBasePricePreview.value, (item) => (<div key={item.label}>{item.label}{": "}{item.value}</div>))}
                            </div>
                            <p className="mt-2">{t("admin.groups.pricingReferenceHint")}</p>
                          </div>
                        </div> : null}{editForm.subscription_type === 'subscription' ? <div className="border-t pt-4">
                          <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                            <label className="flex items-center gap-2 text-sm surface-muted">
                              <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                                type="checkbox"
                                checked={chkChecked(editForm.peak_rate_enabled, undefined, undefined)}
                                onChange={($event: any) => { editForm.peak_rate_enabled = chkNext(editForm.peak_rate_enabled, undefined, $event.target.checked, undefined, undefined) as any }} />
                              <span>{t("admin.groups.peakRate.enable")}</span>
                            </label>
                          </div>
                          {editForm.peak_rate_enabled ? <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                              <div>
                                <label className="input-label">{t("admin.groups.peakRate.peakStart")}</label>
                                <DateTimePicker className="input"
                                  aria-label={t('admin.groups.peakRate.peakStart')}
                                  type="time"
                                  value={editForm.peak_start}
                                  onChange={(v: any) => { editForm.peak_start = v }} />
                              </div>
                              <div>
                                <label className="input-label">{t("admin.groups.peakRate.peakEnd")}</label>
                                <DateTimePicker className="input"
                                  aria-label={t('admin.groups.peakRate.peakEnd')}
                                  type="time"
                                  value={editForm.peak_end}
                                  onChange={(v: any) => { editForm.peak_end = v }} />
                              </div>
                              <div>
                                <label className="input-label">{t("admin.groups.peakRate.peakMultiplier")}</label>
                                <input className="input"
                                  type="number"
                                  step="0.001"
                                  min="0"
                                  placeholder="1"
                                  title={t('admin.groups.peakRate.multiplierHint')}
                                  value={editForm.peak_rate_multiplier ?? ''}
                                  onChange={($event: any) => { editForm.peak_rate_multiplier = toNumber($event.target.value) }} />
                              </div>
                            </div> : null}
                        </div> : null}{isProfitControlPlatform(editForm.platform) ? <div className="border-t pt-4">
                          <label className="flex items-center gap-2 text-sm surface-muted">
                            <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                              type="checkbox"
                              checked={chkChecked(editForm.profit_control_enabled, undefined, undefined)}
                              onChange={($event: any) => { editForm.profit_control_enabled = chkNext(editForm.profit_control_enabled, undefined, $event.target.checked, undefined, undefined) as any }} />
                            <span>{t("admin.groups.profitControl.enable")}</span>
                          </label>
                          <p className="mb-3 mt-1.5 text-xs surface-muted">
                            {editForm.profit_control_enabled
                      ? t("admin.groups.profitControl.enabledHint")
                      : t("admin.groups.profitControl.disabledHint")}
                          </p>
                          {editForm.profit_control_enabled ? <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <div>
                                <label className="input-label">{t("admin.groups.profitControl.minMargin")}</label>
                                <input className="input"
                                  type="number"
                                  step="0.1"
                                  min="0"
                                  max="99.99"
                                  placeholder="0"
                                  title={t('admin.groups.profitControl.minMarginHint')}
                                  value={editForm.profit_min_margin_percent ?? ''}
                                  onChange={($event: any) => { editForm.profit_min_margin_percent = toNumber($event.target.value) }} />
                              </div>
                              <div>
                                <label className="input-label">{t("admin.groups.profitControl.safetyBuffer")}</label>
                                <input className="input"
                                  type="number"
                                  step="0.1"
                                  min="0"
                                  max="99.99"
                                  placeholder="0"
                                  title={t('admin.groups.profitControl.safetyBufferHint')}
                                  value={editForm.profit_safety_buffer_percent ?? ''}
                                  onChange={($event: any) => { editForm.profit_safety_buffer_percent = toNumber($event.target.value) }} />
                              </div>
                            </div> : null}
                        </div> : null}{editForm.platform === 'antigravity' ? <div className="border-t pt-4">
                          <div className="mb-1.5 flex items-center gap-1">
                            <label className="text-sm font-medium surface-muted">{t("admin.groups.supportedScopes.title")}</label>
                            <HelpTooltip widthClass="w-72">
                              <p className="text-xs leading-relaxed surface-muted">{t("admin.groups.supportedScopes.tooltip")}</p>
                            </HelpTooltip>
                          </div>
                          <div className="space-y-2">
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500 dark:bg-dark-700"
                                type="checkbox"
                                checked={editForm.supported_model_scopes.includes('claude')}
                                onChange={() => toggleEditScope('claude')} />
                              <span className="text-sm surface-muted">{t("admin.groups.supportedScopes.claude")}</span>
                            </label>
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500 dark:bg-dark-700"
                                type="checkbox"
                                checked={editForm.supported_model_scopes.includes('gemini_text')}
                                onChange={() => toggleEditScope('gemini_text')} />
                              <span className="text-sm surface-muted">{t("admin.groups.supportedScopes.geminiText")}</span>
                            </label>
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500 dark:bg-dark-700"
                                type="checkbox"
                                checked={editForm.supported_model_scopes.includes('gemini_image')}
                                onChange={() => toggleEditScope('gemini_image')} />
                              <span className="text-sm surface-muted">{t("admin.groups.supportedScopes.geminiImage")}</span>
                            </label>
                          </div>
                          <p className="mt-2 text-xs surface-muted">{t("admin.groups.supportedScopes.hint")}</p>
                        </div> : null}{editForm.platform === 'antigravity' ? <div className="border-t pt-4">
                          <div className="mb-1.5 flex items-center gap-1">
                            <label className="text-sm font-medium surface-muted">{t("admin.groups.mcpXml.title")}</label>
                            <HelpTooltip widthClass="w-72">
                              <p className="text-xs leading-relaxed surface-muted">{t("admin.groups.mcpXml.tooltip")}</p>
                            </HelpTooltip>
                          </div>
                          <div className="flex items-center gap-3">
                            <Toggle modelValue={editForm.mcp_xml_inject} onChange={(v: any) => { editForm.mcp_xml_inject = v }} />
                            <span className="text-sm surface-muted">
                              {editForm.mcp_xml_inject
                        ? t("admin.groups.mcpXml.enabled")
                        : t("admin.groups.mcpXml.disabled")}
                            </span>
                          </div>
                        </div> : null}{editForm.platform === 'anthropic' ? <div className="border-t pt-4">
                          <div className="mb-1.5 flex items-center gap-1">
                            <label className="text-sm font-medium surface-muted">{t("admin.groups.claudeCode.title")}</label>
                            <HelpTooltip widthClass="w-72">
                              <p className="text-xs leading-relaxed surface-muted">{t("admin.groups.claudeCode.tooltip")}</p>
                            </HelpTooltip>
                          </div>
                          <div className="flex items-center gap-3">
                            <Toggle modelValue={editForm.claude_code_only} onChange={(v: any) => { editForm.claude_code_only = v }} />
                            <span className="text-sm surface-muted">
                              {editForm.claude_code_only
                        ? t("admin.groups.claudeCode.enabled")
                        : t("admin.groups.claudeCode.disabled")}
                            </span>
                          </div>
                          {editForm.claude_code_only ? <div className="mt-3">
                              <label className="input-label">{t("admin.groups.claudeCode.fallbackGroup")}</label>
                              <Select options={fallbackGroupOptionsForEdit.value}
                                placeholder={t('admin.groups.claudeCode.noFallback')}
                                value={editForm.fallback_group_id}
                                onChange={(v: any) => { editForm.fallback_group_id = v }} />
                              <p className="input-hint">{t("admin.groups.claudeCode.fallbackHint")}</p>
                            </div> : null}
                        </div> : null}{editForm.platform === 'openai' ? <div className="border-t border-[var(--surface-edge)] dark:border-dark-400 pt-4 mt-4">
                          <h4 className="text-sm font-medium mb-3 surface-muted">{t("admin.groups.webSearchPricing.title")}</h4>
                          <div>
                            <label className="input-label">{t("admin.groups.webSearchPricing.pricePerCall")}</label>
                            <input className="input"
                              type="number"
                              step="0.001"
                              min="0"
                              placeholder="0.01"
                              value={editForm.web_search_price_per_call ?? ''}
                              onChange={($event: any) => { editForm.web_search_price_per_call = toNumber($event.target.value) }} />
                            <p className="input-hint">{t("admin.groups.webSearchPricing.pricePerCallHint")}</p>
                            <div className="mt-2 rounded-lg surface-inset p-3 text-xs surface-muted">
                              {t("admin.groups.webSearchPricing.basePricePreview", {
                        price: editWebSearchBasePricePreview.value,
                      })}
                              {" "}
                              <p className="mt-2">{t("admin.groups.pricingReferenceHint")}</p>
                            </div>
                          </div>
                        </div> : null}{editForm.platform === 'openai' && editingGroup.value ? <CodexManifestAccountsField groupId={editingGroup.value.id}
                          value={editCodexManifestConfig.value}
                          onChange={($event: any) => Object.assign(editCodexManifestConfig.value, $event)}
                          accountNames={editCodexManifestAccountNames.value}
                          ref={__refSetter(editCodexManifestRef)} /> : null}<div className="border-t border-[var(--surface-edge)] pt-4 mt-4 dark:border-dark-400">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <h4 className="text-sm font-medium surface-muted">{t("admin.groups.modelPricing.title")}</h4>
                            <p className="mt-1 text-xs surface-muted">{t("admin.groups.modelPricing.description")}</p>
                          </div>
                          <button className="btn btn-secondary shrink-0 whitespace-nowrap"
                            type="button"
                            onClick={() => addGroupPricing(editForm.model_pricing)}><Icon className="mr-1" name="plus" size="sm" />{t("admin.groups.modelPricing.add")}</button>
                        </div>
                        <LongContextPolicyFields platform={editForm.platform}
                          value={editForm.billing_rate_policy}
                          onChange={(v: any) => { editForm.billing_rate_policy = { ...editForm.billing_rate_policy, ...v } }}
                          ref={__refSetter(editLongContextRef)} />
                        {editForm.platform !== 'composite' ? <label className="mt-3 flex items-start gap-2">
                            <input className="mt-0.5"
                              type="checkbox"
                              checked={chkChecked(editForm.long_context_pricing_enabled, undefined, undefined)}
                              onChange={($event: any) => { editForm.long_context_pricing_enabled = chkNext(editForm.long_context_pricing_enabled, undefined, $event.target.checked, undefined, undefined) as any }} />
                            <span>
                              <span className="block text-sm surface-muted">{t("admin.groups.modelPricing.longContext")}</span>
                              <span className="block text-xs surface-muted">{t("admin.groups.modelPricing.longContextHint")}</span>
                            </span>
                          </label> : null}
                        <div className="mt-3 space-y-2">
                          {vFor(editForm.model_pricing, (entry, index) => (<PricingEntryCard entry={entry}
                              platform={editForm.platform === 'composite' ? entry.platform : editForm.platform}
                              autoFillPricing={false}
                              splitNewModels={false}
                              onUpdate={($event: any) => updateGroupPricing(editForm, index, $event)}
                              onRemove={() => removeGroupPricing(editForm, index)}
                              key={index}
                              sellingRates={<Fragment><GroupModelRateFields models={entry.models}
                                  platform={editForm.platform === 'composite' ? (entry.platform || 'composite') : editForm.platform}
                                  selectablePlatform={editForm.platform === 'composite'}
                                  idPrefix={`edit-model-rate-${index}`}
                                  onPlatformChange={($event: any) => entry.platform = $event}
                                  onRateOnly={() => editForm.model_pricing.splice(index, 1)}
                                  value={editForm.billing_rate_policy}
                                  onChange={(v: any) => { editForm.billing_rate_policy = { ...editForm.billing_rate_policy, ...v } }} /></Fragment>} />))}
                          <BillingRatePolicyFields platform={editForm.platform}
                            showPlatforms={false}
                            cardModelKeys={modelRateCardKeys(editForm.model_pricing, editForm.platform)}
                            idPrefix="edit-model-billing-rate"
                            value={editForm.billing_rate_policy}
                            onChange={(v: any) => { editForm.billing_rate_policy = { ...editForm.billing_rate_policy, ...v } }}
                            ref={__refSetter(editModelBillingRatePolicyRef)} />
                        </div>
                      </div>{['gemini', 'grok'].includes(editForm.platform) ? <div className="border-t border-[var(--surface-edge)] dark:border-dark-400 pt-4 mt-4">
                          <h4 className="text-sm font-medium mb-1 surface-muted">{t(editForm.platform === "gemini" ? "admin.groups.geminiGroundingPricing.title" : "admin.groups.explicitPricing.title")}</h4>
                          <p className="text-xs mb-3 surface-muted">{t(editForm.platform === "gemini" ? "admin.groups.geminiGroundingPricing.description" : "admin.groups.explicitPricing.description")}</p>
                          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                            <div>
                              <label className="input-label">{t(editForm.platform === "gemini" ? "admin.groups.geminiGroundingPricing.price" : "admin.groups.explicitPricing.searchPricePer1k")}</label>
                              <input className="input"
                                type="number"
                                step="0.000001"
                                min="0"
                                placeholder={t('admin.groups.explicitPricing.pricePlaceholder')}
                                data-testid="edit-search-price"
                                value={editForm.search_price_per_1k ?? ''}
                                onChange={($event: any) => { editForm.search_price_per_1k = toNumber($event.target.value) }} />
                            </div>
                            {editForm.platform === 'grok' ? <div>
                              <label className="input-label">{t("admin.groups.voicePricing.audioRealtimePerMin")}</label>
                              <input className="input"
                                type="number"
                                step="0.000001"
                                min="0"
                                placeholder={t('admin.groups.voicePricing.pricePlaceholder')}
                                data-testid="edit-audio-realtime-price"
                                value={editForm.audio_realtime_price_per_min ?? ''}
                                onChange={($event: any) => { editForm.audio_realtime_price_per_min = toNumber($event.target.value) }} />
                            </div> : null}
                            {editForm.platform === 'grok' ? <div>
                              <label className="input-label">{t("admin.groups.voicePricing.audioTtsPerMillionChars")}</label>
                              <input className="input"
                                type="number"
                                step="0.000001"
                                min="0"
                                placeholder={t('admin.groups.voicePricing.pricePlaceholder')}
                                data-testid="edit-audio-tts-price"
                                value={editForm.audio_tts_price_per_million_chars ?? ''}
                                onChange={($event: any) => { editForm.audio_tts_price_per_million_chars = toNumber($event.target.value) }} />
                            </div> : null}
                            {editForm.platform === 'grok' ? <div>
                              <label className="input-label">{t("admin.groups.voicePricing.audioSttPerHour")}</label>
                              <input className="input"
                                type="number"
                                step="0.000001"
                                min="0"
                                placeholder={t('admin.groups.voicePricing.pricePlaceholder')}
                                data-testid="edit-audio-stt-price"
                                value={editForm.audio_stt_price_per_hour ?? ''}
                                onChange={($event: any) => { editForm.audio_stt_price_per_hour = toNumber($event.target.value) }} />
                            </div> : null}
                          </div>
                        </div> : null}{supportsGroupOpenAIFast(editForm.platform) ? <div className="border-t border-[var(--surface-edge)] dark:border-dark-400 pt-4 mt-4">
                          <h4 className="text-sm font-medium mb-3 surface-muted">{t("admin.groups.openaiFast.title")}</h4>
                          <div className="flex items-center justify-between gap-4">
                            <label className="text-sm surface-muted">{t("admin.groups.openaiFast.force")}</label>
                            <Toggle aria-label={t('admin.groups.openaiFast.force')}
                              data-testid="edit-force-openai-fast"
                              modelValue={editForm.force_openai_fast}
                              onChange={(v: any) => { editForm.force_openai_fast = v }} />
                          </div>
                          <p className="text-xs mt-1 surface-muted">{t("admin.groups.openaiFast.hint")}</p>
                          <div className="flex items-center justify-between gap-4 mt-4">
                            <label className="text-sm surface-muted">{t("admin.groups.openaiFast.forceUltrafast")}</label>
                            <Toggle data-testid="edit-force-openai-ultrafast"
                              aria-label={t('admin.groups.openaiFast.forceUltrafast')}
                              modelValue={editForm.force_openai_ultrafast}
                              onChange={(v: any) => { editForm.force_openai_ultrafast = v }} />
                          </div>
                          <p className="text-xs mt-1 surface-muted">{t("admin.groups.openaiFast.ultrafastHint")}</p>
                          <div className="flex items-center justify-between gap-4 mt-4">
                            <label className="text-sm surface-muted">{t("admin.groups.openaiFast.free")}</label>
                            <Toggle aria-label={t('admin.groups.openaiFast.free')}
                              data-testid="edit-free-openai-fast"
                              modelValue={editForm.free_openai_fast}
                              onChange={(v: any) => { editForm.free_openai_fast = v }} />
                          </div>
                          <p className="text-xs mt-1 surface-muted">{t("admin.groups.openaiFast.freeHint")}</p>
                        </div> : null}{supportsLivePlatform(editForm.platform) ? <div className="border-t border-[var(--surface-edge)] dark:border-dark-400 pt-4 mt-4">
                          <h4 className="text-sm font-medium mb-3 surface-muted">{t("admin.groups.openaiLive.title")}</h4>
                          <div className="flex items-center justify-between">
                            <label className="text-sm surface-muted">{t("admin.groups.openaiLive.allow")}</label>
                            <Toggle modelValue={!!editForm.allow_live} onChange={() => toggleLive('edit')} />
                          </div>
                          <p className="text-xs mt-1 surface-muted">{t("admin.groups.openaiLive.hint")}</p>
                        </div> : null}{supportsMessagesDispatchPlatform(editForm.platform) ? <div className="border-t border-[var(--surface-edge)] dark:border-dark-400 pt-4 mt-4">
                          <h4 className="text-sm font-medium mb-3 surface-muted">{t("admin.groups.openaiMessages.title")}</h4>
                          <div className="flex items-center justify-between">
                            <label className="text-sm surface-muted">{t("admin.groups.openaiMessages.allowDispatch")}</label>
                            <Toggle modelValue={editForm.allow_messages_dispatch} onChange={(v: any) => { editForm.allow_messages_dispatch = v }} />
                          </div>
                          <p className="text-xs mt-1 surface-muted">{t("admin.groups.openaiMessages.allowDispatchHint")}</p>
                          {editForm.platform === 'openai' && editForm.allow_messages_dispatch ? <div className="mt-3">
                              <div className="relative overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-inset shadow-sm">
                                <div className="border-b border-[var(--surface-edge)] surface-inset px-4 py-3">
                                  <div className="flex items-center gap-2">
                                    <div className="h-2 w-2 rounded-full bg-blue-500"></div>
                                    <label className="text-sm font-medium text-gray-900 dark:text-white">{t("admin.groups.openaiMessages.familyMappingTitle")}</label>
                                  </div>
                                  <p className="mt-1 text-xs surface-muted">{t("admin.groups.openaiMessages.familyMappingHint")}</p>
                                </div>
                                <div className="p-4">
                                  <div className="grid gap-4 md:grid-cols-3">
                                    <div>
                                      <label className="input-label">{t("admin.groups.openaiMessages.opusModel")}</label>
                                      <input className="input"
                                        type="text"
                                        placeholder={t('admin.groups.openaiMessages.opusModelPlaceholder')}
                                        value={editForm.opus_mapped_model ?? ''}
                                        onChange={($event: any) => { editForm.opus_mapped_model = $event.target.value }} />
                                    </div>
                                    <div>
                                      <label className="input-label">{t("admin.groups.openaiMessages.sonnetModel")}</label>
                                      <input className="input"
                                        type="text"
                                        placeholder={t('admin.groups.openaiMessages.sonnetModelPlaceholder')}
                                        value={editForm.sonnet_mapped_model ?? ''}
                                        onChange={($event: any) => { editForm.sonnet_mapped_model = $event.target.value }} />
                                    </div>
                                    <div>
                                      <label className="input-label">{t("admin.groups.openaiMessages.haikuModel")}</label>
                                      <input className="input"
                                        type="text"
                                        placeholder={t('admin.groups.openaiMessages.haikuModelPlaceholder')}
                                        value={editForm.haiku_mapped_model ?? ''}
                                        onChange={($event: any) => { editForm.haiku_mapped_model = $event.target.value }} />
                                    </div>
                                  </div>
                                </div>
                              </div>
                              <div className="mt-5 relative overflow-hidden rounded-lg border border-primary-200 surface-inset shadow-sm dark:border-primary-900/50">
                                <div className="border-b border-primary-100 bg-primary-50/80 px-4 py-3 dark:border-primary-900/40 dark:bg-primary-900/20">
                                  <div className="flex items-start justify-between gap-3">
                                    <div>
                                      <div className="flex items-center gap-2">
                                        <div className="h-2 w-2 rounded-full bg-primary-500"></div>
                                        <label className="text-sm font-medium text-primary-900 dark:text-primary-100">{t("admin.groups.openaiMessages.exactMappingTitle")}</label>
                                      </div>
                                      <p className="mt-1 text-xs text-primary-600/90 dark:text-primary-400/90">{t("admin.groups.openaiMessages.exactMappingHint")}</p>
                                    </div>
                                  </div>
                                </div>
                                <div className="p-4 surface-inset">
                                  {editForm.exact_model_mappings.length === 0 ? <div className="flex items-center justify-between gap-3 rounded-lg border-2 border-dashed border-primary-200 surface-inset px-5 py-4 text-sm text-primary-700 transition-colors hover:border-primary-300 dark:border-primary-900/40 dark:text-primary-300 dark:hover:border-primary-800">
                                      <span>{t("admin.groups.openaiMessages.noExactMappings")}</span>
                                      <button className="flex items-center gap-1.5 text-sm font-medium text-primary-600 transition-colors hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300 surface-control"
                                        type="button"
                                        onClick={addEditMessagesDispatchMapping}><Icon name="plus" size="sm" />{" "}{t("admin.groups.openaiMessages.addExactMapping")}</button>
                                    </div> : <div className="space-y-3">
                                      {vFor(editForm.exact_model_mappings, (row) => (<div className="group relative rounded-lg border border-[var(--surface-edge)] surface-inset p-4 shadow-sm transition-all hover:border-primary-300 hover:shadow-md dark:hover:border-primary-700"
                                          key={getEditMessagesDispatchRowKey(row)}>
                                          <div className="flex items-center gap-4">
                                            <div className="grid flex-1 gap-4 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:items-start">
                                              <div>
                                                <label className="input-label">{t("admin.groups.openaiMessages.claudeModel")}</label>
                                                <input className="input"
                                                  type="text"
                                                  placeholder={t(
                                      'admin.groups.openaiMessages.claudeModelPlaceholder',
                                    )}
                                                  value={row.claude_model ?? ''}
                                                  onChange={($event: any) => { row.claude_model = $event.target.value }} />
                                              </div>
                                              <div className="hidden md:flex md:justify-center md:pt-7 text-primary-300 dark:text-primary-700">
                                                <Icon className="transition-transform group-hover:translate-x-1" name="arrowRight" size="sm" />
                                              </div>
                                              <div>
                                                <label className="input-label">{t("admin.groups.openaiMessages.targetModel")}</label>
                                                <input className="input"
                                                  type="text"
                                                  placeholder={t(
                                      'admin.groups.openaiMessages.targetModelPlaceholder',
                                    )}
                                                  value={row.target_model ?? ''}
                                                  onChange={($event: any) => { row.target_model = $event.target.value }} />
                                              </div>
                                            </div>
                                            <button className="mt-6 flex h-9 w-9 items-center justify-center rounded-lg transition-colors hover:bg-red-50/25 hover:text-red-500 dark:hover:bg-red-900/20 dark:hover:text-red-400 surface-control surface-muted"
                                              type="button"
                                              onClick={() => removeEditMessagesDispatchMapping(row)}
                                              title={t('admin.groups.openaiMessages.removeExactMapping')}><Icon name="trash" size="sm" /></button>
                                          </div>
                                        </div>))}
                                      <button className="flex w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-[var(--surface-edge)] py-3 text-sm font-medium transition-all hover:border-primary-300 hover:bg-primary-50/50 hover:text-primary-600 dark:hover:border-primary-800 dark:hover:bg-primary-900/20 dark:hover:text-primary-400 surface-control surface-muted"
                                        type="button"
                                        onClick={addEditMessagesDispatchMapping}><Icon name="plus" size="sm" />{" "}{t("admin.groups.openaiMessages.addExactMapping")}</button>
                                    </div>}
                                </div>
                              </div>
                            </div> : null}
                        </div> : null}{['openai', 'antigravity', 'anthropic', 'gemini'].includes(
                    editForm.platform,
                  ) ? <div className="border-t border-[var(--surface-edge)] dark:border-dark-400 pt-4 mt-4 space-y-4">
                          <h4 className="text-sm font-medium mb-3 surface-muted">{t("admin.groups.accountFilters.title")}</h4>
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="text-sm surface-muted">{t("admin.groups.accountFilters.oauthOnly")}</label>
                              <p className="text-xs mt-0.5 surface-muted">
                                {editForm.require_oauth_only
                          ? t("admin.groups.accountFilters.oauthOnlyEnabled")
                          : t("admin.groups.accountFilters.disabled")}
                              </p>
                            </div>
                            <Toggle aria-label={t('admin.groups.accountFilters.oauthOnly')}
                              modelValue={editForm.require_oauth_only}
                              onChange={(v: any) => { editForm.require_oauth_only = v }} />
                          </div>
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="text-sm surface-muted">{t("admin.groups.accountFilters.privacySetOnly")}</label>
                              <p className="text-xs mt-0.5 surface-muted">
                                {editForm.require_privacy_set
                          ? t("admin.groups.accountFilters.privacySetOnlyEnabled")
                          : t("admin.groups.accountFilters.disabled")}
                              </p>
                            </div>
                            <Toggle aria-label={t('admin.groups.accountFilters.privacySetOnly')}
                              modelValue={editForm.require_privacy_set}
                              onChange={(v: any) => { editForm.require_privacy_set = v }} />
                          </div>
                        </div> : null}{['anthropic', 'antigravity'].includes(editForm.platform) &&
                  editForm.subscription_type !== 'subscription' ? <div className="border-t pt-4">
                          <label className="input-label">{t("admin.groups.invalidRequestFallback.title")}</label>
                          <Select options={invalidRequestFallbackOptionsForEdit.value}
                            placeholder={t('admin.groups.invalidRequestFallback.noFallback')}
                            value={editForm.fallback_group_id_on_invalid_request}
                            onChange={(v: any) => { editForm.fallback_group_id_on_invalid_request = v }} />
                          <p className="input-hint">{t("admin.groups.invalidRequestFallback.hint")}</p>
                        </div> : null}{editForm.platform === 'anthropic' ? <div className="border-t pt-4">
                          <div className="mb-1.5 flex items-center gap-1">
                            <label className="text-sm font-medium surface-muted">{t("admin.groups.modelRouting.title")}</label>
                            <HelpTooltip widthClass="w-80">
                              <p className="text-xs leading-relaxed surface-muted">{t("admin.groups.modelRouting.tooltip")}</p>
                            </HelpTooltip>
                          </div>
                          <div className="flex items-center gap-3 mb-3">
                            <Toggle aria-label={t('admin.groups.modelRouting.title')} modelValue={editForm.model_routing_enabled} onChange={(v: any) => { editForm.model_routing_enabled = v }} />
                            <span className="text-sm surface-muted">
                              {editForm.model_routing_enabled
                        ? t("admin.groups.modelRouting.enabled")
                        : t("admin.groups.modelRouting.disabled")}
                            </span>
                          </div>
                          {!editForm.model_routing_enabled ? <p className="text-xs mb-3 surface-muted">{t("admin.groups.modelRouting.disabledHint")}</p> : <p className="text-xs mb-3 surface-muted">{t("admin.groups.modelRouting.noRulesHint")}</p>}
                          {editForm.model_routing_enabled ? <div className="space-y-3">
                              {vFor(editModelRoutingRules.value, (rule) => (<div className="rounded-lg border border-[var(--surface-edge)] p-3" key={getEditRuleRenderKey(rule)}>
                                  <div className="flex items-start gap-3">
                                    <div className="flex-1 space-y-2">
                                      <div>
                                        <label className="input-label text-xs">{t("admin.groups.modelRouting.modelPattern")}</label>
                                        <input className="input text-sm"
                                          type="text"
                                          placeholder={t('admin.groups.modelRouting.modelPatternPlaceholder')}
                                          value={rule.pattern ?? ''}
                                          onChange={($event: any) => { rule.pattern = $event.target.value }} />
                                      </div>
                                      <div>
                                        <label className="input-label text-xs">{t("admin.groups.modelRouting.accounts")}</label>
                                        {rule.accounts.length > 0 ? <div className="flex flex-wrap gap-1.5 mb-2">
                                            {vFor(rule.accounts, (account) => (<span className="inline-flex items-center gap-1 rounded-md bg-primary-100/[0.15] px-2.5 py-1 text-xs font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-300"
                                                key={account.id}>
                                                {account.name}
                                                {" "}
                                                <button className="ml-0.5 text-primary-500 hover:text-primary-700 dark:hover:text-primary-200 surface-control"
                                                  type="button"
                                                  onClick={() => removeSelectedAccount(rule, account.id, true)}><Icon name="x" size="xs" /></button>
                                              </span>))}
                                          </div> : null}
                                        <div className="relative account-search-container">
                                          <input className="input text-sm"
                                            type="text"
                                            placeholder={t(
                                  'admin.groups.modelRouting.searchAccountPlaceholder',
                                )}
                                            onInput={($event: any) => searchAccountsByRule(rule, true, $event.target.value)}
                                            onFocus={() => onAccountSearchFocus(rule, true)}
                                            value={accountSearchKeyword.value[getEditRuleSearchKey(rule)] ?? ''}
                                            onChange={($event: any) => { accountSearchKeyword.value[getEditRuleSearchKey(rule)] = $event.target.value }} />
                                          {showAccountDropdown.value[getEditRuleSearchKey(rule)] &&
                                accountSearchResults.value[getEditRuleSearchKey(rule)]
                                  ?.length > 0 ? <div className="absolute z-50 mt-1 max-h-48 w-full space-y-0.5 overflow-auto border p-1 shadow-lg border-[var(--surface-edge)] surface-panel">
                                              {vFor(accountSearchResults.value[
                                  getEditRuleSearchKey(rule)
                                ], (account) => (<button className={cls("w-full rounded-[var(--surface-radius-item)] px-3 py-2 text-left text-sm hover:surface-hover surface-control", {
                                  'opacity-50': rule.accounts.some(
                                    (a) => a.id === account.id,
                                  ),
                                })}
                                                  type="button"
                                                  onClick={() => selectAccount(rule, account, true)}
                                                  disabled={rule.accounts.some((a) => a.id === account.id)}
                                                  key={account.id}>
                                                  <span>{account.name}</span>
                                                  <span className="ml-2 text-xs surface-muted">#{account.id}</span>
                                                </button>))}
                                            </div> : null}
                                        </div>
                                        <p className="text-xs mt-1 surface-muted">{t("admin.groups.modelRouting.accountsHint")}</p>
                                      </div>
                                    </div>
                                    <button className="mt-5 p-1.5 hover:text-red-500 transition-colors surface-control surface-muted"
                                      type="button"
                                      onClick={() => removeEditRoutingRule(rule)}
                                      title={t('admin.groups.modelRouting.removeRule')}><Icon name="trash" size="sm" /></button>
                                  </div>
                                </div>))}
                            </div> : null}
                          {editForm.model_routing_enabled ? <button className="mt-3 flex items-center gap-1.5 text-sm text-primary-600 hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300 surface-control"
                              type="button"
                              onClick={addEditRoutingRule}><Icon name="plus" size="sm" />{" "}{t("admin.groups.modelRouting.addRule")}</button> : null}
                        </div> : null}</Fragment> : null}
                </form> : null}
            </BaseDialog>
      <ConfirmDialog open={showDeleteDialog.value}
              title={t('admin.groups.deleteGroup')}
              message={deleteConfirmMessage.value}
              confirmText={t('common.delete')}
              cancelText={t('common.cancel')}
              danger={true}
              onConfirm={confirmDelete}
              onClose={() => showDeleteDialog.value = false} />
      <ConfirmDialog open={showUnsupportedLiveConfirm.value}
              title={t('admin.groups.openaiLive.unsupportedTitle')}
              message={t('admin.groups.openaiLive.unsupportedMessage')}
              confirmText={t('admin.groups.openaiLive.enableAnyway')}
              cancelText={t('common.cancel')}
              danger={true}
              onConfirm={confirmUnsupportedLive}
              onClose={cancelUnsupportedLive} />
      <BaseDialog open={showSortModal.value}
              title={t('admin.groups.sortOrder')}
              width="normal"
              onClose={closeSortModal}
              footer={<Fragment><div className="flex justify-end gap-3 pt-4">
                  <button className="btn btn-secondary" onClick={closeSortModal} type="button">{t("common.cancel")}</button>
                  <button className="btn btn-primary" onClick={saveSortOrder} disabled={sortSubmitting.value}>
                    {sortSubmitting.value ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg> : null}
                    {sortSubmitting.value ? t("common.saving") : t("common.save")}
                  </button>
                </div></Fragment>}>
              <div className="space-y-4">
                <p className="text-sm surface-muted">{t("admin.groups.sortOrderHint")}</p>
                <VueDraggable className="space-y-2"
                  animation={200}
                  modelValue={sortableGroups.value}
                  onChange={(v: any) => { sortableGroups.value = v }}>
                  {vFor(sortableGroups.value, (group) => (<div className="flex cursor-grab items-center gap-3 rounded-lg border border-[var(--surface-edge)] surface-inset p-3 transition-shadow hover:shadow-md active:cursor-grabbing"
                      key={group.id}>
                      <div className="surface-muted"><Icon name="menu" size="md" /></div>
                      <div className="flex-1">
                        <div className="font-medium text-gray-900 dark:text-white">{group.name}</div>
                        <div className="text-xs surface-muted">
                          <span className={cls([
                          'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium',
                          group.platform === 'anthropic'
                            ? 'bg-orange-100/[0.15] text-orange-700 dark:bg-orange-900/30 dark:text-orange-400'
                            : group.platform === 'openai'
                              ? 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
                              : group.platform === 'antigravity'
                                ? 'bg-purple-100/[0.15] text-purple-700 dark:bg-purple-900/30 dark:text-purple-400'
                                : group.platform === 'grok'
                                  ? 'bg-zinc-200 text-zinc-800 dark:bg-zinc-700 dark:text-zinc-100'
                                  : group.platform === 'kimi'
                                    ? 'bg-pink-100/[0.15] text-pink-700 dark:bg-pink-900/30 dark:text-pink-400'
                                    : group.platform === 'zhipu'
                                      ? 'bg-indigo-100/[0.15] text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400'
                                      : group.platform === 'deepseek'
                                        ? 'bg-teal-100/[0.15] text-teal-700 dark:bg-teal-900/30 dark:text-teal-400'
                                        : group.platform === 'minimax'
                                          ? 'bg-rose-100/[0.15] text-rose-700 dark:bg-rose-900/30 dark:text-rose-400'
                                        : group.platform === 'opencode_go'
                                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300'
                                        : group.platform === 'ollama_cloud'
                                          ? 'bg-stone-100 text-stone-800 dark:bg-stone-900/30 dark:text-stone-300'
                                          : 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
                        ])}>{t("admin.groups.platforms." + group.platform, platformLabel(group.platform))}</span>
                        </div>
                      </div>
                      <div className="text-sm surface-muted">#{group.id}</div>
                    </div>))}
                </VueDraggable>
              </div>
            </BaseDialog>
      <BaseDialog open={showCompositeRoutesModal.value}
              title={compositeRoutesGroup.value
                ? t('admin.groups.compositeRoutes.titleWithGroup', {
                    name: compositeRoutesGroup.value.name,
                  })
                : t('admin.groups.compositeRoutes.title')}
              width="wide"
              onClose={closeCompositeRoutesModal}
              footer={<Fragment><div className="flex justify-end pt-4">
                  <button className="btn btn-secondary" type="button" onClick={closeCompositeRoutesModal}>{t("common.close")}</button>
                </div></Fragment>}>
              <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)]">
                <section className="min-w-0">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{t("admin.groups.compositeRoutes.routes")}</h3>
                    <button className="btn btn-secondary btn-sm" type="button" disabled={compositeRoutesLoading.value} onClick={loadCompositeRoutes}>
                      <Icon className={cls(compositeRoutesLoading.value ? 'animate-spin' : '')} name="refresh" size="sm" />
                    </button>
                  </div>
                  <div className="overflow-hidden rounded-lg border border-[var(--surface-edge)]">
                    {compositeRoutesLoading.value ? <div className="flex h-36 items-center justify-center text-sm surface-muted">{t("common.loading")}</div> : compositeRoutes.value.length === 0 ? <div className="flex h-36 items-center justify-center text-sm surface-muted">{t("admin.groups.compositeRoutes.empty")}</div> : <div className="record-table-scroll record-table-dialog-scroll table-container overflow-x-auto">
                        <table className="record-table min-w-full divide-y divide-[var(--surface-edge)] text-sm">
                          <thead className="text-left text-xs font-medium uppercase tracking-wide surface-muted">
                            <tr>
                              <th className="px-3 py-2">{t("admin.groups.compositeRoutes.publicModel")}</th>
                              <th className="px-3 py-2">{t("admin.groups.compositeRoutes.target")}</th>
                              <th className="px-3 py-2">{t("admin.groups.compositeRoutes.scope")}</th>
                              <th className="px-3 py-2 text-right">{t("admin.groups.columns.actions")}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--surface-edge)]">
                            {vFor(compositeRoutes.value, (route) => (<tr className={cls(!route.enabled && 'opacity-60')} key={route.id}>
                                <td className="max-w-[15rem] px-3 py-2">
                                  <div className="break-all font-medium text-gray-900 dark:text-white">{route.public_model}</div>
                                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                    <span className="badge badge-gray">{compositeRouteMatchLabel(route.match_type)}</span>
                                    {!route.enabled ? <span className="badge badge-danger">{t("admin.accounts.status.inactive")}</span> : null}
                                  </div>
                                </td>
                                <td className="px-3 py-2">
                                  <div className="flex items-center gap-1.5 text-gray-900 dark:text-white">
                                    <PlatformIcon platform={route.target_platform} size="xs" />
                                    <span>{formatCompositePlatform(route.target_platform)}</span>
                                  </div>
                                  <div className="mt-1 break-all text-xs surface-muted">{route.upstream_model || route.public_model}</div>
                                </td>
                                <td className="px-3 py-2">
                                  <div className="surface-muted">{formatCompositeEndpoint(route.endpoint)}</div>
                                  <div className="text-xs surface-muted">{t("admin.groups.compositeRoutes.priority")}{": "}{route.priority}</div>
                                </td>
                                <td className="px-3 py-2">
                                  <div className="flex justify-end gap-1">
                                    <button className="rounded p-1.5 hover:surface-hover hover:text-primary-600 dark:hover:text-primary-400 surface-control surface-muted"
                                      type="button"
                                      title={t('common.edit')}
                                      onClick={() => editCompositeRoute(route)}><Icon name="edit" size="sm" /></button>
                                    <button className="rounded p-1.5 hover:bg-red-50/25 hover:text-red-600 dark:hover:bg-red-900/20 dark:hover:text-red-400 surface-control surface-muted"
                                      type="button"
                                      title={t('common.delete')}
                                      onClick={() => deleteCompositeRoute(route)}><Icon name="trash" size="sm" /></button>
                                  </div>
                                </td>
                              </tr>))}
                          </tbody>
                        </table>
                      </div>}
                  </div>
                </section>
                <section className="space-y-5">
                  <form className="space-y-3" onSubmit={($event: any) => { $event.preventDefault(); saveCompositeRoute() }}>
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                        {compositeRouteEditingId.value
                          ? t("admin.groups.compositeRoutes.editRoute")
                          : t("admin.groups.compositeRoutes.addRoute")}
                      </h3>
                      {compositeRouteEditingId.value ? <button className="text-xs font-medium hover:text-gray-700 dark:hover:text-gray-200 surface-control surface-muted"
                          type="button"
                          onClick={resetCompositeRouteForm}>{t("common.cancel")}</button> : null}
                    </div>
                    <div>
                      <label className="input-label">{t("admin.groups.compositeRoutes.publicModel")}</label>
                      <input className="input"
                        type="text"
                        required
                        placeholder="openrouter/gpt-5"
                        aria-label={t('admin.groups.compositeRoutes.publicModel')}
                        value={compositeRouteForm.public_model ?? ''}
                        onChange={($event: any) => { compositeRouteForm.public_model = $event.target.value.trim() }} />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="input-label">{t("admin.groups.compositeRoutes.matchType")}</label>
                        <Select options={compositeRouteMatchOptions.value}
                          value={compositeRouteForm.match_type}
                          onChange={(v: any) => { compositeRouteForm.match_type = v }} />
                      </div>
                      <div>
                        <label className="input-label">{t("admin.groups.compositeRoutes.endpoint")}</label>
                        <Select options={compositeRouteEndpointOptions.value}
                          value={compositeRouteForm.endpoint}
                          onChange={(v: any) => { compositeRouteForm.endpoint = v }} />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="input-label">{t("admin.groups.compositeRoutes.targetPlatform")}</label>
                        <Select options={compositeRoutePlatformOptions.value}
                          ariaLabel={t('admin.groups.compositeRoutes.targetPlatform')}
                          value={compositeRouteForm.target_platform}
                          onChange={(v: any) => { compositeRouteForm.target_platform = v }} />
                      </div>
                      <div>
                        <label className="input-label">{t("admin.groups.compositeRoutes.priority")}</label>
                        <input className="input"
                          type="number"
                          min="1"
                          step="1"
                          value={compositeRouteForm.priority ?? ''}
                          onChange={($event: any) => { compositeRouteForm.priority = toNumber($event.target.value) }} />
                      </div>
                    </div>
                    <div>
                      <label className="input-label">{t("admin.groups.compositeRoutes.upstreamModel")}</label>
                      <input className="input"
                        type="text"
                        placeholder="gpt-5"
                        aria-label={t('admin.groups.compositeRoutes.upstreamModel')}
                        value={compositeRouteForm.upstream_model ?? ''}
                        onChange={($event: any) => { compositeRouteForm.upstream_model = $event.target.value.trim() }} />
                      <p className="mt-1 text-xs surface-muted">{t("admin.groups.compositeRoutes.upstreamModelHint")}</p>
                    </div>
                    <div>
                      <label className="input-label">{t("admin.groups.compositeRoutes.notes")}</label>
                      <textarea className="input"
                        rows={2}
                        value={compositeRouteForm.notes ?? ''}
                        onChange={($event: any) => { compositeRouteForm.notes = $event.target.value.trim() }}></textarea>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <label className="flex items-center gap-2 text-sm surface-muted">
                        <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500 dark:bg-dark-700"
                          type="checkbox"
                          checked={chkChecked(compositeRouteForm.enabled, undefined, undefined)}
                          onChange={($event: any) => { compositeRouteForm.enabled = chkNext(compositeRouteForm.enabled, undefined, $event.target.checked, undefined, undefined) as any }} />
                        {" "}
                        {t("admin.groups.compositeRoutes.enabled")}
                      </label>
                      <button className="btn btn-primary" type="submit" disabled={compositeRouteSaving.value}>
                        {!compositeRouteSaving.value ? <Icon className="mr-2" name="check" size="sm" /> : null}
                        {compositeRouteEditingId.value ? t("common.update") : t("common.create")}
                      </button>
                    </div>
                  </form>
                  <div className="border-t border-[var(--surface-edge)] pt-4">
                    <h3 className="mb-3 text-sm font-semibold text-gray-900 dark:text-white">{t("admin.groups.compositeRoutes.preview")}</h3>
                    <div className="space-y-3">
                      <input className="input"
                        type="text"
                        placeholder="openrouter/gpt-5"
                        onKeyUp={($event: any) => { if ($event.key !== "Enter") return; previewCompositeRoute() }}
                        value={compositePreviewModel.value ?? ''}
                        onChange={($event: any) => { compositePreviewModel.value = $event.target.value.trim() }} />
                      <div className="flex gap-2">
                        <Select className="min-w-0 flex-1"
                          options={compositeRouteEndpointOptions.value}
                          value={compositePreviewEndpoint.value}
                          onChange={(v: any) => { compositePreviewEndpoint.value = v }} />
                        <button className="btn btn-secondary"
                          type="button"
                          disabled={compositePreviewLoading.value || !compositePreviewModel.value}
                          onClick={previewCompositeRoute}><Icon name="play" size="sm" /></button>
                      </div>
                      {compositePreviewDecision.value ? <div className="rounded-lg border border-[var(--surface-edge)] surface-inset p-3 text-sm">
                          <div className="mb-2 flex items-center gap-2">
                            <span className={cls([
                            'badge',
                            compositePreviewDecision.value.matched
                              ? 'badge-success'
                              : 'badge-danger',
                          ])}>
                              {compositePreviewDecision.value.matched
                              ? t("admin.groups.compositeRoutes.matched")
                              : t("admin.groups.compositeRoutes.notMatched")}
                            </span>
                            <span className="badge badge-gray">
                              {compositeRouteSourceLabel(
                              compositePreviewDecision.value.source,
                            )}
                            </span>
                          </div>
                          {compositePreviewDecision.value.matched ? <div className="space-y-1 surface-muted">
                              {compositePreviewDecision.value.candidate_platforms?.length ? <div>
                                  {t("admin.groups.compositeRoutes.candidatePlatforms")}
                                  {": "}
                                  {compositePreviewDecision.value.candidate_platforms
                              .map((p) => formatCompositePlatform(p))
                              .join(", ")}
                                </div> : <div>
                                  {t("admin.groups.compositeRoutes.targetPlatform")}
                                  {": "}
                                  {formatCompositePlatform(
                              compositePreviewDecision.value.target_platform,
                            )}
                                </div>}
                              <div className="break-all">
                                {t("admin.groups.compositeRoutes.upstreamModel")}
                                {": "}
                                {compositePreviewDecision.value.upstream_model ||
                            compositePreviewDecision.value.public_model}
                              </div>
                            </div> : <div className="surface-muted">{compositePreviewDecision.value.reason}</div>}
                        </div> : null}
                    </div>
                  </div>
                </section>
              </div>
            </BaseDialog>
      <GroupRateMultipliersModal show={showRateMultipliersModal.value}
              group={rateMultipliersGroup.value}
              onClose={() => showRateMultipliersModal.value = false}
              onSuccess={loadGroups} />
      <GroupRPMOverridesModal show={showRPMOverridesModal.value}
              group={rpmOverridesGroup.value}
              onClose={() => showRPMOverridesModal.value = false}
              onSuccess={loadGroups} />
    </>
  )
}
