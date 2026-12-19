import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@tracesnap/trace-schema': resolve(
        __dirname,
        '../../packages/trace-schema/src/index.ts',
      ),
      '@tracesnap/screenshot-export': resolve(
        __dirname,
        '../../packages/screenshot-export/src/index.ts',
      ),
    },
  },
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
  },
});
