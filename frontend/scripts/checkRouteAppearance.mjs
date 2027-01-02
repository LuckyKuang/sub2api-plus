import { readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

// The frozen route inventory defines the targets, including aliases and redirects.
// Public, user and admin shells must render in both palettes even on API failure.
// Check mobile/desktop overflow, wrong routes, translation keys and page errors.
// Use isolated contexts, synthetic profiles and no backend writes or external I/O.
const origin = new URL(process.argv[2]).origin
const inventory = readFileSync(new URL('./route-inventory.md', import.meta.url), 'utf8')
const routes = []
let redirects = false
for (const line of inventory.split(/\r?\n/)) {
  if (line.startsWith('## ')) redirects = line === '## 重定向'
  if (!line.startsWith('|')) continue
  const [source, destination] = line.split('`').filter(cell => cell.startsWith('/'))
  if (!source) continue
  const path = source.replace(':user_id', '2').replace(':id', '1')
    .replace(':documentId', 'privacy').replace(':pathMatch(.*)*', 'not-found')
  const guest = /^\/(?:$|setup$|home$|auth\/|login$|register$|email-verify$|forgot-password$|reset-password$|key-usage$|legal\/|model-plaza$)/.test(path)
  routes.push({ path, guest, expected: redirects ? destination : path })
}
if (new Set(routes.map(route => route.path)).size !== 87) throw new Error('Review the route inventory')

const settings = {
  site_name: 'Gateway', home_content: '', model_plaza_enabled: true, model_plaza_require_auth: false, backend_mode_enabled: false, registration_enabled: true,
  password_reset_enabled: true, promo_code_enabled: true, channel_monitor_enabled: true, available_channels_enabled: true,
  subscription_enabled: true, affiliate_enabled: true, payment_enabled: true, plugin_management_enabled: true,
  global_ip_access_control_enabled: true, model_quality_inspection_enabled: true, risk_control_enabled: true,
  custom_menu_items: [], table_page_size_options: [20], registration_email_suffix_whitelist: [], login_agreement_documents: [],
}

async function check(browser, { path, guest, expected, theme, width, locale }) {
  const user = {
    id: 1, email: 'example@example.test', username: 'Example', status: 'active',
    role: path.startsWith('/admin') ? 'admin' : 'user', balance: 0, created_at: '2026-01-01',
  }
  const page = await browser.newPage({
    colorScheme: theme, viewport: { width, height: 900 }, locale,
    serviceWorkers: 'block',
  })
  const errors = new Set()
  page.on('pageerror', error => errors.add(error.message))
  page.on('console', message => {
    const text = message.text().split('\n')[0]
    if (message.type() === 'error' && !text.includes('Fixture offline') && !text.includes('Support target changed')) errors.add(text)
  })
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    const p = url.pathname
    if (/^\/(?:api|v1|setup)\//.test(p)) {
      const data = p === '/setup/status' ? { needs_setup: true }
        : p.endsWith('/settings/public') ? settings
        : p.endsWith('/auth/me') ? user
        : p.endsWith('/user/profile') ? { ...user, id: 2 } : null
      return route.fulfill({ json: data ? { code: 0, data } : { code: 503, message: 'Fixture offline' } })
    }
    // The production server injects the database's live public settings as
    // window.__APP_CONFIG__. Remove that snapshot so the fixture above is the
    // only settings source, including for guest routes such as /model-plaza.
    if (route.request().resourceType() === 'document' && route.request().method() === 'GET') {
      const response = await route.fetch()
      const body = (await response.text()).replace(/<script\b[^>]*>\s*window\.__APP_CONFIG__=[\s\S]*?<\/script>/, '')
      return route.fulfill({ response, body })
    }
    return route.request().method() === 'GET' ? route.continue() : route.abort()
  })
  await page.routeWebSocket(/.*/, socket => socket.close())
  if (!guest) await page.addInitScript(profile => {
    localStorage.setItem('auth_user', JSON.stringify(profile))
    localStorage.setItem('auth_token', 'layout-fixture')
  }, user)
  try {
    await page.goto(origin + path, { waitUntil: 'networkidle', timeout: 15000 })
    // Network idle can precede the lazy route's first commit. Give it an
    // explicit rendering deadline; a spinner or blank main is not a pass.
    await page.waitForFunction(() => {
      const main = document.querySelector('main') || document.getElementById('app')
      return main && (main.innerText.trim() || main.querySelector('iframe,input,canvas'))
    }, null, { timeout: 5000 })
    const view = await page.evaluate(() => {
      const main = document.querySelector('main') || document.body
      return {
        path: location.pathname, text: document.body.innerText,
        empty: !main.innerText.trim() && !main.querySelector('iframe,input,canvas'),
        overflow: document.documentElement.scrollWidth - innerWidth,
        canvas: getComputedStyle(document.body).backgroundColor,
      }
    })
    if (view.path !== expected) errors.add('Unexpected path ' + view.path)
    if (view.empty || /Unexpected Application Error|Application Error!|returned an object|Minified React error/.test(view.text)) errors.add('Empty or broken render')
    const labels = view.text.match(/\b(?:auth|admin|adminConsole|common|nav|setup|user|payment|home|dashboard|imageTasks|mcp|affiliate|usage|keyUsage)\.[a-zA-Z][\w.]+/g)
    if (labels) errors.add('Untranslated: ' + [...new Set(labels)].join(', '))
    if (view.overflow > 0) errors.add('Horizontal overflow: ' + view.overflow)
    const canvas = theme === 'light' ? 'rgb(244, 245, 251)' : 'rgb(11, 14, 28)'
    if (view.canvas !== canvas) errors.add('Unexpected palette ' + view.canvas)
  } catch (error) {
    errors.add(error.message)
  } finally {
    await page.close()
  }
  if (errors.size) console.error(path, locale, theme, width, [...errors].join(' | '))
  return errors.size === 0
}

const jobs = routes.flatMap(route => ['zh-CN', 'en-US'].flatMap(locale => ['light', 'dark'].flatMap(theme =>
  [375, 1440].map(width => ({ ...route, locale, theme, width })))))
const browser = await chromium.launch()
let passed = 0
try {
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (jobs.length) if (await check(browser, jobs.shift())) passed++
  }))
} finally {
  await browser.close()
}
console.log(`${passed}/${routes.length * 8} route renders passed`)
if (passed !== routes.length * 8) process.exitCode = 1
