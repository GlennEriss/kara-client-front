/**
 * Caisse imprévue — les aides financières (supports), dans le navigateur,
 * connecté comme super administrateur de test, sur la base de dev : aide
 * accordée après 3 mois payés, remboursement prioritaire au mois suivant,
 * historique des aides.
 *
 * Le contrat est préparé au nom de l'épargnant fictif 9996.MK.010100 et
 * supprimé avant et après. Une action seule : pnpm e2e caisse-imprevue aide
 */
import '../helpers/dev-env'
import { expect, test } from '@playwright/test'
import { devAdminFirestore } from '../../tests/integration/support/admin'
import { purgeTestCaisseMember } from '../../tests/integration/support/fixtures'
import { type Forfait, ciContractRef, createSignedCIContract, payCIMonths, pngImage, testForfait } from '../helpers/caisse-imprevue'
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

const supports = (contractId: string) => ciContractRef(contractId).collection('supports')

test('accorder une aide, la rembourser au mois suivant et la retrouver dans l’historique', { tag: ['@aide', '@remboursement-aide', '@historique-aides'] }, async ({ page }) => {
  test.setTimeout(240_000)
  const { contractId } = await createSignedCIContract(forfait)
  const aid = Math.round(forfait.amountPerMonth * 1.5)

  await test.step('avant 3 mois payés, pas d’aide possible', async () => {
    await payCIMonths(contractId, forfait.amountPerMonth, 2)
    await page.goto(`/caisse-imprevue/contrats/${contractId}`)
    await expect(page.getByRole('button', { name: 'Historique des versements' })).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole('button', { name: 'Demander une aide' })).toHaveCount(0)
  })

  await test.step('accorder l’aide avec le document signé', async () => {
    await payCIMonths(contractId, forfait.amountPerMonth, 1, 2)
    await page.reload()
    await page.getByRole('button', { name: 'Demander une aide' }).click()
    const dialog = page.getByRole('dialog', { name: 'Demander une aide financière' })
    const grant = dialog.getByRole('button', { name: "Accorder l'aide" })
    await dialog.getByRole('textbox', { name: "Montant de l'aide (FCFA) *" }).fill(String(aid))
    // Sans le document signé par le membre, rien n'est accordé.
    await expect(grant).toBeDisabled()
    await dialog.locator('input[type="file"]').setInputFiles({ name: 'aide-TEST-AUTO.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') })
    await grant.click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
  })

  const [support] = (await supports(contractId).get()).docs
  expect(support.data()).toMatchObject({ status: 'ACTIVE', amount: aid, amountRemaining: aid })
  // L'aide est déduite des derniers mois payés.
  const deducted = (support.get('deductions') as { amount: number }[]).reduce((sum, d) => sum + d.amount, 0)
  expect(deducted).toBe(aid)
  const document = await devAdminFirestore().collection('documents').doc(support.get('documentId')).get()
  expect(document.get('type')).toBe('SUPPORT_CI')
  await expect(page.getByText('Support à rembourser').first()).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'Demander une aide' })).toHaveCount(0)

  await test.step('le mois suivant commence par rembourser l’aide', async () => {
    await page.getByText('M4', { exact: true }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Remboursement du Support' })
    await expect(dialog).toContainText('Montant restant à rembourser')
    await expect(dialog.getByRole('textbox', { name: 'Montant du remboursement (FCFA) *' })).toHaveValue(String(aid))
    const repay = dialog.getByRole('button', { name: 'Rembourser le support' })
    await expect(repay).toBeDisabled()
    await dialog.locator('input[type="file"]').setInputFiles(pngImage('remboursement-TEST-AUTO.png'))
    await repay.click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
  })

  await expect.poll(async () => (await supports(contractId).doc(support.id).get()).get('status'), { timeout: 30_000 }).toBe('REPAID')
  const repaid = (await supports(contractId).doc(support.id).get()).data()!
  expect(repaid).toMatchObject({ amountRepaid: aid, amountRemaining: 0 })
  // Le remboursement garde l'administrateur qui l'a enregistré.
  expect(repaid.repayments).toEqual([expect.objectContaining({ amount: aid, monthIndex: 3, createdBy: repaid.approvedBy })])

  await test.step('l’historique des aides résume l’aide soldée', async () => {
    await page.goto(`/caisse-imprevue/contrats/${contractId}/aides`)
    await expect(page.getByText('Historique des Aides Financières')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText('Liste des Aides (1)')).toBeVisible()
    await expect(page.getByText('Aide 1', { exact: true })).toBeVisible()
    await expect(page.getByText(/Déductions appliquées \(\d\)/)).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Détails des remboursements' })).toBeVisible()
  })
})
