import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'
import { VitePWA } from 'vite-plugin-pwa'
import { BRAND } from './src/brand'

// HTTPS=1 npm run dev — самоподписанный HTTPS для проверки с iPhone в локальной сети
// (Safari даёт доступ к камере только по HTTPS).
const useHttps = process.env.HTTPS === '1'
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

export default defineConfig({
  plugins: [
    react(),
    // Заголовок страницы из настроек магазина (src/brand.ts)
    {
      name: 'shop-brand-title',
      transformIndexHtml: (html: string) => html.replace('%SHOP_TITLE%',
        `${BRAND.texts.ru['shop.name'] ?? BRAND.name} — ${lowerFirst(BRAND.texts.ru['shop.tagline'] ?? '')}`),
    },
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
        navigateFallbackDenylist: [/^\/api\//, /^\/media\//, /^\/demo\//],
        // Демо-сайты для клиентов (public/demo) не кладём в кэш приложения
        globIgnores: ['demo/**'],
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Обработчики push-уведомлений (public/push-sw.js)
        importScripts: ['push-sw.js'],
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
