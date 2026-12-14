import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    rolldownOptions: {
      output: {
        // Third-party code in its own long-cached chunk: app deploys change
        // only the small app/page chunks, so returning visitors keep vendor.
        codeSplitting: { groups: [{ name: 'vendor', test: /[\\/]node_modules[\\/]/ }] },
      },
    },
  },
  server: {
    port: 8082,
    // Pages are lazy chunks, so by default Vite compiles each one on first
    // request. Pre-compile them at startup so the first visit to a page in
    // dev doesn't stall.
    warmup: { clientFiles: ['./src/main.tsx', './src/pages/**/*.tsx'] },
    // Dev only: the prod API's CORS allowlist is app.ultiqapp.com, so the
    // browser talks to /api on this origin and Vite forwards it server-side.
    proxy: {
      '/api': {
        target: process.env.API_PROXY_TARGET ?? 'https://api.ultiqapp.com',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ''),
      },
    },
  },
})
