<template>
  <AppLayout workspace>
    <TablePageLayout>
      <template #filters>
        <div class="filter-bar">
          <!-- Left: Search + Filters -->
          <div class="filter-field filter-field--search">
            <input
              v-model="searchQuery"
              type="text"
              :placeholder="t('admin.redeem.searchCodes')"
              class="input"
              @input="handleSearch"
            />
          </div>
          <div class="filter-field">
            <Select
              v-model="filters.type"
              :options="filterTypeOptions"
              @change="loadCodes"
            />
          </div>
          <div class="filter-field">
            <Select
              v-model="filters.status"
              :options="filterStatusOptions"
              @change="loadCodes"
            />
          </div>

          <!-- Right: Action buttons -->
          <div class="flex flex-1 flex-wrap items-center justify-end gap-2">
            <button
              @click="loadCodes"
              :disabled="loading"
              class="btn btn-secondary"
              :title="t('common.refresh')"
            >
              <Icon name="refresh" size="md" :class="loading ? 'animate-spin' : ''" />
            </button>
            <button @click="handleExportCodes" class="btn btn-secondary">
              {{ t('admin.redeem.exportCsv') }}
            </button>
            <button
              data-test="batch-update-open"
              @click="openBatchUpdateDialog"
              :disabled="selectedCount === 0 || batchUpdating"
              class="btn btn-secondary"
            >
              <Icon name="edit" size="md" class="mr-2" />
              {{ t('admin.redeem.batchUpdate') }}
            </button>
            <button @click="showGenerateDialog = true" class="btn btn-primary">
              {{ t('admin.redeem.generateCodes') }}
            </button>
          </div>
        </div>
      </template>

      <template #table>
        <DataTable
          :columns="columns"
          :data="codes"
          :loading="loading"
          :server-side-sort="true"
          default-sort-key="id"
          default-sort-order="desc"
          @sort="handleSort"
        >
          <template #header-select>
            <input
              data-test="select-all-codes"
              type="checkbox"
              class="h-4 w-4 cursor-pointer rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
              :checked="allVisibleSelected"
              @click.stop
              @change="toggleSelectAllVisible($event)"
            />
          </template>

          <template #cell-select="{ row }">
            <input
              data-test="select-code"
              type="checkbox"
              class="h-4 w-4 cursor-pointer rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
              :checked="selectedCodeIds.has(row.id)"
              @click.stop
              @change="toggleSelectRow(row.id, $event)"
            />
          </template>

          <template #cell-code="{ value }">
            <div class="flex items-center space-x-2">
              <code class="font-mono text-sm text-gray-900 dark:text-gray-100">{{ value }}</code>
              <button
                @click="copyToClipboard(value)"
                :class="[
                  'flex items-center transition-colors',
                  copiedCode === value
                    ? 'text-green-500'
                    : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'
                ]"
                :title="copiedCode === value ? t('admin.redeem.copied') : t('keys.copyToClipboard')"
              >
                <Icon v-if="copiedCode !== value" name="copy" size="sm" :stroke-width="2" />
                <svg v-else class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M5 13l4 4L19 7"
                  />
                </svg>
              </button>
            </div>
          </template>

          <template #cell-type="{ value }">
            <span
              :class="[
                'badge',
                value === 'balance'
                  ? 'badge-success'
                  : value === 'subscription'
                    ? 'badge-warning'
                    : 'badge-primary'
              ]"
            >
              {{ t('admin.redeem.types.' + value) }}
            </span>
          </template>

          <template #cell-value="{ value, row }">
            <p v-if="row.generate_order" class="mb-1 text-xs text-primary-600">{{ t('featureExtensions.redeemOrder') }} · {{ row.order_amount }} {{ row.order_currency }}<span v-if="row.order_plan_name"> · {{ row.order_plan_name }}</span></p>
            <p v-if="row.affiliate_principal" class="mb-1 text-xs surface-muted">{{ t('admin.redeem.affiliatePrincipal') }} · {{ row.affiliate_principal }} {{ row.affiliate_currency }}</p>
            <span class="text-sm font-medium text-gray-900 dark:text-white">
              <template v-if="row.type === 'balance'">${{ value.toFixed(2) }}</template>
              <template v-else-if="row.type === 'group_balance'">
                ${{ value.toFixed(2) }}
                <span v-if="row.group" class="ml-1 text-xs surface-muted"
                  >({{ row.group.name }})</span
                >
                <span class="ml-1 block text-xs surface-muted">
                  {{ t('admin.redeem.balanceExpiresAt') }}:
                  {{
                    row.balance_expires_at
                      ? formatDateTime(row.balance_expires_at)
                      : t('admin.redeem.neverExpires')
                  }}
                </span>
              </template>
              <template v-else-if="row.type === 'subscription'">
                {{ row.validity_days || 30 }} {{ t('admin.redeem.days') }}
                <span v-if="row.group" class="ml-1 text-xs surface-muted"
                  >({{ row.group.name }})</span
                >
              </template>
              <template v-else>{{ value }}</template>
            </span>
          </template>

          <template #cell-status="{ value }">
            <span
              :class="[
                'badge',
                value === 'unused'
                  ? 'badge-success'
                  : value === 'used'
                    ? 'badge-gray'
                    : 'badge-danger'
              ]"
            >
              {{ t('admin.redeem.status.' + value) }}
            </span>
          </template>

          <template #cell-used_by="{ value, row }">
            <span class="text-sm surface-muted">
              {{ row.user?.email || (value ? t('admin.redeem.userPrefix', { id: value }) : '-') }}
            </span>
          </template>

          <template #cell-used_at="{ value }">
            <span class="text-sm surface-muted">{{
              value ? formatDateTime(value) : '-'
            }}</span>
          </template>

          <template #cell-expires_at="{ value, row }">
            <span
              :class="[
                'text-sm',
                row.status === 'expired'
                  ? 'text-red-600 dark:text-red-400'
                  : 'surface-muted'
              ]"
            >
              {{ value ? formatDateTime(value) : t('admin.redeem.neverExpires') }}
            </span>
          </template>

          <template #cell-actions="{ row }">
            <div class="table-actions">
              <button
                v-if="row.status === 'unused'"
                @click="handleDelete(row)"
                class="table-action table-action-danger"
              >
                <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                  />
                </svg>
                <span class="text-xs">{{ t('common.delete') }}</span>
              </button>
              <span v-else class="surface-muted">-</span>
            </div>
          </template>
        </DataTable>
      </template>

      <template #pagination>
        <div
          v-if="selectedCount > 0"
          class="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-primary-50/[0.15] p-3 dark:bg-primary-900/20"
        >
          <span class="text-sm font-medium text-primary-900 dark:text-primary-100">
            {{ t('admin.redeem.selectedCount', { count: selectedCount }) }}
          </span>
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="text-xs font-medium text-primary-700 hover:text-primary-800 dark:text-primary-300 dark:hover:text-primary-200 surface-control"
              @click="clearSelectedCodes"
            >
              {{ t('admin.redeem.clearSelection') }}
            </button>
            <button
              type="button"
              class="btn btn-primary btn-sm"
              @click="openBatchUpdateDialog"
            >
              {{ t('admin.redeem.batchUpdate') }}
            </button>
          </div>
        </div>

        <Pagination
          v-if="pagination.total > 0"
          :page="pagination.page"
          :total="pagination.total"
          :page-size="pagination.page_size"
          @update:page="handlePageChange"
          @update:pageSize="handlePageSizeChange"
        />

        <!-- Batch Actions -->
        <div v-if="filters.status === 'unused'" class="flex justify-end">
          <button @click="showDeleteUnusedDialog = true" class="btn btn-danger">
            {{ t('admin.redeem.deleteAllUnused') }}
          </button>
        </div>
      </template>
    </TablePageLayout>

    <!-- Delete Confirmation Dialog -->
    <ConfirmDialog
      :show="showDeleteDialog"
      :title="t('admin.redeem.deleteCode')"
      :message="t('admin.redeem.deleteCodeConfirm')"
      :confirm-text="t('common.delete')"
      :cancel-text="t('common.cancel')"
      danger
      @confirm="confirmDelete"
      @cancel="showDeleteDialog = false"
    />

    <!-- Delete Unused Codes Dialog -->
    <ConfirmDialog
      :show="showDeleteUnusedDialog"
      :title="t('admin.redeem.deleteAllUnused')"
      :message="t('admin.redeem.deleteAllUnusedConfirm')"
      :confirm-text="t('admin.redeem.deleteAll')"
      :cancel-text="t('common.cancel')"
      danger
      @confirm="confirmDeleteUnused"
      @cancel="showDeleteUnusedDialog = false"
    />

    <!-- Generate Codes Dialog -->
    <BaseDialog
      :show="showGenerateDialog"
      :title="t('admin.redeem.generateCodesTitle')"
      width="narrow"
      close-on-click-outside
      @close="showGenerateDialog = false"
    >
      <form id="generate-redeem-codes-form" @submit.prevent="handleGenerateCodes" class="space-y-4">
        <div>
          <label class="input-label">{{ t('admin.redeem.codeType') }}</label>
          <Select v-model="generateForm.type" :options="typeOptions" />
        </div>
        <div v-if="generateForm.type === 'balance'">
          <label class="input-label">{{ t('admin.redeem.balancePurpose') }}</label>
          <Select v-model="generateForm.balance_purpose" :options="balancePurposeOptions" :searchable="false" />
          <p class="mt-1 text-xs surface-muted">{{ t('admin.redeem.balancePurposeHint') }}</p>
        </div>
        <div v-if="generateForm.type === 'balance' && generateForm.balance_purpose === 'general'">
          <label class="input-label">{{ t('featureExtensions.generateOrder') }}</label>
          <Select v-model="generateForm.generate_order" :options="[{ value: false, label: t('featureExtensions.noOrder') }, { value: true, label: t('featureExtensions.withOrder') }]" />
        </div>
        <div v-if="generateForm.type === 'subscription'">
          <label class="input-label">{{ t('featureExtensions.generateOrder') }}</label>
          <Select v-model="generateForm.generate_order" :options="[{ value: false, label: t('featureExtensions.noOrder') }, { value: true, label: t('featureExtensions.withOrder') }]" />
        </div>
        <div v-if="generateForm.generate_order && generateForm.type === 'balance' && generateForm.balance_purpose === 'general'">
          <label class="input-label">{{ t('featureExtensions.orderCurrency') }}</label>
          <Select v-model="generateForm.order_currency" :options="[{ value: 'CNY', label: 'CNY' }, { value: 'USD', label: 'USD' }]" />
          <p class="mt-1 text-xs surface-muted">{{ t('featureExtensions.noExchange') }}</p>
        </div>
        <div v-if="generateForm.generate_order" class="grid gap-3 sm:grid-cols-2">
          <div>
            <label for="redeem-affiliate-principal" class="input-label">{{ t('admin.redeem.affiliatePrincipal') }}</label>
            <input id="redeem-affiliate-principal" v-model="generateForm.affiliate_principal" class="input" inputmode="decimal" />
            <p class="mt-1 text-xs surface-muted">{{ t('admin.redeem.affiliatePrincipalHint') }}</p>
          </div>
          <div>
            <label class="input-label">{{ t('admin.redeem.affiliatePrincipalCurrency') }}</label>
            <Select v-model="generateForm.affiliate_currency" :options="[{ value: 'CNY', label: 'CNY' }, { value: 'USD', label: 'USD' }]" :searchable="false" />
          </div>
        </div>
        <!-- 指定分组的余额码：选择消费分组并设置到账余额期限 -->
        <template v-if="generateForm.type === 'balance' && generateForm.balance_purpose === 'group'">
          <div>
            <label class="input-label">{{ t('admin.redeem.groupBalanceGroup') }}</label>
            <Select
              v-model="generateForm.group_id"
              :options="balanceGroupOptions"
              :placeholder="t('admin.redeem.groupBalanceGroupPlaceholder')"
            >
              <template #selected="{ option }">
                <GroupBadge
                  v-if="option"
                  :name="(option as unknown as GroupOption).label"
                  :platform="(option as unknown as GroupOption).platform"
                  :subscription-type="(option as unknown as GroupOption).subscriptionType"
                  :rate-multiplier="(option as unknown as GroupOption).rate"
                />
                <span v-else class="surface-muted">{{
                  t('admin.redeem.groupBalanceGroupPlaceholder')
                }}</span>
              </template>
              <template #option="{ option, selected }">
                <GroupOptionItem
                  :name="(option as unknown as GroupOption).label"
                  :platform="(option as unknown as GroupOption).platform"
                  :subscription-type="(option as unknown as GroupOption).subscriptionType"
                  :rate-multiplier="(option as unknown as GroupOption).rate"
                  :description="(option as unknown as GroupOption).description"
                  :selected="selected"
                />
              </template>
            </Select>
          </div>
          <div>
            <label class="input-label">{{ t('admin.redeem.groupBalanceValidity') }}</label>
            <input
              v-model="generateForm.group_balance_validity_days"
              type="number"
              min="1"
              max="36500"
              class="input"
              :placeholder="t('admin.redeem.groupBalancePermanentPlaceholder')"
            />
            <p class="mt-1 text-xs surface-muted">{{ t('admin.redeem.groupBalanceValidityHint') }}</p>
          </div>
        </template>
        <div v-if="generateForm.generate_order && generateForm.type === 'subscription'">
          <label class="input-label">{{ t('featureExtensions.orderPlan') }}</label>
          <Select v-model="generateForm.order_plan_id" :options="orderPlanOptions" :searchable="false" :placeholder="t('featureExtensions.selectPlan')" />
          <p v-if="selectedOrderPlan" class="mt-1 text-xs surface-muted">{{ t('featureExtensions.planSnapshot', { name: selectedOrderPlan.name, price: selectedOrderPlan.price, currency: selectedOrderPlan.currency || 'CNY' }) }}</p>
        </div>
        <!-- 余额/并发类型：显示数值输入 -->
        <div v-if="generateForm.type !== 'subscription' && generateForm.type !== 'invitation'">
          <label class="input-label">
            {{
              generateForm.type === 'balance'
                ? t('admin.redeem.amount')
                : t('admin.redeem.columns.value')
            }}
          </label>
          <input
            v-model.number="generateForm.value"
            type="number"
            :step="generateForm.type === 'balance' ? '0.01' : '1'"
            :min="generateForm.type === 'balance' ? '0.01' : '1'"
            required
            class="input"
          />
        </div>
        <!-- 邀请码类型：显示提示信息 -->
        <div v-if="generateForm.type === 'invitation'" class="rounded-lg bg-blue-50/[0.15] p-3 dark:bg-blue-900/20">
          <p class="text-sm text-blue-700 dark:text-blue-300">
            {{ t('admin.redeem.invitationHint') }}
          </p>
        </div>
        <!-- 订阅类型：显示分组选择和有效天数 -->
        <template v-if="generateForm.type === 'subscription' && !generateForm.generate_order">
          <div>
            <label class="input-label">{{ t('admin.redeem.selectGroup') }}</label>
            <Select
              v-model="generateForm.group_id"
              :options="subscriptionGroupOptions"
              :placeholder="t('admin.redeem.selectGroupPlaceholder')"
            >
              <template #selected="{ option }">
                <GroupBadge
                  v-if="option"
                  :name="(option as unknown as GroupOption).label"
                  :platform="(option as unknown as GroupOption).platform"
                  :subscription-type="(option as unknown as GroupOption).subscriptionType"
                  :rate-multiplier="(option as unknown as GroupOption).rate"
                />
                <span v-else class="surface-muted">{{
                  t('admin.redeem.selectGroupPlaceholder')
                }}</span>
              </template>
              <template #option="{ option, selected }">
                <GroupOptionItem
                  :name="(option as unknown as GroupOption).label"
                  :platform="(option as unknown as GroupOption).platform"
                  :subscription-type="(option as unknown as GroupOption).subscriptionType"
                  :rate-multiplier="(option as unknown as GroupOption).rate"
                  :description="(option as unknown as GroupOption).description"
                  :selected="selected"
                />
              </template>
            </Select>
          </div>
          <div>
            <label class="input-label">{{ t('admin.redeem.validityDays') }}</label>
            <input
              v-model.number="generateForm.validity_days"
              type="number"
              min="1"
              max="36500"
              required
              class="input"
            />
          </div>
        </template>
        <div>
          <label class="input-label">{{ t('admin.redeem.codeExpiry') }}</label>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="option in redeemCodeExpiryOptions"
              :key="option.value"
              type="button"
              @click="generateForm.expiry_option = option.value"
              :class="[
                'flex-1 whitespace-nowrap rounded-lg border px-3 py-2 text-sm transition-colors',
                generateForm.expiry_option === option.value
                  ? 'border-primary-500 bg-primary-50/[0.15] text-primary-700 dark:border-primary-400 dark:bg-primary-900/20 dark:text-primary-300'
                  : 'border-[var(--surface-edge)] text-gray-700 hover:surface-hover dark:text-gray-300 dark:hover:surface-hover'
              ]"
            >
              {{ option.label }}
            </button>
          </div>
          <input
            v-if="generateForm.expiry_option === 'custom'"
            v-model.number="generateForm.custom_expiry_days"
            type="number"
            min="1"
            max="3650"
            required
            class="input mt-2"
            :placeholder="t('admin.redeem.customExpiryDays')"
          />
        </div>
        <div>
          <label class="input-label">{{ t('admin.redeem.count') }}</label>
          <input
            v-model.number="generateForm.count"
            type="number"
            min="1"
            max="100"
            required
            class="input"
          />
        </div>
      </form>
      <template #footer>
        <div class="flex justify-end gap-3">
          <button type="button" @click="showGenerateDialog = false" class="btn btn-secondary">
            {{ t('common.cancel') }}
          </button>
          <button type="submit" form="generate-redeem-codes-form" :disabled="generating" class="btn btn-primary">
            {{ generating ? t('admin.redeem.generating') : t('admin.redeem.generate') }}
          </button>
        </div>
      </template>
    </BaseDialog>

    <!-- Batch Update Dialog -->
    <BaseDialog
      :show="showBatchUpdateDialog"
      :title="t('admin.redeem.batchUpdateTitle')"
      close-on-click-outside
      @close="closeBatchUpdateDialog"
    >
      <p class="mb-4 text-sm surface-muted">
        {{ t('admin.redeem.selectedCount', { count: selectedCount }) }}
      </p>

      <form id="batch-update-redeem-codes-form" data-test="batch-update-form" class="space-y-4" @submit.prevent="handleBatchUpdate">
        <div class="space-y-2">
          <label class="flex items-center gap-2 text-sm font-medium surface-muted">
            <input
              data-test="batch-field-status"
              v-model="batchUpdateForm.update_status"
              type="checkbox"
              class="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
            />
            {{ t('admin.redeem.batchFields.status') }}
          </label>
          <Select
            v-if="batchUpdateForm.update_status"
            v-model="batchUpdateForm.status"
            data-test="batch-status-select"
            :options="batchStatusOptions"
          />
        </div>

        <div class="space-y-2">
          <label class="flex items-center gap-2 text-sm font-medium surface-muted">
            <input
              v-model="batchUpdateForm.update_expires_at"
              type="checkbox"
              class="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
            />
            {{ t('admin.redeem.batchFields.expiresAt') }}
          </label>
          <template v-if="batchUpdateForm.update_expires_at">
            <Select v-model="batchUpdateForm.expires_mode" :options="batchExpiryModeOptions" />
            <DateTimePicker :aria-label="t('admin.redeem.batchFields.expiresAt')"
              v-if="batchUpdateForm.expires_mode === 'custom'"
              v-model="batchUpdateForm.expires_at_local"
              type="datetime-local"
              class="input"
            />
            <p v-if="batchUpdateForm.expires_mode === 'custom'" class="input-hint">
              {{ t('admin.redeem.localTimeZoneHint', { timezone: browserTimeZone }) }}
            </p>
          </template>
        </div>

        <div class="space-y-2">
          <label class="flex items-center gap-2 text-sm font-medium surface-muted">
            <input
              data-test="batch-field-notes"
              v-model="batchUpdateForm.update_notes"
              type="checkbox"
              class="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
            />
            {{ t('admin.redeem.batchFields.notes') }}
          </label>
          <textarea
            v-if="batchUpdateForm.update_notes"
            data-test="batch-notes-input"
            v-model="batchUpdateForm.notes"
            rows="3"
            class="input"
            :placeholder="t('admin.redeem.batchNotesPlaceholder')"
          ></textarea>
        </div>

        <div class="space-y-2">
          <label class="flex items-center gap-2 text-sm font-medium surface-muted">
            <input
              v-model="batchUpdateForm.update_group_id"
              type="checkbox"
              class="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
            />
            {{ t('admin.redeem.batchFields.group') }}
          </label>
          <Select
            v-if="batchUpdateForm.update_group_id"
            v-model="batchUpdateForm.group_id"
            :options="batchGroupOptions"
            :placeholder="t('admin.redeem.selectGroupPlaceholder')"
          />
        </div>

      </form>
      <template #footer>
        <div class="flex justify-end gap-3">
          <button type="button" @click="closeBatchUpdateDialog" class="btn btn-secondary">
            {{ t('common.cancel') }}
          </button>
          <button
            data-test="batch-update-submit"
            type="submit"
            form="batch-update-redeem-codes-form"
            :disabled="batchUpdating"
            class="btn btn-primary"
          >
            {{ batchUpdating ? t('common.submitting') : t('admin.redeem.batchUpdate') }}
          </button>
        </div>
      </template>
    </BaseDialog>

    <!-- Generated Codes Result Dialog -->
    <BaseDialog
      :show="showResultDialog"
      :title="t('admin.redeem.generatedSuccessfully')"
      close-on-click-outside
      @close="closeResultDialog"
    >
      <div class="mb-4 flex items-center gap-3">
        <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-100/[0.15] dark:bg-green-900/30">
          <Icon name="check" size="md" class="text-green-600 dark:text-green-400" />
        </div>
        <p class="text-sm surface-muted">{{ t('admin.redeem.codesCreated', { count: generatedCodes.length }) }}</p>
      </div>
      <div class="relative">
        <textarea
          readonly
          :value="generatedCodesText"
          :style="{ height: textareaHeight }"
          class="w-full resize-none rounded-lg border border-[var(--surface-edge)] surface-inset p-3 font-mono text-sm text-gray-800 focus:outline-none dark:text-gray-200"
        ></textarea>
      </div>
      <template #footer>
        <div class="flex justify-end gap-2">
          <button
            @click="copyGeneratedCodes"
            :class="[
              'btn flex items-center gap-2 transition-all',
              copiedAll ? 'btn-success' : 'btn-secondary'
            ]"
          >
            <Icon v-if="!copiedAll" name="copy" size="sm" :stroke-width="2" />
            <svg v-else class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M5 13l4 4L19 7"
              />
            </svg>
            {{ copiedAll ? t('admin.redeem.copied') : t('admin.redeem.copyAll') }}
          </button>
          <button @click="downloadGeneratedCodes" class="btn btn-primary flex items-center gap-2">
            <Icon name="download" size="sm" :stroke-width="2" />
            {{ t('admin.redeem.download') }}
          </button>
        </div>
      </template>
    </BaseDialog>
  </AppLayout>
</template>

<script setup lang="ts">
import DateTimePicker from '@/components/common/DateTimePicker.vue'
import { ref, reactive, computed, onMounted, onUnmounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAppStore } from '@/stores/app'
import { useClipboard } from '@/composables/useClipboard'
import { useTableSelection } from '@/composables/useTableSelection'
import { getPersistedPageSize } from '@/composables/usePersistedPageSize'
import { adminAPI } from '@/api/admin'
import { adminPaymentAPI } from '@/api/admin/payment'
import type { SubscriptionPlan } from '@/types/payment'
import {
  formatDateTime,
  getBrowserTimeZone,
  parseDateTimeLocalInput
} from '@/utils/format'
import type {
  RedeemCode,
  RedeemCodeType,
  Group,
  GroupPlatform,
  SubscriptionType,
  BatchUpdateRedeemCodeFields
} from '@/types'
import type { Column } from '@/components/common/types'
import AppLayout from '@/components/layout/AppLayout.vue'
import TablePageLayout from '@/components/layout/TablePageLayout.vue'
import DataTable from '@/components/common/DataTable.vue'
import Pagination from '@/components/common/Pagination.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import BaseDialog from '@/components/common/BaseDialog.vue'
import Select from '@/components/common/Select.vue'
import GroupBadge from '@/components/common/GroupBadge.vue'
import GroupOptionItem from '@/components/common/GroupOptionItem.vue'
import Icon from '@/components/icons/Icon.vue'

const { t } = useI18n()
const appStore = useAppStore()
const { copyToClipboard: clipboardCopy } = useClipboard()
const browserTimeZone = getBrowserTimeZone()

interface GroupOption {
  value: number
  label: string
  description: string | null
  platform: GroupPlatform
  subscriptionType: SubscriptionType
  rate: number
}

const showGenerateDialog = ref(false)
const showResultDialog = ref(false)
const generatedCodes = ref<RedeemCode[]>([])
const subscriptionGroups = ref<Group[]>([])

// 订阅类型分组选项
const subscriptionGroupOptions = computed(() => {
  return subscriptionGroups.value
    .filter((g) => g.subscription_type === 'subscription')
    .map((g) => ({
      value: g.id,
      label: g.name,
      description: g.description,
      platform: g.platform,
      subscriptionType: g.subscription_type,
      rate: g.rate_multiplier
    }))
})

const batchGroupOptions = computed(() => [
  { value: null, label: t('admin.redeem.clearGroup') },
  ...subscriptionGroupOptions.value
])

const generatedCodesText = computed(() => {
  return generatedCodes.value.map((code) => code.code).join('\n')
})

const textareaHeight = computed(() => {
  const lineCount = generatedCodes.value.length
  const lineHeight = 24 // approximate line height in px
  const padding = 24 // top + bottom padding
  const minHeight = 60
  const maxHeight = 240
  const calculatedHeight = Math.min(
    Math.max(lineCount * lineHeight + padding, minHeight),
    maxHeight
  )
  return `${calculatedHeight}px`
})

const copiedAll = ref(false)

const closeResultDialog = () => {
  showResultDialog.value = false
  generatedCodes.value = []
  copiedAll.value = false
}

const copyGeneratedCodes = async () => {
  const success = await clipboardCopy(generatedCodesText.value, t('admin.redeem.copied'))
  if (success) {
    copiedAll.value = true
    setTimeout(() => {
      copiedAll.value = false
    }, 2000)
  }
}

const downloadGeneratedCodes = () => {
  const blob = new Blob([generatedCodesText.value], { type: 'text/plain' })
  const url = window.URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `redeem-codes-${new Date().toISOString().split('T')[0]}.txt`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.URL.revokeObjectURL(url)
}

const columns = computed<Column[]>(() => [
  { key: 'select', label: '' },
  { key: 'code', label: t('admin.redeem.columns.code') },
  { key: 'type', label: t('admin.redeem.columns.type'), sortable: true },
  { key: 'value', label: t('admin.redeem.columns.value'), sortable: true },
  { key: 'status', label: t('admin.redeem.columns.status'), sortable: true },
  { key: 'used_by', label: t('admin.redeem.columns.usedBy') },
  { key: 'used_at', label: t('admin.redeem.columns.usedAt'), sortable: true },
  { key: 'expires_at', label: t('admin.redeem.columns.expiresAt'), sortable: true },
  { key: 'actions', label: t('admin.redeem.columns.actions') }
])

const typeOptions = computed(() => [
  { value: 'balance', label: t('admin.redeem.balance') },
  { value: 'concurrency', label: t('admin.redeem.concurrency') },
  { value: 'subscription', label: t('admin.redeem.subscription') },
  { value: 'invitation', label: t('admin.redeem.invitation') }
])

// 余额码用途：通用余额或限定消费分组。
const balancePurposeOptions = computed(() => [
  { value: 'general', label: t('admin.redeem.balancePurposeGeneral') },
  { value: 'group', label: t('admin.redeem.balancePurposeGroup') }
])

// 分组余额码只能选择启用的余额计费分组。
const balanceGroupOptions = computed(() =>
  subscriptionGroups.value
    .filter((g) => g.subscription_type !== 'subscription' && g.status === 'active')
    .map((g) => ({
      value: g.id,
      label: g.name,
      description: g.description,
      platform: g.platform,
      subscriptionType: g.subscription_type,
      rate: g.rate_multiplier
    }))
)

const filterTypeOptions = computed(() => [
  { value: '', label: t('admin.redeem.allTypes') },
  { value: 'balance', label: t('admin.redeem.balance') },
  { value: 'group_balance', label: t('admin.redeem.types.group_balance') },
  { value: 'concurrency', label: t('admin.redeem.concurrency') },
  { value: 'subscription', label: t('admin.redeem.subscription') },
  { value: 'invitation', label: t('admin.redeem.invitation') }
])

const filterStatusOptions = computed(() => [
  { value: '', label: t('admin.redeem.allStatus') },
  { value: 'unused', label: t('admin.redeem.unused') },
  { value: 'used', label: t('admin.redeem.used') },
  { value: 'expired', label: t('admin.redeem.status.expired') },
  { value: 'disabled', label: t('admin.redeem.status.disabled') }
])

const batchStatusOptions = computed(() => [
  { value: 'unused', label: t('admin.redeem.status.unused') },
  { value: 'disabled', label: t('admin.redeem.status.disabled') }
])

const batchExpiryModeOptions = computed(() => [
  { value: 'clear', label: t('admin.redeem.neverExpires') },
  { value: 'custom', label: t('admin.redeem.customExpiry') }
])

const codes = ref<RedeemCode[]>([])
const loading = ref(false)
const generating = ref(false)
const batchUpdating = ref(false)
const searchQuery = ref('')
const filters = reactive({
  type: '',
  status: ''
})
const pagination = reactive({
  page: 1,
  page_size: getPersistedPageSize(),
  total: 0,
  pages: 0
})
const sortState = reactive({
  sort_by: 'id',
  sort_order: 'desc' as 'asc' | 'desc'
})

let abortController: AbortController | null = null

const showDeleteDialog = ref(false)
const showDeleteUnusedDialog = ref(false)
const showBatchUpdateDialog = ref(false)
const deletingCode = ref<RedeemCode | null>(null)
const copiedCode = ref<string | null>(null)

const {
  selectedSet: selectedCodeIds,
  selectedCount,
  allVisibleSelected,
  select,
  deselect,
  clear: clearSelectedCodes,
  toggleVisible
} = useTableSelection<RedeemCode>({
  rows: codes,
  getId: (code) => code.id
})

const batchUpdateForm = reactive({
  update_status: false,
  status: 'disabled' as 'unused' | 'disabled',
  update_expires_at: false,
  expires_mode: 'clear' as 'clear' | 'custom',
  expires_at_local: '',
  update_notes: false,
  notes: '',
  update_group_id: false,
  group_id: null as number | null
})

type RedeemCodeExpiryOption = 'never' | '1' | '3' | '7' | 'custom'

const redeemCodeExpiryOptions = computed<{ value: RedeemCodeExpiryOption; label: string }[]>(() => [
  { value: 'never', label: t('admin.redeem.neverExpires') },
  { value: '1', label: t('admin.redeem.expiryPresetDays', { days: 1 }) },
  { value: '3', label: t('admin.redeem.expiryPresetDays', { days: 3 }) },
  { value: '7', label: t('admin.redeem.expiryPresetDays', { days: 7 }) },
  { value: 'custom', label: t('admin.redeem.customExpiry') }
])

const orderPlans = ref<SubscriptionPlan[]>([])
const orderPlanOptions = computed(() => orderPlans.value.filter(p => !p.currency || ['CNY', 'USD'].includes(p.currency.toUpperCase())).map(p => ({ value: p.id, label: `${p.name} · ${p.price} ${p.currency || 'CNY'}` })))
const selectedOrderPlan = computed(() => orderPlans.value.find(p => p.id === Number(generateForm.order_plan_id)))
watch(showGenerateDialog, async (show) => {
  if (show) { try { const { data } = await adminPaymentAPI.getPlans(); orderPlans.value = data } catch { orderPlans.value = [] } }
})
const generateForm = reactive({
  type: 'balance' as RedeemCodeType,
  // 余额码用途：通用余额，或限定消费分组的余额（group_balance）。
  balance_purpose: 'general' as 'general' | 'group',
  generate_order: false,
  affiliate_principal: '',
  affiliate_currency: 'CNY',
  order_currency: 'CNY',
  order_plan_id: null as number | null,
  value: 10,
  count: 1,
  group_id: null as number | null,
  validity_days: 30,
  // 分组余额的到账期限（天）；留空表示永久余额。
  group_balance_validity_days: '' as number | string,
  expiry_option: 'never' as RedeemCodeExpiryOption,
  custom_expiry_days: 7
})

// 监听类型变化，邀请码类型时自动设置 value 为 0
watch(
  () => generateForm.type,
  (newType) => {
    if (newType !== 'balance' && newType !== 'subscription') generateForm.generate_order = false
    // 切换用途或类型时清理不再适用的旧输入，保证请求载荷与表单一致。
    if (newType !== 'balance') {
      generateForm.balance_purpose = 'general'
      generateForm.group_id = null
      generateForm.group_balance_validity_days = ''
    }
    generateForm.order_plan_id = null
    if (newType === 'invitation') {
      generateForm.value = 0
    } else if (generateForm.value === 0) {
      generateForm.value = 10
    }
  }
)

// 用途切换：指定分组不支持订单，并清空通用余额专用输入。
watch(
  () => generateForm.balance_purpose,
  (purpose) => {
    if (purpose === 'group') {
      generateForm.generate_order = false
      generateForm.order_currency = 'CNY'
    } else {
      generateForm.group_id = null
      generateForm.group_balance_validity_days = ''
    }
  }
)

const buildRedeemQueryFilters = () => ({
  type: (filters.type || undefined) as RedeemCodeType | undefined,
  status: (filters.status || undefined) as 'used' | 'expired' | 'unused' | 'disabled' | undefined,
  search: searchQuery.value || undefined,
  sort_by: sortState.sort_by,
  sort_order: sortState.sort_order
})

const loadCodes = async () => {
  if (abortController) {
    abortController.abort()
  }
  const currentController = new AbortController()
  abortController = currentController
  loading.value = true
  try {
    const response = await adminAPI.redeem.list(
      pagination.page,
      pagination.page_size,
      buildRedeemQueryFilters(),
      {
        signal: currentController.signal
      }
    )
    if (currentController.signal.aborted) {
      return
    }
    codes.value = response.items
    pagination.total = response.total
    pagination.pages = response.pages
  } catch (error: any) {
    if (
      currentController.signal.aborted ||
      error?.name === 'AbortError' ||
      error?.code === 'ERR_CANCELED'
    ) {
      return
    }
    appStore.showError(t('admin.redeem.failedToLoad'))
    console.error('Error loading redeem codes:', error)
  } finally {
    if (abortController === currentController && !currentController.signal.aborted) {
      loading.value = false
      abortController = null
    }
  }
}

let searchTimeout: ReturnType<typeof setTimeout>
const handleSearch = () => {
  clearTimeout(searchTimeout)
  searchTimeout = setTimeout(() => {
    pagination.page = 1
    loadCodes()
  }, 300)
}

const handlePageChange = (page: number) => {
  pagination.page = page
  loadCodes()
}

const handlePageSizeChange = (pageSize: number) => {
  pagination.page_size = pageSize
  pagination.page = 1
  loadCodes()
}

const handleSort = (key: string, order: 'asc' | 'desc') => {
  sortState.sort_by = key
  sortState.sort_order = order
  pagination.page = 1
  loadCodes()
}

const toggleSelectRow = (id: number, event: Event) => {
  const target = event.target as HTMLInputElement
  if (target.checked) {
    select(id)
    return
  }
  deselect(id)
}

const toggleSelectAllVisible = (event: Event) => {
  const target = event.target as HTMLInputElement
  toggleVisible(target.checked)
}

const getRedeemCodeExpiresInDays = () => {
  if (generateForm.expiry_option === 'never') {
    return undefined
  }
  if (generateForm.expiry_option === 'custom') {
    if (
      !Number.isFinite(generateForm.custom_expiry_days) ||
      generateForm.custom_expiry_days < 1
    ) {
      return null
    }
    return Math.floor(generateForm.custom_expiry_days)
  }
  return Number(generateForm.expiry_option)
}

const toDatetimeLocalInputValue = (date: Date) => {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`
}

const resetBatchUpdateForm = () => {
  batchUpdateForm.update_status = false
  batchUpdateForm.status = 'disabled'
  batchUpdateForm.update_expires_at = false
  batchUpdateForm.expires_mode = 'clear'
  batchUpdateForm.expires_at_local = toDatetimeLocalInputValue(
    new Date(Date.now() + 24 * 60 * 60 * 1000)
  )
  batchUpdateForm.update_notes = false
  batchUpdateForm.notes = ''
  batchUpdateForm.update_group_id = false
  batchUpdateForm.group_id = null
}

const openBatchUpdateDialog = () => {
  if (selectedCount.value === 0) {
    appStore.showInfo(t('admin.redeem.selectCodesFirst'))
    return
  }
  resetBatchUpdateForm()
  showBatchUpdateDialog.value = true
}

const closeBatchUpdateDialog = () => {
  showBatchUpdateDialog.value = false
}

const buildBatchUpdateFields = (): BatchUpdateRedeemCodeFields | null => {
  const fields: BatchUpdateRedeemCodeFields = {}

  if (batchUpdateForm.update_status) {
    fields.status = batchUpdateForm.status
  }
  if (batchUpdateForm.update_expires_at) {
    if (batchUpdateForm.expires_mode === 'clear') {
      fields.expires_at = null
    } else {
      const expiresAt = parseDateTimeLocalInput(batchUpdateForm.expires_at_local)
      if (expiresAt === null) {
        appStore.showError(t('admin.redeem.expiryDateRequired'))
        return null
      }
      fields.expires_at = new Date(expiresAt * 1000).toISOString()
    }
  }
  if (batchUpdateForm.update_notes) {
    fields.notes = batchUpdateForm.notes
  }
  if (batchUpdateForm.update_group_id) {
    fields.group_id =
      batchUpdateForm.group_id == null ? null : Number(batchUpdateForm.group_id)
  }

  return Object.keys(fields).length > 0 ? fields : null
}

const handleGenerateCodes = async () => {
  if (generating.value) return
  // 订阅类型必须选择分组
  if (generateForm.type === 'subscription' && !generateForm.generate_order && !generateForm.group_id) {
    appStore.showError(t('admin.redeem.groupRequired'))
    return
  }

  // 指定分组的余额码必须选择分组；期限留空表示永久。
  const isGroupBalance = generateForm.type === 'balance' && generateForm.balance_purpose === 'group'
  if (isGroupBalance && !generateForm.group_id) {
    appStore.showError(t('admin.redeem.groupBalanceGroupRequired'))
    return
  }
  const groupBalanceValidityDays = isGroupBalance ? Number(generateForm.group_balance_validity_days) : undefined
  if (
    isGroupBalance &&
    generateForm.group_balance_validity_days !== '' &&
    (!Number.isInteger(groupBalanceValidityDays) || (groupBalanceValidityDays ?? 0) < 1 || (groupBalanceValidityDays ?? 0) > 36500)
  ) {
    appStore.showError(t('admin.redeem.groupBalanceValidityInvalid'))
    return
  }

  if (generateForm.generate_order && generateForm.type === 'subscription' && !generateForm.order_plan_id) { appStore.showError(t('featureExtensions.selectPlan')); return }
  const principal = generateForm.generate_order ? generateForm.affiliate_principal.trim() : ''
  if (principal && (!/^[0-9]{1,12}(\.[0-9]{1,2})?$/.test(principal) || Number(principal) <= 0)) {
    appStore.showError(t('admin.redeem.affiliatePrincipalInvalid'))
    return
  }
  const expiresInDays = getRedeemCodeExpiresInDays()
  if (expiresInDays === null) {
    appStore.showError(t('admin.redeem.expiryDaysRequired'))
    return
  }

  const requestType: RedeemCodeType = isGroupBalance ? 'group_balance' : generateForm.type
  const requestGroupID = isGroupBalance
    ? generateForm.group_id
    : generateForm.type === 'subscription' && !generateForm.generate_order
      ? generateForm.group_id
      : undefined
  const requestValidityDays = isGroupBalance
    ? groupBalanceValidityDays
    : generateForm.type === 'subscription' && !generateForm.generate_order
      ? generateForm.validity_days
      : undefined

  generating.value = true
  try {
    const result = await adminAPI.redeem.generate(
      generateForm.count,
      requestType,
      generateForm.value,
      requestGroupID,
      requestValidityDays,
      expiresInDays,
      {
        generate_order: isGroupBalance ? false : generateForm.generate_order,
        affiliate_principal: principal ? Number(principal) : undefined,
        affiliate_currency: principal ? generateForm.affiliate_currency : undefined,
        order_currency: generateForm.order_currency,
        order_plan_id: generateForm.order_plan_id == null ? null : Number(generateForm.order_plan_id)
      }
    )
    showGenerateDialog.value = false
    generatedCodes.value = result
    showResultDialog.value = true
    // 重置表单
    generateForm.generate_order = false
    generateForm.order_currency = 'CNY'
    generateForm.order_plan_id = null
    generateForm.affiliate_principal = ''
    generateForm.affiliate_currency = 'CNY'
    generateForm.group_id = null
    generateForm.validity_days = 30
    generateForm.group_balance_validity_days = ''
    generateForm.expiry_option = 'never'
    generateForm.custom_expiry_days = 7
    loadCodes()
  } catch (error: any) {
    appStore.showError(error.response?.data?.detail || t('admin.redeem.failedToGenerate'))
    console.error('Error generating codes:', error)
  } finally {
    generating.value = false
  }
}

const copyToClipboard = async (text: string) => {
  const success = await clipboardCopy(text, t('admin.redeem.copied'))
  if (success) {
    copiedCode.value = text
    setTimeout(() => {
      copiedCode.value = null
    }, 2000)
  }
}

const handleExportCodes = async () => {
  try {
    const blob = await adminAPI.redeem.exportCodes(buildRedeemQueryFilters())

    // Create download link
    const url = window.URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `redeem-codes-${new Date().toISOString().split('T')[0]}.csv`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    window.URL.revokeObjectURL(url)

    appStore.showSuccess(t('admin.redeem.codesExported'))
  } catch (error: any) {
    appStore.showError(error.response?.data?.detail || t('admin.redeem.failedToExport'))
    console.error('Error exporting codes:', error)
  }
}

const handleDelete = (code: RedeemCode) => {
  deletingCode.value = code
  showDeleteDialog.value = true
}

const confirmDelete = async () => {
  if (!deletingCode.value) return

  try {
    await adminAPI.redeem.delete(deletingCode.value.id)
    appStore.showSuccess(t('admin.redeem.codeDeleted'))
    showDeleteDialog.value = false
    deletingCode.value = null
    loadCodes()
  } catch (error: any) {
    appStore.showError(error.response?.data?.detail || t('admin.redeem.failedToDelete'))
    console.error('Error deleting code:', error)
  }
}

const confirmDeleteUnused = async () => {
  try {
    // Get all unused codes and delete them
    const unusedCodesResponse = await adminAPI.redeem.list(1, 1000, { status: 'unused' })
    const unusedCodeIds = unusedCodesResponse.items.map((code) => code.id)

    if (unusedCodeIds.length === 0) {
      appStore.showInfo(t('admin.redeem.noUnusedCodes'))
      showDeleteUnusedDialog.value = false
      return
    }

    const result = await adminAPI.redeem.batchDelete(unusedCodeIds)
    appStore.showSuccess(t('admin.redeem.codesDeleted', { count: result.deleted }))
    showDeleteUnusedDialog.value = false
    loadCodes()
  } catch (error: any) {
    appStore.showError(error.response?.data?.detail || t('admin.redeem.failedToDeleteUnused'))
    console.error('Error deleting unused codes:', error)
  }
}

const handleBatchUpdate = async () => {
  const ids = Array.from(selectedCodeIds.value)
  if (ids.length === 0) {
    appStore.showInfo(t('admin.redeem.selectCodesFirst'))
    return
  }

  const hasSelectedFields =
    batchUpdateForm.update_status ||
    batchUpdateForm.update_expires_at ||
    batchUpdateForm.update_notes ||
    batchUpdateForm.update_group_id
  if (!hasSelectedFields) {
    appStore.showError(t('admin.redeem.noBatchFieldsSelected'))
    return
  }

  const fields = buildBatchUpdateFields()
  if (!fields) {
    return
  }

  batchUpdating.value = true
  try {
    const result = await adminAPI.redeem.batchUpdate(ids, fields)
    appStore.showSuccess(t('admin.redeem.batchUpdateSuccess', { count: result.updated }))
    showBatchUpdateDialog.value = false
    clearSelectedCodes()
    loadCodes()
  } catch (error: any) {
    appStore.showError(error.response?.data?.detail || t('admin.redeem.failedToBatchUpdate'))
    console.error('Error batch updating codes:', error)
  } finally {
    batchUpdating.value = false
  }
}

// 加载订阅类型分组
const loadSubscriptionGroups = async () => {
  try {
    const groups = await adminAPI.groups.getAll()
    subscriptionGroups.value = groups
  } catch (error) {
    console.error('Error loading subscription groups:', error)
  }
}

onMounted(() => {
  loadCodes()
  loadSubscriptionGroups()
})

onUnmounted(() => {
  clearTimeout(searchTimeout)
  abortController?.abort()
})
</script>
