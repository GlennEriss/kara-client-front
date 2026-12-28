/**
 * Crédit spécial — les versements sur la fiche d'un contrat, dans le
 * navigateur, connecté comme super administrateur de test, sur la base de dev.
 *
 * Chaque test prépare son propre contrat signé au nom du client fictif
 * 9997.MK.010100 (100 000 FCFA, 40 000 par mois, par le code de l'application)
 * et n'ouvre que sa fiche. Tout ce qui est à son nom est supprimé avant et
 * après. Une action seule : pnpm e2e credit-speciale mois-de-repos
 */
import '../helpers/dev-env'
import { expect, test, type Page } from '@playwright/test'
import { devAdminFirestore } from '../../tests/integration/support/admin'
import { ensureTestCreditClient, purgeTestCreditClient } from '../../tests/integration/support/fixtures'
import { testName } from '../../tests/support/test-data'
import { createCreditSpecialeContract, creditContractRef, isoDay, payCreditInstallments } from '../helpers/credit'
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

const paymentsOf = async (creditId: string) =>
  (await devAdminFirestore().collection('creditPayments').where('creditId', '==', creditId).get()).docs.map((d) => ({ id: d.id, ...d.data() }) as Record<string, unknown> & { id: string })

async function openContract(page: Page, contractId: string) {
  await page.goto(`/credit-speciale/contrats/${contractId}`)
  await expect(page.getByText('Échéance 1', { exact: true }).first()).toBeVisible({ timeout: 30_000 })
}

/** Carte de l'échéance `month` dans le calendrier des versements. */
const installmentCard = (page: Page, month: number) =>
  page.locator('[data-slot="card"]').filter({ has: page.getByText(`Échéance ${month}`, { exact: true }) }).last()

test('versement de l’échéance 1 en espèces, puis sa facture en PDF', { tag: ['@versement', '@facture'] }, async ({ page }) => {
  test.setTimeout(180_000)
  const { contract } = await createCreditSpecialeContract()
  await openContract(page, contract.id)

  await test.step('enregistrer le versement de l’échéance 1', async () => {
    await installmentCard(page, 1).click()
    const dialog = page.getByRole('dialog', { name: 'Enregistrer un versement' })
    await expect(dialog.getByRole('spinbutton', { name: 'Montant du versement (FCFA) *' })).toHaveValue('40000')
    await dialog.getByRole('textbox', { name: 'Date de paiement *' }).fill(isoDay(0))
    await dialog.getByRole('radio', { name: 'Espèce' }).check()
    await dialog.getByRole('button', { name: 'Enregistrer le versement' }).click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
  })

  let paymentId = ''
  await expect.poll(async () => (await paymentsOf(contract.id)).length, { timeout: 30_000 }).toBe(1)
  const [payment] = await paymentsOf(contract.id)
  paymentId = payment.id
  expect(payment).toMatchObject({ amount: 40_000, mode: 'cash' })
  await expect.poll(async () => (await creditContractRef(contract.id).get()).get('amountPaid'), { timeout: 30_000 }).toBe(40_000)
  // Le reçu PDF se fabrique en arrière-plan : on l'attend avant d'ouvrir la facture.
  await expect
    .poll(async () => (await devAdminFirestore().collection('creditPayments').doc(paymentId).get()).get('receiptUrl'), { timeout: 30_000 })
    .toBeTruthy()

  await test.step('la facture de l’échéance payée se télécharge en PDF', async () => {
    const card = installmentCard(page, 1)
    await expect(card.getByText('Payé le:')).toBeVisible({ timeout: 30_000 })
    await card.getByRole('button', { name: 'Voir la facture' }).click()
    const dialog = page.getByRole('dialog', { name: /Reçu de Paiement/ })
    await expect(dialog).toContainText('Échéance 1')
    await expect(dialog).toContainText(/40\s?000/)
    const download = page.waitForEvent('download', { timeout: 60_000 })
    await dialog.getByRole('button', { name: /Télécharger/ }).first().click()
    expect((await download).suggestedFilename()).toMatch(/\.pdf$/)
  })
})

test('modifier puis supprimer le versement d’une échéance', { tag: ['@modification-versement', '@suppression-versement'] }, async ({ page }) => {
  test.setTimeout(180_000)
  const { contract } = await createCreditSpecialeContract()
  await payCreditInstallments(contract.id, 40_000, 1)
  const [payment] = await paymentsOf(contract.id)
  await openContract(page, contract.id)

  await test.step('modifier l’heure : le motif est obligatoire', async () => {
    await installmentCard(page, 1).getByRole('button', { name: 'Modifier', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Modifier le versement' })
    await dialog.getByRole('textbox', { name: 'Heure (HH:mm) *' }).fill('11:30')
    const reason = testName('heure de paiement corrigée')
    await dialog.getByRole('textbox', { name: /Motif de la modification/ }).fill(reason)
    await dialog.getByRole('button', { name: 'Modifier le versement' }).click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
    const ref = devAdminFirestore().collection('creditPayments').doc(payment.id)
    await expect.poll(async () => (await ref.get()).get('paymentTime'), { timeout: 30_000 }).toBe('11:30')
    expect((await ref.get()).get('modificationReason')).toBe(reason)
    await expect(installmentCard(page, 1)).toContainText('heure de paiement corrigée', { timeout: 30_000 })
  })

  await test.step('supprimer le versement : l’échéance redevient à payer', async () => {
    await installmentCard(page, 1).getByRole('button', { name: 'Supprimer', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: /Supprimer le paiement/ })
    await dialog.getByRole('button', { name: 'Supprimer le paiement' }).click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
    await expect.poll(async () => (await paymentsOf(contract.id)).length, { timeout: 30_000 }).toBe(0)
    await expect.poll(async () => (await creditContractRef(contract.id).get()).get('amountPaid') ?? 0, { timeout: 30_000 }).toBe(0)
    await expect(installmentCard(page, 1).getByRole('button', { name: 'Voir la facture' })).toHaveCount(0)
  })
})

test('déclarer un mois de repos sur la prochaine échéance', { tag: ['@mois-de-repos'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { contract } = await createCreditSpecialeContract()
  await openContract(page, contract.id)

  await installmentCard(page, 1).getByRole('button', { name: 'Mois de repos' }).click()
  const dialog = page.getByRole('dialog', { name: 'Mois de repos – Échéance 1' })
  const reason = testName('maladie du client')
  await dialog.getByRole('textbox', { name: 'Motif *' }).fill(reason)
  await dialog.getByRole('button', { name: 'Enregistrer le mois de repos' }).click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })

  await expect
    .poll(async () => (await creditContractRef(contract.id).get()).get('restMonths') ?? [], { timeout: 30_000 })
    .toEqual([expect.objectContaining({ monthNumber: 1, reason })])
  await expect(page.getByText('Mois 1 – Repos', { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(reason)).toBeVisible()
  // Aucun versement n'est créé pour un mois de repos.
  expect(await paymentsOf(contract.id)).toHaveLength(0)
})
