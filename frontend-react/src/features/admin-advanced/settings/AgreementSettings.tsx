import { useTranslation } from 'react-i18next'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { Icon } from '@/components/common/Icon'
import { Toggle } from '@/components/common/Toggle'
import type { LoginAgreementDocument } from '@/types'
import { agreementSlug, type SettingsEditorProps } from '../settingsModel'

export default function AgreementSettings({ draft, edit }: SettingsEditorProps) {
  const { t } = useTranslation()
  const text = (key: string) => t('admin.settings.agreementEditor.' + key)
  const enabled = !!draft.login_agreement_enabled
  const mode = draft.login_agreement_mode === 'checkbox' ? 'checkbox' : 'modal'
  const documents = draft.login_agreement_documents ?? []
  const update = (login_agreement_documents: LoginAgreementDocument[]) => edit({ login_agreement_documents })
  const icons = ['document', 'shield', 'globe', 'cog'] as const
  return <section className="card workspace-shell">
    <div className="border-b border-[var(--surface-edge)] px-6 py-4">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{text('title')}</h2>
          <p className="mt-1 text-sm surface-muted">{text('description')}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm surface-muted">{text(enabled ? 'enabled' : 'disabled')}</span>
          <Toggle aria-label={text('title')} modelValue={enabled} onChange={login_agreement_enabled => edit({ login_agreement_enabled })} />
        </div>
      </div>
    </div>
    <div className="space-y-6 p-6">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_220px]">
        <div>
          <span className="mb-2 block text-sm font-medium surface-muted">{text('mode')}</span>
          <div className="grid grid-cols-2 gap-2 rounded-lg surface-inset p-1">
            {(['modal', 'checkbox'] as const).map(value => <button key={value} type="button" aria-pressed={mode === value}
              className={'inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition surface-control ' +
                (mode === value ? 'surface-field text-primary-700 shadow-sm dark:text-primary-300' : 'text-gray-600 hover:text-gray-900 dark:text-dark-300 dark:hover:text-white')}
              onClick={() => edit({ login_agreement_mode: value })}>
              <Icon name={value === 'modal' ? 'shield' : 'checkCircle'} />{text(value)}
            </button>)}
          </div>
          <p className="mt-1.5 text-xs surface-muted">{text(mode + 'Hint')}</p>
        </div>
        <div>
          <span className="mb-2 block text-sm font-medium surface-muted">{text('date')}</span>
          <DateTimePicker aria-label={text('date')} value={draft.login_agreement_updated_at} type="date" className="input"
            onChange={login_agreement_updated_at => edit({ login_agreement_updated_at })} />
          <p className="mt-1.5 text-xs surface-muted">{text('dateHint')}</p>
        </div>
      </div>
      <div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-medium text-gray-900 dark:text-white">{text('documents')}</h3>
            <p className="mt-1 text-xs surface-muted">{text('documentsHint')}</p>
          </div>
          <button type="button" className="btn btn-primary btn-sm inline-flex items-center gap-1.5"
            onClick={() => update([...documents, { id: 'custom-' + Date.now().toString(36), title: '', content_md: '' }])}>
            <Icon name="plus" />{text('add')}
          </button>
        </div>
        <div className="mt-4 space-y-3">
          {documents.map((doc, index) => {
            const patch = (fields: Partial<LoginAgreementDocument>) => update(documents.map((row, i) => index === i ? { ...row, ...fields } : row))
            return <div key={index} className="rounded-lg border border-[var(--surface-edge)] surface-inset p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-md surface-inset surface-muted"><Icon name={icons[index] ?? 'document'} /></span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-gray-900 dark:text-white">{doc.title || text('untitled')}</p>
                    <p className="truncate text-xs surface-muted">/legal/{agreementSlug(doc, index)}</p>
                  </div>
                </div>
                <button type="button" aria-label={t('common.remove') + ' ' + (doc.title || index + 1)}
                  className="rounded-md p-2 text-red-400 transition hover:bg-red-50/25 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-red-900/20 surface-control"
                  disabled={enabled && documents.length <= 1} onClick={() => update(documents.filter((_, i) => index !== i))}><Icon name="trash" /></button>
              </div>
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <label>
                  <span className="mb-1 block text-xs font-medium surface-muted">{text('name')}</span>
                  <input value={doc.title ?? ''} type="text" className="input text-sm" placeholder={text('namePlaceholder')} onChange={event => patch({ title: event.target.value })} />
                </label>
                <div>
                  <label htmlFor={'agreement-slug-' + index} className="mb-1 block text-xs font-medium surface-muted">{text('slug')}</label>
                  <div className="flex overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-inset focus-within:border-primary-500 focus-within:ring-1 focus-within:ring-primary-500">
                    <span className="inline-flex flex-shrink-0 items-center border-r border-[var(--surface-edge)] surface-inset px-3 text-sm surface-muted">/legal/</span>
                    <input id={'agreement-slug-' + index} value={doc.id ?? ''} type="text" placeholder="usage-policy" onChange={event => patch({ id: event.target.value })}
                      className="min-w-0 flex-1 border-0 bg-transparent px-3 py-2 text-sm text-gray-900 outline-none placeholder:text-gray-400 focus:ring-0 dark:text-white dark:placeholder:text-dark-500" />
                  </div>
                </div>
              </div>
              <div className="mt-3">
                <label htmlFor={'agreement-content-' + index} className="mb-1 block text-xs font-medium surface-muted">{text('content')}</label>
                <textarea id={'agreement-content-' + index} value={doc.content_md ?? ''} rows={8} className="input font-mono text-sm" placeholder={text('contentPlaceholder')} onChange={event => patch({ content_md: event.target.value })} />
              </div>
            </div>
          })}
        </div>
      </div>
    </div>
  </section>
}
