export type {
  AlertEvent,
  AlertRule,
  AlertSeverity,
  EmailNotificationConfig,
  MetricType,
  Operator,
  OpsAdvancedSettings,
  OpsAlertRuntimeSettings,
  OpsMetricThresholds
} from '@/api/admin/ops'

export type ChartState = 'loading' | 'ready' | 'empty' | 'error'
