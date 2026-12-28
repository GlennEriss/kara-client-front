/**
 * Caisse imprévue — fin de contrat, dans le navigateur, connecté comme super
 * administrateur de test, sur la base de dev : retrait anticipé (préparation
 * pour signature → demande signée approuvée → remise finalisée), remboursement
 * final d'un contrat soldé, procès-verbal de liquidation.
 *
 * Le contrat est préparé au nom de l'épargnant fictif 9996.MK.010100 et
 * supprimé avant et après (fichiers de remise compris).
 * Une action seule : pnpm e2e caisse-imprevue retrait-anticipe
 */
import '../helpers/dev-env'
import { expect, test, type Page } from '@playwright/test'
import { purgeTestCaisseMember } from '../../tests/integration/support/fixtures'
import { testName } from '../../tests/support/test-data'
import { type Forfait, ciContractRef, createSignedCIContract, payCIMonths, pngImage, signedContractPdf, testForfait, todayISO } from '../helpers/caisse-imprevue'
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

async function openContract(page: Page, contractId: string) {
  await page.goto(`/caisse-imprevue/contrats/${contractId}`)
  await expect(page.getByRole('button', { name: 'Historique des versements' })).toBeVisible({ timeout: 30_000 })
}

/**
 * Fenêtre de remboursement (« Retrait anticipé » ou « Remboursement final ») :
 * motif, préparation enregistrée, PDF à signer téléchargé, pièces jointes,
 * signature confirmée, demande approuvée (ou remise confirmée pour le final).
 */
async function prepareSignAndApprove(page: Page, dialogName: string, reason: string) {
  const dialog = page.getByRole('dialog', { name: dialogName })
  // « Approuver la demande signée » (retrait anticipé), « Confirmer la remise des fonds » (final).
  const approve = dialog.getByRole('button', { name: /^(Approuver la demande signée|Confirmer la remise des fonds)$/ })
  await expect(approve).toBeDisabled()

  await dialog.getByRole('textbox', { name: /^Motif/ }).fill(reason)
  await dialog.getByRole('button', { name: 'Enregistrer pour signature' }).click()
  await expect(page.getByText('Préparation enregistrée. Vous pouvez télécharger le PDF à signer.')).toBeVisible({ timeout: 30_000 })

  const download = page.waitForEvent('download', { timeout: 60_000 })
  await dialog.getByRole('button', { name: 'Télécharger la demande à faire signer' }).click()
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/)

  const inputs = dialog.locator('input[type="file"]')
  for (let index = 0; index < (await inputs.count()); index++) {
    const accept = (await inputs.nth(index).getAttribute('accept')) ?? ''
    await inputs.nth(index).setInputFiles(accept.includes('pdf') ? signedContractPdf() : pngImage('justificatif-TEST-AUTO.png'))
  }
  // Remboursement final : la remise est enregistrée dans la même fenêtre.
  const handoverDate = dialog.getByRole('textbox', { name: 'Date réelle de remise *' })
  if (await handoverDate.count()) {
    // Aujourd'hui, à l'heure qu'il est : une remise dans le futur est refusée.
    const now = new Date()
    await handoverDate.fill(todayISO())
    await dialog.getByRole('textbox', { name: 'Heure réelle de remise *' })
      .fill(`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`)
  }
  // Le PDF signé doit porter la référence de la préparation.
  await expect(approve).toBeDisabled()
  await dialog.getByRole('checkbox', { name: /^Je confirme/ }).check()
  await approve.click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })
}

/** « Finaliser la remise » : preuve, confirmation, clôture. */
async function finalizeHandover(page: Page) {
  await page.getByRole('button', { name: 'Finaliser la remise' }).click()
  const dialog = page.getByRole('dialog', { name: 'Finaliser le retrait et la clôture' })
  const confirm = dialog.getByRole('button', { name: 'Confirmer la remise et clôturer' })
  await dialog.locator('input[type="file"]').setInputFiles(pngImage('remise-TEST-AUTO.png'))
  await expect(confirm).toBeDisabled()
  await dialog.getByRole('checkbox', { name: /Je confirme que l’argent a réellement été remis/ }).check()
  await confirm.click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })
}

test('retrait anticipé : préparation, demande signée approuvée, remise finalisée', { tag: ['@retrait-anticipe', '@remise'] }, async ({ page }) => {
  test.setTimeout(240_000)
  const { contractId } = await createSignedCIContract(forfait)
  await payCIMonths(contractId, forfait.amountPerMonth, 1)
  await openContract(page, contractId)
  // Contrat non soldé : seul le retrait anticipé est possible.
  await expect(page.getByRole('button', { name: 'Demander remboursement final' })).toBeDisabled()

  await test.step('préparer, faire signer et approuver la demande', async () => {
    await page.getByRole('button', { name: 'Demander retrait anticipé' }).click()
    await expect(page.getByRole('dialog', { name: 'Retrait anticipé' })).toContainText('Montant total versé')
    await prepareSignAndApprove(page, 'Retrait anticipé', testName('besoin urgent, retrait anticipé'))
    await expect(page.getByText('Demande de retrait anticipé créée avec succès')).toBeVisible({ timeout: 30_000 })
  })

  const refunds = ciContractRef(contractId).collection('earlyRefunds')
  await expect.poll(async () => (await refunds.get()).size, { timeout: 30_000 }).toBe(1)
  const [refund] = (await refunds.get()).docs
  expect(refund.data()).toMatchObject({ type: 'EARLY', status: 'APPROVED' })
  // Le retrait anticipé résilie le contrat ; les deux demandes sont fermées.
  expect((await ciContractRef(contractId).get()).get('status')).toBe('CANCELED')
  await expect(page.getByRole('button', { name: 'Demander retrait anticipé' })).toBeDisabled()

  await test.step('finaliser la remise de l’argent', async () => {
    await finalizeHandover(page)
  })
  await expect.poll(async () => (await refunds.doc(refund.id).get()).get('status'), { timeout: 30_000 }).toBe('PAID')
  expect((await refunds.doc(refund.id).get()).get('proofPath')).toContain(`contracts-ci/refunds/${contractId}/`)
  expect((await ciContractRef(contractId).get()).get('status')).toBe('CANCELED')
  await expect(page.getByRole('button', { name: 'Finaliser la remise' })).toHaveCount(0)
})

test('remboursement final d’un contrat entièrement payé', { tag: ['@remboursement-final'] }, async ({ page }) => {
  test.setTimeout(300_000)
  const { contractId } = await createSignedCIContract(forfait)
  await payCIMonths(contractId, forfait.amountPerMonth, forfait.durationInMonths)
  await openContract(page, contractId)
  await expect(page.getByText(new RegExp(`Mois payés\\s*:\\s*${forfait.durationInMonths}\\s*/\\s*${forfait.durationInMonths}`)).first()).toBeVisible({ timeout: 30_000 })
  // Tous les mois payés : le retrait anticipé n'a plus lieu d'être.
  await expect(page.getByRole('button', { name: 'Demander retrait anticipé' })).toBeDisabled()

  await page.getByRole('button', { name: 'Demander remboursement final' }).click()
  await prepareSignAndApprove(page, 'Remboursement final', testName('fin de contrat, remboursement final'))

  const refunds = ciContractRef(contractId).collection('earlyRefunds')
  await expect.poll(async () => (await refunds.get()).size, { timeout: 30_000 }).toBe(1)
  const [refund] = (await refunds.get()).docs
  expect(refund.get('type')).toBe('FINAL')
  if (refund.get('status') === 'APPROVED') {
    await finalizeHandover(page)
    await expect.poll(async () => (await refunds.doc(refund.id).get()).get('status'), { timeout: 30_000 }).toBe('PAID')
  }
  expect((await refunds.doc(refund.id).get()).get('status')).toBe('PAID')
  await expect.poll(async () => (await ciContractRef(contractId).get()).get('status'), { timeout: 30_000 }).toBe('FINISHED')
  await expect(page.getByText('Contrat terminé').first()).toBeVisible({ timeout: 30_000 })
})

test('générer le procès-verbal de liquidation', { tag: ['@proces-verbal'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { contractId } = await createSignedCIContract(forfait)
  await payCIMonths(contractId, forfait.amountPerMonth, 1)
  await openContract(page, contractId)

  await page.getByRole('button', { name: 'Générer le procès-verbal de liquidation' }).click()
  const dialog = page.getByRole('dialog').last()
  await expect(dialog).toContainText(/liquidation/i, { timeout: 30_000 })
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await dialog.getByRole('button', { name: /Télécharger/ }).first().click()
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/)
})
