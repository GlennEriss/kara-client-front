/**
 * Caisse imprévue — un contrat à versements quotidiens, dans le navigateur,
 * connecté comme super administrateur de test, sur la base de dev : versement
 * libre du jour depuis le calendrier, cumul sur le mois en cours.
 *
 * Le contrat est préparé au nom de l'épargnant fictif 9996.MK.010100 et
 * supprimé avant et après. Une action seule : pnpm e2e caisse-imprevue contrat-quotidien
 */
import '../helpers/dev-env'
import { expect, test } from '@playwright/test'
import { purgeTestCaisseMember } from '../../tests/integration/support/fixtures'
import { type Forfait, ciContractRef, ciMonth, createSignedCIContract, pngImage, testForfait } from '../helpers/caisse-imprevue'
import { asRole } from '../helpers/roles'

test.use({ ...asRole('superadmin'), actionTimeout: 30_000 })

let forfait: Forfait

test.beforeAll(async () => {
  forfait = await testForfait()
})
test.beforeEach(async () => {
  await purgeTestCaisseMember()
})
test.afterAll(async () => {
  await purgeTestCaisseMember()
  expect(await purgeTestCaisseMember()).toEqual({ csContracts: 0, csDemands: 0, ciContracts: 0, ciDemands: 0 })
})

test('versement libre du jour depuis le calendrier d’un contrat quotidien', { tag: ['@contrat-quotidien', '@versement-quotidien'] }, async ({ page }) => {
  test.setTimeout(180_000)
  const { contractId } = await createSignedCIContract(forfait, 'DAILY')
  expect((await ciContractRef(contractId).get()).get('paymentFrequency')).toBe('DAILY')

  await page.goto(`/caisse-imprevue/contrats/${contractId}`)
  await expect(page.getByText('Contrat Journalier CI')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('Calendrier des Versements Quotidiens')).toBeVisible()

  const amount = Math.round(forfait.amountPerMonth / 4)
  await test.step('cliquer sur la case du jour (échéance M1)', async () => {
    const today = String(new Date().getDate())
    await page
      .locator('div[class*="min-h-[60px]"]')
      .filter({ has: page.getByText(today, { exact: true }) })
      .filter({ hasText: 'M1' })
      .first()
      .click()
  })

  await test.step('enregistrer un versement partiel en espèces', async () => {
    const dialog = page.getByRole('dialog', { name: 'Versement quotidien' })
    const amountField = dialog.getByRole('textbox', { name: /Montant du versement/ })
    // Contrat quotidien : le montant est libre.
    await expect(amountField).toBeEnabled()
    await amountField.fill(String(amount))
    await dialog.getByRole('radio', { name: 'Espèce' }).click()
    await dialog.locator('input[type="file"]').setInputFiles(pngImage('preuve-TEST-AUTO.png'))
    await dialog.getByRole('button', { name: 'Enregistrer le versement' }).click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
  })

  await expect.poll(async () => (await ciMonth(contractId, 0))?.accumulatedAmount, { timeout: 30_000 }).toBe(amount)
  const month = await ciMonth(contractId, 0)
  // Un quart de l'objectif : le mois n'est pas soldé.
  expect(month?.status).not.toBe('PAID')
  expect(month?.versements).toEqual([expect.objectContaining({ amount, mode: 'cash' })])
  // « Versé: » puis le montant, dans deux éléments (espace insécable entre milliers).
  const shown = new RegExp(`^${amount.toLocaleString('fr-FR').replace(/\s/g, '\\s')}\\s*FCFA$`)
  await expect(page.getByText(shown).first()).toBeVisible({ timeout: 30_000 })
})
