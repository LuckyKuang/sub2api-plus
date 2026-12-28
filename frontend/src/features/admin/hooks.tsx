import { useTranslation } from 'react-i18next'
import { getPersistedPageSize, setPersistedPageSize } from '@/composables/usePersistedPageSize'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { adminSupportContext, supportRequestGeneration, supportTransitioning } from '@/utils/adminSupportContext'
import { extractApiErrorMessage } from '@/utils/apiError'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { getLocale } from '@/i18n'
import { assertSupportGeneration } from './safety'

export function useAssistance() {
  const context = useSyncExternalStore(
    callback => adminSupportContext.subscribe(callback),
    () => adminSupportContext.value,
  )
  const transitioning = useSyncExternalStore(
    callback => supportTransitioning.subscribe(callback),
    () => supportTransitioning.value,
  )
  return { context, readOnly: !!context, transitioning }
}

export function adminQueryKey(key: readonly unknown[]) {
  return ['admin', useAuthStore.getState().user?.id ?? 'anonymous', getLocale(),
    adminSupportContext.value?.userId ?? 'self', supportRequestGeneration(), ...key] as const
}

// Capture the exact cache entry at click time. Rerenders and page changes must
// not redirect a failed mutation's rollback to another set of rows.
export function useAdminListCache(key: readonly unknown[]) {
  const client = useQueryClient()
  const scopedKey = adminQueryKey(key)
  const undo = useRef<(() => void) | null>(null)
  function replace<T>(next: T) {
    const previous = client.getQueryData<T>(scopedKey)
    if (previous === undefined) return
    const optimistic = client.setQueryData<T>(scopedKey, next)
    undo.current = () => {
      if (client.getQueryData(scopedKey) === optimistic) client.setQueryData(scopedKey, previous)
    }
  }
  function rollback() {
    undo.current?.()
    undo.current = null
  }
  const refresh = () => client.invalidateQueries({ queryKey: adminQueryKey(key.slice(0, 1)) })
  return { replace, rollback, refresh }
}

/** Queries started in assistance mode bind to the selected target and never render another target's response. */
export function useAdminQuery<T>(key: readonly unknown[], fn: (signal: AbortSignal) => Promise<T>, enabled = true): UseQueryResult<T, Error> {
  useAssistance()
  const generation = supportRequestGeneration()
  return useQuery<T, Error>({
    queryKey: adminQueryKey(key),
    queryFn: async ({ signal }) => {
      const result = await fn(signal)
      assertSupportGeneration(generation)
      return result
    },
    enabled,
    retry: false,
    staleTime: 10_000,
  })
}

export function useAdminMutation<T = unknown, V = void>(options: {
  mutate: (value: V) => Promise<T>
  onSuccess?: (result: T, value: V) => void | Promise<void>
  onError?: (error: Error, value: V) => void | Promise<void>
  successMessage?: string
}) {
  const { context, transitioning } = useAssistance()
  const toast = useAppStore(state => state.showToast)
  const generation = supportRequestGeneration()
  const [pendingGeneration, setPendingGeneration] = useState<number | null>(null)
  const mutation = useMutation<T, Error, V>({
    mutationFn: async value => {
      if (context || transitioning) throw new Error('This user assistance view is read-only.')
      const result = await options.mutate(value)
      assertSupportGeneration(generation)
      return result
    },
    onSuccess: (result, value) => {
      if (options.successMessage) toast('success', options.successMessage)
      return options.onSuccess?.(result, value)
    },
    onError: (error, value) => { toast('error', extractApiErrorMessage(error, 'Operation failed')); return options.onError?.(error, value) },
    onSettled: () => setPendingGeneration(null),
  })
  const mutate = useCallback((value: V) => {
    if (mutation.isPending && pendingGeneration === generation) return
    setPendingGeneration(generation)
    mutation.mutate(value)
  }, [generation, mutation, pendingGeneration])
  return { ...mutation, mutate, readOnly: !!context || transitioning }
}

export function usePageState(initialPage = 1) {
  const [page, setPage] = useState(initialPage)
  const [pageSize, setPageSize] = useState(() => getPersistedPageSize())
  const setPagination = useCallback((nextPage: number, nextSize: number) => {
    setPage(nextPage)
    setPageSize(nextSize)
    setPersistedPageSize(nextSize)
  }, [])
  return { page, pageSize, setPage, setPageSize, setPagination }
}

/** Ignore stale detail responses after the selection or assistance target changes. */
export function useLatestSelection(selection: string | number | null) {
  const sequence = useRef(0)
  const key = `${selection}:${supportRequestGeneration()}`
  useEffect(() => { sequence.current += 1 }, [key])
  return useCallback(<R,>(request: number, value: R): R | null => request === sequence.current ? value : null, [])
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

export function csvCell(value: unknown): string {
  const text = value == null ? '' : String(value)
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export function downloadCSV(filename: string, headers: string[], rows: unknown[][]): void {
  const content = [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n')
  downloadBlob(new Blob([content], { type: 'text/csv;charset=utf-8' }), filename)
}

export function JsonBlock({ value }: { value: unknown }) {
  return <pre className="max-h-96 overflow-auto rounded-lg surface-inset p-3 text-xs whitespace-pre-wrap break-words">{typeof value === 'string' ? value : JSON.stringify(value, null, 2)}</pre>
}

export function QueryError({ result }: { result: { error: Error | null; refetch: () => unknown; isLoading: boolean } }) {
  const { t } = useTranslation()
  if (result.isLoading) return <div className="p-6 text-sm surface-muted" role="status">Loading…</div>
  if (result.error) return <div role="alert" className="surface-card p-6"><p className="font-medium text-red-600">{result.error.message}</p><button className="btn btn-secondary btn-sm mt-3" onClick={() => result.refetch()}>{t('common.retry', { defaultValue: 'Retry' })}</button></div>
  return null
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return <label className="block space-y-1.5"><span className="input-label block">{label}</span>{children}{hint && <span className="input-hint block">{hint}</span>}</label>
}
