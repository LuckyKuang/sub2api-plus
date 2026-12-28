import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from './Icon'

function observeTheme(notify: () => void) {
  const observer = new MutationObserver(notify)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  return () => observer.disconnect()
}

export function ThemeToggle({ large = false, sidebar = false, collapsed = false }: { large?: boolean; sidebar?: boolean; collapsed?: boolean }) {
  const { t } = useTranslation()
  const dark = useSyncExternalStore(observeTheme, () => document.documentElement.classList.contains('dark'))
  const label = t(dark ? 'home.switchToLight' : 'home.switchToDark')
  function toggle() {
    const next = document.documentElement.classList.toggle('dark')
    localStorage.setItem('theme', next ? 'dark' : 'light')
  }
  return <button type="button" title={label} aria-label={label} onClick={toggle}
    className={sidebar ? 'sidebar-link theme-toggle mb-0.5 w-full surface-control' + (collapsed ? ' sidebar-link-collapsed' : '') : `theme-toggle surface-control flex shrink-0 items-center justify-center rounded-lg transition-colors ${large ? 'h-9 w-9' : 'h-8 w-8'}`}>
    <Icon size={large || sidebar ? 'md' : 'sm'} name={dark ? 'sun' : 'moon'} />
    {sidebar && !collapsed && <span className="sidebar-label">{t(dark ? 'nav.lightMode' : 'nav.darkMode')}</span>}
  </button>
}
