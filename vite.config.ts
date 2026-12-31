import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// Base path: served from GitHub Pages under /force-app/ in prod, root in dev.
export default defineConfig(({ mode }) => {
const base = mode === 'production' ? '/force-app/' : '/'
return {
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'FORCE — Mi Rutina',
        short_name: 'FORCE',
        description: 'Tu rutina de entrenamiento FORCE, siempre con vos.',
        lang: 'es-AR',
        theme_color: '#000000',
        background_color: '#000000',
        display: 'standalone',
        orientation: 'portrait',
        start_url: base,
        scope: base,
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Cache the app shell; the routine JSON is cached in IndexedDB by the API layer.
        cleanupOutdatedCaches: true, // drop stale precaches so old chunks can't be served
        globPatterns: ['**/*.{js,css,html,svg,png,ttf,woff2}'],
        // The Reglamento is a public page of its own (three.js included): it must not weigh on
        // every member's app update, and the app shell must never answer for its URL. It is
        // saved for offline use the first time someone opens it.
        globIgnores: ['**/node_modules/**/*', 'reglamento/**', 'assets/reglamento/**'],
        navigateFallbackDenylist: [/\/reglamento(\/|$)/],
        runtimeCaching: [
          {
            urlPattern: /\/reglamento\//,
            handler: 'NetworkFirst',
            options: { cacheName: 'force-reglamento', networkTimeoutSeconds: 4, expiration: { maxEntries: 40 } },
          },
          {
            urlPattern: /script\.google\.com\/macros\//,
            handler: 'NetworkFirst',
            options: { cacheName: 'force-api', networkTimeoutSeconds: 6 },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  build: {
    // React changes once a year, the app every week: kept apart, an update only
    // downloads what changed.
    rollupOptions: {
      input: { main: 'index.html', reglamento: 'reglamento/index.html' },
      output: {
        manualChunks: { react: ['react', 'react-dom'] },
        // everything only the Reglamento uses lives in its own folder (see globIgnores)
        entryFileNames: (c) => (c.name === 'reglamento' ? 'assets/reglamento/[name]-[hash].js' : 'assets/[name]-[hash].js'),
        chunkFileNames: (c) => (c.moduleIds.some((m) => /[\\/](src[\\/]reglamento|node_modules[\\/]three)[\\/]/.test(m)) ? 'assets/reglamento/[name]-[hash].js' : 'assets/[name]-[hash].js'),
        assetFileNames: (a) => (a.names?.some((n) => n.startsWith('reglamento')) ? 'assets/reglamento/[name]-[hash][extname]' : 'assets/[name]-[hash][extname]'),
      },
    },
  },
  server: { host: true },
}
})
