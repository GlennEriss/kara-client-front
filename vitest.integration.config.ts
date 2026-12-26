import { defineConfig } from 'vitest/config'
import path from 'path'

/**
 * Tests d'intégration contre le projet Firebase de DEV (kara-gabon-dev).
 *
 * Lancement : pnpm test:integration (jamais dans le CI de chaque push).
 * Les fichiers sont exécutés l'un après l'autre : ils partagent la base de dev
 * et des comptes de test.
 */
export default defineConfig({
  // Pas de CSS ici : la config PostCSS du site (Tailwind) ne se charge pas sous Vite.
  css: { postcss: { plugins: [] } },
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/integration/**/*.test.ts'],
    setupFiles: ['./tests/integration/setup.ts'],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})
