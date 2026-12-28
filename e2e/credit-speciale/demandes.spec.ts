/**
 * Crédit spécial — les demandes, dans le navigateur, connecté comme super
 * administrateur de test, sur la base de dev.
 *
 * Chaque test prépare sa propre demande au nom du client fictif 9997.MK.010100
 * et n'ouvre que sa fiche ; tout ce qui est à son nom est supprimé avant et
 * après. Une action seule : pnpm e2e credit-speciale rejet
 */
import '../helpers/dev-env'
import { expect, test } from '@playwright/test'
import { devAdminFirestore } from '../../tests/integration/support/admin'
import { TEST_CREDIT_CLIENT, ensureTestCreditClient, purgeTestCreditClient } from '../../tests/integration/support/fixtures'
import { testName } from '../../tests/support/test-data'
import { approveDemand, createDemandForTestClient, createPendingCreditDemand, creditDemandRef, onlyIdFor } from '../helpers/credit'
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

test('créer une demande depuis la liste puis l’approuver', { tag: ['@creation', '@approbation'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const cause = testName('nouvelle demande de crédit spécial')
  await createDemandForTestClient(page, '/credit-speciale/demandes', '150000', '50000', cause)

  const demandId = await onlyIdFor('creditDemands')
  expect(demandId).toMatch(/^MK_DEMANDE_CSP_9997_/)
  expect((await creditDemandRef(demandId).get()).data()).toMatchObject({
    status: 'PENDING', creditType: 'SPECIALE', amount: 150000, monthlyPaymentAmount: 50000, cause, clientId: TEST_CREDIT_CLIENT.id,
  })

  await approveDemand(page, `/credit-speciale/demandes/${demandId}`, demandId, '150000')
  await page.goto(`/credit-speciale/demandes/${demandId}`)
  await expect(page.getByRole('button', { name: 'Créer le contrat' }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 })
})

test('rejeter une demande puis la réouvrir', { tag: ['@rejet', '@reouverture'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { id: demandId } = await createPendingCreditDemand()

  await test.step('rejeter : motif obligatoire', async () => {
    await page.goto(`/credit-speciale/demandes/${demandId}`)
    await page.getByRole('button', { name: 'Rejeter la demande' }).click()
    const dialog = page.getByRole('dialog', { name: 'Rejeter la demande' })
    const reject = dialog.getByRole('button', { name: 'Rejeter', exact: true })
    await expect(reject).toBeDisabled()
    const reason = testName('garant insuffisant')
    await dialog.getByRole('textbox', { name: 'Motif du rejet *' }).fill(reason)
    await reject.click()
    // Après le rejet, la page revient à la liste des demandes.
    await page.waitForURL(/\/credit-speciale\/demandes$/, { timeout: 30_000 })
    await expect.poll(async () => (await creditDemandRef(demandId).get()).get('status')).toBe('REJECTED')
    expect((await creditDemandRef(demandId).get()).get('adminComments')).toBe(reason)
  })

  await test.step('réouvrir : le motif du rejet est rappelé', async () => {
    await page.goto(`/credit-speciale/demandes/${demandId}`)
    await expect(page.getByRole('button', { name: 'Approuver la demande' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Réouvrir la demande' }).click()
    const dialog = page.getByRole('dialog', { name: 'Réouvrir la demande' })
    await expect(dialog).toContainText('garant insuffisant')
    const confirm = dialog.getByRole('button', { name: 'Réouvrir la demande' })
    await expect(confirm).toBeDisabled()
    await dialog.getByRole('textbox', { name: 'Motif de réouverture *' }).fill(testName('nouveau garant proposé'))
    await confirm.click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect.poll(async () => (await creditDemandRef(demandId).get()).get('status'), { timeout: 30_000 }).toBe('PENDING')
    await page.goto(`/credit-speciale/demandes/${demandId}`)
    await expect(page.getByRole('button', { name: 'Approuver la demande' })).toBeVisible({ timeout: 30_000 })
  })
})

test('modifier le montant, la mensualité et le motif d’une demande', { tag: ['@modification'] }, async ({ page }) => {
  test.setTimeout(120_000)
  const { id: demandId } = await createPendingCreditDemand()
  await page.goto(`/credit-speciale/demandes/${demandId}`)
  await page.getByRole('button', { name: 'Modifier la demande' }).click()

  const dialog = page.getByRole('dialog', { name: 'Modifier la demande de crédit' })
  await expect(dialog.getByRole('spinbutton', { name: 'Montant (FCFA)' })).toHaveValue('100000')
  await dialog.getByRole('spinbutton', { name: 'Montant (FCFA)' }).fill('120000')
  await dialog.getByRole('spinbutton', { name: 'Mensualité souhaitée (FCFA)' }).fill('45000')
  const cause = testName('motif corrigé, montant revu')
  await dialog.getByRole('textbox', { name: 'Cause / Motif du crédit' }).fill(cause)
  await dialog.getByRole('button', { name: 'Enregistrer les modifications' }).click()
  await expect(dialog).toBeHidden({ timeout: 30_000 })

  await expect.poll(async () => (await creditDemandRef(demandId).get()).get('amount'), { timeout: 30_000 }).toBe(120000)
  expect((await creditDemandRef(demandId).get()).data()).toMatchObject({ monthlyPaymentAmount: 45000, cause, status: 'PENDING' })
  await expect(page.getByText(cause).first()).toBeVisible()
})

test('supprimer une demande en recopiant son identifiant', { tag: ['@suppression'] }, async ({ page }) => {
  test.setTimeout(120_000)
  const { id: demandId } = await createPendingCreditDemand()
  await page.goto(`/credit-speciale/demandes/${demandId}`)
  await page.getByRole('button', { name: 'Supprimer la demande' }).click()

  const dialog = page.getByRole('dialog', { name: 'Supprimer définitivement la demande' })
  const confirm = dialog.getByRole('button', { name: 'Supprimer définitivement' })
  const typed = dialog.getByRole('textbox', { name: 'ID de la demande à supprimer' })
  await expect(confirm).toBeDisabled()
  await typed.fill(`${demandId}x`)
  await expect(confirm).toBeDisabled()
  await typed.fill(demandId)
  await confirm.click()
  await expect.poll(async () => (await creditDemandRef(demandId).get()).exists, { timeout: 30_000 }).toBe(false)
})

test('liste des demandes : compteur, recherche et filtre par statut', { tag: ['@liste'] }, async ({ page }) => {
  test.setTimeout(120_000)
  const cause = testName('demande pour la liste')
  const { id: demandId } = await createPendingCreditDemand('SPECIALE', { cause })
  await page.goto('/credit-speciale/demandes')

  await test.step('le compteur « Total » suit la base', async () => {
    const all = await devAdminFirestore().collection('creditDemands').where('creditType', '==', 'SPECIALE').count().get()
    await expect(page.getByRole('button', { name: /^Total \d+/ })).toContainText(String(all.data().count), { timeout: 30_000 })
  })

  const summary = page.getByText(/\d+ demandes? • Page/)
  await test.step('recherche par identifiant : seule la demande de test', async () => {
    await page.getByRole('textbox', { name: 'ID, client, contact...' }).fill(demandId)
    await expect(summary).toContainText(/^1 demande/, { timeout: 30_000 })
    await expect(page.getByText(TEST_CREDIT_CLIENT.lastName).first()).toBeVisible()
  })

  await test.step('filtre « Statut » : la recherche est conservée', async () => {
    const status = page.getByRole('combobox').filter({ hasText: 'Tous les statuts' })
    await status.click()
    await page.getByRole('option', { name: 'Refusée' }).click()
    await expect(summary).toContainText(/^0 demande/, { timeout: 30_000 })
    // Recherche et statut se lisent aussi dans l'adresse de la page.
    await page.goto(`/credit-speciale/demandes?search=${encodeURIComponent(demandId)}&status=PENDING`)
    await expect(page.getByRole('textbox', { name: 'ID, client, contact...' })).toHaveValue(demandId)
    await expect(summary).toContainText(/^1 demande/, { timeout: 30_000 })
  })

  await test.step('une carte de compteur remet les filtres à zéro et liste ses demandes', async () => {
    const pendingCard = page.getByRole('button', { name: /^En attente \d+/ })
    await pendingCard.click()
    await expect(page.getByRole('textbox', { name: 'ID, client, contact...' })).toHaveValue('')
    const count = Number((await pendingCard.locator('p').nth(1).innerText()).trim())
    await expect(summary).toContainText(new RegExp(`^${count} demande`), { timeout: 30_000 })
  })
})
