import { execSync } from 'node:child_process';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

function appVersion(): string {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return 'dev';
  }
}

export default defineConfig({
  define: { APP_VERSION: JSON.stringify(appVersion()) },
  plugins: [
    // Must come before react().
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'prompt',
      injectRegister: false, // registered by src/core/pwa/register.ts
      injectManifest: {
        // `wasm` is not in Workbox's default globs; the SQLite builds are > 2 MiB.
        globPatterns: ['**/*.{js,css,html,wasm,svg,png,woff2}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        rollupFormat: 'iife', // classic worker: registered without type: 'module'
      },
      manifest: {
        id: '/',
        name: 'Daybook',
        short_name: 'Daybook',
        description: 'A calm, offline-first personal app.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        lang: 'en-GB',
        background_color: '#f7f5f0',
        theme_color: '#f7f5f0',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      // Lets `npm run dev` serve the real service worker if you want to try it.
      devOptions: { enabled: false },
    }),
  ],
  // PowerSync: keep the SDK out of dep pre-bundling so its worker/wasm URLs resolve.
  optimizeDeps: { exclude: ['@powersync/web'] },
  worker: { format: 'es' },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
