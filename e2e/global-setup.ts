/**
 * Avant les parcours E2E : garde anti-prod, nettoyage global des données de
 * test (voir helpers/purge-all.ts), puis une connexion par rôle de
 * test. La session de chaque rôle (cookie serveur et connexion Firebase du
 * navigateur, dans IndexedDB) est enregistrée dans playwright/.auth/
 * (ignoré par Git) et réutilisée par les tests via `asRole()`.
 */
import { chromium, type FullConfig } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { assertDevProject, loadTestEnv } from '../tests/support/env'
import { TEST_ROLES, credentialsFor, type TestRole } from '../tests/support/accounts'
import { purgeAllTestData } from './helpers/purge-all'
import { storageStatePath } from './helpers/roles'

export default async function globalSetup(config: FullConfig) {
  loadTestEnv()
  assertDevProject()

  const baseURL = config.projects[0]?.use.baseURL ?? 'http://localhost:3000'
  if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(baseURL)) {
    throw new Error(`Parcours E2E refusés sur ${baseURL} : ils tournent sur le site local branché sur dev.`)
  }

  // Restes d'un passage interrompu : chaque parcours repart d'une base propre.
  console.log('Nettoyage des données de test :', await purgeAllTestData())

  mkdirSync('playwright/.auth', { recursive: true })
  const browser = await chromium.launch()
  try {
    for (const role of Object.keys(TEST_ROLES) as TestRole[]) {
      const { matricule, email, password } = credentialsFor(role)
      const context = await browser.newContext({ baseURL })
      const page = await context.newPage()
      await page.goto('/login', { timeout: 120_000 })
      await page.locator('#login-matricule').fill(matricule)
      await page.locator('#login-email').fill(email)
      await page.locator('#login-password').fill(password)
      await page.locator('button[type="submit"]').click()
      await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 120_000 })
      // La connexion Firebase du navigateur vit dans IndexedDB : sans elle, la
      // page n'a que le cookie serveur et se croit sans utilisateur ni droits.
      await page.waitForFunction(async () => {
        const dbs = await indexedDB.databases()
        return dbs.some((db) => db.name === 'firebaseLocalStorageDb')
      }, undefined, { timeout: 60_000 })
      await context.storageState({ path: storageStatePath(role), indexedDB: true })
      await context.close()
    }
  } finally {
    await browser.close()
  }
}
