import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { Dialog } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'
import { Input } from '@/components/common/primitives'
import { adminComplianceExpectedPhrase, adminComplianceShouldShow, useAdminComplianceStore } from '@/stores/adminCompliance'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { getLocale } from '@/i18n'
import zhDocument from '../../../../docs/legal/admin-compliance.zh.md?raw'
import enDocument from '../../../../docs/legal/admin-compliance.en.md?raw'
import './AdminComplianceDialog.css'

export function AdminComplianceDialog() {
  const { t, i18n } = useTranslation()
  const status = useAdminComplianceStore(state => state.status)
  const submitting = useAdminComplianceStore(state => state.submitting)
  const shouldShow = useAdminComplianceStore(adminComplianceShouldShow)
  const expectedPhrase = useAdminComplianceStore(adminComplianceExpectedPhrase)
  const authenticated = useAuthStore(state => state.isAuthenticated)
  const isAdmin = useAuthStore(state => state.isAdmin)
  const [typedPhrase, setTypedPhrase] = useState('')
  const [attemptedSubmit, setAttemptedSubmit] = useState(false)
  const visible = authenticated && isAdmin && shouldShow
  const zh = getLocale() === 'zh'
  void i18n.language

  const canSubmit = typedPhrase.trim() === expectedPhrase
  const documentUrl = zh
    ? status?.document_url_zh || 'https://github.com/luckykuang/sub2api-plus/blob/main/docs/legal/admin-compliance.zh.md'
    : status?.document_url_en || 'https://github.com/luckykuang/sub2api-plus/blob/main/docs/legal/admin-compliance.en.md'
  const inputError = !attemptedSubmit || canSubmit ? '' : t('adminCompliance.inputMismatch')
  const renderedDocument = useMemo(() => DOMPurify.sanitize(marked.parse(zh ? zhDocument : enDocument, { async: false, breaks: true, gfm: true }) as string), [zh])

  useEffect(() => { setTypedPhrase(''); setAttemptedSubmit(false) }, [expectedPhrase, visible])

  async function submit(): Promise<void> {
    setAttemptedSubmit(true)
    if (!canSubmit || useAdminComplianceStore.getState().submitting) return
    const app = useAppStore.getState()
    try {
      const next = await useAdminComplianceStore.getState().accept(typedPhrase.trim())
      if (useAdminComplianceStore.getState().status === next && !next.required) {
        app.showSuccess(t('adminCompliance.accepted'))
        setTypedPhrase('')
        setAttemptedSubmit(false)
      }
    } catch (error) {
      app.showError((error as { message?: string })?.message || t('adminCompliance.acceptFailed'))
    }
  }

  async function logout(): Promise<void> {
    await useAuthStore.getState().logout()
    window.location.href = '/login'
  }

  return <Dialog open={visible} title={t('adminCompliance.title')} width="wide" closeOnEscape={false} closeOnClickOutside={false} showCloseButton={false} zIndex={80}
    className="admin-compliance-dialog" onClose={() => { /* The mandatory acknowledgement cannot be dismissed. */ }}
    footer={<div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
      <button type="button" className="btn btn-secondary" disabled={submitting} onClick={() => void logout()}>{t('adminCompliance.logout')}</button>
      <button type="button" className="btn btn-primary" disabled={!canSubmit || submitting} onClick={() => void submit()}>
        {submitting ? <span>{t('common.submitting')}</span> : <span>{t('adminCompliance.accept')}</span>}
      </button>
    </div>}>
    <div className="space-y-5">
      <div className="rounded-lg border border-amber-200 bg-amber-50/[0.15] p-4 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
        <div className="flex gap-3">
          <Icon name="exclamationTriangle" size="md" className="mt-0.5 flex-shrink-0" />
          <div className="space-y-2">
            <p className="font-semibold">{t('adminCompliance.blockingNotice')}</p>
            <p className="leading-6">{t('adminCompliance.riskNotice')}</p>
          </div>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_240px]">
        <section className="surface-subcard min-h-[320px] max-h-[46vh] overflow-y-auto p-5">
          <div className="legal-document-content" dangerouslySetInnerHTML={{ __html: renderedDocument }} />
        </section>

        <aside className="surface-subcard space-y-3 p-4 text-sm">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide surface-muted">{t('adminCompliance.version')}</p>
            <p className="mt-1 break-all font-mono text-gray-900 dark:text-white">{status?.version || 'v2026.07.25-plus.1'}</p>
          </div>
          <a href={documentUrl} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-2 text-primary-600 underline underline-offset-4 hover:text-primary-700 dark:text-primary-300 dark:hover:text-primary-200">
            <Icon name="externalLink" size="sm" />
            {t('adminCompliance.openDocument')}
          </a>
          <p className="leading-6 surface-muted">{t('adminCompliance.documentSource')}</p>
        </aside>
      </div>

      <div className="space-y-3">
        <label htmlFor="admin-compliance-phrase" className="block text-sm font-semibold text-gray-900 dark:text-white">{t('adminCompliance.inputLabel')}</label>
        <div className="surface-subcard px-3 py-2 font-mono text-sm text-gray-900 dark:text-dark-100">{expectedPhrase}</div>
        <Input id="admin-compliance-phrase" value={typedPhrase} onChange={setTypedPhrase} placeholder={t('adminCompliance.inputPlaceholder')}
          autoComplete="off" disabled={submitting} error={inputError}
          onKeyUp={event => { if (event.key === 'Enter') void submit() }} />
      </div>

      <p className="text-xs leading-5 surface-muted">{t('adminCompliance.legalNote')}</p>
    </div>
  </Dialog>
}
