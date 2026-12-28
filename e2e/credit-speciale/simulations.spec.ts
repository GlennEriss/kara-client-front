/**
 * Crédit spécial — la page des simulations, dans le navigateur, connecté comme
 * super administrateur de test, sur la base de dev. Simple calcul : rien
 * n'est écrit en base. Une action seule : pnpm e2e credit-speciale simulation
 */
import { expect, test } from '@playwright/test'
import { asRole } from '../helpers/roles'

test.use({ ...asRole('superadmin'), actionTimeout: 30_000 })

test('simulation standard : 100 000 FCFA à 10 %, 40 000 par mois', { tag: ['@simulation'] }, async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/credit-speciale/simulations')
  const tab = page.getByRole('tabpanel', { name: 'Simulation standard' })
  await tab.getByRole('spinbutton', { name: 'Montant emprunté (FCFA)' }).fill('100000')
  await tab.getByRole('spinbutton', { name: "Taux d'intérêt mensuel (%)" }).fill('10')
  await tab.getByRole('spinbutton', { name: 'Mensualité souhaitée (FCFA)' }).fill('40000')
  await tab.getByRole('button', { name: 'Calculer la simulation' }).click()

  const main = page.getByRole('main')
  await expect(main.getByText('Résultats de la simulation')).toBeVisible({ timeout: 30_000 })
  // Intérêts composés : 10 000 + 7 000 + 3 700 + 70, sur 4 mois.
  await expect(main).toContainText(/Total intérêts\s*20\s770 FCFA/)
  await expect(main).toContainText(/Total à rembourser\s*120\s770 FCFA/)
  await expect(main).toContainText('Échéancier calculé (4 mois)')
  await expect(main.getByRole('row').filter({ hasText: 'M4' }).first()).toContainText(/770 FCFA/)

  const download = page.waitForEvent('download', { timeout: 60_000 })
  await main.getByRole('button', { name: 'Télécharger PDF' }).first().click()
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/)
})

test('simulation proposée : la mensualité pour un nombre de mois choisi', { tag: ['@simulation'] }, async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/credit-speciale/simulations')
  await page.getByRole('tab', { name: 'Simulation proposée' }).click()
  const tab = page.getByRole('tabpanel', { name: 'Simulation proposée' })
  await tab.getByRole('spinbutton', { name: 'Montant emprunté (FCFA)' }).fill('100000')
  await tab.getByRole('spinbutton', { name: 'Nombre de mois (0 à 7 max)' }).fill('4')
  await tab.getByRole('spinbutton', { name: "Taux d'intérêt mensuel (%)" }).fill('10')
  await tab.getByRole('button', { name: 'Calculer la simulation' }).click()

  const main = page.getByRole('main')
  await expect(main.getByText('Résultats de la simulation')).toBeVisible({ timeout: 30_000 })
  await expect(main).toContainText(/Durée\s*4 mois/)
  // L'échéancier de référence (7 mois) reste affiché à côté pour comparer.
  await expect(main).toContainText('Échéancier calculé (4 mois)')
  await expect(main).toContainText('Échéancier référence (7 mois)')
})
