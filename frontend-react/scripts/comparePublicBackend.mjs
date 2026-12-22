import { isDeepStrictEqual } from 'node:util'
import { chromium } from '@playwright/test'

// Compare the real public response and guest navigation on two local builds.
// Fail closed on an unavailable/mismatched backend, overflow, blank UI, unexpected
// theme or exception. Cover missing callback parameters, both sides of the
// desktop breakpoint, and both palettes. Never submit forms or log payloads.
const origins = process.argv.slice(2).map(value => new URL(value).origin)
if (origins.length !== 2) throw new Error('Expected Vue and React origins')
const [vue, react] = await Promise.all(origins.map(async origin => {
  const result = await fetch(origin + '/api/v1/settings/public', {redirect:'error'})
  if (!result.ok) throw new Error('Public settings unavailable: ' + result.status)
  const payload = await result.json()
  if (payload.code !== 0 || !payload.data) throw new Error('Missing public settings')
  return payload.data
}))
if (!isDeepStrictEqual(vue, react)) throw new Error('Public settings differ')
console.log('Public settings match')
const routes = ['/', '/setup', '/home', '/login', '/register', '/email-verify',
  '/forgot-password', '/reset-password', '/key-usage', '/legal/privacy', '/model-plaza',
  '/auth/callback', '/auth/linuxdo/callback', '/auth/wechat/callback',
  '/auth/wechat/payment/callback', '/auth/dingtalk/callback',
  '/auth/dingtalk/email-completion', '/auth/oidc/callback', '/auth/oauth/callback',
  '/payment/result', '/payment/stripe-popup']
const browser = await chromium.launch()
async function sample(origin, path, locale, colorScheme) {
  const page = await browser.newPage({locale, colorScheme, viewport:{width:1440,height:900}, serviceWorkers:'block'})
  const issues = new Set()
  const blocked = new Set()
  page.on('pageerror', () => issues.add('exception'))
  page.on('response', r => { if (r.status() >= 400) issues.add('HTTP ' + r.status()) })
  await page.routeWebSocket(/.*/, socket => socket.close())
  await page.route('**/*', route => {
    const request = route.request()
    if (request.method() !== 'GET' || new URL(request.url()).origin !== origin) {
      blocked.add(request.method() === 'GET' ? 'external ' + request.resourceType() : request.method())
      return route.abort()
    }
    return route.continue()
  })
  try {
    await page.goto(origin + path, {waitUntil:'networkidle'})
    await page.evaluate(() => document.fonts.ready)
    const result = await page.evaluate(() => ({
      route:location.pathname, title:document.title,
      dark:document.documentElement.classList.contains('dark'),
      background:getComputedStyle(document.body).backgroundColor,
      inputs:document.querySelectorAll('input:not([type=hidden])').length,
      text:document.body.innerText.replace(/\s+/g, ' ').trim(),
    }))
    if (!result.text) issues.add('empty')
    if (result.dark !== (colorScheme === 'dark')) issues.add('theme')
    for (const width of [1440,1024,1023,375]) {
      await page.setViewportSize({width,height:900})
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) issues.add('overflow ' + width)
    }
    return {result, issues:[...issues], blocked:[...blocked]}
  } finally {
    await page.close()
  }
}
let pairs = 0
let failed = 0
const restrictions = {vue:{}, react:{}}
function countBlocked(site, blocked) {
  for (const kind of blocked) restrictions[site][kind] = (restrictions[site][kind] || 0) + 1
}
try {
  for (const locale of ['zh-CN','en-US']) {
    for (const theme of ['light','dark']) {
      for (const path of routes) {
        const [a,b] = await Promise.all(origins.map(origin => sample(origin,path,locale,theme)))
        pairs++
        countBlocked('vue', a.blocked)
        countBlocked('react', b.blocked)
        const differences = Object.keys(a.result).filter(key => a.result[key] !== b.result[key])
        if (a.issues.length || b.issues.length || differences.length) {
          console.log(locale, theme, path, {vue:a.issues,react:b.issues,differences})
          failed++
        }
      }
    }
  }
} finally {
  await browser.close()
}
console.log({pairs, failed, restrictions})
if (failed || Object.keys(restrictions.vue).length || Object.keys(restrictions.react).length) process.exitCode = 1
