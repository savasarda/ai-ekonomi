import { defineConfig, loadEnv } from 'vite'
import { readFileSync } from 'node:fs'
import { paymentLogoPaths } from './src/lib/paymentLogos.js'
import { analyze } from './netlify/functions/finance.mjs'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// Keep the calendar independent of image requests on first paint.
const paymentLogoSources = Object.fromEntries(paymentLogoPaths.map(path => {
  const file = new URL('./public' + path, import.meta.url)
  const mime = path.endsWith('.ico') ? 'image/x-icon' : 'image/png'
  return [path, 'data:' + mime + ';base64,' + readFileSync(file, 'base64')]
}))

export default defineConfig({
  base: '/',
  define: {
    __PAYMENT_LOGOS__: JSON.stringify(paymentLogoSources),
    'import.meta.env.VITE_DEPLOY_ID': JSON.stringify(process.env.DEPLOY_ID || '')
  },
  plugins: [
    {
      name: 'finance-local', apply: 'serve',
      configureServer(server) {
        const env = loadEnv(server.config.mode, process.cwd(), 'OPENAI_')
        server.middlewares.use('/.netlify/functions/finance', async (req, res) => {
          const host = req.headers.host
          if (req.method !== 'POST' || !['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
            !/^(localhost|127\.0\.0\.1):\d+$/.test(host) || req.headers.origin !== 'http://'+host ||
            req.headers['content-type'] !== 'application/json') return res.writeHead(403).end()
          let body = ''
          req.setEncoding('utf8')
          for await (const chunk of req) {
            body += chunk
            if (body.length>4300000) return res.writeHead(413).end()
          }
          const result = await analyze(new Request('http://'+host,{method:'POST',body}),env,'local')
          res.writeHead(result.status,Object.fromEntries(result.headers)).end(await result.text())
        })
      }
    },
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        skipWaiting: true,
        clientsClaim: true
      },
      includeAssets: ['apple-touch-icon.png', 'app-icon-192.png', 'app-icon-512.png', 'app-icon-1024.png'],
      manifest: {
        name: 'AI Ekonomi',
        short_name: 'Ekonomi',
        description: 'Premium Bütçe ve Harcama Takip Asistanı',
        theme_color: '#ffffff',
        background_color: '#F2F4F8',
        display: 'standalone',
        icons: [
          {
            src: 'app-icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: 'app-icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          },
          {
            src: 'app-icon-1024.png',
            sizes: '1024x1024',
            type: 'image/png',
            purpose: 'any'
          }
        ]
      }
    })
  ],
  server: {
    proxy: {
      '/api/truncgil': {
        target: 'https://finans.truncgil.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/truncgil/, '')
      }
    }
  }
})
