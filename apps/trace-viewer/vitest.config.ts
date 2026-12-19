import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

export default defineConfig({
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
  test: {
    environment: 'node',
    include: ['src/**/__tests__/**/*.test.ts'],
  },
});
