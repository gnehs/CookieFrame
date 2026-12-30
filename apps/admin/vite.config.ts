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
  // One file: a lazy chunk that imports from the worker's own file makes Safari run the worker a second
  // time, and the copy takes over its messages without a scene to draw.
  worker: { format: 'es', rolldownOptions: { output: { codeSplitting: false } } },
  build: { outDir: 'dist', emptyOutDir: true },
  server: { proxy: { '/api': process.env.COOKIEFRAME_URL ?? 'http://localhost:8080' } },
})
