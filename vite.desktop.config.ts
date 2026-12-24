import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/postcss';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const rootDir = __dirname;

export default defineConfig({
  root: resolve(rootDir, 'desktop'),
  publicDir: resolve(rootDir, 'public'),
  base: './',
  css: {
    postcss: {
      plugins: [tailwindcss()],
    },
  },
  plugins: [react()],
  resolve: {
    alias: {
      '@': rootDir,
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: resolve(rootDir, 'dist-desktop'),
    emptyOutDir: true,
    target: 'es2020',
  },
});
