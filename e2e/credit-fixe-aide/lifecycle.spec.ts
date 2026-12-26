/**
 * Parcours complet d'un crédit fixe puis d'un crédit aide dans le navigateur,
 * connecté comme super administrateur de test, sur le site local branché sur
 * la base de dev : nouvelle demande → approbation → simulation standard
 * (intérêt unique) → contrat → contrat signé téléversé → contrat actif.
 *
 * Le client fictif 9997.MK.010100 sert de témoin : avant chaque parcours et à
 * la fin, tout ce qui est à son nom est supprimé.
 */
import '../helpers/dev-env'
import { expect, test } from '@playwright/test'
import { devAdminFirestore } from '../../tests/integration/support/admin'
import { ensureTestCreditClient, purgeTestCreditClient } from '../../tests/integration/support/fixtures'
import { testName } from '../../tests/support/test-data'
import {
  approveDemand,
  completeContractWizard,
  createDemandForTestClient,
  isoDay,
  onlyIdFor,
  uploadSignedContractFromList,
} from '../helpers/credit'
import { asRole } from '../helpers/roles'

test.describe.configure({ mode: 'serial' })
test.use({ ...asRole('superadmin'), actionTimeout: 30_000 })

test.beforeEach(async () => {
  await purgeTestCreditClient()
  await ensureTestCreditClient()
})

test.afterAll(async () => {
  await purgeTestCreditClient()
  expect(await purgeTestCreditClient()).toEqual({ contracts: 0, demands: 0 })
})

const cases = [
  { creditType: 'FIXE', module: 'credit-fixe', label: 'Fixe', demandPrefix: 'MK_DEMANDE_CF_9997_', contractPrefix: 'MK_CF_9997_', rate: 20, months: 4, total: 120_000 },
  { creditType: 'AIDE', module: 'credit-aide', label: 'Aide', demandPrefix: 'MK_DEMANDE_CA_9997_', contractPrefix: 'MK_CA_9997_', rate: 5, months: 3, total: 105_000 },
] as const

for (const c of cases) {
  test(`crédit ${c.label.toLowerCase()} : demande, approbation, simulation, contrat et activation`, async ({ page }) => {
    test.setTimeout(300_000)

    await test.step('créer la demande pour le client de test', () =>
      createDemandForTestClient(page, `/${c.module}/demandes`, '100000', null, testName(`parcours crédit ${c.label.toLowerCase()}`)))

    const demandId = await onlyIdFor('creditDemands')
    expect(demandId.startsWith(c.demandPrefix)).toBe(true)
    const demand = await devAdminFirestore().collection('creditDemands').doc(demandId).get()
    expect(demand.get('creditType')).toBe(c.creditType)

    await test.step('approuver la demande', () =>
      approveDemand(page, `/${c.module}/demandes/${demandId}`, demandId, '100000'))

    await test.step('simulation standard puis création du contrat', async () => {
      // Toujours la fiche de la demande de test, jamais la liste (vraies demandes de dev).
      await page.goto(`/${c.module}/demandes/${demandId}`)
      await expect(page).toHaveURL(new RegExp(`/${c.module}/demandes/${demandId}$`))
      await page.getByRole('button', { name: 'Créer le contrat' }).filter({ visible: true }).first().click()
      const simulation = page.getByRole('dialog')
      await expect(simulation.getByText(`Simulation de crédit ${c.label}`)).toBeVisible()
      await expect(simulation.getByPlaceholder('Ex: 2000000').first()).toHaveValue('100000')
      await simulation.getByPlaceholder('Ex: 30').first().fill(String(c.rate))
      await simulation.locator('input[type="date"]').first().fill(isoDay(30))
      await simulation.getByPlaceholder(/^Ex: \d+$/).filter({ visible: true }).last().fill(String(c.months))
      await simulation.getByRole('button', { name: 'Calculer la simulation' }).first().click()
      await simulation.getByRole('button', { name: 'Utiliser cette simulation pour le contrat' }).click()
      await completeContractWizard(page)
    })

    const contractId = await onlyIdFor('creditContracts')
    expect(contractId.startsWith(c.contractPrefix)).toBe(true)
    const contract = await devAdminFirestore().collection('creditContracts').doc(contractId).get()
    expect(contract.get('status')).toBe('PENDING')
    expect(contract.get('creditType')).toBe(c.creditType)
    expect(contract.get('totalAmount')).toBe(c.total)
    expect(contract.get('amountRemaining')).toBe(c.total)
    expect(contract.get('duration')).toBe(c.months)

    await test.step('téléverser le contrat signé : le contrat devient actif', () =>
      uploadSignedContractFromList(page, `/${c.module}/contrats`, contractId))
  })
}
