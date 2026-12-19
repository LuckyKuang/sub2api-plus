/**
 * Vitest 测试环境设置
 * 提供全局 mock 和测试工具
 */
import { config } from '@vue/test-utils'
import { afterAll, afterEach, beforeEach, vi } from 'vitest'
import {
  beginNetworkGuardTest,
  installNetworkGuard,
  takeNetworkGuardFailures,
  uninstallNetworkGuard
} from './networkGuard'

function createMemoryStorage(): Storage {
  const values = new Map<string, string>()

  return {
    get length() {
      return values.size
    },
    clear() {
      values.clear()
    },
    getItem(key: string) {
      return values.has(key) ? values.get(key)! : null
    },
    key(index: number) {
      return Array.from(values.keys())[index] ?? null
    },
    removeItem(key: string) {
      values.delete(key)
    },
    setItem(key: string, value: string) {
      values.set(key, String(value))
    }
  }
}

if (typeof globalThis.localStorage === 'undefined' || typeof globalThis.localStorage.getItem !== 'function') {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: createMemoryStorage()
  })
}

if (typeof window !== 'undefined' && typeof window.localStorage.getItem !== 'function') {
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: globalThis.localStorage
  })
}

// Mock requestIdleCallback (Safari < 15 不支持)
if (typeof globalThis.requestIdleCallback === 'undefined') {
  globalThis.requestIdleCallback = ((callback: IdleRequestCallback) => {
    return window.setTimeout(() => callback({ didTimeout: false, timeRemaining: () => 50 }), 1)
  }) as unknown as typeof requestIdleCallback
}

if (typeof globalThis.cancelIdleCallback === 'undefined') {
  globalThis.cancelIdleCallback = ((id: number) => {
    window.clearTimeout(id)
  }) as unknown as typeof cancelIdleCallback
}

// Mock requestAnimationFrame (jsdom 默认不启用帧循环; 组件动画与定时器回调会直接抛错)
if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = ((callback: FrameRequestCallback) => {
    return window.setTimeout(() => callback(performance.now()), 1)
  }) as unknown as typeof requestAnimationFrame
}

if (typeof globalThis.cancelAnimationFrame === 'undefined') {
  globalThis.cancelAnimationFrame = ((id: number) => {
    window.clearTimeout(id)
  }) as unknown as typeof cancelAnimationFrame
}

// Mock matchMedia (jsdom 未实现;DataTable 等组件依赖它做桌面/移动分支)
if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  window.matchMedia = ((query: string) => ({
    matches: true, // 测试默认按桌面视口渲染表格
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia
}

// Mock IntersectionObserver
class MockIntersectionObserver {
  observe = vi.fn()
  disconnect = vi.fn()
  unobserve = vi.fn()
}

globalThis.IntersectionObserver = MockIntersectionObserver as unknown as typeof IntersectionObserver

// Mock ResizeObserver
class MockResizeObserver {
  observe = vi.fn()
  disconnect = vi.fn()
  unobserve = vi.fn()
}

globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver

// Guard against VM wall-clock backward steps (for example Colima/Lima guest
// time sync): Vue 3 drops triggered DOM events when Date.now() + 1 <= invoker.attached.
const wallClockOrigin = Date.now()
const rawPerformanceNow = performance.now.bind(performance)
const monotonicOrigin = rawPerformanceNow()
Date.now = () => Math.floor(wallClockOrigin + (rawPerformanceNow() - monotonicOrigin))

// Vue Test Utils 全局配置
config.global.stubs = {
  // 可以在这里添加全局 stub
}

// 设置全局测试超时
vi.setConfig({ testTimeout: 10000 })

// Unit tests and component tests must declare every external interaction.
// The guard records caught errors as well as thrown ones, so a component that
// renders a fallback cannot silently hide an unintended request or warning.
installNetworkGuard()
beforeEach(() => beginNetworkGuardTest())
function assertNoTestSideEffects(): void {
  const violations = takeNetworkGuardFailures()
  if (violations.length > 0) {
    throw new Error(`Unexpected test side effects:\n${violations.map(error => error.stack ?? error.message).join('\n')}`)
  }
}
afterEach(assertNoTestSideEffects)
afterAll(() => {
  try {
    assertNoTestSideEffects()
  } finally {
    uninstallNetworkGuard()
  }
})
