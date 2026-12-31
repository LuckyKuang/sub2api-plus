/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import type { ApiKey } from '@/types'
import { adminSupportContext } from '@/utils/adminSupportContext'
import { useSignal } from '@/lib/useSignal'
import {
  KEY_TEST_TIMEOUT_MS,
  KEY_TEST_IMAGE_TIMEOUT_MS,
  KEY_TEST_PROMPT,
  accessPathForKey,
  buildCandidates,
  buildTestRequest,
  classifyFailure,
  extractOutputText,
  extractOutputImages,
  fetchNativeAccess,
  hasErrorEnvelope,
  isSupportedTestEndpoint,
  isImageTestCandidate,
  type KeyTestFailureReason,
  type KeyTestProtocol,
  type KeyTestRequest,
  type TestCandidate,
  requestIdFromPayload,
} from '@/api/keyTest'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'
import { Select } from '@/components/common/Select'
import TextArea from '@/components/common/TextArea'

type BlockedReason = 'readonly' | 'disabled' | 'expired' | 'quota' | 'ungrouped' | 'dedicatedClient' | 'conversionEndpoint'

type TestResult =
  | { status: 'success'; model: string; latencyMs: number; requestId: string; text: string; images: string[] }
  | { status: 'failure'; model: string; reason: KeyTestFailureReason; requestId: string }

interface Props {
  show: boolean
  apiKey: ApiKey | null
  baseUrl?: string

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

function readRequestId(response: Response, payload: unknown): string {
  const header = (response.headers.get('X-Request-ID') || response.headers.get('X-Request-Id') || '').trim()
  return (header || requestIdFromPayload(payload)).slice(0, 128)
}

function parseJson(text: string): unknown {
  if (!text.trim()) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

export default function KeyTestModal(props: Props) {
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t
  const supportContext = useSignal(adminSupportContext)

  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [candidates, setCandidates] = useState<TestCandidate[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [prompt, setPrompt] = useState(KEY_TEST_PROMPT)
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<TestResult | null>(null)

  const loadSequence = useRef(0)
  const testSequence = useRef(0)
  const loadController = useRef<AbortController | null>(null)
  const testController = useRef<AbortController | null>(null)
  const testingRef = useRef(testing)
  testingRef.current = testing

  const isReadOnly = supportContext !== null
  const mode = props.apiKey?.group_binding_mode || 'single'
  const isAggregate = mode === 'all' || mode === 'custom'
  const isComposite = props.apiKey?.group?.platform === 'composite'
  const conversionRequested = isComposite && !!props.apiKey?.conversion_enabled
  const defaultEndpoint = props.apiKey?.default_endpoint || ''
  const conversionEndpoint = conversionRequested && isSupportedTestEndpoint(defaultEndpoint) ? defaultEndpoint : ''
  const pathPrefix = isAggregate || isComposite ? '' : props.apiKey?.group?.platform === 'antigravity' ? '/antigravity' : ''

  const statusText = props.apiKey ? t(`keys.status.${props.apiKey.status}`) : ''
  const scopeText = (() => {
    const key = props.apiKey
    if (!key) return ''
    if (isAggregate) {
      return mode === 'all'
        ? t('keys.testModal.scopeAll')
        : t('keys.testModal.scopeCustom', { count: key.aggregate_group_ids?.length || 0 })
    }
    if (key.group_id == null) return t('keys.testModal.scopeUngrouped')
    return t('keys.testModal.scopeSingle', { name: key.group?.name || `#${key.group_id}` })
  })()

  const blockedReason: BlockedReason | '' = (() => {
    const key = props.apiKey
    if (!key) return ''
    if (isReadOnly) return 'readonly'
    if (key.status === 'inactive' || key.status === 'disabled') return 'disabled'
    if (key.status === 'expired') return 'expired'
    if (key.status === 'quota_exhausted') return 'quota'
    if (key.expires_at && Number.isFinite(Date.parse(key.expires_at)) && Date.parse(key.expires_at) <= Date.now()) return 'expired'
    if (key.quota > 0 && key.quota_used >= key.quota) return 'quota'
    if (!isAggregate && key.group_id == null) return 'ungrouped'
    if (!isAggregate && key.group?.claude_code_only) return 'dedicatedClient'
    if (conversionRequested && !conversionEndpoint) return 'conversionEndpoint'
    return ''
  })()

  const blockedMessages: Record<BlockedReason, string> = {
    readonly: t('keys.testModal.blocked.readonly'),
    disabled: t('keys.testModal.blocked.disabled'),
    expired: t('keys.testModal.blocked.expired'),
    quota: t('keys.testModal.blocked.quota'),
    ungrouped: t('keys.testModal.blocked.ungrouped'),
    dedicatedClient: t('keys.testModal.blocked.dedicatedClient'),
    conversionEndpoint: t('keys.testModal.blocked.conversionEndpoint'),
  }
  const blockedText = blockedReason ? blockedMessages[blockedReason] : ''

  const selectedCandidate = candidates.find(candidate => candidate.id === selectedId) || null
  const isImageTest = !!selectedCandidate && isImageTestCandidate(selectedCandidate)
  const selectedEndpointPath = selectedCandidate
    ? `${selectedCandidate.pathPrefix}${selectedCandidate.endpoint}`
    : ''
  const noCapabilityText = isAggregate && mode === 'custom' && !props.apiKey?.aggregate_group_ids?.length
    ? t('keys.testModal.emptyScope')
    : t('keys.testModal.noCapability')

  const protocolLabels: Record<KeyTestProtocol, string> = {
    responses: t('keys.testModal.protocol.responses'),
    chat: t('keys.testModal.protocol.chat'),
    messages: t('keys.testModal.protocol.messages'),
    gemini: t('keys.testModal.protocol.gemini'),
    images: t('keys.testModal.protocol.images'),
  }
  function protocolLabel(protocol: KeyTestProtocol): string {
    return protocolLabels[protocol]
  }

  const modelOptions = candidates.map(candidate => ({
    value: candidate.id,
    label: candidate.model,
    description: protocolLabel(candidate.protocol),
  }))
  const showCostHint = !blockedReason && !loading && !loadError && candidates.length > 0
  const canStart = !!(
    props.show &&
    props.apiKey &&
    selectedCandidate &&
    prompt.trim() &&
    !blockedReason &&
    !loading &&
    !loadError &&
    !testing
  )

  const failureMessages: Record<KeyTestFailureReason, string> = {
    auth: t('keys.testModal.failure.auth'),
    access: t('keys.testModal.failure.access'),
    quota: t('keys.testModal.failure.quota'),
    rate: t('keys.testModal.failure.rate'),
    model: t('keys.testModal.failure.model'),
    upstream: t('keys.testModal.failure.upstream'),
    invalidRequest: t('keys.testModal.failure.invalidRequest'),
    policy: t('keys.testModal.failure.policy'),
    clientRestriction: t('keys.testModal.failure.clientRestriction'),
    network: t('keys.testModal.failure.network'),
    timeout: t('keys.testModal.failure.timeout'),
    noText: t('keys.testModal.failure.noText'),
    noImage: t('keys.testModal.failure.noImage'),
    unknown: t('keys.testModal.failure.unknown'),
  }
  const failureText = result?.status === 'failure' ? failureMessages[result.reason] : ''

  function clearLoad() {
    loadSequence.current += 1
    loadController.current?.abort()
    loadController.current = null
    setLoading(false)
  }

  function clearTest() {
    testSequence.current += 1
    testController.current?.abort()
    testController.current = null
    setTesting(false)
  }

  function reset() {
    clearLoad()
    clearTest()
    setCandidates([])
    setSelectedId('')
    setPrompt(KEY_TEST_PROMPT)
    setLoadError(false)
    setResult(null)
  }

  async function loadCandidates() {
    const key = props.apiKey
    const path = key ? accessPathForKey(key) : null
    setCandidates([])
    setSelectedId('')
    setResult(null)
    setLoadError(false)
    if (!key || !path || blockedReason) return

    const sequence = ++loadSequence.current
    loadController.current?.abort()
    const controller = new AbortController()
    loadController.current = controller
    setLoading(true)
    try {
      const payload = await fetchNativeAccess(path, controller.signal)
      if (sequence !== loadSequence.current || controller.signal.aborted) return
      const next = buildCandidates(payload.models, { conversionEndpoint, pathPrefix })
      setCandidates(next)
      setSelectedId(next[0]?.id || '')
    } catch {
      if (sequence !== loadSequence.current || controller.signal.aborted) return
      setLoadError(true)
    } finally {
      if (sequence === loadSequence.current) {
        setLoading(false)
        if (loadController.current === controller) loadController.current = null
      }
    }
  }

  function fail(model: string, reason: KeyTestFailureReason, requestId = '') {
    setResult({ status: 'failure', model, reason, requestId })
  }

  function handleImageError(image: string) {
    if (result?.status !== 'success' || !result.images.includes(image)) return
    const images = result.images.filter(source => source !== image)
    if (!images.length) fail(result.model, 'noImage', result.requestId)
    else setResult({ ...result, images })
  }

  async function startTest() {
    if (!canStart || !props.apiKey || !selectedCandidate) return
    const key = props.apiKey
    const candidate = selectedCandidate
    const expectsImage = isImageTestCandidate(candidate)
    const noOutputReason = expectsImage ? 'noImage' : 'noText'
    const sequence = ++testSequence.current
    testController.current?.abort()
    const controller = new AbortController()
    testController.current = controller
    setTesting(true)
    setResult(null)
    let timedOut = false
    let headerRequestId = ''
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, expectsImage ? KEY_TEST_IMAGE_TIMEOUT_MS : KEY_TEST_TIMEOUT_MS)
    const startedAt = now()
    let request: KeyTestRequest
    try {
      request = buildTestRequest(props.baseUrl ?? '', key.key, candidate, prompt.trim())
    } catch {
      clearTimeout(timer)
      setTesting(false)
      fail(candidate.model, 'unknown')
      return
    }

    try {
      const response = await fetch(request.url, {
        method: 'POST',
        headers: request.headers,
        body: request.body,
        signal: controller.signal,
        credentials: 'omit',
        cache: 'no-store',
      })
      headerRequestId = readRequestId(response, null)
      const text = await response.text()
      if (sequence !== testSequence.current) return
      if (controller.signal.aborted) {
        if (timedOut) fail(candidate.model, 'timeout', headerRequestId)
        return
      }
      const payload = parseJson(text)
      const latencyMs = Math.round(now() - startedAt)
      const requestId = readRequestId(response, payload)

      if (!response.ok) {
        fail(candidate.model, classifyFailure(response.status, payload), requestId)
        return
      }
      if (hasErrorEnvelope(payload)) {
        const reason = classifyFailure(response.status, payload)
        fail(candidate.model, reason === 'unknown' ? noOutputReason : reason, requestId)
        return
      }
      const output = extractOutputText(candidate.protocol, payload)
      const images = extractOutputImages(candidate.protocol, payload)
      if (expectsImage ? !images.length : !output.trim() && !images.length) {
        fail(candidate.model, noOutputReason, requestId)
        return
      }
      setResult({ status: 'success', model: candidate.model, latencyMs, requestId, text: output, images })
    } catch {
      if (sequence !== testSequence.current) return
      if (controller.signal.aborted && !timedOut) return
      fail(candidate.model, timedOut ? 'timeout' : 'network', headerRequestId)
    } finally {
      clearTimeout(timer)
      if (sequence === testSequence.current) {
        setTesting(false)
        if (testController.current === controller) testController.current = null
      }
    }
  }

  const watchKey = JSON.stringify([props.show, props.apiKey?.id ?? 0, blockedReason])
  const previousWatchKey = useRef<string | null>(null)
  useEffect(() => {
    if (previousWatchKey.current === watchKey) return
    previousWatchKey.current = watchKey
    reset()
    if (props.show && props.apiKey && !blockedReason) void loadCandidates()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchKey])

  useEffect(() => {
    if (!testingRef.current) setResult(null)
    if (selectedCandidate && (!prompt.trim() || prompt === KEY_TEST_PROMPT || prompt === tRef.current('admin.accounts.imagePromptDefault'))) {
      setPrompt(isImageTest ? tRef.current('admin.accounts.imagePromptDefault') : KEY_TEST_PROMPT)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId])

  useEffect(() => {
    if (!testingRef.current) setResult(null)
  }, [prompt])

  useEffect(() => () => reset(), []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <BaseDialog open={props.show}
              title={t('keys.testModal.title')}
              width="normal"
              onClose={() => emit('close')}
              footer={<Fragment><div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  {showCostHint ? <p className="text-xs surface-muted" data-testid="key-test-cost-hint">{t('keys.testModal.costHint')}</p> : null}
                  <div className="flex justify-end gap-3">
                    <button className="btn btn-secondary" type="button" onClick={() => emit('close')}>{t('common.close')}</button>
                    <button className="btn btn-primary" type="button" data-testid="key-test-start" disabled={!canStart} onClick={startTest}>
                      <Icon className={cls(testing ? 'animate-spin' : '')} name={testing ? 'refresh' : 'play'} size="sm" />
                      {" "}
                      {testing ? t('keys.testModal.testing') : t('keys.testModal.start')}
                    </button>
                  </div>
                </div></Fragment>}>
              {props.apiKey ? <div className="space-y-4">
                  <div className="modal-section tone-indigo bg-linear-to-br from-indigo-500/[0.06] to-transparent" data-testid="key-test-summary">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-gray-900 dark:text-white">{props.apiKey.name}</p>
                        <p className="mt-1 text-xs surface-muted" data-testid="key-test-scope">{scopeText}</p>
                      </div>
                      <span className={cls("badge shrink-0 text-xs", props.apiKey.status === 'active' ? 'badge-success' : 'badge-gray')}>{statusText}</span>
                    </div>
                  </div>
                  {blockedReason ? <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50/[0.15] px-3 py-2 text-sm text-amber-800 dark:border-amber-600 dark:bg-amber-950/30 dark:text-amber-200"
                      role="alert"
                      data-testid="key-test-blocked">
                      <Icon className="mt-0.5 shrink-0" name="exclamationCircle" size="sm" />
                      <p>{blockedText}</p>
                    </div> : <Fragment>{loading ? <div className="flex items-center gap-2 text-sm surface-muted" data-testid="key-test-loading">
                          <Icon className="animate-spin" name="refresh" size="sm" />
                          <span>{t('keys.testModal.loading')}</span>
                        </div> : loadError ? <div className="space-y-2 rounded-lg border border-red-200 bg-red-50/[0.12] px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/20 dark:text-red-300"
                          role="alert"
                          data-testid="key-test-load-error">
                          <p>{t('keys.testModal.loadFailed')}</p>
                          <button className="btn btn-secondary btn-sm" type="button" data-testid="key-test-retry" onClick={loadCandidates}>{t('keys.testModal.retry')}</button>
                        </div> : !candidates.length ? <div className="rounded-lg border border-amber-300 bg-amber-50/[0.15] px-3 py-2 text-sm text-amber-800 dark:border-amber-600 dark:bg-amber-950/30 dark:text-amber-200"
                          role="alert"
                          data-testid="key-test-no-capability">{noCapabilityText}</div> : <Fragment><section className="modal-section tone-indigo bg-linear-to-br from-indigo-500/[0.06] to-transparent"><div>
                            <label className="input-label" htmlFor="key-test-model">{t('keys.testModal.model')}</label>
                            <Select id="key-test-model"
                              options={modelOptions}
                              disabled={testing}
                              placeholder={t('keys.testModal.modelPlaceholder')}
                              data-testid="key-test-model"
                              value={selectedId}
                              onChange={(v: any) => { setSelectedId(v) }} />
                            {selectedCandidate ? <p className="input-hint" data-testid="key-test-endpoint">
                                {t('keys.testModal.endpointHint', { protocol: protocolLabel(selectedCandidate.protocol), endpoint: selectedEndpointPath })}
                              </p> : null}
                          </div><TextArea id="key-test-prompt"
                            label={t('keys.testModal.prompt')}
                            hint={t(isImageTest ? 'keys.testModal.imagePromptHint' : 'keys.testModal.promptHint')}
                            disabled={testing}
                            rows={3}
                            data-testid="key-test-prompt"
                            modelValue={prompt}
                            onUpdateModelValue={(v: any) => { setPrompt(v) }} /></section>{result ? <div className={cls("rounded-lg border px-3 py-2 text-sm", result.status === 'success'
                    ? 'border-green-200 bg-green-50/[0.12] text-green-800 dark:border-green-900 dark:bg-green-950/20 dark:text-green-300'
                    : 'border-red-200 bg-red-50/[0.12] text-red-700 dark:border-red-900 dark:bg-red-950/20 dark:text-red-300')}
                              role="status"
                              data-testid="key-test-result">
                              <div className="flex items-center gap-2">
                                <Icon className="shrink-0" name={result.status === 'success' ? 'checkCircle' : 'xCircle'} size="sm" />
                                <p className="font-medium">
                                  {result.status === 'success' ? t('keys.testModal.passed') : t('keys.testModal.failed')}
                                </p>
                              </div>
                              {result.status === 'success' ? <p className="mt-1" data-testid="key-test-success-detail">
                                  {t('keys.testModal.successDetail', { model: result.model, ms: result.latencyMs })}
                                </p> : <p className="mt-1" data-testid="key-test-failure-reason">{failureText}</p>}
                              {result.status === 'failure' && result.requestId ? <p className="mt-1 break-all font-mono text-xs" data-testid="key-test-request-id">{t('keys.testModal.requestId', { id: result.requestId })}</p> : null}
                            </div> : null}{result?.status === 'success' ? <section className="modal-section tone-emerald bg-linear-to-br from-emerald-500/[0.06] to-transparent card-enter" aria-label={t('keys.testModal.response')}>
                              <h4 className="modal-section-title">{t('keys.testModal.response')}</h4>
                              {result.text ? <p className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words text-sm text-gray-700 dark:text-gray-200"
                                  data-testid="key-test-output-text">{result.text}</p> : null}
                              {result.images.length ? <div className={cls("grid gap-3", result.images.length > 1 ? 'sm:grid-cols-2' : '')}>
                                  {result.images.map((image, index) => (<div className="min-w-0" key={image}>
                                      <img className="mx-auto max-h-96 max-w-full rounded-lg object-contain"
                                        src={image}
                                        alt={t('keys.testModal.generatedImage', { index: index + 1 })}
                                        referrerPolicy="no-referrer"
                                        data-testid="key-test-output-image"
                                        onError={() => handleImageError(image)} />
                                    </div>))}
                                </div> : null}
                            </section> : null}</Fragment>}</Fragment>}
                </div> : null}
            </BaseDialog>
    </>
  )
}
