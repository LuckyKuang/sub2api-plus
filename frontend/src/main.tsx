import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '@/app/App'
import { ErrorBoundary } from '@/app/ErrorBoundary'
import { initI18n } from '@/i18n'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { applyConsoleAppearance } from '@/utils/consoleAppearanceApply'
import { isIOSDevice } from '@/utils/device'
import { updateFavicon } from '@/utils/branding'
import './style.css'
import './app/app.css'

// Apply the palette before locale and public settings requests can delay the first render.
const savedTheme = localStorage.getItem('theme')
document.documentElement.classList.toggle('dark', savedTheme === 'dark' ||
  (savedTheme !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches))
const appStore = useAppStore.getState()
appStore.initFromInjectedConfig()
if (!useAppStore.getState().publicSettingsLoaded) applyConsoleAppearance(appStore.consoleAppearance)

function bootstrap(): void {
  if (isIOSDevice()) {
    const viewport = document.querySelector('meta[name="viewport"]')
    if (viewport && !/maximum-scale/i.test(viewport.getAttribute('content') || '')) viewport.setAttribute('content', `${viewport.getAttribute('content') || ''}, maximum-scale=1.0`)
  }
  const app = useAppStore.getState()
  if (app.siteName !== 'Sub2API Plus') document.title = `${app.siteName} - AI API Gateway`
  updateFavicon(app.siteLogo)
  useAuthStore.getState().checkAuth()
  const root = document.getElementById('app')
  if (!root) throw new Error('Application root is missing')
  createRoot(root).render(<StrictMode><ErrorBoundary><App /></ErrorBoundary></StrictMode>)
}

void initI18n().then(async () => {
  await Promise.race([useAppStore.getState().fetchPublicSettings(), new Promise(resolve => window.setTimeout(resolve, 2000))])
  bootstrap()
})
