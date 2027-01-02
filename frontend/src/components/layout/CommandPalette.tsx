import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/common/Icon'
import { FocusStack } from '@/components/common/overlay'
import { useSidebarNav, type NavItem, type NavSection } from '@/components/layout/useSidebarNav'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { useUiChrome } from '@/stores/uiChrome'
import { useSignal } from '@/lib/useSignal'
import { sanitizeSvg } from '@/utils/sanitize'
import { adminSupportContext, setAdminSupportContext } from '@/utils/adminSupportContext'
import { ADMIN_PORTAL_HOME, USER_PORTAL_HOME } from '@/utils/portalArea'

type IconName = Parameters<typeof Icon>[0]['name']

interface PaletteEntry {
  id: string
  group: string
  label: string
  icon: ReactNode
  keywords: string
  run: () => void
}

function navIcon(item: NavItem): ReactNode {
  if (item.iconSvg) return <span className="sidebar-svg-icon h-4 w-4" dangerouslySetInnerHTML={{ __html: sanitizeSvg(item.iconSvg) }} />
  const name = item.icon && item.icon !== 'rechargeSubscription' ? (item.icon as IconName) : 'grid'
  return <Icon name={name} size="sm" />
}

function flattenSections(sections: NavSection[], onPick: (path: string) => void, groupFallback: string): PaletteEntry[] {
  const out: PaletteEntry[] = []
  for (const section of sections) {
    for (const item of section.items) {
      if (item.children?.length) {
        for (const child of item.children) {
          out.push({
            id: 'nav:' + child.path,
            group: section.title || groupFallback,
            label: child.label,
            icon: navIcon(child),
            keywords: `${item.label} ${child.label} ${child.path}`,
            run: () => onPick(child.path),
          })
        }
      } else {
        out.push({
          id: 'nav:' + item.path,
          group: section.title || groupFallback,
          label: item.label,
          icon: navIcon(item),
          keywords: `${item.label} ${item.path}`,
          run: () => onPick(item.path),
        })
      }
    }
  }
  return out
}

/** ⌘K / Ctrl+K command palette: navigation (permission + feature-flag filtered
 * through the shared sidebar nav tree) and shell quick actions. */
export function CommandPalette() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const open = useUiChrome(state => state.paletteOpen)
  const setOpen = useUiChrome(state => state.setPaletteOpen)
  const railAvailable = useUiChrome(state => state.railAvailable)
  const railOpen = useUiChrome(state => state.railOpen)
  const { isAdmin, isAdminUserPortal, userNavSections, adminNavSections } = useSidebarNav()
  const isSimpleMode = useAuthStore(state => state.isSimpleMode)
  const support = useSignal(adminSupportContext)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)

  const close = () => setOpen(false)

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
      if (event.key.toLowerCase() !== 'k') return
      event.preventDefault()
      setOpen(!useUiChrome.getState().paletteOpen)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [setOpen])

  useEffect(() => {
    if (!open) return
    setQuery('')
    setActiveIndex(0)
  }, [open])

  const entries = useMemo((): PaletteEntry[] => {
    const pick = (path: string) => { close(); void navigate(path) }
    const sections = isAdmin ? adminNavSections : userNavSections
    const nav = flattenSections(sections, pick, t('commandPalette.navigate'))
    const actions: PaletteEntry[] = []
    actions.push({
      id: 'action:theme',
      group: t('commandPalette.actions'),
      label: t('commandPalette.toggleTheme'),
      icon: <Icon name="sun" size="sm" />,
      keywords: 'theme dark light 主题 深浅 暗色',
      run: () => {
        const next = !document.documentElement.classList.contains('dark')
        document.documentElement.classList.toggle('dark', next)
        localStorage.setItem('theme', next ? 'dark' : 'light')
        close()
      },
    })
    if (isAdmin && !support) {
      actions.push({
        id: 'action:portal',
        group: t('commandPalette.actions'),
        label: t('commandPalette.switchPortal'),
        icon: <Icon name="user" size="sm" />,
        keywords: 'portal user 用户端 切换',
        run: () => { close(); setAdminSupportContext(null); void navigate(USER_PORTAL_HOME) },
      })
    } else if (isAdminUserPortal && !isSimpleMode) {
      actions.push({
        id: 'action:back-admin',
        group: t('commandPalette.actions'),
        label: t('commandPalette.backToAdmin'),
        icon: <Icon name="arrowLeft" size="sm" />,
        keywords: 'admin portal 管理端 返回',
        run: () => { close(); void navigate(ADMIN_PORTAL_HOME) },
      })
    }
    actions.push({
      id: 'action:nav-collapse',
      group: t('commandPalette.actions'),
      label: useAppStore.getState().sidebarCollapsed ? t('commandPalette.expandNav') : t('commandPalette.collapseNav'),
      icon: <Icon name="menu" size="sm" />,
      keywords: 'sidebar nav collapse expand 侧栏 收起 展开',
      run: () => { useAppStore.getState().toggleSidebar(); close() },
    })
    if (railAvailable) {
      actions.push({
        id: 'action:rail',
        group: t('commandPalette.actions'),
        label: railOpen ? t('commandPalette.collapseRail') : t('commandPalette.expandRail'),
        icon: <Icon name={railOpen ? 'chevronDoubleRight' : 'chevronDoubleLeft'} size="sm" />,
        keywords: 'rail panel 右栏 收起 展开',
        run: () => { useUiChrome.getState().toggleRail(); close() },
      })
    }
    return [...nav, ...actions]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, isAdminUserPortal, isSimpleMode, support, adminNavSections, userNavSections, railAvailable, railOpen, t])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return entries
    return entries.filter(entry => `${entry.label} ${entry.keywords}`.toLowerCase().includes(needle))
  }, [entries, query])

  useEffect(() => { setActiveIndex(0) }, [query])

  const grouped = useMemo(() => {
    const order: string[] = []
    const map = new Map<string, PaletteEntry[]>()
    for (const entry of filtered) {
      const list = map.get(entry.group)
      if (list) list.push(entry)
      else { map.set(entry.group, [entry]); order.push(entry.group) }
    }
    return order.map(group => ({ group, items: map.get(group)! }))
  }, [filtered])

  const move = (delta: number) => {
    if (!filtered.length) return
    setActiveIndex(index => (index + delta + filtered.length) % filtered.length)
  }
  const runActive = () => {
    const entry = filtered[activeIndex]
    if (entry) entry.run()
  }

  return <FocusStack open={open} onClose={close} role="dialog" ariaLabel={t('commandPalette.title')} className="command-palette-overlay"
    onClick={event => { if (event.target === event.currentTarget) close() }}>
    <div className="command-palette" role="document">
      <div className="command-palette-input-row">
        <Icon name="search" size="md" className="shrink-0 text-[var(--surface-muted)]" />
        <input ref={inputRef} type="text" role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={filtered[activeIndex] ? `${listId}-${activeIndex}` : undefined}
          className="command-palette-input" placeholder={t('commandPalette.placeholder')} value={query}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'ArrowDown') { event.preventDefault(); move(1) }
            else if (event.key === 'ArrowUp') { event.preventDefault(); move(-1) }
            else if (event.key === 'Enter') { event.preventDefault(); runActive() }
          }} />
        <kbd className="app-header-kbd">esc</kbd>
      </div>
      <div id={listId} role="listbox" aria-label={t('commandPalette.title')} className="command-palette-list">
        {grouped.length === 0 && <div className="command-palette-empty">{t('commandPalette.empty')}</div>}
        {grouped.map(({ group, items }) => <div key={group} role="group" aria-label={group}>
          <div className="command-palette-group-label">{group}</div>
          {items.map(entry => {
            const index = filtered.indexOf(entry)
            return <button key={entry.id} id={`${listId}-${index}`} type="button" role="option" aria-selected={index === activeIndex}
              className="command-palette-item" onMouseEnter={() => setActiveIndex(index)} onClick={() => entry.run()}>
              <span className="command-palette-item-icon">{entry.icon}</span>
              <span className="min-w-0 truncate">{entry.label}</span>
            </button>
          })}
        </div>)}
      </div>
      <div className="command-palette-footer">
        <span>{t('commandPalette.hintNavigate')}</span>
        <span>{t('commandPalette.hintSelect')}</span>
        <span>{t('commandPalette.hintClose')}</span>
      </div>
    </div>
  </FocusStack>
}
