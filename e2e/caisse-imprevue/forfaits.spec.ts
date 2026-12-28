/**
 * Caisse imprévue — les forfaits (Paramètres Caisse Imprévue), dans le
 * navigateur, connecté comme super administrateur de test, sur la base de dev :
 * créer, modifier puis supprimer un forfait.
 *
 * Le forfait du test s'appelle « TEST-AUTO … » et reste inactif : il n'est
 * jamais proposé dans les demandes. Il prend un code libre le temps du test.
 * Les forfaits TEST-AUTO sont supprimés avant et après (et par pnpm test:purge).
 * Une action seule : pnpm e2e caisse-imprevue forfaits
 */
import '../helpers/dev-env'
import { expect, test, type Page } from '@playwright/test'
import { devAdminFirestore } from '../../tests/integration/support/admin'
import { testName } from '../../tests/support/test-data'
import { purgeTestForfaitsCI } from '../helpers/purge-all'
import { asRole } from '../helpers/roles'

test.use({ ...asRole('superadmin'), actionTimeout: 30_000 })

test.beforeEach(async () => {
  await purgeTestForfaitsCI()
})
test.afterAll(async () => {
  await purgeTestForfaitsCI()
  expect(await purgeTestForfaitsCI()).toBe(0)
})

const forfaitByLabel = async (label: string) =>
  (await devAdminFirestore().collection('subscriptionsCI').where('label', '==', label).get()).docs

/** Carte du forfait : le plus petit bloc qui contient son titre et ses boutons. */
const card = (page: Page, label: string) =>
  page
    .locator('div')
    .filter({ has: page.getByRole('heading', { name: label, exact: true }) })
    .filter({ has: page.getByRole('button', { name: 'Supprimer' }) })
    .last()

test('créer, modifier puis supprimer un forfait', { tag: ['@forfaits'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const label = testName('forfait du parcours')
  await page.goto('/caisse-imprevue/settings')
  await expect(page.getByRole('heading', { name: 'Paramètres Caisse Imprévue' })).toBeVisible({ timeout: 30_000 })

  await test.step('créer un forfait inactif', async () => {
    await page.getByRole('button', { name: 'Ajouter un forfait' }).click()
    const dialog = page.getByRole('dialog', { name: 'Ajouter un nouveau forfait' })
    await dialog.getByRole('textbox', { name: 'Libellé du forfait' }).fill(label)
    await dialog.getByRole('combobox').first().click()
    await page.getByRole('option').first().click()
    await dialog.getByRole('spinbutton', { name: 'Montant mensuel (FCFA) *' }).fill('15000')
    await dialog.getByRole('spinbutton', { name: 'Durée (en mois) *' }).fill('6')
    // Nominal calculé : montant mensuel × durée.
    await expect(dialog.getByRole('spinbutton', { name: 'Nominal (FCFA) *' })).toHaveValue('90000')
    await dialog.getByRole('spinbutton', { name: 'Appui minimum (FCFA) *' }).fill('1000')
    await dialog.getByRole('spinbutton', { name: 'Appui maximum (FCFA) *' }).fill('45000')
    await dialog.getByRole('combobox', { name: 'Statut *' }).click()
    await page.getByRole('option', { name: 'Inactif' }).click()
    await dialog.getByRole('button', { name: 'Créer le forfait' }).click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
  })

  await expect.poll(async () => (await forfaitByLabel(label)).length, { timeout: 30_000 }).toBe(1)
  const [created] = await forfaitByLabel(label)
  expect(created.data()).toMatchObject({ amountPerMonth: 15000, durationInMonths: 6, nominal: 90000, supportMin: 1000, supportMax: 45000, status: 'INACTIVE' })
  await expect(card(page, label)).toContainText('15 000')

  await test.step('modifier le montant mensuel', async () => {
    await card(page, label).getByRole('button', { name: 'Modifier' }).click()
    const dialog = page.getByRole('dialog')
    const amount = dialog.getByRole('spinbutton', { name: 'Montant mensuel (FCFA) *' })
    await expect(amount).toHaveValue('15000')
    await amount.fill('16000')
    // Le nominal suit : 16 000 × 6 mois.
    await expect(dialog.getByRole('spinbutton', { name: 'Nominal (FCFA) *' })).toHaveValue('96000')
    await dialog.getByRole('button', { name: /^(Mettre à jour|Enregistrer|Modifier le forfait)/ }).click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect.poll(async () => (await created.ref.get()).get('amountPerMonth'), { timeout: 30_000 }).toBe(16000)
    expect((await created.ref.get()).get('nominal')).toBe(96000)
  })

  await test.step('supprimer le forfait', async () => {
    await card(page, label).getByRole('button', { name: 'Supprimer' }).click()
    const dialog = page.getByRole('dialog').or(page.getByRole('alertdialog')).last()
    await expect(dialog).toContainText(label)
    await dialog.getByRole('button', { name: /^(Supprimer|Confirmer)/ }).last().click()
    await expect.poll(async () => (await created.ref.get()).exists, { timeout: 30_000 }).toBe(false)
    await expect(page.getByRole('heading', { name: label, exact: true })).toHaveCount(0)
  })
})
