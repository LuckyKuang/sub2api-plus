import { create } from 'zustand'
import { paymentAPI } from '@/api/payment'
import type { PaymentConfig } from '@/types/payment'

interface PaymentState {
  config: PaymentConfig | null
  configLoading: boolean
  configLoaded: boolean
  fetchConfig(force?: boolean): Promise<PaymentConfig | null>
}

let configPromise: Promise<PaymentConfig | null> | null = null

export const usePaymentStore = create<PaymentState>((set, get) => {
  async function loadConfig(): Promise<PaymentConfig | null> {
    set({ configLoading: true })
    try {
      const response = await paymentAPI.getConfig()
      set({ config: response.data, configLoaded: true })
      return response.data
    } catch (error) {
      console.error('[payment] Failed to fetch config:', error)
      return null
    } finally {
      set({ configLoading: false })
      configPromise = null
    }
  }

  return {
    config: null,
    configLoading: false,
    configLoaded: false,
    fetchConfig(force = false) {
      const state = get()
      if (state.configLoaded && !force) return Promise.resolve(state.config)
      if (configPromise) return configPromise
      configPromise = loadConfig()
      return configPromise
    },
  }
})
