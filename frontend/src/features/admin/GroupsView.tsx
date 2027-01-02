/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
import { Fragment, useEffect, useRef, useState } from 'react'
import type { ComponentRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useInRouterContext, useLocation } from 'react-router-dom'
import { cls } from '@/utils/classNames'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { useOnboardingStore } from '@/stores/onboarding'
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
import { createKeyedDebouncedSearch } from '@/hooks/useKeyedDebouncedSearch';
import { getPersistedPageSize } from '@/hooks/usePersistedPageSize';
import {
  createDefaultMessagesDispatchFormState,
  messagesDispatchConfigToFormState,
  messagesDispatchFormStateToConfig,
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
  type ModelAllowlistState,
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
import { PageHead } from '@/components/layout/PageHead'
import { Icon } from '@/components/common/Icon'
import { Select } from '@/components/common/Select'
import { DataTable, type DataColumn as Column } from '@/components/common/DataTable'
import PlatformIcon from '@/components/common/PlatformIcon'
import { GroupCapacityBadge } from '@/components/common/GroupCapacityBadge'
import { ActionMenu, type ActionMenuItem } from '@/components/common/ActionMenu'
import EmptyStateAdapter from '@/components/common/EmptyStateAdapter'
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
import { DraggableList } from '@/components/common/DraggableList'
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
  accounts: SimpleAccount[];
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

const ALWAYS_VISIBLE_COLUMNS = new Set(["name", "actions"]);
const DEFAULT_HIDDEN_COLUMNS = ["id"];
const HIDDEN_COLUMNS_KEY = "group-hidden-columns";
const COLUMN_SETTINGS_VERSION_KEY = "group-column-settings-version";
const COLUMN_SETTINGS_VERSION = 2;
const VERSION_NEW_HIDDEN_COLUMNS: Record<number, string[]> = {
  2: ["id"],
};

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

const applyAddGroupPricing = (form: { model_pricing: PricingFormEntry[] }) => ({
  model_pricing: [...form.model_pricing, emptyGroupPricing()],
});

const applyRemoveGroupPricing = (
  form: { model_pricing: PricingFormEntry[]; billing_rate_policy: BillingRatePolicy; platform: string },
  index: number,
) => {
  const entry = form.model_pricing[index];
  if (!entry) return null;
  return {
    billing_rate_policy: removeModelCardRates(form.billing_rate_policy, entry, form.platform),
    model_pricing: form.model_pricing.filter((_, i) => i !== index),
  };
};

const applyUpdateGroupPricing = (
  form: { model_pricing: PricingFormEntry[]; billing_rate_policy: BillingRatePolicy; platform: string },
  index: number,
  next: PricingFormEntry,
) => {
  const previous = form.model_pricing[index];
  let billing_rate_policy = form.billing_rate_policy;
  if (previous) {
    const remaining = new Set(next.models.map((model) => model.toLowerCase()));
    const removed = { ...previous, models: previous.models.filter((model) => !remaining.has(model.toLowerCase())) };
    billing_rate_policy = removeModelCardRates(billing_rate_policy, removed, form.platform);
  }
  const model_pricing = [...form.model_pricing];
  model_pricing[index] = next;
  return { billing_rate_policy, model_pricing };
};

const createCodexManifestDefaults = (): CodexModelsManifestConfig => ({
  enabled: false,
  account_ids: [],
  fallback_to_scheduler: false,
});

const createDefaultCompositeRouteForm = (): CompositeRouteFormState => ({
  public_model: "",
  match_type: "exact",
  target_platform: "openai",
  upstream_model: "",
  endpoint: "any",
  priority: 100,
  enabled: true,
  notes: "",
});

const messagesDispatchResetPatch = () => {
  const defaults = createDefaultMessagesDispatchFormState();
  return {
    allow_messages_dispatch: defaults.allow_messages_dispatch,
    opus_mapped_model: defaults.opus_mapped_model,
    sonnet_mapped_model: defaults.sonnet_mapped_model,
    haiku_mapped_model: defaults.haiku_mapped_model,
    exact_model_mappings: [] as MessagesDispatchMappingRow[],
  };
};

const cloneModelAllowlist = (current: ModelAllowlistState): ModelAllowlistState => ({
  ...current,
  savedModels: [...current.savedModels],
  items: current.items.map((item) => ({ ...item })),
});

type ImagePricingFormSlice = Pick<
  ImagePricingFormState,
  "platform" | "subscription_type" | "image_count_billing" | "allow_image_generation" | "allow_batch_image_generation" | "batch_image_discount_multiplier" | "batch_image_hold_multiplier"
>;

const resetDisabledBatchImagePricingPatch = (form: ImagePricingFormSlice): Record<string, any> => {
  const patch: Record<string, any> = {};
  if (form.platform !== "gemini" || form.subscription_type === "subscription" || !form.allow_image_generation) {
    patch.allow_batch_image_generation = false;
  }
  const allowBatch = "allow_batch_image_generation" in patch
    ? patch.allow_batch_image_generation
    : form.allow_batch_image_generation;
  if (!allowBatch) {
    patch.batch_image_discount_multiplier = 0.5;
    patch.batch_image_hold_multiplier = 0.6;
  }
  if (
    !form.allow_image_generation ||
    (form.platform !== "composite" && form.platform !== "openai")
  ) {
    patch.image_count_billing = false;
  }
  return patch;
};

const resetDisabledBatchImagePricing = (form: ImagePricingFormSlice) => {
  Object.assign(form, resetDisabledBatchImagePricingPatch(form));
};


function createDefaultCreateForm() {
  const createMessagesDispatchDefaults = createDefaultMessagesDispatchFormState();
  return {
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
    video_rate_independent: false,
    video_rate_multiplier: 1,
    video_price_480p: null as number | null,
    video_price_720p: null as number | null,
    video_price_1080p: null as number | null,
    video_model_prices: createVideoModelPricesForm(),
    web_search_price_per_call: null as number | null,
    search_price_per_1k: null as number | null,
    audio_realtime_price_per_min: null as number | null,
    audio_tts_price_per_million_chars: null as number | null,
    audio_stt_price_per_hour: null as number | null,
    peak_rate_enabled: false,
    peak_start: "",
    peak_end: "",
    peak_rate_multiplier: 1.0,
    profit_control_enabled: false,
    profit_min_margin_percent: 0,
    profit_safety_buffer_percent: 0,
    claude_code_only: false,
    fallback_group_id: null as number | null,
    fallback_group_id_on_invalid_request: null as number | null,
    allow_messages_dispatch: false,
    allow_live: false,
    opus_mapped_model: createMessagesDispatchDefaults.opus_mapped_model,
    sonnet_mapped_model: createMessagesDispatchDefaults.sonnet_mapped_model,
    haiku_mapped_model: createMessagesDispatchDefaults.haiku_mapped_model,
    exact_model_mappings: [] as MessagesDispatchMappingRow[],
    require_oauth_only: false,
    require_privacy_set: false,
    model_routing_enabled: false,
    supported_model_scopes: ["claude", "gemini_text", "gemini_image"] as string[],
    mcp_xml_inject: true,
    copy_accounts_from_group_ids: [] as number[],
    rpm_limit: 0 as number,
    max_reasoning_effort: "",
    max_reasoning_effort_over_limit: reasoningEffortOverLimitDowngrade as string,
    reasoning_effort_mappings: [] as ReasoningEffortMappingRow[],
  };
}

function createDefaultEditForm() {
  const editMessagesDispatchDefaults = createDefaultMessagesDispatchFormState();
  return {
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
    video_rate_independent: false,
    video_rate_multiplier: 1,
    video_price_480p: null as number | null,
    video_price_720p: null as number | null,
    video_price_1080p: null as number | null,
    video_model_prices: createVideoModelPricesForm(),
    web_search_price_per_call: null as number | null,
    search_price_per_1k: null as number | null,
    audio_realtime_price_per_min: null as number | null,
    audio_tts_price_per_million_chars: null as number | null,
    audio_stt_price_per_hour: null as number | null,
    peak_rate_enabled: false,
    peak_start: "",
    peak_end: "",
    peak_rate_multiplier: 1.0,
    profit_control_enabled: false,
    profit_min_margin_percent: 0,
    profit_safety_buffer_percent: 0,
    claude_code_only: false,
    fallback_group_id: null as number | null,
    fallback_group_id_on_invalid_request: null as number | null,
    allow_messages_dispatch: false,
    allow_live: false,
    default_mapped_model: "",
    opus_mapped_model: editMessagesDispatchDefaults.opus_mapped_model,
    sonnet_mapped_model: editMessagesDispatchDefaults.sonnet_mapped_model,
    haiku_mapped_model: editMessagesDispatchDefaults.haiku_mapped_model,
    exact_model_mappings: [] as MessagesDispatchMappingRow[],
    require_oauth_only: false,
    require_privacy_set: false,
    model_routing_enabled: false,
    supported_model_scopes: ["claude", "gemini_text", "gemini_image"] as string[],
    mcp_xml_inject: true,
    copy_accounts_from_group_ids: [] as number[],
    rpm_limit: 0 as number,
    max_reasoning_effort: "",
    max_reasoning_effort_over_limit: reasoningEffortOverLimitDowngrade as string,
    reasoning_effort_mappings: [] as ReasoningEffortMappingRow[],
  };
}

function createInitialState() {
  return {
    groups: [] as AdminGroup[],
    loading: false,
    quotaResetSourceAccounts: [] as Account[],
    quotaResetSourcesLoading: false,
    usageMap: new Map<number, GroupUsageSummary>(),
    usageLoading: false,
    capacityMap: new Map<number, {
      concurrencyUsed: number;
      concurrencyMax: number;
      sessionsUsed: number;
      sessionsMax: number;
      rpmUsed: number;
      rpmMax: number;
    }>(),
    searchQuery: "",
    filters: { platform: "", status: "", is_exclusive: "" },
    pagination: { page: 1, page_size: getPersistedPageSize(), total: 0, pages: 0 },
    sortState: { sort_by: "sort_order", sort_order: "asc" as "asc" | "desc" },
    showCreateModal: false,
    showEditModal: false,
    showDeleteDialog: false,
    pendingLiveForm: null as "create" | "edit" | null,
    liveCapability: null as { supported: boolean; reason?: string } | null,
    showSortModal: false,
    submitting: false,
    sortSubmitting: false,
    editingGroup: null as AdminGroup | null,
    deletingGroup: null as AdminGroup | null,
    duplicatingGroupIds: new Set<number>(),
    showRateMultipliersModal: false,
    rateMultipliersGroup: null as AdminGroup | null,
    showRPMOverridesModal: false,
    rpmOverridesGroup: null as AdminGroup | null,
    sortableGroups: [] as AdminGroup[],
    showCompositeRoutesModal: false,
    compositeRoutesGroup: null as AdminGroup | null,
    compositeRoutes: [] as CompositeModelRoute[],
    compositeRoutesLoading: false,
    compositeRouteSaving: false,
    compositeRouteEditingId: null as number | null,
    compositePreviewModel: "",
    compositePreviewEndpoint: "any" as CompositeRouteEndpoint,
    compositePreviewLoading: false,
    compositePreviewDecision: null as CompositeRouteDecision | null,
    compositeRouteForm: createDefaultCompositeRouteForm(),
    createModelAllowlistState: createInitialModelAllowlistState(),
    editModelAllowlistState: createInitialModelAllowlistState(),
    createModelAllowlistLoading: false,
    editModelAllowlistLoading: false,
    editCodexManifestConfig: createCodexManifestDefaults(),
    editCodexManifestAccountNames: {} as Record<number, string>,
    createAllowlistCustomEntry: "",
    editAllowlistCustomEntry: "",
    createAllowlistCustomErrorKey: null as string | null,
    editAllowlistCustomErrorKey: null as string | null,
    createForm: createDefaultCreateForm(),
    editForm: createDefaultEditForm(),
    createModelRoutingRules: [] as ModelRoutingRule[],
    editModelRoutingRules: [] as ModelRoutingRule[],
    accountSearchKeyword: {} as Record<string, string>,
    accountSearchResults: {} as Record<string, SimpleAccount[]>,
    showAccountDropdown: {} as Record<string, boolean>,
    hiddenColumns: new Set<string>(),
    showColumnDropdown: false,
  };
}

type GroupsState = ReturnType<typeof createInitialState>;

export default function GroupsView() {
  const inRouter = useInRouterContext();
  return inRouter ? <GroupsViewRoute /> : <GroupsViewContent search="" />;
}

function GroupsViewRoute() {
  const location = useLocation();
  return <GroupsViewContent search={location.search} />;
}

function GroupsViewContent({ search }: { search: string }) {
  const { t } = useTranslation();
  const isSimpleMode = useAuthStore.getState().isSimpleMode;
  const [state, setState] = useState(createInitialState);
  const stateRef = useRef(state);
  stateRef.current = state;
  const update = (patch: Partial<GroupsState>) => {
    const next = { ...stateRef.current, ...patch };
    stateRef.current = next;
    setState(next);
  };
  const updateCreateForm = (patch: any) => update({ createForm: { ...stateRef.current.createForm, ...patch } });
  const updateEditForm = (patch: any) => update({ editForm: { ...stateRef.current.editForm, ...patch } });
  const updateFilters = (patch: any) => update({ filters: { ...stateRef.current.filters, ...patch } });
  const updatePagination = (patch: any) => update({ pagination: { ...stateRef.current.pagination, ...patch } });
  const updateSortState = (patch: any) => update({ sortState: { ...stateRef.current.sortState, ...patch } });
  const updateCompositeRouteForm = (patch: any) => update({ compositeRouteForm: { ...stateRef.current.compositeRouteForm, ...patch } });

  const {
    groups, loading, quotaResetSourceAccounts, quotaResetSourcesLoading, usageMap, usageLoading, capacityMap,
    searchQuery, filters, pagination, showCreateModal, showEditModal, showDeleteDialog, pendingLiveForm,
    showSortModal, submitting, sortSubmitting, editingGroup, deletingGroup, duplicatingGroupIds,
    showRateMultipliersModal, rateMultipliersGroup, showRPMOverridesModal, rpmOverridesGroup, sortableGroups,
    showCompositeRoutesModal, compositeRoutesGroup, compositeRoutes, compositeRoutesLoading, compositeRouteSaving,
    compositeRouteEditingId, compositePreviewModel, compositePreviewEndpoint, compositePreviewLoading,
    compositePreviewDecision, compositeRouteForm, createModelAllowlistState, editModelAllowlistState,
    createModelAllowlistLoading, editModelAllowlistLoading, editCodexManifestConfig, editCodexManifestAccountNames,
    createAllowlistCustomEntry, editAllowlistCustomEntry, createAllowlistCustomErrorKey, editAllowlistCustomErrorKey,
    createForm, editForm, createModelRoutingRules, editModelRoutingRules, accountSearchKeyword, accountSearchResults,
    showAccountDropdown, hiddenColumns, showColumnDropdown,
  } = state;

  const columnDropdownRef = useRef<HTMLDivElement | null>(null);
  const createReasoningEffortPolicyRef = useRef<ReasoningEffortPolicyFieldsExpose | null>(null);
  const editReasoningEffortPolicyRef = useRef<ReasoningEffortPolicyFieldsExpose | null>(null);
  const editCodexManifestRef = useRef<CodexManifestAccountsFieldExpose | null>(null);
  const createLongContextRef = useRef<ComponentRef<typeof LongContextPolicyFields> | null>(null);
  const createBillingRatePolicyRef = useRef<ComponentRef<typeof BillingRatePolicyFields> | null>(null);
  const editLongContextRef = useRef<ComponentRef<typeof LongContextPolicyFields> | null>(null);
  const editBillingRatePolicyRef = useRef<ComponentRef<typeof BillingRatePolicyFields> | null>(null);
  const createModelBillingRatePolicyRef = useRef<ComponentRef<typeof BillingRatePolicyFields> | null>(null);
  const editModelBillingRatePolicyRef = useRef<ComponentRef<typeof BillingRatePolicyFields> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const quotaResetSourcesRequestIDRef = useRef(0);
  const editLoadSequenceRef = useRef(0);
  const liveCapabilityRequestRef = useRef<Promise<{ supported: boolean; reason?: string }> | null>(null);
  const sortSnapshotRef = useRef<AdminGroup[]>([]);

  const modelAllowlistCandidatesTrackerRef = useRef<ReturnType<typeof createModelAllowlistCandidatesTracker> | null>(null);
  if (!modelAllowlistCandidatesTrackerRef.current) {
    modelAllowlistCandidatesTrackerRef.current = createModelAllowlistCandidatesTracker();
  }
  const modelAllowlistCandidatesTracker = modelAllowlistCandidatesTrackerRef.current;

  const resolveCreateRuleKeyRef = useRef<((item: ModelRoutingRule) => string) | null>(null);
  if (!resolveCreateRuleKeyRef.current) resolveCreateRuleKeyRef.current = createStableObjectKeyResolver<ModelRoutingRule>("create-rule");
  const resolveCreateRuleKey = resolveCreateRuleKeyRef.current!;
  const resolveEditRuleKeyRef = useRef<((item: ModelRoutingRule) => string) | null>(null);
  if (!resolveEditRuleKeyRef.current) resolveEditRuleKeyRef.current = createStableObjectKeyResolver<ModelRoutingRule>("edit-rule");
  const resolveEditRuleKey = resolveEditRuleKeyRef.current!;
  const resolveCreateMessagesDispatchRowKeyRef = useRef<((item: MessagesDispatchMappingRow) => string) | null>(null);
  if (!resolveCreateMessagesDispatchRowKeyRef.current) {
    resolveCreateMessagesDispatchRowKeyRef.current = createStableObjectKeyResolver<MessagesDispatchMappingRow>("create-messages-dispatch-row");
  }
  const resolveCreateMessagesDispatchRowKey = resolveCreateMessagesDispatchRowKeyRef.current!;
  const resolveEditMessagesDispatchRowKeyRef = useRef<((item: MessagesDispatchMappingRow) => string) | null>(null);
  if (!resolveEditMessagesDispatchRowKeyRef.current) {
    resolveEditMessagesDispatchRowKeyRef.current = createStableObjectKeyResolver<MessagesDispatchMappingRow>("edit-messages-dispatch-row");
  }
  const resolveEditMessagesDispatchRowKey = resolveEditMessagesDispatchRowKeyRef.current!;

  const accountSearchRunnerRef = useRef<ReturnType<typeof createKeyedDebouncedSearch<SimpleAccount[]>> | null>(null);
  if (!accountSearchRunnerRef.current) {
    accountSearchRunnerRef.current = createKeyedDebouncedSearch<SimpleAccount[]>(() => ({
      delay: 300,
      search: async (keyword, { signal }) => {
        const res = await adminAPI.accounts.list(
          1,
          20,
          { search: keyword, platform: "anthropic" },
          { signal },
        );
        return res.items.map((account) => ({ id: account.id, name: account.name }));
      },
      onSuccess: (key, result) => {
        update({ accountSearchResults: { ...stateRef.current.accountSearchResults, [key]: result } });
      },
      onError: (key) => {
        update({ accountSearchResults: { ...stateRef.current.accountSearchResults, [key]: [] } });
      },
    }));
  }
  const accountSearchRunner = accountSearchRunnerRef.current;

  const updateCreateAllowlist = (updater: (current: ModelAllowlistState) => void) => {
    const next = cloneModelAllowlist(stateRef.current.createModelAllowlistState);
    updater(next);
    update({ createModelAllowlistState: next });
  };
  const updateEditAllowlist = (updater: (current: ModelAllowlistState) => void) => {
    const next = cloneModelAllowlist(stateRef.current.editModelAllowlistState);
    updater(next);
    update({ editModelAllowlistState: next });
  };
  const resetCreateAllowlistState = (config?: Parameters<typeof createInitialModelAllowlistState>[0]) => {
    update({ createModelAllowlistState: createInitialModelAllowlistState(config) });
  };
  const resetEditAllowlistState = (config?: Parameters<typeof createInitialModelAllowlistState>[0]) => {
    update({ editModelAllowlistState: createInitialModelAllowlistState(config) });
  };
  const submitCreateAllowlistCustomEntry = () => {
    const next = cloneModelAllowlist(stateRef.current.createModelAllowlistState);
    const error = addCustomModelAllowlistItem(next, stateRef.current.createAllowlistCustomEntry);
    if (error === null) {
      update({ createModelAllowlistState: next, createAllowlistCustomEntry: "", createAllowlistCustomErrorKey: null });
    } else {
      update({ createAllowlistCustomErrorKey: `admin.groups.modelAllowlist.errors.${error}` });
    }
  };
  const submitEditAllowlistCustomEntry = () => {
    const next = cloneModelAllowlist(stateRef.current.editModelAllowlistState);
    const error = addCustomModelAllowlistItem(next, stateRef.current.editAllowlistCustomEntry);
    if (error === null) {
      update({ editModelAllowlistState: next, editAllowlistCustomEntry: "", editAllowlistCustomErrorKey: null });
    } else {
      update({ editAllowlistCustomErrorKey: `admin.groups.modelAllowlist.errors.${error}` });
    }
  };
  const setAllowlistItemSelected = (mode: "create" | "edit", index: number, selected: boolean) => {
    const updater = mode === "create" ? updateCreateAllowlist : updateEditAllowlist;
    updater((current) => {
      if (current.items[index]) current.items[index].selected = selected;
    });
  };
  const moveCreateModelAllowlistItem = (fromIndex: number, toIndex: number) => {
    updateCreateAllowlist((current) => moveModelAllowlistItem(current, fromIndex, toIndex));
  };
  const moveEditModelAllowlistItem = (fromIndex: number, toIndex: number) => {
    updateEditAllowlist((current) => moveModelAllowlistItem(current, fromIndex, toIndex));
  };

  const loadModelAllowlistCandidates = async (mode: "create" | "edit", groupID: number, platform: GroupPlatform) => {
    if (isSimpleMode) return;
    const request = { mode, groupID, platform };
    const requestID = modelAllowlistCandidatesTracker.next(request);
    if (mode === "create") update({ createModelAllowlistLoading: true });
    else update({ editModelAllowlistLoading: true });
    try {
      const models = await adminAPI.groups.getModelAllowlistCandidates(groupID, platform);
      if (!modelAllowlistCandidatesTracker.isCurrent(requestID, request)) {
        return;
      }
      const source = stateRef.current[mode === "create" ? "createModelAllowlistState" : "editModelAllowlistState"];
      const next = cloneModelAllowlist(source);
      setModelAllowlistCandidates(next, models);
      update(mode === "create" ? { createModelAllowlistState: next } : { editModelAllowlistState: next });
    } catch (error) {
      if (!modelAllowlistCandidatesTracker.isCurrent(requestID, request)) {
        return;
      }
      console.error("Error loading group models list candidates:", error);
    } finally {
      if (modelAllowlistCandidatesTracker.isCurrent(requestID, request)) {
        if (mode === "create") update({ createModelAllowlistLoading: false });
        else update({ editModelAllowlistLoading: false });
      }
    }
  };

  const clearAccountSearchStateByKey = (key: string) => {
    const current = stateRef.current;
    const accountSearchKeyword = { ...current.accountSearchKeyword };
    const accountSearchResults = { ...current.accountSearchResults };
    const showAccountDropdown = { ...current.showAccountDropdown };
    delete accountSearchKeyword[key];
    delete accountSearchResults[key];
    delete showAccountDropdown[key];
    update({ accountSearchKeyword, accountSearchResults, showAccountDropdown });
  };

  const clearAllAccountSearchState = () => {
    update({ accountSearchKeyword: {}, accountSearchResults: {}, showAccountDropdown: {} });
  };

  const searchAccounts = (key: string, keyword?: string) => {
    accountSearchRunner.trigger(key, keyword ?? stateRef.current.accountSearchKeyword[key] ?? "");
  };

  const searchAccountsByRule = (
    rule: ModelRoutingRule,
    isEdit: boolean = false,
    keyword?: string,
  ) => {
    searchAccounts(getRuleSearchKey(rule, isEdit), keyword);
  };

  const selectAccount = (
    rule: ModelRoutingRule,
    account: SimpleAccount,
    isEdit: boolean = false,
  ) => {
    if (!rule) return;
    if (!rule.accounts.some((a) => a.id === account.id)) {
      rule.accounts.push(account);
    }
    const key = getRuleSearchKey(rule, isEdit);
    const current = stateRef.current;
    update({
      accountSearchKeyword: { ...current.accountSearchKeyword, [key]: "" },
      showAccountDropdown: { ...current.showAccountDropdown, [key]: false },
      ...(isEdit
        ? { editModelRoutingRules: [...current.editModelRoutingRules] }
        : { createModelRoutingRules: [...current.createModelRoutingRules] }),
    });
  };

  const removeSelectedAccount = (
    rule: ModelRoutingRule,
    accountId: number,
    isEdit: boolean = false,
  ) => {
    if (!rule) return;
    rule.accounts = rule.accounts.filter((a) => a.id !== accountId);
    const current = stateRef.current;
    update(isEdit
      ? { editModelRoutingRules: [...current.editModelRoutingRules] }
      : { createModelRoutingRules: [...current.createModelRoutingRules] });
  };

  const toggleCreateScope = (scope: string) => {
    const current = stateRef.current.createForm.supported_model_scopes;
    updateCreateForm({
      supported_model_scopes: current.includes(scope)
        ? current.filter((item) => item !== scope)
        : [...current, scope],
    });
  };

  const toggleEditScope = (scope: string) => {
    const current = stateRef.current.editForm.supported_model_scopes;
    updateEditForm({
      supported_model_scopes: current.includes(scope)
        ? current.filter((item) => item !== scope)
        : [...current, scope],
    });
  };

  const onAccountSearchFocus = (
    rule: ModelRoutingRule,
    isEdit: boolean = false,
  ) => {
    const key = getRuleSearchKey(rule, isEdit);
    update({ showAccountDropdown: { ...stateRef.current.showAccountDropdown, [key]: true } });
    if (!stateRef.current.accountSearchResults[key]?.length) {
      searchAccounts(key);
    }
  };

  const addCreateRoutingRule = () => {
    update({ createModelRoutingRules: [...stateRef.current.createModelRoutingRules, { pattern: "", accounts: [] }] });
  };

  const removeCreateRoutingRule = (rule: ModelRoutingRule) => {
    const current = stateRef.current;
    const index = current.createModelRoutingRules.indexOf(rule);
    if (index === -1) return;
    const key = getCreateRuleSearchKey(rule);
    accountSearchRunner.clearKey(key);
    clearAccountSearchStateByKey(key);
    update({ createModelRoutingRules: stateRef.current.createModelRoutingRules.filter((item) => item !== rule) });
  };

  const addEditRoutingRule = () => {
    update({ editModelRoutingRules: [...stateRef.current.editModelRoutingRules, { pattern: "", accounts: [] }] });
  };

  const removeEditRoutingRule = (rule: ModelRoutingRule) => {
    const current = stateRef.current;
    const index = current.editModelRoutingRules.indexOf(rule);
    if (index === -1) return;
    const key = getEditRuleSearchKey(rule);
    accountSearchRunner.clearKey(key);
    clearAccountSearchStateByKey(key);
    update({ editModelRoutingRules: stateRef.current.editModelRoutingRules.filter((item) => item !== rule) });
  };

  const updateRoutingRule = (mode: "create" | "edit", rule: ModelRoutingRule, patch: Partial<ModelRoutingRule>) => {
    Object.assign(rule, patch);
    const current = stateRef.current;
    update(mode === "create"
      ? { createModelRoutingRules: [...current.createModelRoutingRules] }
      : { editModelRoutingRules: [...current.editModelRoutingRules] });
  };

  const updateDispatchRow = (mode: "create" | "edit", row: MessagesDispatchMappingRow, patch: Partial<MessagesDispatchMappingRow>) => {
    Object.assign(row, patch);
    if (mode === "create") updateCreateForm({ exact_model_mappings: [...stateRef.current.createForm.exact_model_mappings] });
    else updateEditForm({ exact_model_mappings: [...stateRef.current.editForm.exact_model_mappings] });
  };

  const addCreateMessagesDispatchMapping = () => {
    updateCreateForm({ exact_model_mappings: [...stateRef.current.createForm.exact_model_mappings, { claude_model: "", target_model: "" }] });
  };

  const removeCreateMessagesDispatchMapping = (row: MessagesDispatchMappingRow) => {
    const index = stateRef.current.createForm.exact_model_mappings.indexOf(row);
    if (index !== -1) {
      updateCreateForm({ exact_model_mappings: stateRef.current.createForm.exact_model_mappings.filter((_, i) => i !== index) });
    }
  };

  const addEditMessagesDispatchMapping = () => {
    updateEditForm({ exact_model_mappings: [...stateRef.current.editForm.exact_model_mappings, { claude_model: "", target_model: "" }] });
  };

  const removeEditMessagesDispatchMapping = (row: MessagesDispatchMappingRow) => {
    const index = stateRef.current.editForm.exact_model_mappings.indexOf(row);
    if (index !== -1) {
      updateEditForm({ exact_model_mappings: stateRef.current.editForm.exact_model_mappings.filter((_, i) => i !== index) });
    }
  };

  const addGroupPricingTo = (mode: "create" | "edit") => {
    if (mode === "create") updateCreateForm(applyAddGroupPricing(stateRef.current.createForm));
    else updateEditForm(applyAddGroupPricing(stateRef.current.editForm));
  };

  const updateGroupPricingIn = (mode: "create" | "edit", index: number, next: PricingFormEntry) => {
    if (mode === "create") updateCreateForm(applyUpdateGroupPricing(stateRef.current.createForm, index, next));
    else updateEditForm(applyUpdateGroupPricing(stateRef.current.editForm, index, next));
  };

  const removeGroupPricingFrom = (mode: "create" | "edit", index: number) => {
    const form = mode === "create" ? stateRef.current.createForm : stateRef.current.editForm;
    const patch = applyRemoveGroupPricing(form, index);
    if (!patch) return;
    if (mode === "create") updateCreateForm(patch);
    else updateEditForm(patch);
  };

  const removeGroupPricingRateOnly = (mode: "create" | "edit", index: number) => {
    if (mode === "create") updateCreateForm({ model_pricing: stateRef.current.createForm.model_pricing.filter((_, i) => i !== index) });
    else updateEditForm({ model_pricing: stateRef.current.editForm.model_pricing.filter((_, i) => i !== index) });
  };

  const updateVideoModelPrice = (mode: "create" | "edit", familyKey: string, resolutionKey: string, value: number | null) => {
    const form = mode === "create" ? stateRef.current.createForm : stateRef.current.editForm;
    const video_model_prices = {
      ...form.video_model_prices,
      [familyKey]: { ...form.video_model_prices[familyKey], [resolutionKey]: value },
    };
    if (mode === "create") updateCreateForm({ video_model_prices });
    else updateEditForm({ video_model_prices });
  };

  const allColumns: Column<AdminGroup>[] = (() => {
    const basic: Column<AdminGroup>[] = [
      { key: "name", label: t("admin.groups.columns.name"), sortable: true },
      { key: "id", label: t("admin.groups.columns.id"), sortable: true },
      { key: "platform", label: t("admin.groups.columns.platform"), sortable: true },
      { key: "account_count", label: t("admin.groups.columns.accounts"), sortable: true },
      { key: "status", label: t("admin.groups.columns.status"), sortable: true },
      { key: "actions", label: t("admin.groups.columns.actions"), sortable: false },
    ];
    if (isSimpleMode) return basic;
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
  })();
  const toggleableColumns = allColumns.filter((col) => !ALWAYS_VISIBLE_COLUMNS.has(col.key));
  const showUnsupportedLiveConfirm = pendingLiveForm !== null;

  const getValidHiddenColumnKeys = () =>
    new Set(toggleableColumns.map((col) => col.key));

  const saveColumnsToStorage = (source?: Set<string>) => {
    try {
      const validKeys = getValidHiddenColumnKeys();
      const keys = [...(source ?? stateRef.current.hiddenColumns)].filter((key) => validKeys.has(key));
      localStorage.setItem(HIDDEN_COLUMNS_KEY, JSON.stringify(keys));
      localStorage.setItem(COLUMN_SETTINGS_VERSION_KEY, String(COLUMN_SETTINGS_VERSION));
    } catch (error) {
      console.error("Failed to save group column settings:", error);
    }
  };

  const loadSavedColumns = () => {
    const next = new Set<string>();
    try {
      const saved = localStorage.getItem(HIDDEN_COLUMNS_KEY);
      const validKeys = getValidHiddenColumnKeys();
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          parsed
            .filter((key): key is string => typeof key === "string" && validKeys.has(key))
            .forEach((key) => next.add(key));
        }
        const storedVersion = Number(localStorage.getItem(COLUMN_SETTINGS_VERSION_KEY) ?? "1");
        if (storedVersion < COLUMN_SETTINGS_VERSION) {
          let mutated = false;
          for (let v = storedVersion + 1; v <= COLUMN_SETTINGS_VERSION; v++) {
            for (const key of VERSION_NEW_HIDDEN_COLUMNS[v] ?? []) {
              if (validKeys.has(key) && !next.has(key)) {
                next.add(key);
                mutated = true;
              }
            }
          }
          update({ hiddenColumns: next });
          if (mutated) {
            saveColumnsToStorage(next);
          } else {
            localStorage.setItem(COLUMN_SETTINGS_VERSION_KEY, String(COLUMN_SETTINGS_VERSION));
          }
        } else {
          update({ hiddenColumns: next });
        }
      } else {
        DEFAULT_HIDDEN_COLUMNS.forEach((key) => {
          if (validKeys.has(key)) next.add(key);
        });
        update({ hiddenColumns: next });
        saveColumnsToStorage(next);
      }
    } catch (error) {
      console.error("Failed to load group column settings:", error);
      DEFAULT_HIDDEN_COLUMNS.forEach((key) => next.add(key));
      update({ hiddenColumns: next });
    }
  };

  const isColumnVisible = (key: string) => !hiddenColumns.has(key);
  const isColumnVisibleNow = (key: string) => !stateRef.current.hiddenColumns.has(key);
  const hasVisibleUsageSummaryConsumerNow = () => !isSimpleMode && (isColumnVisibleNow("usage") || isColumnVisibleNow("billing_type"));
  const hasVisibleCapacityColumnNow = () => !isSimpleMode && isColumnVisibleNow("capacity");

  const toggleColumn = (key: string) => {
    const validKeys = getValidHiddenColumnKeys();
    if (!validKeys.has(key)) return;
    const wasHidden = stateRef.current.hiddenColumns.has(key);
    const next = new Set(stateRef.current.hiddenColumns);
    if (wasHidden) next.delete(key);
    else next.add(key);
    update({ hiddenColumns: next });
    saveColumnsToStorage(next);
    if (wasHidden && (key === "usage" || key === "billing_type")) {
      loadUsageSummary();
    }
    if (wasHidden && key === "capacity") {
      loadCapacitySummary();
    }
  };

  const columns = allColumns.filter(
    (col) => ALWAYS_VISIBLE_COLUMNS.has(col.key) || !hiddenColumns.has(col.key),
  );

  useEffect(() => {
    if (typeof window !== "undefined") loadSavedColumns();
  }, []);
    const statusOptions = (() => [
      { value: "", label: t("admin.groups.allStatus") },
      { value: "active", label: t("admin.accounts.status.active") },
      { value: "inactive", label: t("admin.accounts.status.inactive") },
    ])();

    const exclusiveOptions = (() => [
      { value: "", label: t("admin.groups.allGroups") },
      { value: "true", label: t("admin.groups.exclusive") },
      { value: "false", label: t("admin.groups.nonExclusive") },
    ])();

    const platformOptions = (() =>
      GROUP_PLATFORM_OPTIONS.filter(
        (option) => !isSimpleMode || option.value !== "composite",
      ))();

    const platformFilterOptions = (() => [
      { value: "", label: t("admin.groups.allPlatforms") },
      ...GROUP_PLATFORM_OPTIONS,
    ])();

    const compositeRoutePlatformOptions = (() => [
      ...CONCRETE_PLATFORM_OPTIONS,
    ])();

    const compositeRouteEndpointOptions = (() => [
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
    ])();

    const compositeRouteMatchOptions = (() => [
      { value: "exact", label: t("admin.groups.compositeRoutes.match.exact") },
      { value: "prefix", label: t("admin.groups.compositeRoutes.match.prefix") },
    ])();

    const editStatusOptions = (() => [
      { value: "active", label: t("admin.accounts.status.active") },
      { value: "inactive", label: t("admin.accounts.status.inactive") },
    ])();

    const subscriptionTypeOptions = (() => [
      { value: "standard", label: t("admin.groups.subscription.standard") },
      { value: "subscription", label: t("admin.groups.subscription.subscription") },
    ])();

    // 降级分组选项（创建时）- 仅包含 anthropic 平台且未启用 claude_code_only 的分组
    const fallbackGroupOptions = (() => {
      const options: { value: number | null; label: string }[] = [
        { value: null, label: t("admin.groups.claudeCode.noFallback") },
      ];
      const eligibleGroups = groups.filter(
        (g) =>
          g.platform === "anthropic" &&
          !g.claude_code_only &&
          g.status === "active",
      );
      eligibleGroups.forEach((g) => {
        options.push({ value: g.id, label: g.name });
      });
      return options;
    })();

    // 降级分组选项（编辑时）- 排除自身
    const fallbackGroupOptionsForEdit = (() => {
      const options: { value: number | null; label: string }[] = [
        { value: null, label: t("admin.groups.claudeCode.noFallback") },
      ];
      const currentId = editingGroup?.id;
      const eligibleGroups = groups.filter(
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
    })();

    // 无效请求兜底分组选项（创建时）- 仅包含 anthropic 平台、非订阅且未配置兜底的分组
    const invalidRequestFallbackOptions = (() => {
      const options: { value: number | null; label: string }[] = [
        { value: null, label: t("admin.groups.invalidRequestFallback.noFallback") },
      ];
      const eligibleGroups = groups.filter(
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
    })();

    // 无效请求兜底分组选项（编辑时）- 排除自身
    const invalidRequestFallbackOptionsForEdit = (() => {
      const options: { value: number | null; label: string }[] = [
        { value: null, label: t("admin.groups.invalidRequestFallback.noFallback") },
      ];
      const currentId = editingGroup?.id;
      const eligibleGroups = groups.filter(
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
    })();

    const canCopyAccountsFromGroup = (targetPlatform: GroupPlatform, sourcePlatform: GroupPlatform) =>
      targetPlatform === "composite" || sourcePlatform === targetPlatform;

    const copyAccountsGroupLabel = (g: AdminGroup) => {
      const count = g.account_count || 0;
      const platform = t("admin.groups.platforms." + g.platform, platformLabel(g.platform));
      return `${g.name} - ${platform} (${t("admin.groups.accountsCount", { count })})`;
    };

    // 复制账号的源分组选项（创建时）- 相同平台；composite 分组可汇总各平台账号
    const copyAccountsGroupOptions = (() => {
      const eligibleGroups = groups.filter(
        (g) =>
          canCopyAccountsFromGroup(createForm.platform, g.platform) &&
          (g.account_count || 0) > 0,
      );
      return eligibleGroups.map((g) => ({
        value: g.id,
        label: copyAccountsGroupLabel(g),
      }));
    })();

    // 复制账号的源分组选项（编辑时）- 相同平台；composite 分组可汇总各平台账号，排除自身
    const copyAccountsGroupOptionsForEdit = (() => {
      const currentId = editingGroup?.id;
      const eligibleGroups = groups.filter(
        (g) =>
          canCopyAccountsFromGroup(editForm.platform, g.platform) &&
          (g.account_count || 0) > 0 &&
          g.id !== currentId,
      );
      return eligibleGroups.map((g) => ({
        value: g.id,
        label: copyAccountsGroupLabel(g),
      }));
    })();
    const createModelAllowlistSelectedCount = (
      () => createModelAllowlistState.items.filter((item) => item.selected).length)();
    const editModelAllowlistSelectedCount = (
      () => editModelAllowlistState.items.filter((item) => item.selected).length)();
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
    const quotaResetSourceOptions = (() => [
      {
        value: null,
        label: t("admin.groups.subscription.quotaFollowReset.disabled"),
      },
      ...quotaResetSourceAccounts.map((account) => ({
        value: account.id,
        label: `${account.name} (#${account.id})`,
      })),
    ])();

    const createQuotaResetSourceOptions = (
      () => quotaResetSourceOptions)();

    const editQuotaResetSourceOptions = (() => {
      const options = [...quotaResetSourceOptions];
      const sourceID = editingGroup?.quota_reset_source_account_id;
      if (
        sourceID &&
        editForm.copy_accounts_from_group_ids.length === 0 &&
        !quotaResetSourceAccounts.some((account) => account.id === sourceID)
      ) {
        options.push({
          value: sourceID,
          label: t("admin.groups.subscription.quotaFollowReset.invalidSourceOption", {
            name:
              editingGroup?.quota_reset_source_account_name || `#${sourceID}`,
            id: sourceID,
          }),
        });
      }
      return options;
    })();

  const oauthResetSourceFromAccount = (account: Account): boolean =>
    account.platform === "openai" &&
    account.type === "oauth" &&
    !account.parent_account_id;

  const acceptQuotaResetSourceAccounts = (accounts: Account[]) => {
    const ids = new Set(accounts.map((account) => account.id));
    const current = stateRef.current;
    const patch: Partial<GroupsState> = { quotaResetSourceAccounts: accounts };
    if (
      current.showCreateModal &&
      current.createForm.quota_reset_source_account_id &&
      !ids.has(current.createForm.quota_reset_source_account_id)
    ) {
      patch.createForm = { ...current.createForm, quota_reset_source_account_id: null };
    }
    if (
      current.showEditModal &&
      current.editForm.quota_reset_source_account_id &&
      !ids.has(current.editForm.quota_reset_source_account_id) &&
      (current.editForm.quota_reset_source_account_id !== current.editingGroup?.quota_reset_source_account_id ||
        current.editForm.copy_accounts_from_group_ids.length > 0)
    ) {
      patch.editForm = { ...(patch.editForm ?? current.editForm), quota_reset_source_account_id: null };
    }
    update(patch);
  };

  const loadQuotaResetSourceAccountsForGroups = async (groupIDs: number[]) => {
    const requestID = ++quotaResetSourcesRequestIDRef.current;
    const uniqueGroupIDs = [...new Set(groupIDs.filter((id) => id > 0))];
    if (uniqueGroupIDs.length === 0) {
      acceptQuotaResetSourceAccounts([]);
      update({ quotaResetSourcesLoading: false });
      return;
    }
    update({ quotaResetSourcesLoading: true });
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
          if (requestID !== quotaResetSourcesRequestIDRef.current) return;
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
      if (requestID !== quotaResetSourcesRequestIDRef.current) return;
      update({ quotaResetSourceAccounts: [] });
      console.error("Error loading OpenAI OAuth quota reset sources:", error);
    } finally {
      if (requestID === quotaResetSourcesRequestIDRef.current) {
        update({ quotaResetSourcesLoading: false });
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

    const createImageBasePricePreview = (() =>
      buildImageBasePricePreview(createForm))();
    const editImageBasePricePreview = (() =>
      buildImageBasePricePreview(editForm))();
    const createVideoBasePricePreview = (() =>
      buildVideoBasePricePreview(createForm))();
    const editVideoBasePricePreview = (() =>
      buildVideoBasePricePreview(editForm))();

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

    const createWebSearchBasePricePreview = (() =>
      buildWebSearchBasePricePreview(createForm))();
    const editWebSearchBasePricePreview = (() =>
      buildWebSearchBasePricePreview(editForm))();
    const deleteConfirmMessage = (() => {
      if (!deletingGroup) {
        return "";
      }
      if (deletingGroup.subscription_type === "subscription") {
        return t("admin.groups.deleteConfirmSubscription", {
          name: deletingGroup.name,
        });
      }
      return t("admin.groups.deleteConfirm", { name: deletingGroup.name });
    })();

  const loadLiveCapability = async () => {
    const existing = stateRef.current.liveCapability;
    if (existing) return existing;
    if (!liveCapabilityRequestRef.current) {
      liveCapabilityRequestRef.current = adminAPI.groups
        .getLiveCapability()
        .catch(() => ({ supported: false }))
        .finally(() => {
          liveCapabilityRequestRef.current = null;
        });
    }
    const capability = await liveCapabilityRequestRef.current;
    update({ liveCapability: capability });
    return capability ?? { supported: false };
  };

  const toggleLive = async (target: "create" | "edit") => {
    const form = target === "create" ? stateRef.current.createForm : stateRef.current.editForm;
    if (form.allow_live) {
      if (target === "create") updateCreateForm({ allow_live: false });
      else updateEditForm({ allow_live: false });
      return;
    }
    const capability = await loadLiveCapability();
    if (capability.supported) {
      if (target === "create") updateCreateForm({ allow_live: true });
      else updateEditForm({ allow_live: true });
      return;
    }
    update({ pendingLiveForm: target });
  };

  const confirmUnsupportedLive = () => {
    const pending = stateRef.current.pendingLiveForm;
    const patch: Partial<GroupsState> = { pendingLiveForm: null };
    if (pending === "create") patch.createForm = { ...stateRef.current.createForm, allow_live: true };
    if (pending === "edit") patch.editForm = { ...stateRef.current.editForm, allow_live: true };
    update(patch);
  };

  const cancelUnsupportedLive = () => {
    update({ pendingLiveForm: null });
  };


  const loadGroups = async () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const currentController = new AbortController();
    abortControllerRef.current = currentController;
    const { signal } = currentController;
    update({ loading: true });
    try {
      const snapshot = stateRef.current;
      const response = await adminAPI.groups.list(
        snapshot.pagination.page,
        snapshot.pagination.page_size,
        {
          platform: (snapshot.filters.platform as GroupPlatform) || undefined,
          status: snapshot.filters.status as any,
          is_exclusive: !isSimpleMode && snapshot.filters.is_exclusive
            ? snapshot.filters.is_exclusive === "true"
            : undefined,
          search: snapshot.searchQuery.trim() || undefined,
          sort_by: snapshot.sortState.sort_by,
          sort_order: snapshot.sortState.sort_order,
        },
        { signal },
      );
      if (signal.aborted) return;
      update({
        groups: response.items,
        pagination: { ...stateRef.current.pagination, total: response.total, pages: response.pages },
      });
      if (hasVisibleUsageSummaryConsumerNow()) {
        loadUsageSummary();
      } else {
        update({ usageLoading: false });
      }
      if (hasVisibleCapacityColumnNow()) {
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
      useAppStore.getState().showError(t("admin.groups.failedToLoad"));
      console.error("Error loading groups:", error);
    } finally {
      if (abortControllerRef.current === currentController && !signal.aborted) {
        update({ loading: false });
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
    if (!hasVisibleUsageSummaryConsumerNow()) {
      update({ usageLoading: false });
      return;
    }
    update({ usageLoading: true });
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
      update({ usageMap: map });
    } catch (error) {
      console.error("Error loading group usage summary:", error);
    } finally {
      update({ usageLoading: false });
    }
  };

  const loadCapacitySummary = async () => {
    if (!hasVisibleCapacityColumnNow()) {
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
      update({ capacityMap: map });
    } catch (error) {
      console.error("Error loading group capacity summary:", error);
    }
  };


  const handleSearch = () => {
    clearTimeout(searchTimeoutRef.current);
    searchTimeoutRef.current = setTimeout(() => {
      updatePagination({ page: 1 });
      loadGroups();
    }, 300);
  };

  const handlePageChange = (page: number) => {
    updatePagination({ page });
    loadGroups();
  };

  const handlePageSizeChange = (pageSize: number) => {
    updatePagination({ page_size: pageSize, page: 1 });
    loadGroups();
  };

  const handleSort = (key: string, order: "asc" | "desc") => {
    updateSortState({ sort_by: key, sort_order: order });
    updatePagination({ page: 1 });
    loadGroups();
  };

  const openCreateModal = () => {
    update({ showCreateModal: true });
    void loadQuotaResetSourceAccountsForGroups(stateRef.current.createForm.copy_accounts_from_group_ids);
    loadModelAllowlistCandidates("create", 0, stateRef.current.createForm.platform);
  };

  const closeCreateModal = () => {
    update({ showCreateModal: false });
    stateRef.current.createModelRoutingRules.forEach((rule) => {
      accountSearchRunner.clearKey(getCreateRuleSearchKey(rule));
    });
    clearAllAccountSearchState();
    updateCreateForm({
      name: "",
      description: "",
      i18n: {},
      platform: "anthropic",
      rate_multiplier: 1.0,
      billing_rate_policy: cloneBillingRatePolicy(),
      is_exclusive: false,
      subscription_type: "standard",
      daily_limit_usd: null,
      weekly_limit_usd: null,
      monthly_limit_usd: null,
      five_hour_limit_usd: null,
      quota_reset_source_account_id: null,
      quota_reset_include_monthly: false,
      allow_image_generation: false,
      allow_batch_image_generation: false,
      image_count_billing: false,
      image_rate_independent: false,
      image_rate_multiplier: 1,
      batch_image_discount_multiplier: 0.5,
      batch_image_hold_multiplier: 0.6,
      image_price_1k: null,
      image_price_2k: null,
      image_price_4k: null,
      image_price_8k: null,
      video_rate_independent: false,
      video_rate_multiplier: 1,
      video_price_480p: null,
      video_price_720p: null,
      video_price_1080p: null,
      video_model_prices: createVideoModelPricesForm(),
      long_context_pricing_enabled: true,
      force_openai_fast: false,
      force_openai_ultrafast: false,
      free_openai_fast: false,
      model_pricing: [],
      web_search_price_per_call: null,
      search_price_per_1k: null,
      audio_realtime_price_per_min: null,
      audio_tts_price_per_million_chars: null,
      audio_stt_price_per_hour: null,
      peak_rate_enabled: false,
      peak_start: "",
      peak_end: "",
      peak_rate_multiplier: 1.0,
      profit_control_enabled: false,
      profit_min_margin_percent: 0,
      profit_safety_buffer_percent: 0,
      claude_code_only: false,
      fallback_group_id: null,
      fallback_group_id_on_invalid_request: null,
      ...messagesDispatchResetPatch(),
      allow_live: false,
      require_oauth_only: false,
      require_privacy_set: false,
      supported_model_scopes: ["claude", "gemini_text", "gemini_image"],
      mcp_xml_inject: true,
      copy_accounts_from_group_ids: [],
      rpm_limit: 0,
      max_reasoning_effort: "",
      max_reasoning_effort_over_limit: reasoningEffortOverLimitDowngrade,
      reasoning_effort_mappings: [],
    });
    createReasoningEffortPolicyRef.current?.resetValidation();
    resetCreateAllowlistState();
    update({ createModelRoutingRules: [] });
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
        useAppStore.getState().showError(t(`admin.groups.profitControl.${errorKey}`));
        return false;
      }
      return true;
    };
    const handleCreateGroup = async () => {
      if (!isSimpleMode && createLongContextRef.current && !createLongContextRef.current.validate()) return;
      if (!isSimpleMode && createModelBillingRatePolicyRef.current && !createModelBillingRatePolicyRef.current.validate()) return;
      if (!isSimpleMode && createBillingRatePolicyRef.current && !createBillingRatePolicyRef.current.validate()) return;
      if (!createForm.name.trim()) {
        useAppStore.getState().showError(t("admin.groups.nameRequired"));
        return;
      }
      if (
        supportsReasoningEffortPolicyPlatform(createForm.platform) &&
        createReasoningEffortPolicyRef.current &&
        !createReasoningEffortPolicyRef.current.validate()
      ) {
        return;
      }
      if (!validateProfitControlForm(createForm)) {
        return;
      }
      // 模型白名单：开启且没有任何条目时阻止提交，与后端 400 对齐。
      if (
        createModelAllowlistState.enabled &&
        createModelAllowlistSelectedCount === 0
      ) {
        useAppStore.getState().showError(t("admin.groups.modelAllowlist.emptySelectionError"));
        return;
      }
      update({ submitting: true });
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
            createModelRoutingRules,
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
        // 数字输入框清空时产生 ""，转为 null 让后端设为无限制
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
        // 媒体价格输入清空时产生 ""，直接提交会被后端 *float64 反序列化拒绝（400），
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
        const payload = isSimpleMode
          ? {
              name: createForm.name,
              description: createForm.description,
              i18n: createForm.i18n,
              platform: createForm.platform,
            }
          : requestData;
        await adminAPI.groups.create(payload);
        useAppStore.getState().showSuccess(t("admin.groups.groupCreated"));
        closeCreateModal();
        loadGroups();
        // Only advance tour if active, on submit step, and creation succeeded
        if (useOnboardingStore.getState().isCurrentStep('[data-tour="group-form-submit"]')) {
          useOnboardingStore.getState().nextStep(500);
        }
      } catch (error: any) {
        useAppStore.getState().showError(
          extractApiErrorMessage(error, t("admin.groups.failedToCreate")),
        );
        console.error("Error creating group:", error);
        // Don't advance tour on error
      } finally {
        update({ submitting: false });
      }
    };

  const handleEdit = async (group: AdminGroup) => {
    const sequence = ++editLoadSequenceRef.current;
    try {
      group = await adminAPI.groups.getById(group.id);
    } catch {
      if (sequence === editLoadSequenceRef.current) useAppStore.getState().showError(t("admin.groups.failedToLoad"));
      return;
    }
    if (sequence !== editLoadSequenceRef.current) return;
    const messagesDispatchFormState = messagesDispatchConfigToFormState(
      group.messages_dispatch_model_config,
    );
    const savedCodexManifestConfig =
      group.codex_models_manifest_config ?? createCodexManifestDefaults();
    const nextEditForm = {
      ...stateRef.current.editForm,
      name: group.name,
      description: group.description || "",
      i18n: Object.fromEntries(
        Object.entries(group.i18n ?? {}).map(([locale, text]) => [
          locale,
          { ...text },
        ]),
      ),
      platform: group.platform,
      rate_multiplier: group.rate_multiplier,
      billing_rate_policy: {
        ...(group.billing_rate_policy ?? {}),
        ...cloneBillingRatePolicy(group.billing_rate_policy),
      },
      expected_billing_policy_version: group.billing_policy_version,
      is_exclusive: group.is_exclusive,
      status: group.status,
      subscription_type: group.subscription_type || "standard",
      daily_limit_usd: group.daily_limit_usd,
      weekly_limit_usd: group.weekly_limit_usd,
      monthly_limit_usd: group.monthly_limit_usd,
      five_hour_limit_usd: group.five_hour_limit_usd,
      quota_reset_source_account_id: group.quota_reset_source_account_id ?? null,
      quota_reset_include_monthly: group.quota_reset_include_monthly ?? false,
      long_context_pricing_enabled: group.long_context_pricing_enabled ?? true,
      force_openai_fast: group.force_openai_fast ?? false,
      force_openai_ultrafast: group.force_openai_ultrafast ?? false,
      free_openai_fast: group.free_openai_fast ?? false,
      model_pricing: groupPricingFromAPI(group.model_pricing),
      allow_image_generation: group.allow_image_generation ?? false,
      allow_batch_image_generation: group.allow_batch_image_generation ?? false,
      image_count_billing: group.image_count_billing ?? false,
      image_rate_independent: group.image_rate_independent ?? false,
      image_rate_multiplier: group.image_rate_multiplier ?? 1,
      batch_image_discount_multiplier: group.batch_image_discount_multiplier ?? 0.5,
      batch_image_hold_multiplier: group.batch_image_hold_multiplier ?? 0.6,
      image_price_1k: group.image_price_1k,
      image_price_2k: group.image_price_2k,
      image_price_4k: group.image_price_4k,
      image_price_8k: group.image_price_8k,
      video_rate_independent: group.video_rate_independent ?? false,
      video_rate_multiplier: group.video_rate_multiplier ?? 1,
      video_price_480p: group.video_price_480p,
      video_price_720p: group.video_price_720p,
      video_price_1080p: group.video_price_1080p,
      video_model_prices: createVideoModelPricesForm(group.video_model_prices),
      web_search_price_per_call: group.web_search_price_per_call ?? null,
      search_price_per_1k: group.search_price_per_1k ?? null,
      audio_realtime_price_per_min: group.audio_realtime_price_per_min ?? null,
      audio_tts_price_per_million_chars: group.audio_tts_price_per_million_chars ?? null,
      audio_stt_price_per_hour: group.audio_stt_price_per_hour ?? null,
      peak_rate_enabled: group.peak_rate_enabled ?? false,
      peak_start: group.peak_start ?? "",
      peak_end: group.peak_end ?? "",
      peak_rate_multiplier: group.peak_rate_multiplier ?? 1.0,
      profit_control_enabled: group.profit_control_enabled ?? false,
      profit_min_margin_percent: decimalToPercent(group.profit_min_margin ?? 0),
      profit_safety_buffer_percent: decimalToPercent(group.profit_safety_buffer ?? 0),
      claude_code_only: group.claude_code_only || false,
      fallback_group_id: group.fallback_group_id,
      fallback_group_id_on_invalid_request: group.fallback_group_id_on_invalid_request,
      allow_messages_dispatch:
        group.allow_messages_dispatch ||
        messagesDispatchFormState.allow_messages_dispatch,
      allow_live: group.allow_live ?? false,
      opus_mapped_model: messagesDispatchFormState.opus_mapped_model,
      sonnet_mapped_model: messagesDispatchFormState.sonnet_mapped_model,
      haiku_mapped_model: messagesDispatchFormState.haiku_mapped_model,
      exact_model_mappings: messagesDispatchFormState.exact_model_mappings,
      require_oauth_only: group.require_oauth_only ?? false,
      require_privacy_set: group.require_privacy_set ?? false,
      model_routing_enabled: group.model_routing_enabled || false,
      supported_model_scopes: group.supported_model_scopes || [
        "claude",
        "gemini_text",
        "gemini_image",
      ],
      mcp_xml_inject: group.mcp_xml_inject ?? true,
      copy_accounts_from_group_ids: [],
      rpm_limit: group.rpm_limit ?? 0,
      max_reasoning_effort: normalizeReasoningEffortForPlatform(
        group.platform,
        group.max_reasoning_effort,
      ),
      max_reasoning_effort_over_limit: normalizeReasoningEffortOverLimit(
        group.max_reasoning_effort_over_limit,
      ),
      reasoning_effort_mappings: reasoningEffortMappingsToRows(
        group.reasoning_effort_mappings,
        group.platform,
      ),
    };
    update({
      editingGroup: group,
      editForm: nextEditForm,
      editModelAllowlistState: createInitialModelAllowlistState(group.model_allowlist),
      editCodexManifestConfig: {
        enabled: savedCodexManifestConfig.enabled ?? false,
        account_ids: [...(savedCodexManifestConfig.account_ids ?? [])],
        fallback_to_scheduler: savedCodexManifestConfig.fallback_to_scheduler ?? false,
      },
      editCodexManifestAccountNames: {},
    });
    for (const id of savedCodexManifestConfig.account_ids ?? []) {
      adminAPI.accounts
        .getById(id)
        .then((account) => {
          if (sequence !== editLoadSequenceRef.current) return;
          update({
            editCodexManifestAccountNames: {
              ...stateRef.current.editCodexManifestAccountNames,
              [id]: account.name,
            },
          });
        })
        .catch(() => {
          // ignore name resolution failures; the field falls back to #<id>
        });
    }
    const routingRules = await convertApiFormatToRoutingRules(
      group.model_routing,
    );
    if (sequence !== editLoadSequenceRef.current) return;
    update({ editModelRoutingRules: routingRules, showEditModal: true });
    loadModelAllowlistCandidates("edit", group.id, group.platform);
    void loadQuotaResetSourceAccountsForGroups([group.id]);
  };


  useEffect(() => {
    if (!showEditModal) return;
    let active = true;
    let refreshing = false;
    const timer = setInterval(async () => {
      const current = stateRef.current.editingGroup;
      if (refreshing || !current?.quota_reset_source_account_id) return;
      refreshing = true;
      try {
        const fresh = await adminAPI.groups.getById(current.id);
        const latest = stateRef.current.editingGroup;
        if (
          !active ||
          latest?.id !== current.id ||
          fresh.quota_reset_source_account_id !== current.quota_reset_source_account_id
        ) return;
        update({
          editingGroup: {
            ...latest!,
            quota_reset_source_reset_at: fresh.quota_reset_source_reset_at,
            quota_reset_source_status: fresh.quota_reset_source_status,
            quota_reset_source_account_name: fresh.quota_reset_source_account_name,
          },
        });
      } catch {
        // keep the last known baseline and retry
      } finally {
        refreshing = false;
      }
    }, 15_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [showEditModal]);


  const closeEditModal = () => {
    editLoadSequenceRef.current++;
    stateRef.current.editModelRoutingRules.forEach((rule) => {
      accountSearchRunner.clearKey(getEditRuleSearchKey(rule));
    });
    clearAllAccountSearchState();
    update({ showEditModal: false, editingGroup: null, editModelRoutingRules: [] });
    updateEditForm({
      max_reasoning_effort: "",
      max_reasoning_effort_over_limit: reasoningEffortOverLimitDowngrade,
      reasoning_effort_mappings: [],
      copy_accounts_from_group_ids: [],
      peak_rate_enabled: false,
      peak_start: "",
      peak_end: "",
      peak_rate_multiplier: 1.0,
      profit_control_enabled: false,
      profit_min_margin_percent: 0,
      profit_safety_buffer_percent: 0,
      video_rate_independent: false,
      video_rate_multiplier: 1,
      video_price_480p: null,
      video_price_720p: null,
      video_price_1080p: null,
      video_model_prices: createVideoModelPricesForm(),
      quota_reset_source_account_id: null,
      quota_reset_include_monthly: false,
      long_context_pricing_enabled: true,
      force_openai_fast: false,
      force_openai_ultrafast: false,
      free_openai_fast: false,
      model_pricing: [],
      web_search_price_per_call: null,
      search_price_per_1k: null,
      audio_realtime_price_per_min: null,
      audio_tts_price_per_million_chars: null,
      audio_stt_price_per_hour: null,
      ...messagesDispatchResetPatch(),
      allow_live: false,
    });
    editReasoningEffortPolicyRef.current?.resetValidation();
    resetEditAllowlistState();
    update({
      editCodexManifestConfig: createCodexManifestDefaults(),
      editCodexManifestAccountNames: {},
    });
    editCodexManifestRef.current?.resetValidation?.();
  };

    const handleUpdateGroup = async () => {
      if (!isSimpleMode && editLongContextRef.current && !editLongContextRef.current.validate()) return;
      if (!isSimpleMode && editModelBillingRatePolicyRef.current && !editModelBillingRatePolicyRef.current.validate()) return;
      if (!isSimpleMode && editBillingRatePolicyRef.current && !editBillingRatePolicyRef.current.validate()) return;
      if (!editingGroup) return;
      if (!editForm.name.trim()) {
        useAppStore.getState().showError(t("admin.groups.nameRequired"));
        return;
      }
      if (
        supportsReasoningEffortPolicyPlatform(editForm.platform) &&
        editReasoningEffortPolicyRef.current &&
        !editReasoningEffortPolicyRef.current.validate()
      ) {
        return;
      }
      if (!validateProfitControlForm(editForm)) {
        return;
      }
      // 模型白名单：开启且没有任何条目时阻止提交，与后端 400 对齐。
      if (
        editModelAllowlistState.enabled &&
        editModelAllowlistSelectedCount === 0
      ) {
        useAppStore.getState().showError(t("admin.groups.modelAllowlist.emptySelectionError"));
        return;
      }
      // 固定账号 manifest：开启后至少一个账号，前端阻止提交并提示。
      if (
        editForm.platform === "openai" &&
        editCodexManifestConfig.enabled &&
        editCodexManifestConfig.account_ids.length === 0
      ) {
        useAppStore.getState().showError(t("admin.groups.codexModelsManifest.selectAtLeastOne"));
        editCodexManifestRef.current?.validate();
        return;
      }

      update({ submitting: true });
      try {
        // 转换 fallback_group_id: null -> 0 (后端使用 0 表示清除)
        const payload = {
          ...Object.fromEntries(
            Object.entries(editingGroup ?? {}).filter(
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
            editModelRoutingRules,
          ),
          model_allowlist: buildModelAllowlistConfig(editModelAllowlistState),
          // 非 openai 平台提交关闭状态，与后端归一化一致
          codex_models_manifest_config:
            editForm.platform === "openai"
              ? {
                  enabled: editCodexManifestConfig.enabled,
                  account_ids: [...editCodexManifestConfig.account_ids],
                  fallback_to_scheduler: editCodexManifestConfig.fallback_to_scheduler,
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
        // 数字输入框清空时产生 ""，转为 null 让后端设为无限制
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
        // 媒体价格输入清空时产生 ""，直接提交会被后端 *float64 反序列化拒绝（400）。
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
        const requestData = isSimpleMode
          ? {
              name: editForm.name,
              description: editForm.description,
              i18n: editForm.i18n,
            }
          : payload;
        await adminAPI.groups.update(editingGroup.id, requestData);
        useAppStore.getState().showSuccess(t("admin.groups.groupUpdated"));
        closeEditModal();
        loadGroups();
      } catch (error: any) {
        useAppStore.getState().showError(
          error?.reason === "GROUP_CONFIGURATION_CHANGED"
            ? t("billingRates.editConflict")
            : extractApiErrorMessage(error, t("admin.groups.failedToUpdate")),
        );
        console.error("Error updating group:", error);
      } finally {
        update({ submitting: false });
      }
    };
    const handleRateMultipliers = (group: AdminGroup) => {
      update({ rateMultipliersGroup: group });
      update({ showRateMultipliersModal: true });
    };

    const handleRPMOverrides = (group: AdminGroup) => {
      update({ rpmOverridesGroup: group });
      update({ showRPMOverridesModal: true });
    };

  const handleDuplicate = async (group: AdminGroup) => {
    if (stateRef.current.duplicatingGroupIds.has(group.id)) return;
    update({ duplicatingGroupIds: new Set(stateRef.current.duplicatingGroupIds).add(group.id) });
    try {
      const duplicate = await adminAPI.groups.duplicate(group.id);
      useAppStore.getState().showSuccess(
        t("admin.groups.duplicateSuccess", { name: duplicate.name }),
      );
      await loadGroups();
    } catch (error: unknown) {
      useAppStore.getState().showError(
        extractApiErrorMessage(error, t("admin.groups.duplicateFailed")),
      );
    } finally {
      const next = new Set(stateRef.current.duplicatingGroupIds);
      next.delete(group.id);
      update({ duplicatingGroupIds: next });
    }
  };

    const compositeRouteMatchLabel = (matchType: CompositeRouteMatchType) =>
      compositeRouteMatchOptions.find((option) => option.value === matchType)
        ?.label || matchType;

    const formatCompositeEndpoint = (endpoint: CompositeRouteEndpoint) =>
      compositeRouteEndpointOptions.find((option) => option.value === endpoint)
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
    update({
      compositeRouteEditingId: null,
      compositeRouteForm: createDefaultCompositeRouteForm(),
    });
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
    const group = stateRef.current.compositeRoutesGroup;
    if (!group) return;
    update({ compositeRoutesLoading: true });
    try {
      const routes = await adminAPI.groups.listCompositeRoutes(group.id);
      update({
        compositeRoutes: routes.sort((a, b) => {
          if (a.priority !== b.priority) return a.priority - b.priority;
          return a.id - b.id;
        }),
      });
    } catch (error: any) {
      useAppStore.getState().showError(
        error.response?.data?.detail ||
          error.response?.data?.message ||
          t("admin.groups.compositeRoutes.failedToLoad"),
      );
      console.error("Error loading composite routes:", error);
    } finally {
      update({ compositeRoutesLoading: false });
    }
  };

  const handleCompositeRoutes = async (group: AdminGroup) => {
    update({
      compositeRoutesGroup: group,
      compositePreviewModel: "",
      compositePreviewEndpoint: "any",
      compositePreviewDecision: null,
      showCompositeRoutesModal: true,
      compositeRouteEditingId: null,
      compositeRouteForm: createDefaultCompositeRouteForm(),
    });
    await loadCompositeRoutes();
  };

  const closeCompositeRoutesModal = () => {
    update({
      showCompositeRoutesModal: false,
      compositeRoutesGroup: null,
      compositeRoutes: [],
      compositePreviewDecision: null,
      compositeRouteEditingId: null,
      compositeRouteForm: createDefaultCompositeRouteForm(),
    });
  };

    const editCompositeRoute = (route: CompositeModelRoute) => {
      update({ compositeRouteEditingId: route.id });
      updateCompositeRouteForm({ public_model: route.public_model });
      updateCompositeRouteForm({ match_type: route.match_type });
      updateCompositeRouteForm({ target_platform: route.target_platform });
      updateCompositeRouteForm({ upstream_model: route.upstream_model });
      updateCompositeRouteForm({ endpoint: route.endpoint });
      updateCompositeRouteForm({ priority: route.priority || 100 });
      updateCompositeRouteForm({ enabled: route.enabled });
      updateCompositeRouteForm({ notes: route.notes || "" });
    };
    const saveCompositeRoute = async () => {
      if (!compositeRoutesGroup) return;
      if (!compositeRouteForm.public_model.trim()) {
        useAppStore.getState().showError(t("admin.groups.compositeRoutes.publicModelRequired"));
        return;
      }
      update({ compositeRouteSaving: true });
      try {
        const payload = toCompositeRouteInput();
        if (compositeRouteEditingId) {
          await adminAPI.groups.updateCompositeRoute(
            compositeRoutesGroup.id,
            compositeRouteEditingId,
            payload,
          );
          useAppStore.getState().showSuccess(t("admin.groups.compositeRoutes.routeUpdated"));
        } else {
          await adminAPI.groups.createCompositeRoute(
            compositeRoutesGroup.id,
            payload,
          );
          useAppStore.getState().showSuccess(t("admin.groups.compositeRoutes.routeCreated"));
        }
        resetCompositeRouteForm();
        await loadCompositeRoutes();
      } catch (error: any) {
        useAppStore.getState().showError(
          error.response?.data?.detail ||
            error.response?.data?.message ||
            t("admin.groups.compositeRoutes.failedToSave"),
        );
        console.error("Error saving composite route:", error);
      } finally {
        update({ compositeRouteSaving: false });
      }
    };
    const deleteCompositeRoute = async (route: CompositeModelRoute) => {
      if (!compositeRoutesGroup) return;
      if (!window.confirm(t("admin.groups.compositeRoutes.deleteConfirm"))) return;
      try {
        await adminAPI.groups.deleteCompositeRoute(
          compositeRoutesGroup.id,
          route.id,
        );
        if (compositeRouteEditingId === route.id) {
          resetCompositeRouteForm();
        }
        useAppStore.getState().showSuccess(t("admin.groups.compositeRoutes.routeDeleted"));
        await loadCompositeRoutes();
      } catch (error: any) {
        useAppStore.getState().showError(
          error.response?.data?.detail ||
            error.response?.data?.message ||
            t("admin.groups.compositeRoutes.failedToDelete"),
        );
        console.error("Error deleting composite route:", error);
      }
    };

    const previewCompositeRoute = async () => {
      if (!compositeRoutesGroup || !compositePreviewModel.trim()) {
        return;
      }
      update({ compositePreviewLoading: true });
      try {
        update({ compositePreviewDecision: await adminAPI.groups.previewCompositeRoute(
          compositeRoutesGroup.id,
          {
            model: compositePreviewModel.trim(),
            endpoint: compositePreviewEndpoint,
          },
        ) });
      } catch (error: any) {
        useAppStore.getState().showError(
          error.response?.data?.detail ||
            error.response?.data?.message ||
            t("admin.groups.compositeRoutes.failedToPreview"),
        );
        console.error("Error previewing composite route:", error);
      } finally {
        update({ compositePreviewLoading: false });
      }
    };

    const groupRowActions = (group: AdminGroup): ActionMenuItem[] => [
      {
        key: "composite-routes",
        label: t("admin.groups.compositeRoutes.action"),
        icon: "swap",
        hidden: !(!isSimpleMode && group.platform === "composite"),
      },
      {
        key: "rate-multipliers",
        label: t("admin.groups.rateMultipliers"),
        icon: "dollar",
        hidden: !!isSimpleMode,
      },
      {
        key: "rpm-overrides",
        label: t("admin.groups.rpmOverrides"),
        icon: "bolt",
        tone: "warning",
        hidden: !!isSimpleMode,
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
      update({ deletingGroup: group });
      update({ showDeleteDialog: true });
    };

    const confirmDelete = async () => {
      if (!deletingGroup) return;

      try {
        await adminAPI.groups.delete(deletingGroup.id);
        useAppStore.getState().showSuccess(t("admin.groups.groupDeleted"));
        update({ showDeleteDialog: false });
        update({ deletingGroup: null });
        loadGroups();
      } catch (error: any) {
        useAppStore.getState().showError(
          error.response?.data?.detail || t("admin.groups.failedToDelete"),
        );
        console.error("Error deleting group:", error);
      }
    };


  const prevCreateSubscriptionTypeRef = useRef(createForm.subscription_type);
  useEffect(() => {
    if (prevCreateSubscriptionTypeRef.current === createForm.subscription_type) return;
    prevCreateSubscriptionTypeRef.current = createForm.subscription_type;
    const form = stateRef.current.createForm;
    if (form.subscription_type === "subscription") {
      updateCreateForm({
        is_exclusive: true,
        fallback_group_id_on_invalid_request: null,
        ...resetDisabledBatchImagePricingPatch(form),
      });
    } else {
      updateCreateForm({
        peak_rate_enabled: false,
        peak_start: "",
        peak_end: "",
        peak_rate_multiplier: 1.0,
      });
    }
  }, [createForm.subscription_type]);

  const prevEditSubscriptionTypeRef = useRef(editForm.subscription_type);
  useEffect(() => {
    if (prevEditSubscriptionTypeRef.current === editForm.subscription_type) return;
    prevEditSubscriptionTypeRef.current = editForm.subscription_type;
    const form = stateRef.current.editForm;
    if (form.subscription_type === "subscription") {
      updateEditForm(resetDisabledBatchImagePricingPatch(form));
    }
    if (form.subscription_type !== "subscription") {
      updateEditForm({
        peak_rate_enabled: false,
        peak_start: "",
        peak_end: "",
        peak_rate_multiplier: 1.0,
      });
    }
  }, [editForm.subscription_type]);

  const createQuotaResetKey = JSON.stringify([
    createForm.platform,
    createForm.subscription_type,
    createForm.quota_reset_source_account_id,
    createForm.monthly_limit_usd,
  ]);
  const prevCreateQuotaResetKeyRef = useRef(createQuotaResetKey);
  useEffect(() => {
    if (prevCreateQuotaResetKeyRef.current === createQuotaResetKey) return;
    prevCreateQuotaResetKeyRef.current = createQuotaResetKey;
    const form = stateRef.current.createForm;
    const patch: any = {};
    if (form.platform !== "openai" || form.subscription_type !== "subscription") {
      if (form.quota_reset_source_account_id !== null) patch.quota_reset_source_account_id = null;
    }
    if (!canIncludeMonthlyReset(form)) {
      if (form.quota_reset_include_monthly) patch.quota_reset_include_monthly = false;
    }
    if (Object.keys(patch).length > 0) updateCreateForm(patch);
  }, [createQuotaResetKey]);

  const prevCreateCopyIdsRef = useRef(createForm.copy_accounts_from_group_ids);
  useEffect(() => {
    const groupIDs = createForm.copy_accounts_from_group_ids;
    if (prevCreateCopyIdsRef.current === groupIDs) return;
    prevCreateCopyIdsRef.current = groupIDs;
    if (stateRef.current.showCreateModal) {
      void loadQuotaResetSourceAccountsForGroups(groupIDs);
    }
  }, [createForm.copy_accounts_from_group_ids]);

  const editQuotaResetKey = JSON.stringify([
    editForm.platform,
    editForm.subscription_type,
    editForm.quota_reset_source_account_id,
    editForm.monthly_limit_usd,
  ]);
  const prevEditQuotaResetKeyRef = useRef(editQuotaResetKey);
  useEffect(() => {
    if (prevEditQuotaResetKeyRef.current === editQuotaResetKey) return;
    prevEditQuotaResetKeyRef.current = editQuotaResetKey;
    const form = stateRef.current.editForm;
    const patch: any = {};
    if (form.platform !== "openai" || form.subscription_type !== "subscription") {
      if (form.quota_reset_source_account_id !== null) patch.quota_reset_source_account_id = null;
    }
    if (!canIncludeMonthlyReset(form)) {
      if (form.quota_reset_include_monthly) patch.quota_reset_include_monthly = false;
    }
    if (Object.keys(patch).length > 0) updateEditForm(patch);
  }, [editQuotaResetKey]);

  const prevEditCopyIdsRef = useRef(editForm.copy_accounts_from_group_ids);
  useEffect(() => {
    const groupIDs = editForm.copy_accounts_from_group_ids;
    if (prevEditCopyIdsRef.current === groupIDs) return;
    prevEditCopyIdsRef.current = groupIDs;
    const current = stateRef.current;
    if (!current.showEditModal || !current.editingGroup) {
      return;
    }
    void loadQuotaResetSourceAccountsForGroups(
      groupIDs.length > 0 ? groupIDs : [current.editingGroup.id],
    );
  }, [editForm.copy_accounts_from_group_ids]);

  const prevCreatePlatformRef = useRef(createForm.platform);
  useEffect(() => {
    if (prevCreatePlatformRef.current === createForm.platform) return;
    prevCreatePlatformRef.current = createForm.platform;
    const form = stateRef.current.createForm;
    const newVal = form.platform;
    const patch: any = {};
    if (!["anthropic", "antigravity"].includes(newVal)) {
      patch.fallback_group_id_on_invalid_request = null;
    }
    if (!supportsMessagesDispatchPlatform(newVal)) {
      Object.assign(patch, messagesDispatchResetPatch());
    }
    if (!supportsLivePlatform(newVal)) {
      patch.allow_live = false;
    }
    if (!isProfitControlPlatform(newVal)) {
      patch.profit_control_enabled = false;
      patch.profit_min_margin_percent = 0;
      patch.profit_safety_buffer_percent = 0;
    }
    patch.max_reasoning_effort = normalizeReasoningEffortForPlatform(
      newVal,
      form.max_reasoning_effort,
    );
    patch.max_reasoning_effort_over_limit = supportsReasoningEffortPolicyPlatform(newVal)
      ? normalizeReasoningEffortOverLimit(form.max_reasoning_effort_over_limit)
      : reasoningEffortOverLimitDowngrade;
    patch.reasoning_effort_mappings = reasoningEffortMappingsToRows(
      reasoningEffortMappingsToAPI(form.reasoning_effort_mappings),
      newVal,
    );
    createReasoningEffortPolicyRef.current?.resetValidation();
    if (!["openai", "antigravity", "anthropic", "gemini"].includes(newVal)) {
      patch.require_oauth_only = false;
      patch.require_privacy_set = false;
    }
    patch.allow_image_generation = defaultAllowImageGenerationForPlatform(newVal);
    Object.assign(patch, resetDisabledBatchImagePricingPatch({ ...form, ...patch }));
    updateCreateForm(patch);
    resetCreateAllowlistState();
    loadModelAllowlistCandidates("create", 0, newVal);
  }, [createForm.platform]);

  const prevCreateAllowImageRef = useRef(createForm.allow_image_generation);
  useEffect(() => {
    if (prevCreateAllowImageRef.current === createForm.allow_image_generation) return;
    prevCreateAllowImageRef.current = createForm.allow_image_generation;
    updateCreateForm(resetDisabledBatchImagePricingPatch(stateRef.current.createForm));
  }, [createForm.allow_image_generation]);

  const prevCreateAllowBatchRef = useRef(createForm.allow_batch_image_generation);
  useEffect(() => {
    if (prevCreateAllowBatchRef.current === createForm.allow_batch_image_generation) return;
    prevCreateAllowBatchRef.current = createForm.allow_batch_image_generation;
    updateCreateForm(resetDisabledBatchImagePricingPatch(stateRef.current.createForm));
  }, [createForm.allow_batch_image_generation]);

  const prevEditPlatformRef = useRef(editForm.platform);
  useEffect(() => {
    if (prevEditPlatformRef.current === editForm.platform) return;
    prevEditPlatformRef.current = editForm.platform;
    const current = stateRef.current;
    const form = current.editForm;
    const newVal = form.platform;
    const patch: any = {};
    if (!["anthropic", "antigravity"].includes(newVal)) {
      patch.fallback_group_id_on_invalid_request = null;
    }
    if (!supportsMessagesDispatchPlatform(newVal)) {
      Object.assign(patch, messagesDispatchResetPatch());
    }
    if (!supportsLivePlatform(newVal)) {
      patch.allow_live = false;
    }
    if (!isProfitControlPlatform(newVal)) {
      patch.profit_control_enabled = false;
      patch.profit_min_margin_percent = 0;
      patch.profit_safety_buffer_percent = 0;
    }
    patch.max_reasoning_effort = normalizeReasoningEffortForPlatform(
      newVal,
      form.max_reasoning_effort,
    );
    patch.max_reasoning_effort_over_limit = supportsReasoningEffortPolicyPlatform(newVal)
      ? normalizeReasoningEffortOverLimit(form.max_reasoning_effort_over_limit)
      : reasoningEffortOverLimitDowngrade;
    patch.reasoning_effort_mappings = reasoningEffortMappingsToRows(
      reasoningEffortMappingsToAPI(form.reasoning_effort_mappings),
      newVal,
    );
    editReasoningEffortPolicyRef.current?.resetValidation();
    if (!["openai", "antigravity", "anthropic", "gemini"].includes(newVal)) {
      patch.require_oauth_only = false;
      patch.require_privacy_set = false;
    }
    Object.assign(patch, resetDisabledBatchImagePricingPatch({ ...form, ...patch }));
    updateEditForm(patch);
    if (current.editingGroup) {
      resetEditAllowlistState(
        newVal === current.editingGroup.platform ? current.editingGroup.model_allowlist : undefined,
      );
      loadModelAllowlistCandidates("edit", current.editingGroup.id, newVal);
    }
  }, [editForm.platform]);

  const prevEditAllowImageRef = useRef(editForm.allow_image_generation);
  useEffect(() => {
    if (prevEditAllowImageRef.current === editForm.allow_image_generation) return;
    prevEditAllowImageRef.current = editForm.allow_image_generation;
    updateEditForm(resetDisabledBatchImagePricingPatch(stateRef.current.editForm));
  }, [editForm.allow_image_generation]);

  const prevEditAllowBatchRef = useRef(editForm.allow_batch_image_generation);
  useEffect(() => {
    if (prevEditAllowBatchRef.current === editForm.allow_batch_image_generation) return;
    prevEditAllowBatchRef.current = editForm.allow_batch_image_generation;
    updateEditForm(resetDisabledBatchImagePricingPatch(stateRef.current.editForm));
  }, [editForm.allow_batch_image_generation]);

  const prevEditPlatformLiveRef = useRef(editForm.platform);
  useEffect(() => {
    if (prevEditPlatformLiveRef.current === editForm.platform) return;
    prevEditPlatformLiveRef.current = editForm.platform;
    const newVal = stateRef.current.editForm.platform;
    const patch: any = {};
    if (!["anthropic", "antigravity"].includes(newVal)) {
      patch.fallback_group_id_on_invalid_request = null;
    }
    if (!supportsMessagesDispatchPlatform(newVal)) {
      patch.allow_messages_dispatch = false;
      patch.default_mapped_model = "";
    }
    if (!supportsLivePlatform(newVal)) {
      patch.allow_live = false;
    }
    if (Object.keys(patch).length > 0) updateEditForm(patch);
  }, [editForm.platform]);


  const handleClickOutside = (event: MouseEvent) => {
    const target = event.target as HTMLElement;
    if (!target.closest(".account-search-container")) {
      const current = stateRef.current.showAccountDropdown;
      const keys = Object.keys(current);
      if (keys.some((key) => current[key])) {
        const next: Record<string, boolean> = {};
        keys.forEach((key) => {
          next[key] = false;
        });
        update({ showAccountDropdown: next });
      }
    }
    if (columnDropdownRef.current && !columnDropdownRef.current.contains(target)) {
      if (stateRef.current.showColumnDropdown) update({ showColumnDropdown: false });
    }
  };


  const openSortModal = async () => {
    try {
      const allGroups = await adminAPI.groups.getAll();
      const sorted = [...allGroups].sort(
        (a, b) => a.sort_order - b.sort_order,
      );
      sortSnapshotRef.current = [...sorted];
      update({ sortableGroups: sorted, showSortModal: true });
    } catch (error) {
      useAppStore.getState().showError(t("admin.groups.failedToLoad"));
      console.error("Error loading groups for sorting:", error);
    }
  };

  const closeSortModal = () => {
    update({ showSortModal: false, sortableGroups: [] });
  };

  const saveSortOrder = async () => {
    update({ sortSubmitting: true });
    try {
      const updates = stateRef.current.sortableGroups.map((g, index) => ({
        id: g.id,
        sort_order: index * 10,
      }));
      await adminAPI.groups.updateSortOrder(updates);
      useAppStore.getState().showSuccess(t("admin.groups.sortOrderUpdated"));
      closeSortModal();
      loadGroups();
    } catch (error: any) {
      update({ sortableGroups: [...sortSnapshotRef.current] });
      useAppStore.getState().showError(
        error.response?.data?.detail || t("admin.groups.failedToUpdateSortOrder"),
      );
      console.error("Error updating sort order:", error);
    } finally {
      update({ sortSubmitting: false });
    }
  };


  useEffect(() => {
    loadGroups();
    const requestedGroup = Number(new URLSearchParams(search).get("edit_group_id"));
    if (Number.isSafeInteger(requestedGroup) && requestedGroup > 0) void handleEdit({ id: requestedGroup } as AdminGroup);
    if (!isSimpleMode) {
      void loadLiveCapability();
      loadModelAllowlistCandidates("create", 0, stateRef.current.createForm.platform);
    }
    document.addEventListener("click", handleClickOutside);
    return () => {
      editLoadSequenceRef.current++;
      document.removeEventListener("click", handleClickOutside);
      accountSearchRunner.clearAll();
    };
  }, []);

  return (
    <>
      <TablePageLayout actions={<PageHead title={t('admin.groups.title')} description={t('admin.groups.description')} />} filters={<Fragment><div className="filter-bar">
                  <div className="filter-bar filter-bar--inline">
                    <div className="filter-field filter-field--search">
                      <span className="input-label">{t('common.search')}</span>
                      <div className="relative">
                        <Icon className="absolute left-3 top-1/2 -translate-y-1/2 surface-muted" name="search" size="md" />
                        <input className="input pl-10"
                          type="text"
                          placeholder={t('admin.groups.searchGroups')}
                          onInput={handleSearch}
                          value={searchQuery ?? ''}
                          onChange={($event: any) => { update({ searchQuery: $event.target.value }) }} />
                      </div>
                    </div>
                    <div className="filter-field">
                      <span className="input-label">{t('common.platform')}</span>
                      <Select options={platformFilterOptions}
                        placeholder={t('admin.groups.allPlatforms')}
                        value={filters.platform}
                        onChange={(v: any) => { updateFilters({ platform: v }); loadGroups() }} />
                    </div>
                    <div className="filter-field">
                      <span className="input-label">{t('common.status')}</span>
                      <Select options={statusOptions}
                        placeholder={t('admin.groups.allStatus')}
                        value={filters.status}
                        onChange={(v: any) => { updateFilters({ status: v }); loadGroups() }} />
                    </div>
                    {!isSimpleMode ? <div className="filter-field">
                        <span className="input-label">{t('admin.groups.exclusiveFilter')}</span>
                        <Select options={exclusiveOptions}
                          placeholder={t('admin.groups.allGroups')}
                          value={filters.is_exclusive}
                          onChange={(v: any) => { updateFilters({ is_exclusive: v }); loadGroups() }} />
                      </div> : null}
                  </div>
                  <div className="filter-actions">
                    <button className="btn btn-secondary" onClick={loadGroups} disabled={loading} title={t('common.refresh')}><Icon className={cls(loading ? 'animate-spin' : '')} name="refresh" size="md" /></button>
                    <div className="relative" ref={columnDropdownRef}>
                      <button className="btn btn-secondary"
                        onClick={() => update({ showColumnDropdown: !stateRef.current.showColumnDropdown })}
                        title={t('admin.groups.columnSettings')}>
                        <Icon className="mr-2" name="grid" size="md" />
                        <span className="hidden md:inline">{t("admin.groups.columnSettings")}</span>
                      </button>
                      {showColumnDropdown ? <div className="absolute right-0 top-full z-50 mt-1 max-h-80 w-48 space-y-0.5 overflow-y-auto border border-[var(--surface-edge)] p-1 shadow-lg surface-panel">
                          {toggleableColumns.map((col) => (<button className="flex w-full items-center justify-between rounded-[var(--surface-radius-item)] px-3 py-2 text-left text-sm hover:surface-hover surface-control surface-muted"
                              onClick={() => toggleColumn(col.key)}
                              key={col.key}>
                              <span>{col.label}</span>
                              {isColumnVisible(col.key) ? <Icon className="text-primary-500" name="check" size="sm" strokeWidth={2} /> : null}
                            </button>))}
                        </div> : null}
                    </div>
                    {!isSimpleMode ? <button className="btn btn-secondary" onClick={openSortModal} title={t('admin.groups.sortOrder')}><Icon className="mr-2" name="arrowsUpDown" size="md" />{" "}{t("admin.groups.sortOrder")}</button> : null}
                    <button className="btn btn-primary" onClick={openCreateModal} data-tour="groups-create-btn"><Icon className="mr-2" name="plus" size="md" />{" "}{t("admin.groups.createGroup")}</button>
                  </div>
                </div></Fragment>}
              table={<Fragment><DataTable columns={columns}
                  data={groups}
                  loading={loading}
                  serverSideSort={true}
                  defaultSortKey="sort_order"
                  defaultSortOrder="asc"
                  onSortChange={handleSort}
                  slots={{ "cell-name": ({ value }: any) => (<Fragment><span className="font-medium text-gray-900 dark:text-white">{value}</span></Fragment>), "cell-id": ({ value }: any) => (<Fragment><span className="font-mono text-xs surface-muted">#{value}</span></Fragment>), "cell-platform": ({ value }: any) => (<Fragment><span className={cls([
                      'badge gap-1.5',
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
                        'badge',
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
                                  {usageLoading ? <span className="font-medium surface-muted">—</span> : <span className={cls(getQuotaUsageClass(
                                usageMap.get(row.id)?.today_cost ?? 0,
                                row.daily_limit_usd
                              ))}>{formatUsd(usageMap.get(row.id)?.today_cost ?? 0)}</span>}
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
                              {usageLoading
                              ? "—"
                              : formatUsd(usageMap.get(row.id)?.total_cost ?? 0)}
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
                    </div></Fragment>), "cell-capacity": ({ row }: any) => (<Fragment>{capacityMap.get(row.id) ? <GroupCapacityBadge concurrencyUsed={capacityMap.get(row.id)!.concurrencyUsed}
                        concurrencyMax={capacityMap.get(row.id)!.concurrencyMax}
                        sessionsUsed={capacityMap.get(row.id)!.sessionsUsed}
                        sessionsMax={capacityMap.get(row.id)!.sessionsMax}
                        rpmUsed={capacityMap.get(row.id)!.rpmUsed}
                        rpmMax={capacityMap.get(row.id)!.rpmMax} /> : <span className="text-xs surface-muted">—</span>}</Fragment>), "cell-usage": ({ row }: any) => (<Fragment>{usageLoading ? <div className="text-xs surface-muted">—</div> : <div className="space-y-0.5 text-xs">
                        <div className="surface-muted">
                          <span className="surface-muted">{t("admin.groups.usageToday")}</span>
                          <span className="ml-1 font-medium surface-muted">${formatCost(usageMap.get(row.id)?.today_cost ?? 0)}</span>
                        </div>
                        <div className="surface-muted">
                          <span className="surface-muted">{t("admin.groups.usageYesterday")}</span>
                          <span className="ml-1 font-medium surface-muted">${formatCost(usageMap.get(row.id)?.yesterday_cost ?? 0)}</span>
                        </div>
                        <div className="surface-muted">
                          <span className="surface-muted">{t("admin.groups.usageTotal")}</span>
                          <span className="ml-1 font-medium surface-muted">${formatCost(usageMap.get(row.id)?.total_cost ?? 0)}</span>
                        </div>
                      </div>}</Fragment>), "cell-status": ({ value }: any) => (<Fragment><span className={cls([
                      'badge',
                      value === 'active' ? 'badge-success' : 'badge-danger',
                    ])}>{t("admin.accounts.status." + value)}</span></Fragment>), "cell-actions": ({ row }: any) => (<Fragment><div className="table-actions">
                      <button className="table-action" onClick={() => handleEdit(row)}><Icon name="edit" size="sm" /><span className="text-xs">{t("common.edit")}</span></button>
                      {!isSimpleMode ? <button className="table-action"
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
                    </div></Fragment>), "empty": () => (<Fragment><EmptyStateAdapter title={t('admin.groups.noGroupsYet')}
                      description={t('admin.groups.createFirstGroup')}
                      actionText={t('admin.groups.createGroup')}
                      onAction={openCreateModal} /></Fragment>) }} /></Fragment>}
              pagination={<Fragment>{pagination.total > 0 ? <Pagination page={pagination.page}
                    total={pagination.total}
                    pageSize={pagination.page_size}
                    onPageChange={handlePageChange}
                    onPageSizeChange={handlePageSizeChange} /> : null}</Fragment>} />
      <BaseDialog open={showCreateModal}
              title={t('admin.groups.createGroup')}
              width="wide"
              onClose={closeCreateModal}
              footer={<Fragment><div className="flex justify-end gap-3 pt-4">
                  <button className="btn btn-secondary" onClick={closeCreateModal} type="button">{t("common.cancel")}</button>
                  <button className="btn btn-primary"
                    type="submit"
                    form="create-group-form"
                    disabled={submitting}
                    data-tour="group-form-submit">
                    {submitting ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg> : null}
                    {submitting ? t("admin.groups.creating") : t("common.create")}
                  </button>
                </div></Fragment>}>
              <form className="modal-section"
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
                    onChange={(v: any) => { updateCreateForm({ name: v }) }}
                    i18n={createForm.i18n}
                    onI18nChange={(v: any) => { updateCreateForm({ i18n: v }) }} />
                </div>
                <div>
                  <GroupI18nField label={t('admin.groups.form.description')}
                    field="description"
                    multiline
                    rows={3}
                    placeholder={t('admin.groups.optionalDescription')}
                    value={createForm.description}
                    onChange={(v: any) => { updateCreateForm({ description: v }) }}
                    i18n={createForm.i18n}
                    onI18nChange={(v: any) => { updateCreateForm({ i18n: v }) }} />
                </div>
                <div>
                  <label className="input-label">{t("admin.groups.form.platform")}</label>
                  <Select options={platformOptions}
                    data-tour="group-form-platform"
                    value={createForm.platform}
                    onChange={(v: any) => { updateCreateForm({ platform: v }); updateCreateForm({ copy_accounts_from_group_ids: [] }) }} />
                  <p className="input-hint">{t("admin.groups.platformHint")}</p>
                </div>
                {!isSimpleMode && copyAccountsGroupOptions.length > 0 ? <div>
                    <div className="mb-1.5 flex items-center gap-1">
                      <label className="text-sm font-medium surface-muted">{t("admin.groups.copyAccounts.title")}</label>
                      <HelpTooltip widthClass="w-72">
                        <p className="text-xs leading-relaxed surface-muted">{t("admin.groups.copyAccounts.tooltip")}</p>
                      </HelpTooltip>
                    </div>
                    {createForm.copy_accounts_from_group_ids.length > 0 ? <div className="flex flex-wrap gap-1.5 mb-2">
                        {createForm.copy_accounts_from_group_ids.map((groupId) => (<span className="inline-flex items-center gap-1 rounded-md bg-primary-100/[0.15] px-2.5 py-1 text-xs font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-300"
                            key={groupId}>
                            {copyAccountsGroupOptions.find((o) => o.value === groupId)
                        ?.label || `#${groupId}`}
                            {" "}
                            <button className="ml-0.5 text-primary-500 hover:text-primary-700 dark:hover:text-primary-200 surface-control"
                              type="button"
                              onClick={() => updateCreateForm({ copy_accounts_from_group_ids: stateRef.current.createForm.copy_accounts_from_group_ids.filter((id) => id !== groupId) })}><Icon name="x" size="xs" /></button>
                          </span>))}
                      </div> : null}
                    <Select value={''}
                      onChange={value => { const val = Number(value); if (val && !stateRef.current.createForm.copy_accounts_from_group_ids.includes(val)) { updateCreateForm({ copy_accounts_from_group_ids: [...stateRef.current.createForm.copy_accounts_from_group_ids, val] }); } }}
                      searchable={false}
                      options={[{ value: '', label: t('admin.groups.copyAccounts.selectPlaceholder') }, ...copyAccountsGroupOptions.map(opt => ({ value: opt.value, label: opt.label, disabled: createForm.copy_accounts_from_group_ids.includes(opt.value) }))]} />
                    <p className="input-hint">{t("admin.groups.copyAccounts.hint")}</p>
                  </div> : null}
                {!isSimpleMode ? <Fragment><div>
                      <label className="input-label">{t("admin.groups.form.rateMultiplier")}</label>
                      <input className="input"
                        type="number"
                        step="0.001"
                        min="0.001"
                        required
                        data-tour="group-form-multiplier"
                        value={createForm.rate_multiplier ?? ''}
                        onChange={($event: any) => { updateCreateForm({ rate_multiplier: Number($event.target.value) }) }} />
                      <p className="input-hint">{t("admin.groups.rateMultiplierHint")}</p>
                    </div><BillingRatePolicyFields platform={createForm.platform}
                      showModels={false}
                      idPrefix="create-billing-rate"
                      value={createForm.billing_rate_policy}
                      onChange={(v: any) => { updateCreateForm({ billing_rate_policy: { ...createForm.billing_rate_policy, ...v } }) }}
                      ref={createBillingRatePolicyRef} /><div>
                      <label className="input-label">{t("admin.groups.form.rpmLimit")}</label>
                      <input className="input"
                        type="number"
                        min="0"
                        step="1"
                        placeholder={t('admin.groups.form.rpmLimitPlaceholder')}
                        value={createForm.rpm_limit ?? ''}
                        onChange={($event: any) => { updateCreateForm({ rpm_limit: Number($event.target.value) }) }} />
                      <p className="input-hint">{t("admin.groups.form.rpmLimitHint")}</p>
                    </div>{supportsReasoningEffortPolicyPlatform(createForm.platform) ? <ReasoningEffortPolicyFields idPrefix="create-group-reasoning"
                        platform={createForm.platform}
                        maxEffort={createForm.max_reasoning_effort}
                        overLimit={createForm.max_reasoning_effort_over_limit}
                        mappings={createForm.reasoning_effort_mappings}
                        onMaxEffortChange={(v: any) => { updateCreateForm({ max_reasoning_effort: v }) }}
                        onOverLimitChange={(v: any) => { updateCreateForm({ max_reasoning_effort_over_limit: v }) }}
                        onMappingsChange={(v: any) => { updateCreateForm({ reasoning_effort_mappings: v }) }}
                        ref={createReasoningEffortPolicyRef} /> : null}<div data-tour="group-form-exclusive">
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
                          onChange={(v: any) => { updateCreateForm({ is_exclusive: v }) }} />
                        <span className="text-sm surface-muted">
                          {createForm.is_exclusive
                        ? t("admin.groups.exclusive")
                        : t("admin.groups.public")}
                        </span>
                      </div>
                    </div><div className="mt-4 border-t pt-4">
                      <div>
                        <label className="input-label">{t("admin.groups.subscription.type")}</label>
                        <Select options={subscriptionTypeOptions}
                          value={createForm.subscription_type}
                          ariaLabel={t('admin.groups.subscription.type')}
                          onChange={(v: any) => { updateCreateForm({ subscription_type: v }) }} />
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
                              onChange={($event: any) => { updateCreateForm({ daily_limit_usd: Number($event.target.value) }) }} />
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
                              onChange={($event: any) => { updateCreateForm({ weekly_limit_usd: Number($event.target.value) }) }} />
                          </div>
                          <div>
                            <label className="input-label">{t("admin.groups.subscription.monthlyLimit")}</label>
                            <input className="input"
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder={t('admin.groups.subscription.noLimit')}
                              value={createForm.monthly_limit_usd ?? ''}
                              onChange={($event: any) => { updateCreateForm({ monthly_limit_usd: Number($event.target.value) }) }} />
                          </div>
                          <div>
                            <label className="input-label">{t("admin.groups.subscription.fiveHourLimit")}</label>
                            <input className="input"
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder={t('admin.groups.subscription.noLimit')}
                              value={createForm.five_hour_limit_usd ?? ''}
                              onChange={($event: any) => { updateCreateForm({ five_hour_limit_usd: Number($event.target.value) }) }} />
                          </div>
                          {createForm.platform === 'openai' ? <div className="space-y-3 surface-subcard p-3">
                              <div>
                                <label className="input-label">{t("admin.groups.subscription.quotaFollowReset.source")}</label>
                                <Select data-testid="create-quota-reset-source"
                                  options={createQuotaResetSourceOptions}
                                  disabled={quotaResetSourcesLoading}
                                  searchable
                                  searchPlaceholder={t('admin.groups.subscription.quotaFollowReset.searchSource')}
                                  emptyText={t('admin.groups.subscription.quotaFollowReset.noSources')}
                                  value={createForm.quota_reset_source_account_id}
                                  onChange={(v: any) => { updateCreateForm({ quota_reset_source_account_id: v }) }} />
                                <p className="input-hint">{t("admin.groups.subscription.quotaFollowReset.hint")}</p>
                              </div>
                              <label className="flex items-start gap-2 text-sm surface-muted">
                                <input className="mt-0.5 h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500 dark:bg-dark-700"
                                  data-testid="create-quota-reset-monthly"
                                  type="checkbox"
                                  disabled={!canIncludeMonthlyReset(createForm)}
                                  checked={Boolean(createForm.quota_reset_include_monthly)}
                                  onChange={($event: any) => { updateCreateForm({ quota_reset_include_monthly: $event.target.checked }) }} />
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
                        <Toggle aria-label={t('admin.groups.modelAllowlist.title')} modelValue={createModelAllowlistState.enabled} onChange={(v: any) => updateCreateAllowlist((current) => { current.enabled = v })} />
                      </div>
                      {createModelAllowlistState.enabled ? <div className="overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-subcard">
                          {!createModelAllowlistLoading && createModelAllowlistState.items.length > 0 ? <div className="flex items-center justify-between gap-2 border-b border-[var(--surface-edge)] surface-inset px-3 py-2 text-xs">
                              <span className="surface-muted">
                                {t("admin.groups.modelAllowlist.selectedSummary", {
                          selected: createModelAllowlistSelectedCount,
                          total: createModelAllowlistState.items.length,
                        })}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button className="rounded px-2 py-1 font-medium text-primary-600 transition-colors hover:bg-primary-50/25 dark:text-primary-400 dark:hover:bg-primary-900/20 surface-control"
                                  type="button"
                                  onClick={() => updateCreateAllowlist((current) => selectAllModelAllowlistItems(current))}>{t("admin.groups.modelAllowlist.selectAll")}</button>
                                <button className="rounded px-2 py-1 font-medium transition-colors hover:surface-hover surface-control surface-muted"
                                  type="button"
                                  onClick={() => updateCreateAllowlist((current) => invertModelAllowlistSelection(current))}>{t("admin.groups.modelAllowlist.invertSelection")}</button>
                              </div>
                            </div> : null}
                          <div className="max-h-64 space-y-2 overflow-y-auto p-2">
                            {createModelAllowlistLoading ? <p className="text-xs surface-muted">{t("admin.groups.modelAllowlist.loading")}</p> : createModelAllowlistState.items.length === 0 ? <p className="text-xs surface-muted">{t("admin.groups.modelAllowlist.empty")}</p> : null}
                            {createModelAllowlistState.items.map((item, index) => (<div className="flex items-center gap-2 rounded border border-[var(--surface-edge)] surface-inset px-3 py-2" key={item.id}>
                                <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                                  type="checkbox"
                                  checked={Boolean(item.selected)}
                                  onChange={($event: any) => { setAllowlistItemSelected("create", index, $event.target.checked) }} />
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
                                value={createAllowlistCustomEntry ?? ''}
                                onChange={($event: any) => { update({ createAllowlistCustomEntry: $event.target.value }) }} />
                              <button className="rounded bg-primary-600 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-primary-700"
                                type="button"
                                onClick={submitCreateAllowlistCustomEntry}>{t("admin.groups.modelAllowlist.addCustom")}</button>
                            </div>
                            {createAllowlistCustomErrorKey ? <p className="mt-1 text-xs text-red-500">{t(createAllowlistCustomErrorKey)}</p> : null}
                          </div>
                        </div> : null}
                    </div>{supportsImagePricingPlatform(createForm.platform) ? <div className="border-t pt-4">
                        <label className="block mb-2 font-medium surface-muted">{t(imagePricingI18nKey(createForm.platform, "title"))}</label>
                        <p className="text-xs mb-3 surface-muted">{t(imagePricingI18nKey(createForm.platform, "description"))}</p>
                        <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                          <label className="flex items-center gap-2 text-sm surface-muted">
                            <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                              type="checkbox"
                              checked={Boolean(createForm.allow_image_generation)}
                              onChange={($event: any) => { updateCreateForm({ allow_image_generation: $event.target.checked }) }} />
                            {" "}
                            {t(imagePricingI18nKey(createForm.platform, "allowImageGeneration"))}
                          </label>
                          <label className="flex items-center gap-2 text-sm surface-muted">
                            <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                              type="checkbox"
                              checked={Boolean(createForm.image_rate_independent)}
                              onChange={($event: any) => { updateCreateForm({ image_rate_independent: $event.target.checked }) }} />
                            {" "}
                            {t(imagePricingI18nKey(createForm.platform, "independentMultiplier"))}
                          </label>
                          {createForm.allow_image_generation &&
                      (createForm.platform === 'composite' || createForm.platform === 'openai') ? <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                              <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                                type="checkbox"
                                checked={Boolean(createForm.image_count_billing)}
                                onChange={($event: any) => { updateCreateForm({ image_count_billing: $event.target.checked }) }} />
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
                              onChange={($event: any) => { updateCreateForm({ image_rate_multiplier: Number($event.target.value) }) }} />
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
                              onChange={($event: any) => { updateCreateForm({ image_price_1k: Number($event.target.value) }) }} />
                          </div>
                          <div>
                            <label className="input-label">2K ($)</label>
                            <input className="input"
                              type="number"
                              step="0.001"
                              min="0"
                              placeholder={getImagePricePlaceholder(createForm.platform, 'image_price_2k')}
                              value={createForm.image_price_2k ?? ''}
                              onChange={($event: any) => { updateCreateForm({ image_price_2k: Number($event.target.value) }) }} />
                          </div>
                          <div>
                            <label className="input-label">4K ($)</label>
                            <input className="input"
                              type="number"
                              step="0.001"
                              min="0"
                              placeholder={getImagePricePlaceholder(createForm.platform, 'image_price_4k')}
                              value={createForm.image_price_4k ?? ''}
                              onChange={($event: any) => { updateCreateForm({ image_price_4k: Number($event.target.value) }) }} />
                          </div>
                          <div>
                            <label className="input-label">8K ($)</label>
                            <input className="input"
                              type="number"
                              step="0.001"
                              min="0"
                              placeholder={getImagePricePlaceholder(createForm.platform, 'image_price_8k')}
                              value={createForm.image_price_8k ?? ''}
                              onChange={($event: any) => { updateCreateForm({ image_price_8k: Number($event.target.value) }) }} />
                          </div>
                        </div>
                        <p className="mt-3 text-xs surface-muted">{t(imagePricingI18nKey(createForm.platform, "modeHint"))}</p>
                        <div className="mt-2 rounded-lg surface-inset p-3 text-xs surface-muted">
                          <div className="mb-1 font-medium">{t(imagePricingI18nKey(createForm.platform, "basePricePreview"))}</div>
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            {createImageBasePricePreview.map((item) => (<div key={item.label}>{item.label}{": "}{item.value}</div>))}
                          </div>
                          <p className="mt-2">{t("admin.groups.pricingReferenceHint")}</p>
                        </div>
                        {createForm.platform === 'gemini' && createForm.allow_image_generation && createForm.subscription_type !== 'subscription' ? <div className="mt-4 border-t border-dashed border-[var(--surface-edge)] pt-4">
                            <label className="flex items-center gap-2 text-sm font-medium surface-muted">
                              <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                                type="checkbox"
                                checked={Boolean(createForm.allow_batch_image_generation)}
                                onChange={($event: any) => { updateCreateForm({ allow_batch_image_generation: $event.target.checked }) }} />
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
                                    onChange={($event: any) => { updateCreateForm({ batch_image_discount_multiplier: Number($event.target.value) }) }} />
                                </div>
                                <div>
                                  <label className="input-label">{t("admin.groups.imagePricing.batchHoldMultiplier")}</label>
                                  <input className="input"
                                    type="number"
                                    step="0.0001"
                                    min="0"
                                    placeholder="0.6"
                                    value={createForm.batch_image_hold_multiplier ?? ''}
                                    onChange={($event: any) => { updateCreateForm({ batch_image_hold_multiplier: Number($event.target.value) }) }} />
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
                              checked={Boolean(createForm.video_rate_independent)}
                              onChange={($event: any) => { updateCreateForm({ video_rate_independent: $event.target.checked }) }} />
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
                              onChange={($event: any) => { updateCreateForm({ video_rate_multiplier: Number($event.target.value) }) }} />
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
                              onChange={($event: any) => { updateCreateForm({ video_price_480p: Number($event.target.value) }) }} />
                          </div>
                          <div>
                            <label className="input-label">720p ($/s)</label>
                            <input className="input"
                              type="number"
                              step="0.001"
                              min="0"
                              placeholder={getVideoPricePlaceholder(createForm.platform, 'video_price_720p')}
                              value={createForm.video_price_720p ?? ''}
                              onChange={($event: any) => { updateCreateForm({ video_price_720p: Number($event.target.value) }) }} />
                          </div>
                          <div>
                            <label className="input-label">1080p ($/s)</label>
                            <input className="input"
                              type="number"
                              step="0.001"
                              min="0"
                              placeholder={getVideoPricePlaceholder(createForm.platform, 'video_price_1080p')}
                              value={createForm.video_price_1080p ?? ''}
                              onChange={($event: any) => { updateCreateForm({ video_price_1080p: Number($event.target.value) }) }} />
                          </div>
                        </div>
                        <div className="mt-4 border-t border-dashed border-[var(--surface-edge)] pt-4" data-testid="create-grok-video-model-prices">
                          <p className="text-sm font-medium surface-muted">{t("admin.groups.videoPricing.modelOverridesTitle")}</p>
                          <p className="mt-1 text-xs surface-muted">{t("admin.groups.videoPricing.modelOverridesDescription")}</p>
                          <div className="mt-3 space-y-3">
                            {videoModelPriceFamilyRows(createForm.video_model_prices).map((family) => (<div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_repeat(3,minmax(0,7rem))] sm:items-end" key={family.key}>
                                <div className="min-w-0 pb-1 font-mono text-xs surface-muted">{family.label}</div>
                                {grokVideoPriceResolutions.map((resolution) => (<label className="block" key={resolution.key}>
                                    <span className="mb-1 block text-xs surface-muted">{resolution.label}{" ($/s) "}</span>
                                    <input className="input"
                                      type="number"
                                      step="0.001"
                                      min="0"
                                      data-testid={`create-grok-video-price-${family.key}-${resolution.key}`}
                                      value={createForm.video_model_prices[family.key][resolution.key] ?? ''}
                                      onChange={($event: any) => { updateVideoModelPrice("create", family.key, resolution.key, $event.target.value === '' ? null : Number($event.target.value)) }} />
                                  </label>))}
                              </div>))}
                          </div>
                        </div>
                        <p className="mt-3 text-xs surface-muted">{t(videoPricingI18nKey("modeHint"))}</p>
                        <div className="mt-2 rounded-lg surface-inset p-3 text-xs surface-muted">
                          <div className="mb-1 font-medium">{t(videoPricingI18nKey("basePricePreview"))}</div>
                          <div className="grid grid-cols-3 gap-2">
                            {createVideoBasePricePreview.map((item) => (<div key={item.label}>{item.label}{": "}{item.value}</div>))}
                          </div>
                          <p className="mt-2">{t("admin.groups.pricingReferenceHint")}</p>
                        </div>
                      </div> : null}{createForm.subscription_type === 'subscription' ? <div className="border-t pt-4">
                        <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                          <label className="flex items-center gap-2 text-sm surface-muted">
                            <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                              type="checkbox"
                              checked={Boolean(createForm.peak_rate_enabled)}
                              onChange={($event: any) => { updateCreateForm({ peak_rate_enabled: $event.target.checked }) }} />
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
                                onChange={(v: any) => { updateCreateForm({ peak_start: v }) }} />
                            </div>
                            <div>
                              <label className="input-label">{t("admin.groups.peakRate.peakEnd")}</label>
                              <DateTimePicker className="input"
                                aria-label={t('admin.groups.peakRate.peakEnd')}
                                type="time"
                                value={createForm.peak_end}
                                onChange={(v: any) => { updateCreateForm({ peak_end: v }) }} />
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
                                onChange={($event: any) => { updateCreateForm({ peak_rate_multiplier: Number($event.target.value) }) }} />
                            </div>
                          </div> : null}
                      </div> : null}{isProfitControlPlatform(createForm.platform) ? <div className="border-t pt-4">
                        <label className="flex items-center gap-2 text-sm surface-muted">
                          <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                            type="checkbox"
                            checked={Boolean(createForm.profit_control_enabled)}
                            onChange={($event: any) => { updateCreateForm({ profit_control_enabled: $event.target.checked }) }} />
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
                                onChange={($event: any) => { updateCreateForm({ profit_min_margin_percent: Number($event.target.value) }) }} />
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
                                onChange={($event: any) => { updateCreateForm({ profit_safety_buffer_percent: Number($event.target.value) }) }} />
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
                          <Toggle modelValue={createForm.mcp_xml_inject} onChange={(v: any) => { updateCreateForm({ mcp_xml_inject: v }) }} />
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
                          <Toggle modelValue={createForm.claude_code_only} onChange={(v: any) => { updateCreateForm({ claude_code_only: v }) }} />
                          <span className="text-sm surface-muted">
                            {createForm.claude_code_only
                        ? t("admin.groups.claudeCode.enabled")
                        : t("admin.groups.claudeCode.disabled")}
                          </span>
                        </div>
                        {createForm.claude_code_only ? <div className="mt-3">
                            <label className="input-label">{t("admin.groups.claudeCode.fallbackGroup")}</label>
                            <Select options={fallbackGroupOptions}
                              placeholder={t('admin.groups.claudeCode.noFallback')}
                              value={createForm.fallback_group_id}
                              onChange={(v: any) => { updateCreateForm({ fallback_group_id: v }) }} />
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
                            onChange={($event: any) => { updateCreateForm({ web_search_price_per_call: Number($event.target.value) }) }} />
                          <p className="input-hint">{t("admin.groups.webSearchPricing.pricePerCallHint")}</p>
                          <div className="mt-2 rounded-lg surface-inset p-3 text-xs surface-muted">
                            {t("admin.groups.webSearchPricing.basePricePreview", {
                        price: createWebSearchBasePricePreview,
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
                          onClick={() => addGroupPricingTo("create")}><Icon className="mr-1" name="plus" size="sm" />{t("admin.groups.modelPricing.add")}</button>
                      </div>
                      <LongContextPolicyFields platform={createForm.platform}
                        value={createForm.billing_rate_policy}
                        onChange={(v: any) => { updateCreateForm({ billing_rate_policy: { ...createForm.billing_rate_policy, ...v } }) }}
                        ref={createLongContextRef} />
                      {createForm.platform !== 'composite' ? <label className="mt-3 flex items-start gap-2">
                          <input className="mt-0.5"
                            type="checkbox"
                            checked={Boolean(createForm.long_context_pricing_enabled)}
                            onChange={($event: any) => { updateCreateForm({ long_context_pricing_enabled: $event.target.checked }) }} />
                          <span>
                            <span className="block text-sm surface-muted">{t("admin.groups.modelPricing.longContext")}</span>
                            <span className="block text-xs surface-muted">{t("admin.groups.modelPricing.longContextHint")}</span>
                          </span>
                        </label> : null}
                      <div className="mt-3 space-y-2">
                        {createForm.model_pricing.map((entry, index) => (<PricingEntryCard entry={entry}
                            platform={createForm.platform === 'composite' ? entry.platform : createForm.platform}
                            autoFillPricing={false}
                            splitNewModels={false}
                            onUpdate={($event: any) => updateGroupPricingIn("create", index, $event)}
                            onRemove={() => removeGroupPricingFrom("create", index)}
                            key={index}
                            sellingRates={<Fragment><GroupModelRateFields models={entry.models}
                                platform={createForm.platform === 'composite' ? (entry.platform || 'composite') : createForm.platform}
                                selectablePlatform={createForm.platform === 'composite'}
                                idPrefix={`create-model-rate-${index}`}
                                onPlatformChange={($event: any) => updateCreateForm({ model_pricing: stateRef.current.createForm.model_pricing.map((item, i) => i === index ? { ...item, platform: $event } : item) })}
                                onRateOnly={() => removeGroupPricingRateOnly("create", index)}
                                value={createForm.billing_rate_policy}
                                onChange={(v: any) => { updateCreateForm({ billing_rate_policy: { ...createForm.billing_rate_policy, ...v } }) }} /></Fragment>} />))}
                        <BillingRatePolicyFields platform={createForm.platform}
                          showPlatforms={false}
                          cardModelKeys={modelRateCardKeys(createForm.model_pricing, createForm.platform)}
                          idPrefix="create-model-billing-rate"
                          value={createForm.billing_rate_policy}
                          onChange={(v: any) => { updateCreateForm({ billing_rate_policy: { ...createForm.billing_rate_policy, ...v } }) }}
                          ref={createModelBillingRatePolicyRef} />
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
                              onChange={($event: any) => { updateCreateForm({ search_price_per_1k: Number($event.target.value) }) }} />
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
                              onChange={($event: any) => { updateCreateForm({ audio_realtime_price_per_min: Number($event.target.value) }) }} />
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
                              onChange={($event: any) => { updateCreateForm({ audio_tts_price_per_million_chars: Number($event.target.value) }) }} />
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
                              onChange={($event: any) => { updateCreateForm({ audio_stt_price_per_hour: Number($event.target.value) }) }} />
                          </div> : null}
                        </div>
                      </div> : null}{supportsGroupOpenAIFast(createForm.platform) ? <div className="border-t border-[var(--surface-edge)] dark:border-dark-400 pt-4 mt-4">
                        <h4 className="text-sm font-medium mb-3 surface-muted">{t("admin.groups.openaiFast.title")}</h4>
                        <div className="flex items-center justify-between gap-4">
                          <label className="text-sm surface-muted">{t("admin.groups.openaiFast.force")}</label>
                          <Toggle aria-label={t('admin.groups.openaiFast.force')}
                            data-testid="create-force-openai-fast"
                            modelValue={createForm.force_openai_fast}
                            onChange={(v: any) => { updateCreateForm({ force_openai_fast: v }) }} />
                        </div>
                        <p className="text-xs mt-1 surface-muted">{t("admin.groups.openaiFast.hint")}</p>
                        <div className="flex items-center justify-between gap-4 mt-4">
                          <label className="text-sm surface-muted">{t("admin.groups.openaiFast.forceUltrafast")}</label>
                          <Toggle data-testid="create-force-openai-ultrafast"
                            aria-label={t('admin.groups.openaiFast.forceUltrafast')}
                            modelValue={createForm.force_openai_ultrafast}
                            onChange={(v: any) => { updateCreateForm({ force_openai_ultrafast: v }) }} />
                        </div>
                        <p className="text-xs mt-1 surface-muted">{t("admin.groups.openaiFast.ultrafastHint")}</p>
                        <div className="flex items-center justify-between gap-4 mt-4">
                          <label className="text-sm surface-muted">{t("admin.groups.openaiFast.free")}</label>
                          <Toggle aria-label={t('admin.groups.openaiFast.free')}
                            data-testid="create-free-openai-fast"
                            modelValue={createForm.free_openai_fast}
                            onChange={(v: any) => { updateCreateForm({ free_openai_fast: v }) }} />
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
                          <Toggle modelValue={createForm.allow_messages_dispatch} onChange={(v: any) => { updateCreateForm({ allow_messages_dispatch: v }) }} />
                        </div>
                        <p className="text-xs mt-1 surface-muted">{t("admin.groups.openaiMessages.allowDispatchHint")}</p>
                        {createForm.platform === 'openai' &&
                    createForm.allow_messages_dispatch ? <div className="mt-3">
                            <div className="relative overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-subcard">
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
                                      onChange={($event: any) => { updateCreateForm({ opus_mapped_model: $event.target.value }) }} />
                                  </div>
                                  <div>
                                    <label className="input-label">{t("admin.groups.openaiMessages.sonnetModel")}</label>
                                    <input className="input"
                                      type="text"
                                      placeholder={t('admin.groups.openaiMessages.sonnetModelPlaceholder')}
                                      value={createForm.sonnet_mapped_model ?? ''}
                                      onChange={($event: any) => { updateCreateForm({ sonnet_mapped_model: $event.target.value }) }} />
                                  </div>
                                  <div>
                                    <label className="input-label">{t("admin.groups.openaiMessages.haikuModel")}</label>
                                    <input className="input"
                                      type="text"
                                      placeholder={t('admin.groups.openaiMessages.haikuModelPlaceholder')}
                                      value={createForm.haiku_mapped_model ?? ''}
                                      onChange={($event: any) => { updateCreateForm({ haiku_mapped_model: $event.target.value }) }} />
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
                                    {createForm.exact_model_mappings.map((row) => (<div className="group relative rounded-lg border border-[var(--surface-edge)] surface-subcard p-4 transition-all hover:border-primary-300 dark:hover:border-primary-700"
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
                                                onChange={($event: any) => { updateDispatchRow("create", row, { claude_model: $event.target.value }) }} />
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
                                                onChange={($event: any) => { updateDispatchRow("create", row, { target_model: $event.target.value }) }} />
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
                            onChange={(v: any) => { updateCreateForm({ require_oauth_only: v }) }} />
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
                            onChange={(v: any) => { updateCreateForm({ require_privacy_set: v }) }} />
                        </div>
                      </div> : null}{['anthropic', 'antigravity'].includes(createForm.platform) &&
                  createForm.subscription_type !== 'subscription' ? <div className="border-t pt-4">
                        <label className="input-label">{t("admin.groups.invalidRequestFallback.title")}</label>
                        <Select options={invalidRequestFallbackOptions}
                          placeholder={t('admin.groups.invalidRequestFallback.noFallback')}
                          value={createForm.fallback_group_id_on_invalid_request}
                          onChange={(v: any) => { updateCreateForm({ fallback_group_id_on_invalid_request: v }) }} />
                        <p className="input-hint">{t("admin.groups.invalidRequestFallback.hint")}</p>
                      </div> : null}{createForm.platform === 'anthropic' ? <div className="border-t pt-4">
                        <div className="mb-1.5 flex items-center gap-1">
                          <label className="text-sm font-medium surface-muted">{t("admin.groups.modelRouting.title")}</label>
                          <HelpTooltip widthClass="w-80">
                            <p className="text-xs leading-relaxed surface-muted">{t("admin.groups.modelRouting.tooltip")}</p>
                          </HelpTooltip>
                        </div>
                        <div className="flex items-center gap-3 mb-3">
                          <Toggle aria-label={t('admin.groups.modelRouting.title')} modelValue={createForm.model_routing_enabled} onChange={(v: any) => { updateCreateForm({ model_routing_enabled: v }) }} />
                          <span className="text-sm surface-muted">
                            {createForm.model_routing_enabled
                        ? t("admin.groups.modelRouting.enabled")
                        : t("admin.groups.modelRouting.disabled")}
                          </span>
                        </div>
                        {!createForm.model_routing_enabled ? <p className="text-xs mb-3 surface-muted">{t("admin.groups.modelRouting.disabledHint")}</p> : <p className="text-xs mb-3 surface-muted">{t("admin.groups.modelRouting.noRulesHint")}</p>}
                        {createForm.model_routing_enabled ? <div className="space-y-3">
                            {createModelRoutingRules.map((rule) => (<div className="surface-subcard p-3" key={getCreateRuleRenderKey(rule)}>
                                <div className="flex items-start gap-3">
                                  <div className="flex-1 space-y-2">
                                    <div>
                                      <label className="input-label text-xs">{t("admin.groups.modelRouting.modelPattern")}</label>
                                      <input className="input text-sm"
                                        type="text"
                                        placeholder={t('admin.groups.modelRouting.modelPatternPlaceholder')}
                                        aria-label={t('admin.groups.modelRouting.modelPattern')}
                                        value={rule.pattern ?? ''}
                                        onChange={($event: any) => { updateRoutingRule("create", rule, { pattern: $event.target.value }) }} />
                                    </div>
                                    <div>
                                      <label className="input-label text-xs">{t("admin.groups.modelRouting.accounts")}</label>
                                      {rule.accounts.length > 0 ? <div className="flex flex-wrap gap-1.5 mb-2">
                                          {rule.accounts.map((account) => (<span className="inline-flex items-center gap-1 rounded-md bg-primary-100/[0.15] px-2.5 py-1 text-xs font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-300"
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
                                          value={accountSearchKeyword[getCreateRuleSearchKey(rule)] ?? ''}
                                          onChange={($event: any) => { update({ accountSearchKeyword: { ...stateRef.current.accountSearchKeyword, [getCreateRuleSearchKey(rule)]: $event.target.value } }) }} />
                                        {showAccountDropdown[getCreateRuleSearchKey(rule)] &&
                                accountSearchResults[getCreateRuleSearchKey(rule)]
                                  ?.length > 0 ? <div className="absolute z-50 mt-1 max-h-48 w-full space-y-0.5 overflow-auto border p-1 shadow-lg border-[var(--surface-edge)] surface-panel">
                                            {accountSearchResults[
                                  getCreateRuleSearchKey(rule)
                                ].map((account) => (<button className={cls("w-full rounded-[var(--surface-radius-item)] px-3 py-2 text-left text-sm hover:surface-hover surface-control", {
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
      <BaseDialog open={showEditModal}
              title={t('admin.groups.editGroup')}
              width="wide"
              onClose={closeEditModal}
              footer={<Fragment><div className="flex justify-end gap-3 pt-4">
                  <button className="btn btn-secondary" onClick={closeEditModal} type="button">{t("common.cancel")}</button>
                  <button className="btn btn-primary"
                    type="submit"
                    form="edit-group-form"
                    disabled={submitting}
                    data-tour="group-form-submit">
                    {submitting ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg> : null}
                    {submitting ? t("admin.groups.updating") : t("common.update")}
                  </button>
                </div></Fragment>}>
              {editingGroup ? <form className="modal-section"
                  id="edit-group-form"
                  onSubmit={($event: any) => { $event.preventDefault(); handleUpdateGroup() }}>
                  <div>
                    <GroupI18nField label={t('admin.groups.form.name')}
                      field="name"
                      required
                      aria-label={t('admin.groups.form.name')}
                      data-tour="edit-group-form-name"
                      value={editForm.name}
                      onChange={(v: any) => { updateEditForm({ name: v }) }}
                      i18n={editForm.i18n}
                      onI18nChange={(v: any) => { updateEditForm({ i18n: v }) }} />
                  </div>
                  <div>
                    <GroupI18nField label={t('admin.groups.form.description')}
                      field="description"
                      multiline
                      rows={3}
                      value={editForm.description}
                      onChange={(v: any) => { updateEditForm({ description: v }) }}
                      i18n={editForm.i18n}
                      onI18nChange={(v: any) => { updateEditForm({ i18n: v }) }} />
                  </div>
                  <div>
                    <label className="input-label">{t("admin.groups.form.platform")}</label>
                    <Select options={platformOptions}
                      disabled={true}
                      data-tour="group-form-platform"
                      value={editForm.platform}
                      onChange={(v: any) => { updateEditForm({ platform: v }) }} />
                    <p className="input-hint">{t("admin.groups.platformNotEditable")}</p>
                  </div>
                  {!isSimpleMode ? <Fragment>{copyAccountsGroupOptionsForEdit.length > 0 ? <div>
                          <div className="mb-1.5 flex items-center gap-1">
                            <label className="text-sm font-medium surface-muted">{t("admin.groups.copyAccounts.title")}</label>
                            <HelpTooltip widthClass="w-72">
                              <p className="text-xs leading-relaxed surface-muted">{t("admin.groups.copyAccounts.tooltipEdit")}</p>
                            </HelpTooltip>
                          </div>
                          {editForm.copy_accounts_from_group_ids.length > 0 ? <div className="flex flex-wrap gap-1.5 mb-2">
                              {editForm.copy_accounts_from_group_ids.map((groupId) => (<span className="inline-flex items-center gap-1 rounded-md bg-primary-100/[0.15] px-2.5 py-1 text-xs font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-300"
                                  key={groupId}>
                                  {copyAccountsGroupOptionsForEdit.find((o) => o.value === groupId)
                        ?.label || `#${groupId}`}
                                  {" "}
                                  <button className="ml-0.5 text-primary-500 hover:text-primary-700 dark:hover:text-primary-200 surface-control"
                                    type="button"
                                    onClick={() => updateEditForm({ copy_accounts_from_group_ids: stateRef.current.editForm.copy_accounts_from_group_ids.filter((id) => id !== groupId) })}><Icon name="x" size="xs" /></button>
                                </span>))}
                            </div> : null}
                          <Select value={''}
                            onChange={value => { const val = Number(value); if (val && !stateRef.current.editForm.copy_accounts_from_group_ids.includes(val)) { updateEditForm({ copy_accounts_from_group_ids: [...stateRef.current.editForm.copy_accounts_from_group_ids, val] }); } }}
                            searchable={false}
                            options={[{ value: '', label: t('admin.groups.copyAccounts.selectPlaceholder') }, ...copyAccountsGroupOptionsForEdit.map(opt => ({ value: opt.value, label: opt.label, disabled: editForm.copy_accounts_from_group_ids.includes(opt.value) }))]} />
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
                          onChange={($event: any) => { updateEditForm({ rate_multiplier: Number($event.target.value) }) }} />
                      </div><BillingRatePolicyFields platform={editForm.platform}
                        showModels={false}
                        idPrefix="edit-billing-rate"
                        value={editForm.billing_rate_policy}
                        onChange={(v: any) => { updateEditForm({ billing_rate_policy: { ...editForm.billing_rate_policy, ...v } }) }}
                        ref={editBillingRatePolicyRef} /><div>
                        <label className="input-label">{t("admin.groups.form.rpmLimit")}</label>
                        <input className="input"
                          type="number"
                          min="0"
                          step="1"
                          placeholder={t('admin.groups.form.rpmLimitPlaceholder')}
                          value={editForm.rpm_limit ?? ''}
                          onChange={($event: any) => { updateEditForm({ rpm_limit: Number($event.target.value) }) }} />
                        <p className="input-hint">{t("admin.groups.form.rpmLimitHint")}</p>
                      </div>{supportsReasoningEffortPolicyPlatform(editForm.platform) ? <ReasoningEffortPolicyFields idPrefix="edit-group-reasoning"
                          platform={editForm.platform}
                          maxEffort={editForm.max_reasoning_effort}
                          overLimit={editForm.max_reasoning_effort_over_limit}
                          mappings={editForm.reasoning_effort_mappings}
                          onMaxEffortChange={(v: any) => { updateEditForm({ max_reasoning_effort: v }) }}
                          onOverLimitChange={(v: any) => { updateEditForm({ max_reasoning_effort_over_limit: v }) }}
                          onMappingsChange={(v: any) => { updateEditForm({ reasoning_effort_mappings: v }) }}
                          ref={editReasoningEffortPolicyRef} /> : null}<div>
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
                            onChange={(v: any) => { updateEditForm({ is_exclusive: v }) }} />
                          <span className="text-sm surface-muted">
                            {editForm.is_exclusive
                        ? t("admin.groups.exclusive")
                        : t("admin.groups.public")}
                          </span>
                        </div>
                      </div><div>
                        <label className="input-label">{t("admin.groups.form.status")}</label>
                        <Select options={editStatusOptions} value={editForm.status} onChange={(v: any) => { updateEditForm({ status: v }) }} />
                      </div><div className="mt-4 border-t pt-4">
                        <div>
                          <label className="input-label">{t("admin.groups.subscription.type")}</label>
                          <Select options={subscriptionTypeOptions}
                            disabled={true}
                            value={editForm.subscription_type}
                            ariaLabel={t('admin.groups.subscription.type')}
                            onChange={(v: any) => { updateEditForm({ subscription_type: v }) }} />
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
                                onChange={($event: any) => { updateEditForm({ daily_limit_usd: Number($event.target.value) }) }} />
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
                                onChange={($event: any) => { updateEditForm({ weekly_limit_usd: Number($event.target.value) }) }} />
                            </div>
                            <div>
                              <label className="input-label">{t("admin.groups.subscription.monthlyLimit")}</label>
                              <input className="input"
                                type="number"
                                step="0.01"
                                min="0"
                                placeholder={t('admin.groups.subscription.noLimit')}
                                value={editForm.monthly_limit_usd ?? ''}
                                onChange={($event: any) => { updateEditForm({ monthly_limit_usd: Number($event.target.value) }) }} />
                            </div>
                            <div>
                              <label className="input-label">{t("admin.groups.subscription.fiveHourLimit")}</label>
                              <input className="input"
                                type="number"
                                step="0.01"
                                min="0"
                                placeholder={t('admin.groups.subscription.noLimit')}
                                value={editForm.five_hour_limit_usd ?? ''}
                                onChange={($event: any) => { updateEditForm({ five_hour_limit_usd: Number($event.target.value) }) }} />
                            </div>
                            {editForm.platform === 'openai' ? <div className="space-y-3 surface-subcard p-3">
                                <div>
                                  <label className="input-label">{t("admin.groups.subscription.quotaFollowReset.source")}</label>
                                  <Select data-testid="edit-quota-reset-source"
                                    options={editQuotaResetSourceOptions}
                                    disabled={quotaResetSourcesLoading}
                                    searchable
                                    searchPlaceholder={t('admin.groups.subscription.quotaFollowReset.searchSource')}
                                    emptyText={t('admin.groups.subscription.quotaFollowReset.noSources')}
                                    value={editForm.quota_reset_source_account_id}
                                    onChange={(v: any) => { updateEditForm({ quota_reset_source_account_id: v }) }} />
                                  <p className="input-hint">{t("admin.groups.subscription.quotaFollowReset.hint")}</p>
                                  {editingGroup?.quota_reset_source_status === 'invalid' && editForm.quota_reset_source_account_id === editingGroup.quota_reset_source_account_id ? <p className="mt-2 text-xs text-red-600 dark:text-red-400">
                                      {t("admin.groups.subscription.quotaFollowReset.invalidSource", {
                            name: editingGroup.quota_reset_source_account_name || `#${editingGroup.quota_reset_source_account_id}`,
                            id: editingGroup.quota_reset_source_account_id,
                          })}
                                    </p> : editForm.quota_reset_source_account_id === editingGroup?.quota_reset_source_account_id && editingGroup?.quota_reset_source_status === 'waiting' ? <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">{t("admin.groups.subscription.quotaFollowReset.waitingBaseline")}</p> : editForm.quota_reset_source_account_id === editingGroup?.quota_reset_source_account_id && editingGroup?.quota_reset_source_reset_at ? <p className="mt-2 text-xs surface-muted">
                                      {t("admin.groups.subscription.quotaFollowReset.currentBaseline", {
                            time: formatQuotaResetTime(editingGroup.quota_reset_source_reset_at),
                          })}
                                    </p> : null}
                                </div>
                                <label className="flex items-start gap-2 text-sm surface-muted">
                                  <input className="mt-0.5 h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500 dark:bg-dark-700"
                                    data-testid="edit-quota-reset-monthly"
                                    type="checkbox"
                                    disabled={!canIncludeMonthlyReset(editForm)}
                                    checked={Boolean(editForm.quota_reset_include_monthly)}
                                    onChange={($event: any) => { updateEditForm({ quota_reset_include_monthly: $event.target.checked }) }} />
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
                          <Toggle aria-label={t('admin.groups.modelAllowlist.title')} modelValue={editModelAllowlistState.enabled} onChange={(v: any) => updateEditAllowlist((current) => { current.enabled = v })} />
                        </div>
                        {editModelAllowlistState.enabled ? <div className="overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-subcard">
                            {!editModelAllowlistLoading && editModelAllowlistState.items.length > 0 ? <div className="flex items-center justify-between gap-2 border-b border-[var(--surface-edge)] surface-inset px-3 py-2 text-xs">
                                <span className="surface-muted">
                                  {t("admin.groups.modelAllowlist.selectedSummary", {
                          selected: editModelAllowlistSelectedCount,
                          total: editModelAllowlistState.items.length,
                        })}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <button className="rounded px-2 py-1 font-medium text-primary-600 transition-colors hover:bg-primary-50/25 dark:text-primary-400 dark:hover:bg-primary-900/20 surface-control"
                                    type="button"
                                    onClick={() => updateEditAllowlist((current) => selectAllModelAllowlistItems(current))}>{t("admin.groups.modelAllowlist.selectAll")}</button>
                                  <button className="rounded px-2 py-1 font-medium transition-colors hover:surface-hover surface-control surface-muted"
                                    type="button"
                                    onClick={() => updateEditAllowlist((current) => invertModelAllowlistSelection(current))}>{t("admin.groups.modelAllowlist.invertSelection")}</button>
                                </div>
                              </div> : null}
                            <div className="max-h-64 space-y-2 overflow-y-auto p-2">
                              {editModelAllowlistLoading ? <p className="text-xs surface-muted">{t("admin.groups.modelAllowlist.loading")}</p> : editModelAllowlistState.items.length === 0 ? <p className="text-xs surface-muted">{t("admin.groups.modelAllowlist.empty")}</p> : null}
                              {editModelAllowlistState.items.map((item, index) => (<div className="flex items-center gap-2 rounded border border-[var(--surface-edge)] surface-inset px-3 py-2" key={item.id}>
                                  <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                                    type="checkbox"
                                    checked={Boolean(item.selected)}
                                    onChange={($event: any) => { setAllowlistItemSelected("edit", index, $event.target.checked) }} />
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
                                  value={editAllowlistCustomEntry ?? ''}
                                  onChange={($event: any) => { update({ editAllowlistCustomEntry: $event.target.value }) }} />
                                <button className="rounded bg-primary-600 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-primary-700"
                                  type="button"
                                  onClick={submitEditAllowlistCustomEntry}>{t("admin.groups.modelAllowlist.addCustom")}</button>
                              </div>
                              {editAllowlistCustomErrorKey ? <p className="mt-1 text-xs text-red-500">{t(editAllowlistCustomErrorKey)}</p> : null}
                            </div>
                          </div> : null}
                      </div>{supportsImagePricingPlatform(editForm.platform) ? <div className="border-t pt-4">
                          <label className="block mb-2 font-medium surface-muted">{t(imagePricingI18nKey(editForm.platform, "title"))}</label>
                          <p className="text-xs mb-3 surface-muted">{t(imagePricingI18nKey(editForm.platform, "description"))}</p>
                          <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                            <label className="flex items-center gap-2 text-sm surface-muted">
                              <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                                type="checkbox"
                                checked={Boolean(editForm.allow_image_generation)}
                                onChange={($event: any) => { updateEditForm({ allow_image_generation: $event.target.checked }) }} />
                              {" "}
                              {t(imagePricingI18nKey(editForm.platform, "allowImageGeneration"))}
                            </label>
                            <label className="flex items-center gap-2 text-sm surface-muted">
                              <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                                type="checkbox"
                                checked={Boolean(editForm.image_rate_independent)}
                                onChange={($event: any) => { updateEditForm({ image_rate_independent: $event.target.checked }) }} />
                              {" "}
                              {t(imagePricingI18nKey(editForm.platform, "independentMultiplier"))}
                            </label>
                            {editForm.allow_image_generation &&
                      (editForm.platform === 'composite' || editForm.platform === 'openai') ? <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                                <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                                  type="checkbox"
                                  checked={Boolean(editForm.image_count_billing)}
                                  onChange={($event: any) => { updateEditForm({ image_count_billing: $event.target.checked }) }} />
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
                                onChange={($event: any) => { updateEditForm({ image_rate_multiplier: Number($event.target.value) }) }} />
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
                                onChange={($event: any) => { updateEditForm({ image_price_1k: Number($event.target.value) }) }} />
                            </div>
                            <div>
                              <label className="input-label">2K ($)</label>
                              <input className="input"
                                type="number"
                                step="0.001"
                                min="0"
                                placeholder={getImagePricePlaceholder(editForm.platform, 'image_price_2k')}
                                value={editForm.image_price_2k ?? ''}
                                onChange={($event: any) => { updateEditForm({ image_price_2k: Number($event.target.value) }) }} />
                            </div>
                            <div>
                              <label className="input-label">4K ($)</label>
                              <input className="input"
                                type="number"
                                step="0.001"
                                min="0"
                                placeholder={getImagePricePlaceholder(editForm.platform, 'image_price_4k')}
                                value={editForm.image_price_4k ?? ''}
                                onChange={($event: any) => { updateEditForm({ image_price_4k: Number($event.target.value) }) }} />
                            </div>
                            <div>
                              <label className="input-label">8K ($)</label>
                              <input className="input"
                                type="number"
                                step="0.001"
                                min="0"
                                placeholder={getImagePricePlaceholder(editForm.platform, 'image_price_8k')}
                                value={editForm.image_price_8k ?? ''}
                                onChange={($event: any) => { updateEditForm({ image_price_8k: Number($event.target.value) }) }} />
                            </div>
                          </div>
                          <p className="mt-3 text-xs surface-muted">{t(imagePricingI18nKey(editForm.platform, "modeHint"))}</p>
                          <div className="mt-2 rounded-lg surface-inset p-3 text-xs surface-muted">
                            <div className="mb-1 font-medium">{t(imagePricingI18nKey(editForm.platform, "basePricePreview"))}</div>
                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                              {editImageBasePricePreview.map((item) => (<div key={item.label}>{item.label}{": "}{item.value}</div>))}
                            </div>
                            <p className="mt-2">{t("admin.groups.pricingReferenceHint")}</p>
                          </div>
                          {editForm.platform === 'gemini' && editForm.allow_image_generation && editForm.subscription_type !== 'subscription' ? <div className="mt-4 border-t border-dashed border-[var(--surface-edge)] pt-4">
                              <label className="flex items-center gap-2 text-sm font-medium surface-muted">
                                <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                                  type="checkbox"
                                  checked={Boolean(editForm.allow_batch_image_generation)}
                                  onChange={($event: any) => { updateEditForm({ allow_batch_image_generation: $event.target.checked }) }} />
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
                                      onChange={($event: any) => { updateEditForm({ batch_image_discount_multiplier: Number($event.target.value) }) }} />
                                  </div>
                                  <div>
                                    <label className="input-label">{t("admin.groups.imagePricing.batchHoldMultiplier")}</label>
                                    <input className="input"
                                      type="number"
                                      step="0.0001"
                                      min="0"
                                      placeholder="0.6"
                                      value={editForm.batch_image_hold_multiplier ?? ''}
                                      onChange={($event: any) => { updateEditForm({ batch_image_hold_multiplier: Number($event.target.value) }) }} />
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
                                checked={Boolean(editForm.video_rate_independent)}
                                onChange={($event: any) => { updateEditForm({ video_rate_independent: $event.target.checked }) }} />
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
                                onChange={($event: any) => { updateEditForm({ video_rate_multiplier: Number($event.target.value) }) }} />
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
                                onChange={($event: any) => { updateEditForm({ video_price_480p: Number($event.target.value) }) }} />
                            </div>
                            <div>
                              <label className="input-label">720p ($/s)</label>
                              <input className="input"
                                type="number"
                                step="0.001"
                                min="0"
                                placeholder={getVideoPricePlaceholder(editForm.platform, 'video_price_720p')}
                                value={editForm.video_price_720p ?? ''}
                                onChange={($event: any) => { updateEditForm({ video_price_720p: Number($event.target.value) }) }} />
                            </div>
                            <div>
                              <label className="input-label">1080p ($/s)</label>
                              <input className="input"
                                type="number"
                                step="0.001"
                                min="0"
                                placeholder={getVideoPricePlaceholder(editForm.platform, 'video_price_1080p')}
                                value={editForm.video_price_1080p ?? ''}
                                onChange={($event: any) => { updateEditForm({ video_price_1080p: Number($event.target.value) }) }} />
                            </div>
                          </div>
                          <div className="mt-4 border-t border-dashed border-[var(--surface-edge)] pt-4" data-testid="edit-grok-video-model-prices">
                            <p className="text-sm font-medium surface-muted">{t("admin.groups.videoPricing.modelOverridesTitle")}</p>
                            <p className="mt-1 text-xs surface-muted">{t("admin.groups.videoPricing.modelOverridesDescription")}</p>
                            <div className="mt-3 space-y-3">
                              {videoModelPriceFamilyRows(editForm.video_model_prices).map((family) => (<div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_repeat(3,minmax(0,7rem))] sm:items-end" key={family.key}>
                                  <div className="min-w-0 pb-1 font-mono text-xs surface-muted">{family.label}</div>
                                  {grokVideoPriceResolutions.map((resolution) => (<label className="block" key={resolution.key}>
                                      <span className="mb-1 block text-xs surface-muted">{resolution.label}{" ($/s) "}</span>
                                      <input className="input"
                                        type="number"
                                        step="0.001"
                                        min="0"
                                        data-testid={`edit-grok-video-price-${family.key}-${resolution.key}`}
                                        value={editForm.video_model_prices[family.key][resolution.key] ?? ''}
                                        onChange={($event: any) => { updateVideoModelPrice("edit", family.key, resolution.key, $event.target.value === '' ? null : Number($event.target.value)) }} />
                                    </label>))}
                                </div>))}
                            </div>
                          </div>
                          <p className="mt-3 text-xs surface-muted">{t(videoPricingI18nKey("modeHint"))}</p>
                          <div className="mt-2 rounded-lg surface-inset p-3 text-xs surface-muted">
                            <div className="mb-1 font-medium">{t(videoPricingI18nKey("basePricePreview"))}</div>
                            <div className="grid grid-cols-3 gap-2">
                              {editVideoBasePricePreview.map((item) => (<div key={item.label}>{item.label}{": "}{item.value}</div>))}
                            </div>
                            <p className="mt-2">{t("admin.groups.pricingReferenceHint")}</p>
                          </div>
                        </div> : null}{editForm.subscription_type === 'subscription' ? <div className="border-t pt-4">
                          <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                            <label className="flex items-center gap-2 text-sm surface-muted">
                              <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                                type="checkbox"
                                checked={Boolean(editForm.peak_rate_enabled)}
                                onChange={($event: any) => { updateEditForm({ peak_rate_enabled: $event.target.checked }) }} />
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
                                  onChange={(v: any) => { updateEditForm({ peak_start: v }) }} />
                              </div>
                              <div>
                                <label className="input-label">{t("admin.groups.peakRate.peakEnd")}</label>
                                <DateTimePicker className="input"
                                  aria-label={t('admin.groups.peakRate.peakEnd')}
                                  type="time"
                                  value={editForm.peak_end}
                                  onChange={(v: any) => { updateEditForm({ peak_end: v }) }} />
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
                                  onChange={($event: any) => { updateEditForm({ peak_rate_multiplier: Number($event.target.value) }) }} />
                              </div>
                            </div> : null}
                        </div> : null}{isProfitControlPlatform(editForm.platform) ? <div className="border-t pt-4">
                          <label className="flex items-center gap-2 text-sm surface-muted">
                            <input className="rounded border-[var(--surface-edge)] text-blue-600 focus:ring-blue-500"
                              type="checkbox"
                              checked={Boolean(editForm.profit_control_enabled)}
                              onChange={($event: any) => { updateEditForm({ profit_control_enabled: $event.target.checked }) }} />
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
                                  onChange={($event: any) => { updateEditForm({ profit_min_margin_percent: Number($event.target.value) }) }} />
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
                                  onChange={($event: any) => { updateEditForm({ profit_safety_buffer_percent: Number($event.target.value) }) }} />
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
                            <Toggle modelValue={editForm.mcp_xml_inject} onChange={(v: any) => { updateEditForm({ mcp_xml_inject: v }) }} />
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
                            <Toggle modelValue={editForm.claude_code_only} onChange={(v: any) => { updateEditForm({ claude_code_only: v }) }} />
                            <span className="text-sm surface-muted">
                              {editForm.claude_code_only
                        ? t("admin.groups.claudeCode.enabled")
                        : t("admin.groups.claudeCode.disabled")}
                            </span>
                          </div>
                          {editForm.claude_code_only ? <div className="mt-3">
                              <label className="input-label">{t("admin.groups.claudeCode.fallbackGroup")}</label>
                              <Select options={fallbackGroupOptionsForEdit}
                                placeholder={t('admin.groups.claudeCode.noFallback')}
                                value={editForm.fallback_group_id}
                                onChange={(v: any) => { updateEditForm({ fallback_group_id: v }) }} />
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
                              onChange={($event: any) => { updateEditForm({ web_search_price_per_call: Number($event.target.value) }) }} />
                            <p className="input-hint">{t("admin.groups.webSearchPricing.pricePerCallHint")}</p>
                            <div className="mt-2 rounded-lg surface-inset p-3 text-xs surface-muted">
                              {t("admin.groups.webSearchPricing.basePricePreview", {
                        price: editWebSearchBasePricePreview,
                      })}
                              {" "}
                              <p className="mt-2">{t("admin.groups.pricingReferenceHint")}</p>
                            </div>
                          </div>
                        </div> : null}{editForm.platform === 'openai' && editingGroup ? <CodexManifestAccountsField groupId={editingGroup.id}
                          value={editCodexManifestConfig}
                          onChange={($event: any) => update({ editCodexManifestConfig: { ...stateRef.current.editCodexManifestConfig, ...$event } })}
                          accountNames={editCodexManifestAccountNames}
                          ref={editCodexManifestRef} /> : null}<div className="border-t border-[var(--surface-edge)] pt-4 mt-4 dark:border-dark-400">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <h4 className="text-sm font-medium surface-muted">{t("admin.groups.modelPricing.title")}</h4>
                            <p className="mt-1 text-xs surface-muted">{t("admin.groups.modelPricing.description")}</p>
                          </div>
                          <button className="btn btn-secondary shrink-0 whitespace-nowrap"
                            type="button"
                            onClick={() => addGroupPricingTo("edit")}><Icon className="mr-1" name="plus" size="sm" />{t("admin.groups.modelPricing.add")}</button>
                        </div>
                        <LongContextPolicyFields platform={editForm.platform}
                          value={editForm.billing_rate_policy}
                          onChange={(v: any) => { updateEditForm({ billing_rate_policy: { ...editForm.billing_rate_policy, ...v } }) }}
                          ref={editLongContextRef} />
                        {editForm.platform !== 'composite' ? <label className="mt-3 flex items-start gap-2">
                            <input className="mt-0.5"
                              type="checkbox"
                              checked={Boolean(editForm.long_context_pricing_enabled)}
                              onChange={($event: any) => { updateEditForm({ long_context_pricing_enabled: $event.target.checked }) }} />
                            <span>
                              <span className="block text-sm surface-muted">{t("admin.groups.modelPricing.longContext")}</span>
                              <span className="block text-xs surface-muted">{t("admin.groups.modelPricing.longContextHint")}</span>
                            </span>
                          </label> : null}
                        <div className="mt-3 space-y-2">
                          {editForm.model_pricing.map((entry, index) => (<PricingEntryCard entry={entry}
                              platform={editForm.platform === 'composite' ? entry.platform : editForm.platform}
                              autoFillPricing={false}
                              splitNewModels={false}
                              onUpdate={($event: any) => updateGroupPricingIn("edit", index, $event)}
                              onRemove={() => removeGroupPricingFrom("edit", index)}
                              key={index}
                              sellingRates={<Fragment><GroupModelRateFields models={entry.models}
                                  platform={editForm.platform === 'composite' ? (entry.platform || 'composite') : editForm.platform}
                                  selectablePlatform={editForm.platform === 'composite'}
                                  idPrefix={`edit-model-rate-${index}`}
                                  onPlatformChange={($event: any) => updateEditForm({ model_pricing: stateRef.current.editForm.model_pricing.map((item, i) => i === index ? { ...item, platform: $event } : item) })}
                                  onRateOnly={() => removeGroupPricingRateOnly("edit", index)}
                                  value={editForm.billing_rate_policy}
                                  onChange={(v: any) => { updateEditForm({ billing_rate_policy: { ...editForm.billing_rate_policy, ...v } }) }} /></Fragment>} />))}
                          <BillingRatePolicyFields platform={editForm.platform}
                            showPlatforms={false}
                            cardModelKeys={modelRateCardKeys(editForm.model_pricing, editForm.platform)}
                            idPrefix="edit-model-billing-rate"
                            value={editForm.billing_rate_policy}
                            onChange={(v: any) => { updateEditForm({ billing_rate_policy: { ...editForm.billing_rate_policy, ...v } }) }}
                            ref={editModelBillingRatePolicyRef} />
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
                                onChange={($event: any) => { updateEditForm({ search_price_per_1k: Number($event.target.value) }) }} />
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
                                onChange={($event: any) => { updateEditForm({ audio_realtime_price_per_min: Number($event.target.value) }) }} />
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
                                onChange={($event: any) => { updateEditForm({ audio_tts_price_per_million_chars: Number($event.target.value) }) }} />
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
                                onChange={($event: any) => { updateEditForm({ audio_stt_price_per_hour: Number($event.target.value) }) }} />
                            </div> : null}
                          </div>
                        </div> : null}{supportsGroupOpenAIFast(editForm.platform) ? <div className="border-t border-[var(--surface-edge)] dark:border-dark-400 pt-4 mt-4">
                          <h4 className="text-sm font-medium mb-3 surface-muted">{t("admin.groups.openaiFast.title")}</h4>
                          <div className="flex items-center justify-between gap-4">
                            <label className="text-sm surface-muted">{t("admin.groups.openaiFast.force")}</label>
                            <Toggle aria-label={t('admin.groups.openaiFast.force')}
                              data-testid="edit-force-openai-fast"
                              modelValue={editForm.force_openai_fast}
                              onChange={(v: any) => { updateEditForm({ force_openai_fast: v }) }} />
                          </div>
                          <p className="text-xs mt-1 surface-muted">{t("admin.groups.openaiFast.hint")}</p>
                          <div className="flex items-center justify-between gap-4 mt-4">
                            <label className="text-sm surface-muted">{t("admin.groups.openaiFast.forceUltrafast")}</label>
                            <Toggle data-testid="edit-force-openai-ultrafast"
                              aria-label={t('admin.groups.openaiFast.forceUltrafast')}
                              modelValue={editForm.force_openai_ultrafast}
                              onChange={(v: any) => { updateEditForm({ force_openai_ultrafast: v }) }} />
                          </div>
                          <p className="text-xs mt-1 surface-muted">{t("admin.groups.openaiFast.ultrafastHint")}</p>
                          <div className="flex items-center justify-between gap-4 mt-4">
                            <label className="text-sm surface-muted">{t("admin.groups.openaiFast.free")}</label>
                            <Toggle aria-label={t('admin.groups.openaiFast.free')}
                              data-testid="edit-free-openai-fast"
                              modelValue={editForm.free_openai_fast}
                              onChange={(v: any) => { updateEditForm({ free_openai_fast: v }) }} />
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
                            <Toggle modelValue={editForm.allow_messages_dispatch} onChange={(v: any) => { updateEditForm({ allow_messages_dispatch: v }) }} />
                          </div>
                          <p className="text-xs mt-1 surface-muted">{t("admin.groups.openaiMessages.allowDispatchHint")}</p>
                          {editForm.platform === 'openai' && editForm.allow_messages_dispatch ? <div className="mt-3">
                              <div className="relative overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-subcard">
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
                                        onChange={($event: any) => { updateEditForm({ opus_mapped_model: $event.target.value }) }} />
                                    </div>
                                    <div>
                                      <label className="input-label">{t("admin.groups.openaiMessages.sonnetModel")}</label>
                                      <input className="input"
                                        type="text"
                                        placeholder={t('admin.groups.openaiMessages.sonnetModelPlaceholder')}
                                        value={editForm.sonnet_mapped_model ?? ''}
                                        onChange={($event: any) => { updateEditForm({ sonnet_mapped_model: $event.target.value }) }} />
                                    </div>
                                    <div>
                                      <label className="input-label">{t("admin.groups.openaiMessages.haikuModel")}</label>
                                      <input className="input"
                                        type="text"
                                        placeholder={t('admin.groups.openaiMessages.haikuModelPlaceholder')}
                                        value={editForm.haiku_mapped_model ?? ''}
                                        onChange={($event: any) => { updateEditForm({ haiku_mapped_model: $event.target.value }) }} />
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
                                      {editForm.exact_model_mappings.map((row) => (<div className="group relative rounded-lg border border-[var(--surface-edge)] surface-subcard p-4 transition-all hover:border-primary-300 dark:hover:border-primary-700"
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
                                                  onChange={($event: any) => { updateDispatchRow("edit", row, { claude_model: $event.target.value }) }} />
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
                                                  onChange={($event: any) => { updateDispatchRow("edit", row, { target_model: $event.target.value }) }} />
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
                              onChange={(v: any) => { updateEditForm({ require_oauth_only: v }) }} />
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
                              onChange={(v: any) => { updateEditForm({ require_privacy_set: v }) }} />
                          </div>
                        </div> : null}{['anthropic', 'antigravity'].includes(editForm.platform) &&
                  editForm.subscription_type !== 'subscription' ? <div className="border-t pt-4">
                          <label className="input-label">{t("admin.groups.invalidRequestFallback.title")}</label>
                          <Select options={invalidRequestFallbackOptionsForEdit}
                            placeholder={t('admin.groups.invalidRequestFallback.noFallback')}
                            value={editForm.fallback_group_id_on_invalid_request}
                            onChange={(v: any) => { updateEditForm({ fallback_group_id_on_invalid_request: v }) }} />
                          <p className="input-hint">{t("admin.groups.invalidRequestFallback.hint")}</p>
                        </div> : null}{editForm.platform === 'anthropic' ? <div className="border-t pt-4">
                          <div className="mb-1.5 flex items-center gap-1">
                            <label className="text-sm font-medium surface-muted">{t("admin.groups.modelRouting.title")}</label>
                            <HelpTooltip widthClass="w-80">
                              <p className="text-xs leading-relaxed surface-muted">{t("admin.groups.modelRouting.tooltip")}</p>
                            </HelpTooltip>
                          </div>
                          <div className="flex items-center gap-3 mb-3">
                            <Toggle aria-label={t('admin.groups.modelRouting.title')} modelValue={editForm.model_routing_enabled} onChange={(v: any) => { updateEditForm({ model_routing_enabled: v }) }} />
                            <span className="text-sm surface-muted">
                              {editForm.model_routing_enabled
                        ? t("admin.groups.modelRouting.enabled")
                        : t("admin.groups.modelRouting.disabled")}
                            </span>
                          </div>
                          {!editForm.model_routing_enabled ? <p className="text-xs mb-3 surface-muted">{t("admin.groups.modelRouting.disabledHint")}</p> : <p className="text-xs mb-3 surface-muted">{t("admin.groups.modelRouting.noRulesHint")}</p>}
                          {editForm.model_routing_enabled ? <div className="space-y-3">
                              {editModelRoutingRules.map((rule) => (<div className="surface-subcard p-3" key={getEditRuleRenderKey(rule)}>
                                  <div className="flex items-start gap-3">
                                    <div className="flex-1 space-y-2">
                                      <div>
                                        <label className="input-label text-xs">{t("admin.groups.modelRouting.modelPattern")}</label>
                                        <input className="input text-sm"
                                          type="text"
                                          placeholder={t('admin.groups.modelRouting.modelPatternPlaceholder')}
                                          value={rule.pattern ?? ''}
                                          onChange={($event: any) => { updateRoutingRule("edit", rule, { pattern: $event.target.value }) }} />
                                      </div>
                                      <div>
                                        <label className="input-label text-xs">{t("admin.groups.modelRouting.accounts")}</label>
                                        {rule.accounts.length > 0 ? <div className="flex flex-wrap gap-1.5 mb-2">
                                            {rule.accounts.map((account) => (<span className="inline-flex items-center gap-1 rounded-md bg-primary-100/[0.15] px-2.5 py-1 text-xs font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-300"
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
                                            value={accountSearchKeyword[getEditRuleSearchKey(rule)] ?? ''}
                                            onChange={($event: any) => { update({ accountSearchKeyword: { ...stateRef.current.accountSearchKeyword, [getEditRuleSearchKey(rule)]: $event.target.value } }) }} />
                                          {showAccountDropdown[getEditRuleSearchKey(rule)] &&
                                accountSearchResults[getEditRuleSearchKey(rule)]
                                  ?.length > 0 ? <div className="absolute z-50 mt-1 max-h-48 w-full space-y-0.5 overflow-auto border p-1 shadow-lg border-[var(--surface-edge)] surface-panel">
                                              {accountSearchResults[
                                  getEditRuleSearchKey(rule)
                                ].map((account) => (<button className={cls("w-full rounded-[var(--surface-radius-item)] px-3 py-2 text-left text-sm hover:surface-hover surface-control", {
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
      <ConfirmDialog open={showDeleteDialog}
              title={t('admin.groups.deleteGroup')}
              message={deleteConfirmMessage}
              confirmText={t('common.delete')}
              cancelText={t('common.cancel')}
              danger={true}
              onConfirm={confirmDelete}
              onClose={() => update({ showDeleteDialog: false })} />
      <ConfirmDialog open={showUnsupportedLiveConfirm}
              title={t('admin.groups.openaiLive.unsupportedTitle')}
              message={t('admin.groups.openaiLive.unsupportedMessage')}
              confirmText={t('admin.groups.openaiLive.enableAnyway')}
              cancelText={t('common.cancel')}
              danger={true}
              onConfirm={confirmUnsupportedLive}
              onClose={cancelUnsupportedLive} />
      <BaseDialog open={showSortModal}
              title={t('admin.groups.sortOrder')}
              width="normal"
              onClose={closeSortModal}
              footer={<Fragment><div className="flex justify-end gap-3 pt-4">
                  <button className="btn btn-secondary" onClick={closeSortModal} type="button">{t("common.cancel")}</button>
                  <button className="btn btn-primary" onClick={saveSortOrder} disabled={sortSubmitting}>
                    {sortSubmitting ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg> : null}
                    {sortSubmitting ? t("common.saving") : t("common.save")}
                  </button>
                </div></Fragment>}>
              <div className="modal-section">
                <p className="text-sm surface-muted">{t("admin.groups.sortOrderHint")}</p>
                <DraggableList className="space-y-2"
                  animation={200}
                  modelValue={sortableGroups}
                  onChange={(v: any) => { update({ sortableGroups: v }) }}>
                  {sortableGroups.map((group) => (<div className="flex cursor-grab items-center gap-3 surface-subcard p-3 active:cursor-grabbing"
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
                </DraggableList>
              </div>
            </BaseDialog>
      <BaseDialog open={showCompositeRoutesModal}
              title={compositeRoutesGroup
                ? t('admin.groups.compositeRoutes.titleWithGroup', {
                    name: compositeRoutesGroup.name,
                  })
                : t('admin.groups.compositeRoutes.title')}
              width="wide"
              onClose={closeCompositeRoutesModal}
              footer={<Fragment><div className="flex justify-end pt-4">
                  <button className="btn btn-secondary" type="button" onClick={closeCompositeRoutesModal}>{t("common.close")}</button>
                </div></Fragment>}>
              <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)]">
                <section className="modal-section min-w-0">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{t("admin.groups.compositeRoutes.routes")}</h3>
                    <button className="btn btn-secondary btn-sm" type="button" disabled={compositeRoutesLoading} onClick={loadCompositeRoutes}>
                      <Icon className={cls(compositeRoutesLoading ? 'animate-spin' : '')} name="refresh" size="sm" />
                    </button>
                  </div>
                  <div className="overflow-hidden surface-subcard">
                    {compositeRoutesLoading ? <div className="flex h-36 items-center justify-center text-sm surface-muted">{t("common.loading")}</div> : compositeRoutes.length === 0 ? <div className="flex h-36 items-center justify-center text-sm surface-muted">{t("admin.groups.compositeRoutes.empty")}</div> : <div className="record-table-scroll record-table-dialog-scroll table-container overflow-x-auto">
                        <table className="record-table record-table-cards min-w-full divide-y divide-[var(--surface-edge)] text-sm">
                          <thead className="text-left text-xs font-medium uppercase tracking-wide surface-muted">
                            <tr>
                              <th className="px-3 py-2">{t("admin.groups.compositeRoutes.publicModel")}</th>
                              <th className="px-3 py-2">{t("admin.groups.compositeRoutes.target")}</th>
                              <th className="px-3 py-2">{t("admin.groups.compositeRoutes.scope")}</th>
                              <th className="px-3 py-2 text-right">{t("admin.groups.columns.actions")}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--surface-edge)]">
                            {compositeRoutes.map((route) => (<tr className={cls(!route.enabled && 'opacity-60')} key={route.id}>
                                <td data-label={t("admin.groups.compositeRoutes.publicModel")} data-primary className="max-w-[15rem] px-3 py-2">
                                  <div className="break-all font-medium text-gray-900 dark:text-white">{route.public_model}</div>
                                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                    <span className="badge badge-gray">{compositeRouteMatchLabel(route.match_type)}</span>
                                    {!route.enabled ? <span className="badge badge-danger">{t("admin.accounts.status.inactive")}</span> : null}
                                  </div>
                                </td>
                                <td data-label={t("admin.groups.compositeRoutes.target")} className="px-3 py-2">
                                  <div className="flex items-center gap-1.5 text-gray-900 dark:text-white">
                                    <PlatformIcon platform={route.target_platform} size="xs" />
                                    <span>{formatCompositePlatform(route.target_platform)}</span>
                                  </div>
                                  <div className="mt-1 break-all text-xs surface-muted">{route.upstream_model || route.public_model}</div>
                                </td>
                                <td data-label={t("admin.groups.compositeRoutes.scope")} className="px-3 py-2">
                                  <div className="surface-muted">{formatCompositeEndpoint(route.endpoint)}</div>
                                  <div className="text-xs surface-muted">{t("admin.groups.compositeRoutes.priority")}{": "}{route.priority}</div>
                                </td>
                                <td data-actions className="px-3 py-2">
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
                <section className="modal-section">
                  <form className="space-y-3" onSubmit={($event: any) => { $event.preventDefault(); saveCompositeRoute() }}>
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                        {compositeRouteEditingId
                          ? t("admin.groups.compositeRoutes.editRoute")
                          : t("admin.groups.compositeRoutes.addRoute")}
                      </h3>
                      {compositeRouteEditingId ? <button className="text-xs font-medium hover:text-gray-700 dark:hover:text-gray-200 surface-control surface-muted"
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
                        onChange={($event: any) => { updateCompositeRouteForm({ public_model: $event.target.value.trim() }) }} />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="input-label">{t("admin.groups.compositeRoutes.matchType")}</label>
                        <Select options={compositeRouteMatchOptions}
                          value={compositeRouteForm.match_type}
                          onChange={(v: any) => { updateCompositeRouteForm({ match_type: v }) }} />
                      </div>
                      <div>
                        <label className="input-label">{t("admin.groups.compositeRoutes.endpoint")}</label>
                        <Select options={compositeRouteEndpointOptions}
                          value={compositeRouteForm.endpoint}
                          onChange={(v: any) => { updateCompositeRouteForm({ endpoint: v }) }} />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="input-label">{t("admin.groups.compositeRoutes.targetPlatform")}</label>
                        <Select options={compositeRoutePlatformOptions}
                          ariaLabel={t('admin.groups.compositeRoutes.targetPlatform')}
                          value={compositeRouteForm.target_platform}
                          onChange={(v: any) => { updateCompositeRouteForm({ target_platform: v }) }} />
                      </div>
                      <div>
                        <label className="input-label">{t("admin.groups.compositeRoutes.priority")}</label>
                        <input className="input"
                          type="number"
                          min="1"
                          step="1"
                          value={compositeRouteForm.priority ?? ''}
                          onChange={($event: any) => { updateCompositeRouteForm({ priority: Number($event.target.value) }) }} />
                      </div>
                    </div>
                    <div>
                      <label className="input-label">{t("admin.groups.compositeRoutes.upstreamModel")}</label>
                      <input className="input"
                        type="text"
                        placeholder="gpt-5"
                        aria-label={t('admin.groups.compositeRoutes.upstreamModel')}
                        value={compositeRouteForm.upstream_model ?? ''}
                        onChange={($event: any) => { updateCompositeRouteForm({ upstream_model: $event.target.value.trim() }) }} />
                      <p className="mt-1 text-xs surface-muted">{t("admin.groups.compositeRoutes.upstreamModelHint")}</p>
                    </div>
                    <div>
                      <label className="input-label">{t("admin.groups.compositeRoutes.notes")}</label>
                      <textarea className="input"
                        rows={2}
                        value={compositeRouteForm.notes ?? ''}
                        onChange={($event: any) => { updateCompositeRouteForm({ notes: $event.target.value.trim() }) }}></textarea>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <label className="flex items-center gap-2 text-sm surface-muted">
                        <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500 dark:bg-dark-700"
                          type="checkbox"
                          checked={Boolean(compositeRouteForm.enabled)}
                          onChange={($event: any) => { updateCompositeRouteForm({ enabled: $event.target.checked }) }} />
                        {" "}
                        {t("admin.groups.compositeRoutes.enabled")}
                      </label>
                      <button className="btn btn-primary" type="submit" disabled={compositeRouteSaving}>
                        {!compositeRouteSaving ? <Icon className="mr-2" name="check" size="sm" /> : null}
                        {compositeRouteEditingId ? t("common.update") : t("common.create")}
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
                        value={compositePreviewModel ?? ''}
                        onChange={($event: any) => { update({ compositePreviewModel: $event.target.value.trim() }) }} />
                      <div className="flex gap-2">
                        <Select className="min-w-0 flex-1"
                          options={compositeRouteEndpointOptions}
                          value={compositePreviewEndpoint}
                          onChange={(v: any) => { update({ compositePreviewEndpoint: v }) }} />
                        <button className="btn btn-secondary"
                          type="button"
                          disabled={compositePreviewLoading || !compositePreviewModel}
                          onClick={previewCompositeRoute}><Icon name="play" size="sm" /></button>
                      </div>
                      {compositePreviewDecision ? <div className="surface-subcard p-3 text-sm">
                          <div className="mb-2 flex items-center gap-2">
                            <span className={cls([
                            'badge',
                            compositePreviewDecision.matched
                              ? 'badge-success'
                              : 'badge-danger',
                          ])}>
                              {compositePreviewDecision.matched
                              ? t("admin.groups.compositeRoutes.matched")
                              : t("admin.groups.compositeRoutes.notMatched")}
                            </span>
                            <span className="badge badge-gray">
                              {compositeRouteSourceLabel(
                              compositePreviewDecision.source,
                            )}
                            </span>
                          </div>
                          {compositePreviewDecision.matched ? <div className="space-y-1 surface-muted">
                              {compositePreviewDecision.candidate_platforms?.length ? <div>
                                  {t("admin.groups.compositeRoutes.candidatePlatforms")}
                                  {": "}
                                  {compositePreviewDecision.candidate_platforms
                              .map((p) => formatCompositePlatform(p))
                              .join(", ")}
                                </div> : <div>
                                  {t("admin.groups.compositeRoutes.targetPlatform")}
                                  {": "}
                                  {formatCompositePlatform(
                              compositePreviewDecision.target_platform,
                            )}
                                </div>}
                              <div className="break-all">
                                {t("admin.groups.compositeRoutes.upstreamModel")}
                                {": "}
                                {compositePreviewDecision.upstream_model ||
                            compositePreviewDecision.public_model}
                              </div>
                            </div> : <div className="surface-muted">{compositePreviewDecision.reason}</div>}
                        </div> : null}
                    </div>
                  </div>
                </section>
              </div>
            </BaseDialog>
      <GroupRateMultipliersModal show={showRateMultipliersModal}
              group={rateMultipliersGroup}
              onClose={() => update({ showRateMultipliersModal: false })}
              onSuccess={loadGroups} />
      <GroupRPMOverridesModal show={showRPMOverridesModal}
              group={rpmOverridesGroup}
              onClose={() => update({ showRPMOverridesModal: false })}
              onSuccess={loadGroups} />
    </>
  )
}
