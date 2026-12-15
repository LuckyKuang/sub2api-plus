<template>
  <QualityInspectionView v-if="qualityInspection" />
  <SettingsView v-else-if="settings" />
  <DashboardView v-else-if="dashboard" />
  <OpsDashboardView v-else-if="ops" />
  <PluginsView v-else-if="plugins" />
  <UsersView v-else-if="users" />
  <GroupsView v-else-if="groups" />
  <ChannelsView v-else-if="channels" />
  <IPAccessControlView v-else-if="ipAccessControl" />
  <PromptAuditView v-else-if="promptAudit" />
  <UsageView v-else-if="usage" />
  <RiskControlView v-else-if="riskControl" />
  <ProxiesView v-else-if="proxies" />
  <AppLayout v-else-if="emptyWide" workspace>
    <DataTable :columns="wideColumns" :data="[]" :sticky-first-column="true" :sticky-actions-column="true" />
  </AppLayout>
  <AppLayout v-else workspace>
    <TablePageLayout>
      <template #filters>
        <div class="filter-bar" data-testid="admin-toolbar">
          <div class="filter-field" data-testid="admin-select-field">
            <Select v-model="selection" :options="options" data-testid="admin-select" />
          </div>
          <button class="btn btn-secondary" data-testid="admin-collapse" @click="app.toggleSidebar()">{{ t('common.menu') }}</button>
        </div>
      </template>
      <template #table>
        <DataTable v-model:selected-keys="selectedKeys" class="workspace-table-viewport" :columns="columns" :data="rows" row-key="id" selectable :sticky-first-column="true" :sticky-actions-column="true" :expandable-actions="false">
          <template #cell-model="{ value }"><span>{{ value }}</span></template>
          <template #cell-group="{ value }"><span>{{ value }}</span></template>
          <template #cell-actions="{ row }">
            <div class="table-actions">
              <button v-for="action in ['Edit record', 'Inspect usage', 'Disable account']" :key="action" class="table-action" @click="lastAction = `${row.id}:${action}`">{{ action }}</button>
            </div>
          </template>
        </DataTable>
      </template>
      <template #pagination><Pagination :page="page" :total="120" :page-size="60" @update:page="page = $event" /></template>
    </TablePageLayout>
    <output class="sr-only" data-testid="admin-last-action">{{ lastAction }}</output>
  </AppLayout>
</template>

<script setup lang="ts">
import { defineAsyncComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import AppLayout from '../src/components/layout/AppLayout.vue'
import TablePageLayout from '../src/components/layout/TablePageLayout.vue'
import DataTable from '../src/components/common/DataTable.vue'
import Pagination from '../src/components/common/Pagination.vue'
import Select from '../src/components/common/Select.vue'
import type { Column } from '../src/components/common/types'
import type { User } from '../src/types'
import { useAppStore } from '../src/stores/app'
import { useAuthStore } from '../src/stores/auth'

const qualityInspection = new URLSearchParams(location.search).get('qualityInspection') === '1'
const QualityInspectionView = defineAsyncComponent(() => import('../src/views/admin/QualityInspectionView.vue'))
const settings = new URLSearchParams(location.search).get('settings') === '1'
const SettingsView = defineAsyncComponent(() => import('../src/views/admin/SettingsView.vue'))
const dashboard = new URLSearchParams(location.search).get('dashboard') === '1'
const DashboardView = defineAsyncComponent(() => import('../src/views/admin/DashboardView.vue'))
const ops = new URLSearchParams(location.search).get('ops') === '1'
const OpsDashboardView = defineAsyncComponent(() => import('../src/views/admin/ops/OpsDashboard.vue'))
const plugins = new URLSearchParams(location.search).get('plugins') === '1'
const PluginsView = defineAsyncComponent(() => import('../src/views/admin/PluginsView.vue'))
const usage = new URLSearchParams(location.search).get('usage') === '1'
const riskControl = new URLSearchParams(location.search).get('riskControl') === '1'
const proxies = new URLSearchParams(location.search).get('proxies') === '1'
const emptyWide = new URLSearchParams(location.search).get('emptyWide') === '1'
const promptAudit = new URLSearchParams(location.search).get('promptAudit') === '1'
const users = new URLSearchParams(location.search).get('users') === '1'
const groups = new URLSearchParams(location.search).get('groups') === '1'
const channels = new URLSearchParams(location.search).get('channels') === '1'
const ipAccessControl = new URLSearchParams(location.search).get('ipAccessControl') === '1'
const UsersView = defineAsyncComponent(() => import('../src/views/admin/UsersView.vue'))
const GroupsView = defineAsyncComponent(() => import('../src/views/admin/GroupsView.vue'))
const ChannelsView = defineAsyncComponent(() => import('../src/views/admin/ChannelsView.vue'))
const IPAccessControlView = defineAsyncComponent(() => import('../src/views/admin/IPAccessControlView.vue'))
const UsageView = defineAsyncComponent(() => import('../src/views/admin/UsageView.vue'))
const RiskControlView = defineAsyncComponent(() => import('../src/views/admin/RiskControlView.vue'))
const ProxiesView = defineAsyncComponent(() => import('../src/views/admin/ProxiesView.vue'))
const PromptAuditView = defineAsyncComponent(() => import('../src/features/prompt-audit/PromptAuditView.vue'))
const app = useAppStore()
app.publicSettingsLoaded = true
app.versionLoaded = true
app.siteName = 'Admin layout review'
app.sidebarCollapsed = false
const auth = useAuthStore()
auth.user = { id: 9998, role: 'admin', email: 'fixture@example.test', username: 'Reviewer', balance: 0 } as User
if (qualityInspection || settings || dashboard || usage || promptAudit || users || groups || channels || ipAccessControl || riskControl || proxies || emptyWide || ops || plugins) auth.token = 'browser-fixture-token'
localStorage.setItem('admin_guide', 'true')
localStorage.setItem('admin_guide_9998_admin_v4_interactive', 'true')
const { t } = useI18n()
const selection = ref('all')
const page = ref(1)
const lastAction = ref('')
const selectedKeys = ref<Array<string | number>>([])
const options = [{ value: 'all', label: t('common.all') }, { value: 'active', label: t('common.active') }]
const columns: Column[] = [
  { key: 'name', label: 'Account name', sticky: 'left' },
  { key: 'model', label: 'Model' }, { key: 'group', label: 'Group' },
  { key: 'endpoint', label: 'Endpoint' }, { key: 'request_id', label: 'Request ID' },
  { key: 'actions', label: 'Actions', sticky: 'right' },
]
// Deliberately wider than the console content area so the empty state must
// center inside the visible scrollport rather than across the full table width.
const wideColumns: Column[] = [
  { key: 'user', label: 'User account full display name', sticky: 'left' },
  { key: 'account', label: 'Service account identifier', sticky: 'left' },
  { key: 'model', label: 'Model' }, { key: 'effort', label: 'Reasoning effort' },
  { key: 'tier', label: 'Service tier' }, { key: 'outbound', label: 'Outbound identity' },
  { key: 'endpoint', label: 'Endpoint' }, { key: 'group', label: 'Routing group' },
  { key: 'stream', label: 'Stream type' }, { key: 'tokens', label: 'Tokens' },
  { key: 'cost', label: 'Cost' }, { key: 'latency', label: 'Latency' },
  { key: 'time', label: 'Time' }, { key: 'ua', label: 'Inbound user agent' },
]
const rows = Array.from({ length: Number(new URLSearchParams(location.search).get('count') ?? '60') }, (_, index) => ({
  id: index + 1, name: `Admin record ${index + 1}`,
  model: 'gpt-5.4-admin-layout-long-model-name-complete',
  group: '管理端完整分组名称 Admin complete routing group',
  endpoint: '/v1/responses/admin-layout-independent-regression',
  request_id: `admin-layout-request-${index + 1}-independent-fixture`,
}))
</script>
