/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '../..');

export default defineConfig(({ mode }) => {
  // Read VITE_* from the repo-root .env so one file configures everything.
  const env = loadEnv(mode, rootDir, 'VITE_');
  return {
    plugins: [react(), tailwindcss()],
    envDir: rootDir,
    server: {
      port: 5173,
      strictPort: true,
      // Proxy keeps the browser same-origin in dev; VITE_API_URL can override for prod builds.
      proxy: env.VITE_API_URL
        ? undefined
        : { '/api': { target: 'http://localhost:4000', changeOrigin: true } },
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./vitest.setup.ts'],
      include: ['src/**/*.test.{ts,tsx}'],
    },
  };
});
