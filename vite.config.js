import { defineConfig } from 'vite'

export default defineConfig({
  root: 'src',
  base: './',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    assetsInlineLimit: 100000,
    modulePreload: false,
    chunkSizeWarningLimit: 750,
  },
})
