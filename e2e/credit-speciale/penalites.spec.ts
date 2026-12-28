/**
 * Crédit spécial — les pénalités de retard, dans le navigateur, connecté comme
 * super administrateur de test, sur la base de dev.
 *
 * Le test prépare son propre contrat signé au nom du client fictif
 * 9997.MK.010100, dont la 1re échéance est passée depuis 15 jours, et verse
 * cette échéance aujourd'hui : l'application crée une pénalité de retard.
 * Il n'ouvre que la fiche de ce contrat. Une action seule :
 * pnpm e2e credit-speciale penalite
 */
import '../helpers/dev-env'
import { expect, test } from '@playwright/test'
import { devAdminFirestore } from '../../tests/integration/support/admin'
import { ensureTestCreditClient, purgeTestCreditClient } from '../../tests/integration/support/fixtures'
import { testName } from '../../tests/support/test-data'
import { createCreditSpecialeContract, payCreditInstallments } from '../helpers/credit'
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

const penaltiesOf = async (creditId: string) =>
  (await devAdminFirestore().collection('creditPenalties').where('creditId', '==', creditId).get()).docs.map((d) => ({ id: d.id, ...d.data() }) as Record<string, unknown> & { id: string })

test('payer en espèces la pénalité d’une échéance versée en retard', { tag: ['@penalite'] }, async ({ page }) => {
  test.setTimeout(180_000)
  const { contract } = await createCreditSpecialeContract({ firstPaymentInDays: -15 })
  await payCreditInstallments(contract.id, 40_000, 1)
  await expect.poll(async () => (await penaltiesOf(contract.id)).length, { timeout: 30_000 }).toBe(1)
  const [penalty] = await penaltiesOf(contract.id)
  expect(penalty).toMatchObject({ amount: 5000, daysLate: 15, paid: false })

  await page.goto(`/credit-speciale/contrats/${contract.id}`)
  await page.getByRole('tab', { name: 'Pénalité' }).click()
  const tab = page.getByRole('tabpanel', { name: 'Pénalité' })
  await expect(tab).toContainText('Retard : 15 jours', { timeout: 30_000 })
  await expect(tab).toContainText('Impayée')

  await test.step('payer la pénalité : le montant est imposé', async () => {
    await tab.getByRole('button', { name: 'Payer' }).click()
    const dialog = page.getByRole('dialog', { name: 'Payer une pénalité' })
    const amount = dialog.getByRole('textbox', { name: 'Montant de la pénalité' })
    await expect(amount).toBeDisabled()
    await expect(amount).toHaveValue(/5\s?000/)
    await dialog.getByRole('radio', { name: 'Espèce' }).check()
    await dialog.getByRole('textbox', { name: 'Commentaire' }).fill(testName('pénalité réglée au guichet'))
    await dialog.getByRole('button', { name: 'Payer la pénalité' }).click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
  })

  const ref = devAdminFirestore().collection('creditPenalties').doc(penalty.id)
  await expect.poll(async () => (await ref.get()).get('paid'), { timeout: 30_000 }).toBe(true)
  await expect(tab).toContainText('Payée', { timeout: 30_000 })

  await test.step('la facture de la pénalité s’ouvre', async () => {
    await tab.getByRole('button', { name: 'Voir la facture' }).click()
    const dialog = page.getByRole('dialog', { name: 'Facture de la pénalité' })
    await expect(dialog).toContainText(/5\s?000 FCFA/, { timeout: 30_000 })
    await expect(dialog).toContainText('Espèce')
    await expect(dialog).toContainText('pénalité réglée au guichet')
  })
})
