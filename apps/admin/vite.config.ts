import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig({
  base: '/admin/',
  // The themes also run in the preview worker, where Fast Refresh finds no window.
  plugins: [react({ exclude: [/\/node_modules\//, /\/packages\//] }), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Its WASM file is found relative to its own module, which pre-bundling would move.
  optimizeDeps: { exclude: ['takumi-js', '@takumi-rs/wasm'] },
  worker: { format: 'es' },
  build: { outDir: 'dist', emptyOutDir: true },
  server: { proxy: { '/api': process.env.COOKIEFRAME_URL ?? 'http://localhost:8080' } },
})
