import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  root: 'apps/web',
  plugins: [react(), VitePWA({
    registerType: 'autoUpdate',
    strategies: 'injectManifest',
    srcDir: 'src', filename: 'sw.ts',
    injectManifest: { globPatterns: ['**/*.{js,css,html,svg,png,woff2}'] },
    manifest: {
      name: 'Tennis Legends', short_name: 'Legends',
      description: 'Your picks. Your people. Your tennis legacy.',
      theme_color: '#163c2b', background_color: '#f6f7f2',
      display: 'standalone', start_url: '/', scope: '/', orientation: 'any',
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
  })],
  build: { outDir: '../../dist', emptyOutDir: true },
  // Dev only: relay Kalshi's public market data (its API blocks direct browser calls). Production uses the kalshi-odds Edge Function.
  server: { proxy: { '/kalshi-api': { target: 'https://api.elections.kalshi.com', changeOrigin: true, rewrite: (p) => p.replace(/^\/kalshi-api/, '/trade-api/v2') } } },
});
