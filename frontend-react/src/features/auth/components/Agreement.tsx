import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PublicSettings } from '@/types'
import { useAppStore } from '@/stores/app'
import type { LoginAgreementPromptProps } from '@/components/auth/LoginAgreementPrompt'

export const AGREEMENT_KEY = 'sub2api_login_agreement_consent'

export function useAgreement(settings: PublicSettings | null, page: 'login' | 'register') {
  const { t } = useTranslation()
  const documents = useMemo(() => (settings?.login_agreement_documents || []).filter(doc => doc.title?.trim()), [settings])
  const enabled = settings?.login_agreement_enabled === true && documents.length > 0
  const mode = settings?.login_agreement_mode === 'checkbox' ? 'checkbox' : 'modal'
  const updatedAt = settings?.login_agreement_updated_at || ''
  const revision = settings?.login_agreement_revision || `${updatedAt}:${documents.map(doc => `${doc.id}:${doc.title}`).join('|')}`
  const [acceptedRevision, setAcceptedRevision] = useState('')
  const [visible, setVisible] = useState(false)
  const accepted = !enabled || acceptedRevision === revision
  useEffect(() => {
    let stored = false
    try { stored = JSON.parse(localStorage.getItem(AGREEMENT_KEY) || '{}').revision === revision } catch { /* invalid consent */ }
    setAcceptedRevision(stored ? revision : '')
    setVisible(enabled && !stored && mode === 'modal')
  }, [enabled, revision, mode])

  const prompt: LoginAgreementPromptProps = {
    accepted, documents, mode, updatedAt, visible,
    onAccept() {
      localStorage.setItem(AGREEMENT_KEY, JSON.stringify({ revision, accepted_at: new Date().toISOString() }))
      setAcceptedRevision(revision)
      setVisible(false)
    },
    onReject() {
      localStorage.removeItem(AGREEMENT_KEY)
      setAcceptedRevision('')
      setVisible(false)
      useAppStore.getState().showToast('warning', t(page === 'login' ? 'legal.loginAgreementPrompt.loginRejectedWarning' : 'legal.loginAgreementPrompt.registerRejectedWarning'))
    },
    onOpen() { setVisible(true) },
  }
  return { enabled, accepted, prompt }
}
