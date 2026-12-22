import { create } from 'zustand'
import adminComplianceAPI, { type AdminComplianceStatus } from '@/api/admin/compliance'
import { getLocale } from '@/i18n'

const FALLBACK_ZH_PHRASE = '我已阅读、理解并同意 Sub2API Plus 部署与运营合规承诺'
const FALLBACK_EN_PHRASE = 'I have read, understood, and agree to the Sub2API Plus Deployment and Operation Compliance Commitment'

interface AdminComplianceState {
  status: AdminComplianceStatus | null
  loading: boolean
  submitting: boolean
  initialized: boolean
  forceVisible: boolean
  fetchStatus(): Promise<AdminComplianceStatus>
  accept(phrase: string): Promise<AdminComplianceStatus>
  requireAcknowledgement(partialStatus?: Partial<AdminComplianceStatus>): void
  reset(): void
}

let stateVersion = 0

export const adminComplianceRequired = (state: Pick<AdminComplianceState, 'status'>): boolean => state.status?.required === true
export const adminComplianceShouldShow = (state: Pick<AdminComplianceState, 'status' | 'forceVisible'>): boolean =>
  adminComplianceRequired(state) || state.forceVisible
export function adminComplianceExpectedPhrase(state: Pick<AdminComplianceState, 'status'>): string {
  if (getLocale() === 'zh') return state.status?.ack_phrase_zh || FALLBACK_ZH_PHRASE
  return state.status?.ack_phrase_en || FALLBACK_EN_PHRASE
}

export const useAdminComplianceStore = create<AdminComplianceState>((set, get) => ({
  status: null,
  loading: false,
  submitting: false,
  initialized: false,
  forceVisible: false,
  async fetchStatus() {
    const version = stateVersion
    set({ loading: true })
    try {
      const next = await adminComplianceAPI.getStatus()
      if (version !== stateVersion) return next
      set({ status: next, initialized: true, forceVisible: next.required })
      return next
    } finally {
      if (version === stateVersion) set({ loading: false })
    }
  },
  async accept(phrase) {
    const version = stateVersion
    set({ submitting: true })
    try {
      const next = await adminComplianceAPI.accept({ phrase, language: getLocale() })
      if (version !== stateVersion) return next
      set({ status: next, forceVisible: next.required })
      return next
    } finally {
      if (version === stateVersion) set({ submitting: false })
    }
  },
  requireAcknowledgement(partial) {
    stateVersion += 1
    const current = get().status
    set({
      status: {
        required: true,
        version: partial?.version || current?.version || 'v2026.07.25-plus.1',
        document_path_zh: partial?.document_path_zh || current?.document_path_zh || 'docs/legal/admin-compliance.zh.md',
        document_path_en: partial?.document_path_en || current?.document_path_en || 'docs/legal/admin-compliance.en.md',
        document_url_zh: partial?.document_url_zh || current?.document_url_zh || 'https://github.com/luckykuang/sub2api-plus/blob/main/docs/legal/admin-compliance.zh.md',
        document_url_en: partial?.document_url_en || current?.document_url_en || 'https://github.com/luckykuang/sub2api-plus/blob/main/docs/legal/admin-compliance.en.md',
        ack_phrase_zh: partial?.ack_phrase_zh || current?.ack_phrase_zh || FALLBACK_ZH_PHRASE,
        ack_phrase_en: partial?.ack_phrase_en || current?.ack_phrase_en || FALLBACK_EN_PHRASE,
        acknowledgement: current?.acknowledgement,
      },
      initialized: true, loading: false, submitting: false,
      forceVisible: true,
    })
  },
  reset() {
    stateVersion += 1
    set({ status: null, loading: false, submitting: false, initialized: false, forceVisible: false })
  },
}))
