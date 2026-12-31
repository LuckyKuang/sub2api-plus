import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/common/Icon'
import ImageUpload from '@/components/common/ImageUpload'
import { Select } from '@/components/common/Select'
import { Toggle } from '@/components/common/Toggle'
import type { CustomEndpoint, CustomMenuItem } from '@/types'
import type { SettingsEditorProps } from '../settingsModel'

const label = 'mb-2 block text-sm font-medium surface-muted'
const smallLabel = 'mb-1 block text-xs font-medium surface-muted'
const addButton = 'flex w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-[var(--surface-edge)] text-sm transition-colors hover:border-primary-400 hover:text-primary-600 dark:hover:border-primary-500 dark:hover:text-primary-400 surface-control surface-muted'
const removeButton = 'rounded p-1 text-red-400 hover:bg-red-50/25 hover:text-red-600 dark:hover:bg-red-900/20 surface-control'

function CustomEndpoints({ items, onChange }: { items: CustomEndpoint[]; onChange: (items: CustomEndpoint[]) => void }) {
  const { t } = useTranslation()
  const text = (key: string) => t('admin.settings.site.customEndpoints.' + key)
  const fields = [['name', 'name'], ['endpoint', 'endpointUrl'], ['description', 'descriptionLabel']] as const
  return <div>
    <h3 className={label}>{text('title')}</h3>
    <p className="mb-3 text-xs surface-muted">{text('description')}</p>
    <div className="space-y-3">
      {items.map((item, index) => <div key={index} className="surface-subcard p-4">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-sm font-medium surface-muted">{t('admin.settings.site.customEndpoints.itemLabel', { n: index + 1 })}</span>
          <button type="button" className={removeButton} aria-label={t('common.remove') + ' ' + (item.name || index + 1)}
            onClick={() => onChange(items.filter((_, i) => index !== i))}><Icon name="trash" strokeWidth={2} /></button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {fields.map(([field, key]) => <label key={field} className={field === 'description' ? 'sm:col-span-2' : ''}>
            <span className={smallLabel}>{text(key)}</span>
            <input type={field === 'endpoint' ? 'url' : 'text'} className={field === 'endpoint' ? 'input font-mono text-sm' : 'input text-sm'}
              value={item[field]} placeholder={text((field === 'description' ? field : key) + 'Placeholder')}
              onChange={event => onChange(items.map((row, i) => i === index ? { ...row, [field]: event.target.value } : row))} />
          </label>)}
        </div>
      </div>)}
    </div>
    <button type="button" className={addButton + ' mt-3 px-4 py-2.5'} onClick={() => onChange([...items, { name: '', endpoint: '', description: '' }])}>
      <Icon name="plus" strokeWidth={2} />{text('add')}
    </button>
  </div>
}

function CustomMenus({ items, onChange }: { items: CustomMenuItem[]; onChange: (items: CustomMenuItem[]) => void }) {
  const { t } = useTranslation()
  const text = (key: string) => t('admin.settings.customMenu.' + key)
  const order = (rows: CustomMenuItem[]) => onChange(rows.map((row, sort_order) => ({ ...row, sort_order })))
  function move(index: number, delta: number) {
    const next = [...items]
    next.splice(index + delta, 0, ...next.splice(index, 1))
    order(next)
  }
  return <section className="card workspace-shell">
    <div className="section-head">
      <div className="card-header-stack">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{text('title')}</h2>
        <p className="mt-1 text-sm surface-muted">{text('description')}</p>
      </div>
    </div>
    <div className="section-body space-y-4">
      {items.map((item, index) => {
        const patch = (fields: Partial<CustomMenuItem>) => onChange(items.map((row, i) => i === index ? { ...row, ...fields } : row))
        return <div key={item.id || 'new-' + index} className="surface-subcard p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-sm font-medium surface-muted">{t('admin.settings.customMenu.itemLabel', { n: index + 1 })}</span>
            <div className="flex items-center gap-2">
              {index > 0 && <button type="button" className="rounded p-1 hover:surface-hover hover:text-gray-600 surface-control surface-muted" title={text('moveUp')} onClick={() => move(index, -1)}><Icon name="chevronUp" strokeWidth={2} /></button>}
              {index < items.length - 1 && <button type="button" className="rounded p-1 hover:surface-hover hover:text-gray-600 surface-control surface-muted" title={text('moveDown')} onClick={() => move(index, 1)}><Icon name="chevronDown" strokeWidth={2} /></button>}
              <button type="button" className={removeButton} title={text('remove')} onClick={() => order(items.filter((_, i) => index !== i))}><Icon name="trash" strokeWidth={2} /></button>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label><span className={smallLabel}>{text('name')}</span>
              <input type="text" className="input text-sm" placeholder={text('namePlaceholder')} value={item.label} onChange={event => patch({ label: event.target.value })} />
            </label>
            <div><span className={smallLabel}>{text('visibility')}</span>
              <Select ariaLabel={text('visibility')} value={item.visibility} triggerClass="text-sm" searchable={false}
                options={[{ value: 'user', label: text('visibilityUser') }, { value: 'admin', label: text('visibilityAdmin') }]}
                onChange={value => patch({ visibility: value === 'admin' ? 'admin' : 'user' })} />
            </div>
            <label className="sm:col-span-2"><span className={smallLabel}>{text('url')}</span>
              <input type="url" className="input font-mono text-sm" placeholder={text('urlPlaceholder')} value={item.url} onChange={event => patch({ url: event.target.value })} />
            </label>
            <label className="flex items-center gap-2 sm:col-span-2">
              <input type="checkbox" data-testid="custom-menu-hide-open-button" checked={!!item.hide_open_button} onChange={event => patch({ hide_open_button: event.target.checked })} />
              <span className="text-sm surface-muted">{text('hideOpenButton')}</span>
            </label>
            <div className="sm:col-span-2"><span className={smallLabel}>{text('iconSvg')}</span>
              <ImageUpload value={item.icon_svg} onChange={icon_svg => patch({ icon_svg })} mode="svg" size="sm" uploadLabel={text('uploadSvg')} removeLabel={text('removeSvg')} />
            </div>
          </div>
        </div>
      })}
      <button type="button" className={addButton + ' py-3'} onClick={() => onChange([...items, { id: '', label: '', icon_svg: '', url: '', visibility: 'user', sort_order: items.length }])}>
        <Icon name="plus" strokeWidth={2} />{text('add')}
      </button>
    </div>
  </section>
}

export default function GeneralSettings({ draft, edit }: SettingsEditorProps) {
  const { t } = useTranslation()
  const text = (key: string) => t('admin.settings.site.' + key)
  const field = (name: string, key: string, type = 'text') => {
    const id = 'setting-' + name
    const title = text(key)
    const value = draft[name]
    const options = name === 'table_page_size_options'
    const number = type === 'number'
    const props = {
      id, value: Array.isArray(value) ? value.join(', ') : String(value ?? (options ? '10, 20, 50, 100' : number ? 20 : '')),
      placeholder: number ? undefined : text(key + 'Placeholder'),
      className: number ? 'input w-40' : (options || type !== 'text' || name === 'api_base_url') ? 'input font-mono text-sm' : 'input',
    }
    return <div>
      <label className={label} htmlFor={id}>{title === 'admin.settings.site.' + key ? name : title}</label>
      {type === 'textarea' ? <textarea {...props} rows={6} onChange={event => edit({ [name]: event.target.value })} />
        : <input {...props} type={type} {...(number ? { min: 5, max: 1000, step: 1 } : {})} onChange={event => edit({ [name]: event.target.value })} />}
      <p className="mt-1.5 text-xs surface-muted">{text(key + 'Hint')}</p>
      {type === 'textarea' && <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">{text('homeContentIframeWarning')}</p>}
    </div>
  }
  return <>
    <section className="card workspace-shell">
      <div className="section-head">
        <div className="card-header-stack">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{text('title')}</h2>
          <p className="mt-1 text-sm surface-muted">{text('description')}</p>
        </div>
      </div>
      <div className="section-body space-y-6">
        <div className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50/[0.15] p-4 dark:border-amber-800 dark:bg-amber-900/20">
          <div>
            <h3 className="text-sm font-medium text-gray-900 dark:text-white">{text('backendMode')}</h3>
            <p className="mt-1 text-xs surface-muted">{text('backendModeDescription')}</p>
          </div>
          <Toggle aria-label={text('backendMode')} modelValue={!!draft.backend_mode_enabled} onChange={backend_mode_enabled => edit({ backend_mode_enabled })} />
        </div>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {field('site_name', 'siteName')}
          {field('site_subtitle', 'siteSubtitle')}
        </div>
        {field('api_base_url', 'apiBaseUrl')}
        <div className="border-t border-[var(--surface-edge)] pt-4">
          <h3 className="text-sm font-medium text-gray-900 dark:text-white">{text('tablePreferencesTitle')}</h3>
          <p className="mt-1 text-xs surface-muted">{text('tablePreferencesDescription')}</p>
          <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-2">
            {field('table_default_page_size', 'tableDefaultPageSize', 'number')}
            {field('table_page_size_options', 'tablePageSizeOptions')}
          </div>
        </div>
        <CustomEndpoints items={draft.custom_endpoints ?? []} onChange={custom_endpoints => edit({ custom_endpoints })} />
        {field('contact_info', 'contactInfo')}
        {field('doc_url', 'docUrl', 'url')}
        <div><span className={label}>{text('siteLogo')}</span>
          <ImageUpload value={draft.site_logo ?? ''} onChange={site_logo => edit({ site_logo })} uploadLabel={text('uploadImage')} removeLabel={text('remove')} hint={text('logoHint')} />
        </div>
        {field('home_content', 'homeContent', 'textarea')}
        {([['compact_home_enabled', 'compactHome'], ['hide_ccs_import_button', 'hideCcsImportButton']] as const).map(([name, key]) =>
          <div key={name} className="flex items-center justify-between border-t border-[var(--surface-edge)] pt-4">
            <div>
              <span className="font-medium text-gray-900 dark:text-white">{text(key)}</span>
              <p className="text-sm surface-muted">{text(key + 'Hint')}</p>
            </div>
            <Toggle aria-label={text(key)} data-testid={key === 'compactHome' ? 'compact-home-toggle' : undefined}
              modelValue={!!draft[name]} onChange={value => edit({ [name]: value })} />
          </div>)}
      </div>
    </section>
    <CustomMenus items={draft.custom_menu_items ?? []} onChange={custom_menu_items => edit({ custom_menu_items })} />
  </>
}
