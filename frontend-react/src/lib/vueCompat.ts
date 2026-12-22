/* Minimal Vue-style reactive runtime used by transpiled SFC components.
 * It intentionally implements only the surface emitted by tools/frontend-migrate
 * (ref / computed / watch / lifecycle / tiny template helpers). */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import i18next from 'i18next'

const translate = (key: string, options?: unknown): string => {
  let params: unknown = options
  if (typeof options === 'number') params = { count: options }
  else if (Array.isArray(options)) params = { list: options }
  const value = i18next.t(key, params as never)
  return typeof value === 'string' ? value : String((params as Record<string, unknown> | undefined)?.defaultValue ?? key)
}
const getLocale = (): string => i18next.resolvedLanguage || i18next.language || 'zh'

interface Watcher {
  deps: Set<RefImpl<any>>
  run: () => boolean
  pending: boolean
}

interface SetupContext {
  uid: number
  alive: boolean
  mountedFlag: boolean
  dirty: boolean
  schedule: () => void
  mounted: Array<() => unknown>
  unmounted: Array<() => unknown>
  beforeUnmount: Array<() => unknown>
  watchers: Set<Watcher>
}

class RefImpl<T> {
  _v: T
  _subs = new Set<Watcher>()
  _ctx: SetupContext | null
  _proxyCache = new WeakMap<object, unknown>()
  constructor(value: T, ctx: SetupContext | null) {
    this._v = value
    this._ctx = ctx
  }
  _wrap(value: T): T {
    if (!isReactiveTarget(value)) return value
    const cached = this._proxyCache.get(value as object)
    if (cached) return cached as T
    return createReactive(value as object, this._ctx, this._subs, this._proxyCache) as T
  }
  get value(): T {
    if (activeWatcher) activeWatcher.deps.add(this)
    return this._wrap(this._v)
  }
  set value(next: T) {
    if (Object.is(this._v, next)) return
    this._v = next
    for (const watcher of [...this._subs]) scheduleWatcher(watcher)
    this._ctx?.schedule()
  }
}

let currentCtx: SetupContext | null = null
let activeWatcher: Watcher | null = null

function scheduleWatcher(watcher: Watcher) {
  watcher.pending = true
  queueMicrotask(() => {
    watcher.pending = false
    watcher.run()
  })
}

export function ref<T>(value: T): { value: T } {
  return new RefImpl(value, currentCtx) as unknown as { value: T }
}
export const shallowRef = ref

export function computed<T>(getterOrOptions: (() => T) | { get: () => T; set?: (value: T) => void }): { value: T } {
  const options = typeof getterOrOptions === 'function' ? { get: getterOrOptions } : getterOrOptions
  return {
    get value() { return options.get() },
    set value(next: T) { options.set?.(next) },
  }
}

function hasChanged(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return false
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length !== b.length || a.some((item, index) => hasChanged(item, b[index]))
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    try { return JSON.stringify(a) !== JSON.stringify(b) } catch { return true }
  }
  return true
}

export function watch(
  source: unknown,
  callback: (value: any, oldValue: any, onCleanup?: (fn: () => void) => void) => void,
  options?: { immediate?: boolean; deep?: boolean; flush?: 'pre' | 'post' | 'sync' },
) {
  const ctx = currentCtx
  if (!ctx) throw new Error('watch() must be called inside setup()')
  let cleanup: (() => void) | null = null
  const runCleanup = () => { const fn = cleanup; cleanup = null; try { fn?.() } catch { /* cleanup best effort */ } }
  ctx.unmounted.push(runCleanup)
  const invoke = (value: any, oldValue: any) => {
    runCleanup()
    const onCleanup = (fn: () => void) => { cleanup = fn }
    callback(value, oldValue, onCleanup)
  }
  const evaluate = (): any => {
    if (typeof source === 'function') return (source as () => any)()
    if (Array.isArray(source)) return source.map(item => typeof item === 'function' ? (item as () => any)() : (item && typeof item === 'object' && 'value' in item ? (item as { value: any }).value : item))
    if (source && typeof source === 'object' && 'value' in source) return (source as { value: any }).value
    return source
  }
  let oldValue: any
  let initialized = false
  const watcher: Watcher = {
    deps: new Set(),
    pending: false,
    run: () => {
      if (!ctx.alive) return false
      const previousDeps = watcher.deps
      watcher.deps = new Set()
      const previous = activeWatcher
      activeWatcher = watcher
      let value: any
      try { value = evaluate() } finally { activeWatcher = previous }
      for (const dep of previousDeps) if (!watcher.deps.has(dep)) dep._subs.delete(watcher)
      for (const dep of watcher.deps) dep._subs.add(watcher)
      if (!initialized) {
        initialized = true
        oldValue = value
        if (options?.immediate) invoke(value, Array.isArray(source) ? [] : undefined)
        return true
      }
      const changed = options?.deep ? hasChanged(value, oldValue) || true : hasChanged(value, oldValue)
      if (changed) {
        const previousValue = oldValue
        oldValue = value
        invoke(value, previousValue)
      }
      return true
    },
  }
  ctx.watchers.add(watcher)
  // Initial evaluation collects dependencies. Immediate callbacks run after deps are subscribed.
  const previousDeps = watcher.deps
  watcher.deps = new Set()
  const previous = activeWatcher
  activeWatcher = watcher
  let initialValue: any
  try { initialValue = evaluate() } finally { activeWatcher = previous }
  for (const dep of previousDeps) if (!watcher.deps.has(dep)) dep._subs.delete(watcher)
  for (const dep of watcher.deps) dep._subs.add(watcher)
  initialized = true
  oldValue = initialValue
  if (options?.immediate) invoke(initialValue, Array.isArray(source) ? [] : undefined)
}

export function reactive<T extends object>(target: T): T {
  if (!target || typeof target !== 'object' || reactiveProxies.has(target)) return target
  return createReactive(target, currentCtx, new Set()) as T
}

const reactiveProxyCache = new WeakMap<object, unknown>()
const reactiveProxies = new WeakSet<object>()

function isReactiveTarget(value: unknown): value is object {
  if (!value || typeof value !== 'object' || reactiveProxies.has(value)) return false
  if (Array.isArray(value) || value instanceof Map || value instanceof Set) return true
  return Object.prototype.toString.call(value) === '[object Object]'
}

function createReactive<T extends object>(target: T, ctx: SetupContext | null, subs: Set<Watcher>, cache: WeakMap<object, unknown> = reactiveProxyCache): T {
  const cached = cache.get(target)
  if (cached) return cached as T
  const notifications = () => {
    for (const watcher of [...subs]) scheduleWatcher(watcher)
    ctx?.schedule()
  }
  // Collections need their methods invoked on the raw target (internal slots).
  if (target instanceof Set || target instanceof Map) {
    const mutators = new Set(['add', 'delete', 'clear', 'set'])
    const proxy = new Proxy(target, {
      get(obj, key) {
        if (activeWatcher) activeWatcher.deps.add({ _subs: subs } as unknown as RefImpl<any>)
        const value = Reflect.get(obj, key, obj)
        if (typeof value === 'function') {
          return (...args: unknown[]) => {
            const result = (value as (...a: unknown[]) => unknown).apply(obj, args)
            if (mutators.has(String(key))) notifications()
            return result
          }
        }
        return value
      },
    })
    cache.set(target, proxy)
    reactiveProxies.add(proxy)
    return proxy as unknown as T
  }
  const nestedCache = new WeakMap<object, object>()
  const wrap = (value: object): object => {
    if (!isReactiveTarget(value)) return value
    let nested = nestedCache.get(value)
    if (!nested) {
      nested = createReactive(value, ctx, subs, cache)
      nestedCache.set(value, nested)
    }
    return nested
  }
  const proxy = new Proxy(target, {
    get(obj, key, receiver) {
      if (activeWatcher) {
        activeWatcher.deps.add({ _subs: subs } as unknown as RefImpl<any>)
      }
      const value = Reflect.get(obj, key, receiver)
      if (value && typeof value === 'object') return wrap(value)
      return value
    },
    set(obj, key, value, receiver) {
      const before = Reflect.get(obj, key, receiver)
      const ok = Reflect.set(obj, key, value, receiver)
      if (!Object.is(before, value)) notifications()
      return ok
    },
    deleteProperty(obj, key) {
      const had = Reflect.has(obj, key)
      const ok = Reflect.deleteProperty(obj, key)
      if (ok && had) notifications()
      return ok
    },
  })
  cache.set(target, proxy)
  reactiveProxies.add(proxy)
  return proxy as unknown as T
}

export function useI18n() {
  // Vue's `locale` is a ref<string>; expose `.value` plus string coercion so
  // both `locale.value` and accidental direct string use keep working.
  const locale = {
    get value() { return getLocale() },
    toString() { return getLocale() },
    valueOf() { return getLocale() },
  }
  return {
    t: (key: string, options?: unknown) => translate(key, options),
    te: (key: string) => i18next.exists(key),
    tm: (key: string) => {
      const resource = i18next.getResource(getLocale(), 'translation', key)
        ?? i18next.getResource('zh', 'translation', key)
        ?? i18next.getResource('en', 'translation', key)
      return resource && typeof resource === 'object' ? resource : {}
    },
    locale,
  }
}

let instanceUidSeq = 0
export function getCurrentInstance(): { uid: number } | null {
  return currentCtx ? { uid: currentCtx.uid } : null
}

export function useSetup<T extends Record<string, any>>(setupFn: (props: any) => T, props?: any): T {
  const storeRef = useRef<{ bindings: T; ctx: SetupContext; liveProps: { current: any }; prevProps: Record<string, unknown>; initialized: boolean } | null>(null)
  const [, forceRender] = useState(0)
  if (!storeRef.current) {
    const ctx: SetupContext = {
      uid: ++instanceUidSeq,
      alive: true,
      mountedFlag: false,
      dirty: false,
      schedule: () => {
        if (!ctx.alive) return
        if (!ctx.mountedFlag) { ctx.dirty = true; return }
        forceRender(value => value + 1)
      },
      mounted: [],
      unmounted: [],
      beforeUnmount: [],
      watchers: new Set(),
    }
    const liveProps = { current: props }
    const propsProxy = new Proxy({}, {
      get(_target, key) {
        const source = liveProps.current || {}
        const value = Reflect.get(source, key)
        return typeof value === 'function' ? value.bind(source) : value
      },
      has(_target, key) { return key in (liveProps.current || {}) },
      ownKeys() { return Reflect.ownKeys(liveProps.current || {}) },
      getOwnPropertyDescriptor(_target, key) {
        const source = liveProps.current || {}
        const descriptor = Reflect.getOwnPropertyDescriptor(source, key)
        return descriptor ? { ...descriptor, configurable: true } : undefined
      },
    })
    const previousCtx = currentCtx
    const previousWatcher = activeWatcher
    currentCtx = ctx
    activeWatcher = null
    let bindings: T
    try {
      bindings = setupFn(propsProxy)
    } finally {
      currentCtx = previousCtx
      activeWatcher = previousWatcher
    }

    const languageChanged = () => {
      for (const watcher of ctx.watchers) scheduleWatcher(watcher)
      ctx.schedule()
    }
    i18next.on?.('languageChanged' as any, languageChanged)
    ctx.unmounted.push(() => i18next.off?.('languageChanged' as any, languageChanged))
    const prevProps: Record<string, unknown> = { ...(props || {}) }
    storeRef.current = { bindings, ctx, liveProps, prevProps, initialized: true }
  }
  const store = storeRef.current
  store.liveProps.current = props
  // Watchers read plain props through the live proxy; re-evaluate them only
  // when an incoming prop actually changed (Vue's dependency-triggered watch).
  const nextProps = (props || {}) as Record<string, unknown>
  let propsChanged = false
  for (const key of new Set([...Object.keys(store.prevProps), ...Object.keys(nextProps)])) {
    if (!Object.is(store.prevProps[key], nextProps[key])) { propsChanged = true; break }
  }
  if (propsChanged) {
    store.prevProps = { ...nextProps }
    for (const watcher of store.ctx.watchers) scheduleWatcher(watcher)
  }

  useEffect(() => {
    const ctx = store.ctx
    ctx.alive = true
    ctx.mountedFlag = false
    let cancelled = false
    // Defer mount hooks by one microtask so React StrictMode's synchronous
    // setup→cleanup→setup cycle only runs them once (prevents wedging guards
    // like `if (busy) return` in refresh-on-mount components).
    const activate = () => {
      if (cancelled || !ctx.alive) return
      ctx.mountedFlag = true
      if (ctx.dirty) { ctx.dirty = false; ctx.schedule() }
      for (const hook of ctx.mounted) {
        try {
          const result = hook()
          if (result && typeof (result as Promise<unknown>).then === 'function') (result as Promise<unknown>).catch(() => { /* surfaced by the hook */ })
        } catch (error) { console.error('[vueCompat] onMounted hook failed:', error) }
      }
    }
    Promise.resolve().then(activate)
    return () => {
      cancelled = true
      ctx.alive = false
      ctx.mountedFlag = false
      // React StrictMode runs effect cleanup immediately before re-running setup.
      // Defer unmount hooks so that simulated cleanup does not permanently mark
      // shared flags (e.g. `disposed = true`) on a component that stays mounted.
      window.setTimeout(() => {
        if (ctx.alive) return
        for (const hook of ctx.beforeUnmount) { try { hook() } catch (error) { console.error(error) } }
        for (const hook of ctx.unmounted) { try { hook() } catch (error) { console.error(error) } }
      }, 0)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return store.bindings
}

export function onMounted(fn: () => unknown) { currentCtx?.mounted.push(fn) }
export function onUnmounted(fn: () => unknown) { currentCtx?.unmounted.push(fn) }
export function onBeforeUnmount(fn: () => unknown) { currentCtx?.beforeUnmount.push(fn) }
export function onScopeDispose(fn: () => unknown) { currentCtx?.unmounted.push(fn) }
export function getCurrentScope() { return currentCtx }
export function nextTick(fn?: () => void): Promise<void> {
  return Promise.resolve().then(() => { fn?.() })
}
export function toRaw<T>(value: T): T { return value }
export function useTemplateRef<T = any>(_name: string) { return ref<T | null>(null) }

export function withDefaults<T extends Record<string, any>, D extends Partial<{ [K in keyof T]: T[K] | (() => T[K]) }>>(raw: T | undefined, defaults: D): T & Required<Pick<T, Extract<keyof D, keyof T>>> {
  const source = (raw || {}) as T
  const resolved: Record<string, unknown> = {}
  for (const key of Object.keys(defaults)) {
    const value = (defaults as Record<string, unknown>)[key]
    resolved[key] = typeof value === 'function' && !/^on[A-Z]/.test(key) ? (value as () => unknown)() : value
  }
  return new Proxy({} as T & Required<Pick<T, Extract<keyof D, keyof T>>>, {
    get(_target, key) {
      const value = Reflect.get(source, key)
      if (value !== undefined) return value
      return resolved[String(key)]
    },
    set(_target, key, value) { return Reflect.set(source, key, value) },
    has(_target, key) { return key in source || String(key) in resolved },
    ownKeys() { return Array.from(new Set([...Reflect.ownKeys(source), ...Object.keys(resolved)])) },
    getOwnPropertyDescriptor(_target, key) {
      const descriptor = Reflect.getOwnPropertyDescriptor(source, key)
      if (descriptor) return { ...descriptor, configurable: true }
      if (String(key) in resolved) return { value: resolved[String(key)], enumerable: true, configurable: true, writable: true }
      return undefined
    },
  })
}

export function cls(...args: unknown[]): string {
  const out: string[] = []
  const visit = (value: unknown) => {
    if (!value) return
    if (typeof value === 'string') { out.push(value); return }
    if (Array.isArray(value)) { value.forEach(visit); return }
    if (typeof value === 'object') {
      for (const [key, enabled] of Object.entries(value as Record<string, unknown>)) if (enabled) out.push(key)
    }
  }
  args.forEach(visit)
  return out.join(' ')
}

export function sty(...values: unknown[]): any {
  const out: Record<string, unknown> = {}
  const visit = (value: unknown) => {
    if (value == null || value === false) return
    if (typeof value === 'string') {
      for (const part of value.split(';')) {
        const index = part.indexOf(':')
        if (index <= 0) continue
        const key = part.slice(0, index).trim()
        const raw = part.slice(index + 1).trim().replace(/\s*!important\s*$/, '')
        if (!key) continue
        if (key.startsWith('--')) out[key] = raw
        else out[key.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase())] = raw
      }
      return
    }
    if (Array.isArray(value)) { value.forEach(visit); return }
    if (typeof value === 'object') Object.assign(out, value)
  }
  values.forEach(visit)
  return Object.keys(out).length ? out : undefined
}

export function vFor<T>(items: readonly T[] | number | Record<string, unknown> | null | undefined, render: (item: T, index: number) => ReactNode) {
  // Vue's `v-for="n in count"` iterates 1..count.
  if (typeof items === 'number') return Array.from({ length: Math.max(0, items) }, (_, index) => render((index + 1) as unknown as T, index))
  if (items && !Array.isArray(items) && typeof items === 'object') {
    return Object.entries(items as Record<string, unknown>).map(([key, value]) => render(value as T, key as unknown as number))
  }
  return (items || []).map((item, index) => render(item, index))
}
export function toNumber(value: unknown): number { return Number(value) }
export function chkChecked(value: unknown, trueValue?: unknown, _falseValue?: unknown): boolean {
  return trueValue !== undefined ? value === trueValue : Boolean(value)
}
export function chkNext(_current: unknown, trueValue: unknown, checked: boolean, falseValue?: unknown, ..._rest: unknown[]): unknown {
  if (checked) return trueValue !== undefined ? trueValue : true
  return falseValue !== undefined ? falseValue : false
}
export function looseEq(a: unknown, b: unknown): boolean { return a == b }
