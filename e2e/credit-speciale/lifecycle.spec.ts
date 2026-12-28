/**
 * Parcours complet d'un crédit spécial dans le navigateur, connecté comme super
 * administrateur de test, sur le site local branché sur la base de dev :
 * nouvelle demande → approbation → simulation standard → contrat (contact
 * d'urgence, remise des fonds) → contrat signé téléversé → contrat actif.
 *
 * Le client fictif 9997.MK.010100 sert de témoin : avant et après le parcours,
 * tout ce qui est à son nom est supprimé.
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
  fillIfEditable,
  isoDay,
  onlyIdFor,
  uploadSignedContractFromList,
} from '../helpers/credit'
import { asRole } from '../helpers/roles'

test.describe.configure({ mode: 'serial' })
test.use({ ...asRole('superadmin'), actionTimeout: 30_000 })

test.beforeAll(async () => {
  await purgeTestCreditClient()
  await ensureTestCreditClient()
})

test.afterAll(async () => {
  await purgeTestCreditClient()
  expect(await purgeTestCreditClient()).toEqual({ contracts: 0, demands: 0 })
})

test('demande, approbation, simulation, contrat et activation', { tag: ['@parcours-complet'] }, async ({ page }) => {
  test.setTimeout(300_000)

  await test.step('créer la demande pour le client de test', () =>
    createDemandForTestClient(page, '/credit-speciale/demandes', '100000', '40000', testName('parcours crédit spécial')))

  const demandId = await onlyIdFor('creditDemands')
  expect(demandId).toMatch(/^MK_DEMANDE_CSP_9997_/)

  await test.step('approuver la demande', () =>
    approveDemand(page, `/credit-speciale/demandes/${demandId}`, demandId, '100000'))

  await test.step('simulation standard puis création du contrat', async () => {
    // Toujours la fiche de la demande de test : la liste des demandes montre
    // d'autres boutons « Créer le contrat » (vraies demandes de dev).
    await page.goto(`/credit-speciale/demandes/${demandId}`)
    await expect(page).toHaveURL(new RegExp(`/credit-speciale/demandes/${demandId}$`))
    await page.getByRole('button', { name: 'Créer le contrat' }).filter({ visible: true }).first().click()
    const simulation = page.getByRole('dialog')
    // Montant (et mensualité) repris de la demande approuvée : champs verrouillés.
    await expect(simulation.getByPlaceholder('Ex: 500000').first()).toHaveValue('100000')
    await fillIfEditable(simulation.getByPlaceholder('Ex: 100000').first(), '40000')
    await simulation.getByPlaceholder('Ex: 5.5').first().fill('10')
    await simulation.locator('input[type="date"]').first().fill(isoDay(30))
    await simulation.getByRole('button', { name: 'Calculer la simulation' }).first().click()
    await simulation.getByRole('button', { name: 'Utiliser cette simulation' }).first().click()
    await completeContractWizard(page)
  })

  const contractId = await onlyIdFor('creditContracts')
  const contract = await devAdminFirestore().collection('creditContracts').doc(contractId).get()
  expect(contract.get('status')).toBe('PENDING')
  expect(contract.get('demandId')).toBe(demandId)

  await test.step('téléverser le contrat signé : le contrat devient actif', () =>
    uploadSignedContractFromList(page, '/credit-speciale/contrats', contractId))
})
