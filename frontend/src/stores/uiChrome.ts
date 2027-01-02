import { create } from 'zustand'

const RAIL_STORAGE_PREFIX = 'sub2api:page-rail:'

export function readRailPreference(pageKey: string): boolean {
  try { return localStorage.getItem(RAIL_STORAGE_PREFIX + pageKey) !== '0' } catch { return true }
}

function writeRailPreference(pageKey: string, open: boolean) {
  try { localStorage.setItem(RAIL_STORAGE_PREFIX + pageKey, open ? '1' : '0') } catch { /* Storage is optional. */ }
}

interface UiChromeState {
  paletteOpen: boolean
  setPaletteOpen(open: boolean): void
  railAvailable: boolean
  railOpen: boolean
  railPageKey: string
  registerRail(pageKey: string): void
  unregisterRail(): void
  setRailOpen(open: boolean): void
  toggleRail(): void
}

/** Shell chrome that both the top bar and page-level layout primitives read:
 * the ⌘K palette visibility and the optional right rail state (persisted per
 * page key in localStorage). */
export const useUiChrome = create<UiChromeState>((set, get) => ({
  paletteOpen: false,
  setPaletteOpen: paletteOpen => set({ paletteOpen }),
  railAvailable: false,
  railOpen: false,
  railPageKey: '',
  registerRail: pageKey => set({
    railAvailable: true,
    railPageKey: pageKey,
    railOpen: readRailPreference(pageKey),
  }),
  unregisterRail: () => set({ railAvailable: false, railPageKey: '', railOpen: false }),
  setRailOpen: open => {
    const { railPageKey } = get()
    if (railPageKey) writeRailPreference(railPageKey, open)
    set({ railOpen: open })
  },
  toggleRail: () => {
    const { railOpen } = get()
    get().setRailOpen(!railOpen)
  },
}))
