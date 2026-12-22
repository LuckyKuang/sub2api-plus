import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] || character)
}

function safeImageUrl(value: string): boolean {
  const trimmed = value.trim()
  return (trimmed.startsWith('/') && !trimmed.startsWith('//')) || /^data:image\//i.test(trimmed) || /^https?:\/\//i.test(trimmed)
}

function publicSettings(backendUrl: string): Plugin {
  return {
    name: 'react-public-settings',
    apply: 'serve',
    transformIndexHtml: {
      order: 'pre',
      async handler(html) {
        try {
          const response = await fetch(`${backendUrl}/api/v1/settings/public`, { signal: AbortSignal.timeout(2000) })
          if (!response.ok) return html
          const body = await response.json()
          if (body.code !== 0 || !body.data) return html
          let next = html
          if (body.data.site_name?.trim()) next = next.replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtml(body.data.site_name)} - AI API Gateway</title>`)
          if (body.data.site_logo?.trim() && safeImageUrl(body.data.site_logo)) next = next.replace(/<link\s+rel=["']icon["'][^>]*>/i, `<link rel="icon" href="${escapeHtml(body.data.site_logo)}" />`)
          return next.replace('</head>', `<script>window.__APP_CONFIG__=${JSON.stringify(body.data).replace(/</g, '\\u003c')};</script>\n</head>`)
        } catch {
          return html
        }
      },
    },
  }
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const backendUrl = env.VITE_DEV_PROXY_TARGET || 'http://localhost:8080'
  return {
    base: command === 'build' ? '/__frontend/react/' : '/',
    plugins: [react(), publicSettings(backendUrl)],
    resolve: { alias: { '@': resolve(__dirname, 'src') } },
    build: {
      outDir: '../backend/internal/web/dist/react',
      emptyOutDir: true,
      rollupOptions: { output: { manualChunks(id) {
        if (!id.includes('node_modules')) return
        if (id.includes('/@stripe/')) return 'vendor-stripe'
        if (id.includes('/chart.js/') || id.includes('/react-chartjs-2/')) return 'vendor-chart'
        return undefined
      } } },
    },
    server: {
      host: '0.0.0.0',
      port: Number(env.VITE_DEV_PORT || 3000),
      fs: { allow: [resolve(__dirname, '..')] },
      proxy: Object.fromEntries(['/api', '/v1', '/setup/'].map((path) => [path, { target: backendUrl, changeOrigin: true }])),
    },
  }
})
