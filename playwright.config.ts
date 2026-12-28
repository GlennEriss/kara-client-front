import { defineConfig, devices } from '@playwright/test';

/**
 * Configuration Playwright pour les tests E2E KARA
 *
 * Les parcours tournent sur le site local branché sur le projet Firebase de
 * DEV (kara-gabon-dev), avec les comptes de test par rôle (`pnpm test:accounts`).
 * e2e/global-setup.ts refuse tout autre projet et connecte chaque rôle une fois.
 *
 * Par défaut : Chrome desktop seulement. E2E_ALL_DEVICES=1 ajoute mobile et tablette.
 *
 * @see https://playwright.dev/docs/test-configuration
 */

export default defineConfig({
  testDir: './e2e',

  globalSetup: './e2e/global-setup.ts',

  /*
   * Anciens scénarios (janvier-mars 2026) : ils écrivent dans la base (approbations,
   * rejets, géographie) avec un ancien compte fictif. Mis de côté jusqu'à leur
   * reprise section par section ; E2E_LEGACY=1 les relance.
   */
  testIgnore: process.env.E2E_LEGACY
    ? []
    : [
        'auth.spec.ts',
        'geographie.spec.ts',
        'references.spec.ts',
        'registration.spec.ts',
        'registration/**',
        'membership-requests-v2/**',
        'memberships/**',
      ],
  
  /* Timeout par test */
  timeout: 60 * 1000,
  
  /* Timeout pour les assertions */
  /* La base de dev répond plus lentement qu'une base locale. */
  expect: {
    timeout: 15000
  },
  
  /* Les parcours partagent la base de dev et les comptes de test : un à la fois. */
  fullyParallel: false,
  
  /* Échec du build si CI, sinon continuer */
  forbidOnly: !!process.env.CI,
  
  /* Retry seulement en CI */
  retries: process.env.CI ? 2 : 0,
  
  /* Workers */
  workers: process.env.CI ? 1 : 1,
  
  /* Reporter à utiliser */
  reporter: process.env.CI 
    ? [['html'], ['json', { outputFile: 'test-results/results.json' }]]
    : [['html'], ['list']],
  
  /* Options partagées pour tous les projets */
  use: {
    /* URL de base pour les tests */
    baseURL: process.env.PLAYWRIGHT_TEST_BASE_URL || 'http://localhost:3000',
    
    /* Collecter la trace en cas d'échec */
    trace: 'on-first-retry',
    
    /* Screenshot en cas d'échec */
    screenshot: 'only-on-failure',
    
    /* Vidéo en cas d'échec */
    video: 'retain-on-failure',

    /* Ralenti pour suivre un parcours à l'écran (--headed) : PLAYWRIGHT_SLOWMO=600 */
    launchOptions: { slowMo: Number(process.env.PLAYWRIGHT_SLOWMO) || 0 },
  },

  /* Configuration des projets (navigateurs) */
  projects: [
    // Tests Desktop Chrome (principal)
    {
      name: 'chromium',
      use: { 
        ...devices['Desktop Chrome'],
      },
    },

    ...(process.env.E2E_ALL_DEVICES
      ? [
          { name: 'mobile', use: { ...devices['Pixel 5'] } },
          { name: 'tablet', use: { ...devices['iPad Pro'] } },
        ]
      : []),
  ],

  /* Serveur de développement pour les tests 
   * Le serveur sera démarré automatiquement avant les tests
   */
  webServer: {
    command: 'pnpm dev',
    // Le site déjà lancé sur un autre port (PLAYWRIGHT_TEST_BASE_URL) est réutilisé tel quel.
    url: process.env.PLAYWRIGHT_TEST_BASE_URL || 'http://localhost:3000',
    reuseExistingServer: !process.env.CI, // Réutiliser le serveur existant en local si disponible
    timeout: 120 * 1000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
