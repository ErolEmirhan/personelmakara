import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import legacy from '@vitejs/plugin-legacy';
import { VitePWA } from 'vite-plugin-pwa';
import { localApiPlugin } from './scripts/vite-local-api.js';
import { deferredBootPlugin } from './scripts/vite-deferred-boot.js';

// Vercel'de kök dizinden sunulur; kasa PC entegrasyonunda /mobile/ alt yolu kullanılır.
const base = process.env.VERCEL ? '/' : '/mobile/';
const appVersion =
  process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ||
  `local-${Date.now().toString(36)}`;

const lockedBranch = String(process.env.VITE_LOCKED_BRANCH || '').trim().toLowerCase();
const isBosna = lockedBranch === 'bosna';

export default defineConfig(({ mode }) => ({
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  plugins: [
    localApiPlugin(mode),
    deferredBootPlugin(),
    {
      name: 'makara-build-version',
      transformIndexHtml(html) {
        const out = html.replaceAll('__MAKARA_BUILD_VERSION__', appVersion);
        return isBosna
          ? out.replace('<title>MAKARA Mobil</title>', '<title>MAKARA Bosna Personel</title>')
              .replace('content="MAKARA Personel"', 'content="Bosna Personel"')
          : out;
      },
    },
    legacy({
      targets: ['Android >= 5', 'Chrome >= 63', 'iOS >= 12', 'not IE 11'],
      modernPolyfills: true,
      renderLegacyChunks: true,
    }),
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      registerType: 'autoUpdate',
      injectRegister: null,
      injectManifest: {
        globPatterns: ['**/*.{ico,png,svg,wav,woff2}'],
        globIgnores: ['**/*.{js,css,mjs,html}', '**/assets/**'],
      },
      devOptions: {
        enabled: true,
        type: 'module',
      },
      includeAssets: ['icons/*.png', 'icons/*.svg', 'logo.png', 'makara.png', 'sounds/*.wav'],
      manifest: {
        name: isBosna ? 'MAKARA Bosna Mobil Sipariş' : 'MAKARA Mobil Sipariş',
        short_name: isBosna ? 'Bosna Personel' : 'MAKARA Personel',
        id: isBosna ? '/?app=bosna' : undefined,
        description: 'MAKARA Satış Sistemi - Mobil Personel Arayüzü',
        theme_color: '#ffffff',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'portrait',
        start_url: base,
        scope: base,
        icons: [
          {
            src: `${base}icons/icon-192.png`,
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: `${base}icons/icon-512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        navigateFallback: null,
        navigateFallbackDenylist: [
          /^\/api\//,
          /^\/assets\//,
          /^\/icons\//,
          /manifest\.webmanifest$/,
          /sw\.js$/,
          /registerSW\.js$/,
          /workbox-.*\.js$/,
        ],
        globPatterns: ['**/*.{js,css,ico,png,svg,woff2,wav}'],
        globIgnores: ['**/index.html'],
        runtimeCaching: [
          {
            urlPattern: /^https?:\/\/.*\/api\/image-proxy/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'product-images',
              expiration: { maxEntries: 500, maxAgeSeconds: 30 * 24 * 60 * 60 },
            },
          },
        ],
      },
    }),
  ],
  base,
  server: {
    host: true,
    port: 5174,
    proxy: {
      '/api': { target: 'http://localhost:3000', changeOrigin: true },
      '/socket.io': { target: 'http://localhost:3000', ws: true },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    cssTarget: 'chrome61',
  },
}));
