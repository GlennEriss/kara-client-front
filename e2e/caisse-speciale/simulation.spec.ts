/**
 * Caisse spéciale — la page de simulation, dans le navigateur, connecté comme
 * super administrateur de test, sur la base de dev. Elle lit le barème actif
 * et n'écrit rien en base.
 * Une action seule : pnpm e2e caisse-speciale simulation
 */
import '../helpers/dev-env'
import { expect, test } from '@playwright/test'
import { asRole } from '../helpers/roles'

test.use({ ...asRole('superadmin'), actionTimeout: 30_000 })

const amount = (text: string) => Number(text.replace(/\D/g, ''))

test('simuler un contrat Standard : échéancier, bonus, montant final et exports', { tag: ['@simulation'] }, async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/caisse-speciale/simulation')
  await page.getByRole('spinbutton', { name: 'Montant mensuel (FCFA)' }).fill('10000')
  await page.getByRole('spinbutton', { name: 'Durée prévue (mois, 1-12)' }).fill('6')
  await page.getByRole('button', { name: 'Lancer la simulation' }).click()

  const rows = page.getByRole('table').getByRole('row', { name: /^M\d+ / })
  await expect(rows).toHaveCount(6, { timeout: 30_000 })
  await expect(page.getByRole('row', { name: /^Total / })).toContainText(/60\s000/)

  // Le bonus d'une ligne est celui de tout le contrat à cette échéance : au
  // terme, c'est celui de la dernière ligne, jamais la somme des lignes.
  const lastBonus = amount(await rows.last().getByRole('cell').last().innerText())
  const finalAmount = page.getByText('Montant final', { exact: true }).locator('xpath=following-sibling::p[1]')
  expect(amount(await finalAmount.innerText())).toBe(60_000 + lastBonus)

  for (const [button, extension] of [['Exporter PDF', /\.pdf$/], ['Exporter Excel', /\.xlsx$/]] as const) {
    const downloading = page.waitForEvent('download')
    await page.getByRole('button', { name: button }).click()
    expect((await downloading).suggestedFilename()).toMatch(extension)
  }
})
