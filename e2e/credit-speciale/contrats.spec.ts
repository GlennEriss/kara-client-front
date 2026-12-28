/**
 * Crédit spécial — la liste des contrats et les actions de chaque ligne, dans
 * le navigateur, connecté comme super administrateur de test, sur la base de dev.
 *
 * Chaque test prépare son propre contrat signé au nom du client fictif
 * 9997.MK.010100 et filtre la liste sur son identifiant : il n'agit jamais sur
 * une autre ligne. Tout ce qui est à son nom est supprimé avant et après.
 * Une action seule : pnpm e2e credit-speciale remplacer-contrat
 */
import '../helpers/dev-env'
import { expect, test, type Page } from '@playwright/test'
import { ensureTestCreditClient, purgeTestCreditClient } from '../../tests/integration/support/fixtures'
import { createCreditSpecialeContract, creditContractRef, creditDemandRef } from '../helpers/credit'
import { asRole } from '../helpers/roles'

test.use({ ...asRole('superadmin'), actionTimeout: 30_000 })

test.beforeEach(async () => {
  await purgeTestCreditClient()
  await ensureTestCreditClient()
})
test.afterAll(async () => {
  await purgeTestCreditClient()
  expect(await purgeTestCreditClient()).toEqual({ contracts: 0, demands: 0 })
})

/** Liste filtrée sur le contrat de test, puis menu d'actions de sa ligne. */
async function openRowMenu(page: Page, contractId: string) {
  await page.goto(`/credit-speciale/contrats?search=${encodeURIComponent(contractId)}`)
  await page.getByRole('button', { name: `Actions du contrat ${contractId}` }).first().click()
}

test('retrouver son contrat dans la liste et voir ses informations', { tag: ['@liste-contrats'] }, async ({ page }) => {
  test.setTimeout(120_000)
  const { contract } = await createCreditSpecialeContract()
  await openRowMenu(page, contract.id)
  for (const action of ['Voir les informations', 'Voir le contrat signé', 'Remplacer le contrat signé', 'Supprimer le contrat']) {
    await expect(page.getByRole('menuitem', { name: action })).toBeVisible()
  }
  await page.getByRole('menuitem', { name: 'Voir les informations' }).click()
  const dialog = page.getByRole('dialog', { name: 'Détails du contrat' })
  await expect(dialog).toContainText('Client TEST-AUTO')
  await expect(dialog).toContainText(/100\s000/)
})

test('remplacer le contrat signé depuis la liste', { tag: ['@remplacer-contrat'] }, async ({ page }) => {
  test.setTimeout(120_000)
  const { contract } = await createCreditSpecialeContract()
  const before = (await creditContractRef(contract.id).get()).get('signedContractPath')
  expect(before).toBeTruthy()

  await openRowMenu(page, contract.id)
  await page.getByRole('menuitem', { name: 'Remplacer le contrat signé' }).click()
  const dialog = page.getByRole('dialog', { name: 'Modifier le contrat signé' })
  await dialog.locator('#replaceFile').setInputFiles({
    name: 'contrat-credit-remplace-TEST-AUTO.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n% remplacement\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'),
  })
  await dialog.getByRole('button', { name: 'Remplacer', exact: true }).click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })

  await expect
    .poll(async () => (await creditContractRef(contract.id).get()).get('signedContractPath'), { timeout: 30_000 })
    .not.toBe(before)
  expect((await creditContractRef(contract.id).get()).get('status')).toBe('ACTIVE')
})

test('supprimer un contrat : il faut recopier son identifiant', { tag: ['@suppression-contrat'] }, async ({ page }) => {
  test.setTimeout(120_000)
  const { contract, demandId } = await createCreditSpecialeContract()
  await openRowMenu(page, contract.id)
  await page.getByRole('menuitem', { name: 'Supprimer le contrat' }).click()
  const dialog = page.getByRole('dialog', { name: 'Supprimer définitivement le contrat' })
  const submit = dialog.getByRole('button', { name: 'Supprimer définitivement' })
  await dialog.getByPlaceholder("Recopiez l'ID du contrat").fill('MK_CSP_MAUVAIS_ID')
  await expect(submit).toBeDisabled()
  await dialog.getByPlaceholder("Recopiez l'ID du contrat").fill(contract.id)
  await submit.click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })

  // Le contrat disparaît, et sa demande avec lui.
  await expect.poll(async () => (await creditContractRef(contract.id).get()).exists, { timeout: 30_000 }).toBe(false)
  expect((await creditDemandRef(demandId).get()).exists).toBe(false)
})
