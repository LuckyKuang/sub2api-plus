/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useClipboard } from '@/hooks/useClipboard'
import { cls } from '@/utils/classNames'
import { apiClient } from '@/api/client'
import { Select } from '@/components/common/Select'

interface NativeModel { name: string; platform: string; endpoints: string[]; conversion_endpoints: string[]; group_ids?: number[] }

interface Props { conversionEnabled?: boolean; groupId: number | null; aggregateKeyId?: number; client: string; endpoint: string; baseUrl?: string; apiKey?: string; editable?: boolean
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function NativeAccessFields(props: Props) {
  const { t } = useTranslation()
  const { copyToClipboard } = useClipboard()
  const configured = props.conversionEnabled ?? false
  const editable = props.editable ?? true
  const baseUrl = props.baseUrl ?? ''
  const apiKey = props.apiKey ?? ''

  const propsRef = useRef(props)
  propsRef.current = props
  const tRef = useRef(t)
  tRef.current = t
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const [models, setModels] = useState<NativeModel[]>([])
  const [endpoints, setEndpoints] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [showValidation, setShowValidation] = useState(false)
  const controllerRef = useRef<AbortController | undefined>(undefined)

  const clients: Record<string, string[]> = {
    codex: ['/v1/responses'], claude: ['/v1/messages'], 'openai-sdk': ['/v1/responses', '/v1/chat/completions'],
    'anthropic-sdk': ['/v1/messages'], opencode: ['/v1/responses', '/v1/chat/completions', '/v1/messages'],
    custom: ['/v1/responses', '/v1/chat/completions', '/v1/messages'],
  }
  const names: Record<string, string> = { codex: 'Codex', claude: 'Claude Code', 'openai-sdk': 'OpenAI SDK', 'anthropic-sdk': 'Anthropic SDK', opencode: 'OpenCode' }
  const clientOptions = Object.keys(clients).map(value => ({ value, label: names[value] || t('nativeAccess.custom'), disabled: !(clients[value] ?? []).some(endpoint => endpoints.includes(endpoint)) }))
  const endpointOptions = endpoints.filter(value => (clients[props.client] || []).includes(value)).map(value => ({ value, label: `HTTP ${value}` }))
  const compatibleModels = models.filter(model => (model.conversion_endpoints ?? []).includes(props.endpoint))
  const root = (baseUrl || window.location.origin).replace(/\/(?:v1|v1beta)\/?$/, '').replace(/\/+$/, '')
  const sdkBase = props.endpoint === '/v1/messages' ? root : `${root}/v1`
  const modelName = compatibleModels[0]?.name || 'MODEL'
  const requestUrl = `${root}${props.endpoint}`
  const shellQuote = (value: string) => "'" + value.replace(/'/g, "'\"'\"'") + "'"
  const example = (() => {
    const key = apiKey || 'YOUR_API_KEY'
    const model = modelName
    if (props.client === 'codex') return `# config.toml\nmodel = ${JSON.stringify(model)}\nmodel_provider = "composite"\n[model_providers.composite]\nname = "Composite"\nbase_url = ${JSON.stringify(sdkBase)}\nwire_api = "responses"\nenv_key = "COMPOSITE_API_KEY"\n\n# COMPOSITE_API_KEY=${key}`
    if (props.client === 'claude') return JSON.stringify({ env: { ANTHROPIC_BASE_URL: sdkBase, ANTHROPIC_AUTH_TOKEN: key, ANTHROPIC_MODEL: model } }, null, 2)
    const body = props.endpoint === '/v1/responses' ? { model, input: 'Hello' } : props.endpoint === '/v1/messages' ? { model, max_tokens: 1024, messages: [{ role: 'user', content: 'Hello' }] } : { model, messages: [{ role: 'user', content: 'Hello' }] }
    const headers = props.endpoint === '/v1/messages' ? `-H ${shellQuote(`x-api-key: ${key}`)} \\\n  -H 'anthropic-version: 2023-06-01'` : `-H ${shellQuote(`Authorization: Bearer ${key}`)}`
    return `curl ${shellQuote(requestUrl)} \\\n  ${headers} \\\n  -H 'Content-Type: application/json' \\\n  --data ${shellQuote(JSON.stringify(body))}`
  })()
  const validSelection = !loading && !error && endpointOptions.some(option => option.value === props.endpoint) && compatibleModels.length > 0

  const accessUrl = props.aggregateKeyId ? `/keys/${props.aggregateKeyId}/native-access` : props.groupId ? `/groups/${props.groupId}/native-access` : ''

  useEffect(() => {
    const active = new AbortController()
    controllerRef.current?.abort()
    controllerRef.current = active
    setModels([])
    setEndpoints([])
    setError('')
    if (!accessUrl) {
      setLoading(false)
      return () => { active.abort() }
    }
    setLoading(true)
    void (async () => {
      try {
        const { data } = await apiClient.get<{ models: NativeModel[]; endpoints: string[]; conversion_endpoints: string[] }>(accessUrl, { signal: active.signal })
        if (active.signal.aborted) return
        if (!data || !Array.isArray(data.models) || !Array.isArray(data.conversion_endpoints)) throw new Error('Invalid capabilities response')
        setModels(data.models)
        setEndpoints(data.conversion_endpoints)
        const current = propsRef.current
        if ((current.conversionEnabled ?? false) && !current.endpoint && (current.editable ?? true)) {
          const client = current.client || 'custom'
          emit('update:client', client)
          const candidates = data.conversion_endpoints.filter(endpoint => clients[client]?.includes(endpoint))
          if (!candidates.includes(current.endpoint)) emit('update:endpoint', candidates[0] || '')
        }
      } catch {
        if (!active.signal.aborted) setError(tRef.current('nativeAccess.loadFailed'))
      } finally {
        if (controllerRef.current === active) setLoading(false)
      }
    })()
    return () => { active.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessUrl, emit])

  function toggleConversion(enabled: boolean) {
    emit('update:conversionEnabled', enabled)
    if (!enabled) { emit('update:client', ''); emit('update:endpoint', ''); return }
    setClient(props.client || 'custom')
  }
  function setClient(client: string) {
    emit('update:client', client)
    const candidates = endpoints.filter(endpoint => clients[client]?.includes(endpoint))
    if (!candidates.includes(props.endpoint)) emit('update:endpoint', candidates[0] || '')
  }

  useImperativeHandle((props as any).ref, () => ({
    validate: () => {
      setShowValidation(true)
      return !configured || validSelection
    },
  }), [configured, validSelection])

  return (
    <>
      <section className={cls("modal-section tone-indigo bg-linear-to-br from-indigo-500/[0.06] to-transparent", props.className)} data-testid="native-access">
        <p className="modal-section-title">{t('nativeAccess.title')}</p>
        <p className="input-hint">{t('nativeAccess.hint')}</p>
        {editable ? <label className="flex items-center gap-2 text-sm">
          <input className="checkbox"
            type="checkbox"
            data-testid="composite-conversion-toggle"
            checked={configured}
            onChange={($event: any) => toggleConversion(($event.target as HTMLInputElement).checked)} />
          {t('nativeAccess.enableConversion')}
        </label> : null}
        {!configured ? <p className="input-hint" data-testid="composite-native-mode">{t('nativeAccess.nativeMode')}</p> : null}
        {configured ? <Fragment><p className="input-hint">{t('nativeAccess.conversionHint')}</p><div className="grid gap-3 sm:grid-cols-2">
          <label>
            <span className="input-label">{t('nativeAccess.client')}</span>
            <Select value={props.client}
              options={clientOptions}
              disabled={!editable}
              onChange={($event: any) => setClient(String($event))} />
          </label>
          <label>
            <span className="input-label">{t('nativeAccess.endpoint')}</span>
            <Select value={props.endpoint}
              options={endpointOptions}
              disabled={loading || !editable}
              onChange={($event: any) => emit('update:endpoint', String($event))} />
          </label>
        </div>{error || (showValidation && !validSelection) ? <p className="text-sm text-red-600" role="alert">{error || t('nativeAccess.noConversion')}</p> : null}{props.endpoint ? <Fragment><dl className="space-y-2 text-sm">
          <div>
            <dt className="surface-muted">{t('nativeAccess.baseUrl')}</dt>
            <dd className="select-all break-all font-mono">{sdkBase}</dd>
          </div>
          <div>
            <dt className="surface-muted">{t('nativeAccess.requestUrl')}</dt>
            <dd className="select-all break-all font-mono">{requestUrl}</dd>
          </div>
        </dl><div className="flex flex-wrap gap-2">
          <button className="btn btn-secondary btn-sm" type="button" onClick={() => copyToClipboard(sdkBase)}>{t('nativeAccess.copyBase')}</button>
          {apiKey ? <button className="btn btn-secondary btn-sm" type="button" onClick={() => copyToClipboard(apiKey)}>{t('nativeAccess.copyKey')}</button> : null}
          <button className="btn btn-secondary btn-sm" type="button" onClick={() => copyToClipboard(example)}>{t('nativeAccess.copyExample')}</button>
        </div><p className="text-xs surface-muted">{t('nativeAccess.models')}</p><ul className="max-h-40 space-y-1 overflow-auto text-xs">
          {compatibleModels.map((model) => (<li key={`${model.platform}:${model.name}`}><span className="font-mono">{model.name}</span>{" · "}{model.platform}</li>))}
        </ul>{!loading && !compatibleModels.length ? <p className="text-xs surface-muted">{t('nativeAccess.noModels')}</p> : null}<pre className="max-h-64 overflow-auto rounded-lg surface-inset p-3 text-xs"><code>{example}</code></pre></Fragment> : null}</Fragment> : null}
        {loading ? <p className="text-xs surface-muted">{t('common.loading')}</p> : null}
        {!configured && error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
        {!configured && apiKey ? <button className="btn btn-secondary btn-sm" type="button" onClick={() => copyToClipboard(apiKey)}>{t('nativeAccess.copyKey')}</button> : null}
        {models.length ? <details className="text-xs" open={!configured}>
          <summary className="cursor-pointer">{t('nativeAccess.allModels')}</summary>
          <div className="mt-2 space-y-2">
            {models.map((model) => (<div key={`${model.platform}:${model.name}`}>
              <span className="font-mono">{model.name}</span>
              {" · "}
              {model.platform}
              <div className="break-all surface-muted">
                {model.endpoints.map(endpoint => `${root}${endpoint}`).join(' · ') || t('nativeAccess.noModels')}
              </div>
              {props.aggregateKeyId && model.group_ids?.length ? <div className="mt-1 space-y-1" data-testid="aggregate-native-groups">
                <p className="surface-muted">{t('keys.aggregateGroupHeaders')}</p>
                {model.group_ids.map((id) => (<code className="block select-all" key={id}>{"X-Composite-Group-ID: "}{id}</code>))}
              </div> : null}
            </div>))}
          </div>
        </details> : null}
      </section>
    </>
  )
}
