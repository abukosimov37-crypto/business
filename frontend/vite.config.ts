import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'
import { VitePWA } from 'vite-plugin-pwa'

// HTTPS=1 npm run dev — самоподписанный HTTPS для проверки с iPhone в локальной сети
// (Safari даёт доступ к камере только по HTTPS).
const useHttps = process.env.HTTPS === '1'

export default defineConfig({
  plugins: [
    react(),
    ...(useHttps ? [basicSsl()] : []),
    VitePWA({
      registerType: 'autoUpdate',
      // Регистрируем вручную только в приложении сотрудников (StaffApp)
      injectRegister: false,
      includeAssets: ['favicon.svg', 'favicon-64.png', 'apple-touch-icon.png', 'robots.txt'],
      manifest: {
        name: 'Учёт магазина',
        short_name: 'Магазин',
        description: 'Учёт продаж и склада',
        lang: 'ru',
        start_url: '/login',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#111113',
        theme_color: '#f4f4f2',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Новая версия включается сразу, не дожидаясь команды от страницы:
        // иначе телефон со старой версией в кэше никогда не получит новую
        skipWaiting: true,
        clientsClaim: true,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/media\//, /^\/3d\//],
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // 3D-просмотрщик витрины большой и сотрудникам не нужен — не кладём в офлайн-кэш
        globIgnores: ['**/model-viewer-*.js'],
        // Фото-превью товаров — из кэша, чтобы были видны без сети
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/media/products/') && url.pathname.endsWith('_t.webp'),
            handler: 'CacheFirst',
            options: { cacheName: 'thumbs', expiration: { maxEntries: 3000, maxAgeSeconds: 60 * 60 * 24 * 90 } },
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/media/products/'),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'photos', expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 30 } },
          },
        ],
      },
    }),
  ],
  server: {
    host: true,
    proxy: {
      '/api': 'http://localhost:8000',
      '/media': 'http://localhost:8000',
    },
  },
  preview: {
    proxy: {
      '/api': 'http://localhost:8000',
      '/media': 'http://localhost:8000',
    },
  },
  test: {
    environment: 'node',
  },
})
