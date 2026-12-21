import ExportProgressDialog from '@/components/common/ExportProgressDialog'

export interface UsageExportProgressProps {
  show: boolean
  progress: number
  current: number
  total: number
  estimatedTime: string
  onCancel: () => void
}

export default function UsageExportProgress(props: UsageExportProgressProps) {
  return <ExportProgressDialog {...props} />
}
