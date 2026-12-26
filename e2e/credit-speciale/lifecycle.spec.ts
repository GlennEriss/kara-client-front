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
import { expect, test, type Locator, type Page } from '@playwright/test'
import { devAdminFirestore } from '../../tests/integration/support/admin'
import { TEST_CREDIT_CLIENT, ensureTestCreditClient, purgeTestCreditClient } from '../../tests/integration/support/fixtures'
import { testName } from '../../tests/support/test-data'
import { asRole } from '../helpers/roles'

test.describe.configure({ mode: 'serial' })
test.use({ ...asRole('superadmin'), actionTimeout: 30_000 })

/** Identifiant du seul document de `collection` au nom du client de test. */
async function onlyIdFor(collection: 'creditDemands' | 'creditContracts') {
  let ids: string[] = []
  await expect
    .poll(async () => {
      const snap = await devAdminFirestore().collection(collection).where('clientId', '==', TEST_CREDIT_CLIENT.id).get()
      ids = snap.docs.map((d) => d.id)
      return ids.length
    }, { timeout: 30_000 })
    .toBe(1)
  return ids[0]
}

async function chooseOption(page: Page, trigger: Locator, option: string | RegExp) {
  await trigger.click()
  await page.getByRole('option', { name: option }).first().click()
}

async function fillIfEditable(field: Locator, value: string) {
  if (await field.isEditable()) await field.fill(value)
}

const isoDay = (days: number) => {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toISOString().slice(0, 10)
}

const signedContract = () => ({
  name: 'contrat-credit-signe.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'),
})

test.beforeAll(async () => {
  await purgeTestCreditClient()
  await ensureTestCreditClient()
})

test.afterAll(async () => {
  await purgeTestCreditClient()
  expect(await purgeTestCreditClient()).toEqual({ contracts: 0, demands: 0 })
})

test('demande, approbation, simulation, contrat et activation', async ({ page }) => {
  test.setTimeout(300_000)

  await test.step('créer la demande pour le client de test', async () => {
    await page.goto('/credit-speciale/demandes')
    await page.getByRole('button', { name: 'Nouvelle Demande' }).click()
    const dialog = page.getByRole('dialog')

    await dialog.getByPlaceholder('Nom, prénom ou matricule...').first().fill(TEST_CREDIT_CLIENT.matricule)
    await dialog.getByText(`Matricule: ${TEST_CREDIT_CLIENT.matricule}`).first().click()
    await expect(dialog.getByText('Client sélectionné')).toBeVisible()

    await dialog.getByPlaceholder('Ex: 500000').fill('100000')
    await dialog.getByPlaceholder('Ex: 100000').fill('40000')
    await dialog.getByPlaceholder('Décrivez la raison de la demande de crédit...').fill(testName('parcours crédit spécial'))

    await dialog.getByRole('button', { name: 'Contact inconnu' }).click()
    await expect(dialog.getByText('Garant sélectionné')).toBeVisible({ timeout: 30_000 })
    await chooseOption(page, dialog.getByRole('combobox', { name: /lien de parenté/i }).or(dialog.getByRole('combobox').last()), 'Ami')

    await dialog.getByRole('button', { name: 'Créer la demande' }).click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
  })

  const demandId = await onlyIdFor('creditDemands')
  expect(demandId).toMatch(/^MK_DEMANDE_CSP_9997_/)

  await test.step('approuver la demande', async () => {
    await page.goto(`/credit-speciale/demandes/${demandId}`)
    await page.getByRole('button', { name: 'Approuver la demande' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.locator('#amount')).toHaveValue('100000')
    await dialog.locator('#comments').fill('Dossier complet, approuvé par le test automatique.')
    await dialog.getByRole('button', { name: /Approuver/ }).last().click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect
      .poll(async () => (await devAdminFirestore().collection('creditDemands').doc(demandId).get()).get('status'))
      .toBe('APPROVED')
  })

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

    const contract = page.getByRole('dialog')
    await contract.getByRole('button', { name: 'Suivant' }).click() // récapitulatif
    await contract.getByRole('button', { name: 'Contact inconnu' }).click()
    await expect(contract.getByRole('button', { name: 'Suivant' })).toBeEnabled({ timeout: 30_000 })
    await contract.getByRole('button', { name: 'Suivant' }).click() // contact d'urgence
    await chooseOption(page, contract.getByRole('combobox').first(), /Esp[eè]ce/)
    await contract.getByPlaceholder('Ex: Charbonnages, Libreville').fill('Agence de test TEST-AUTO')
    // Date de remise proposée par défaut : la date d'approbation, soit aujourd'hui.
    await expect(contract.locator('input[type="date"]').last()).toHaveValue(isoDay(0))
    await contract.getByRole('button', { name: 'Suivant' }).click() // remise des fonds
    await contract.getByRole('button', { name: 'Créer le contrat' }).click()
    await expect(contract).toBeHidden({ timeout: 60_000 })
  })

  const contractId = await onlyIdFor('creditContracts')
  const contractRef = devAdminFirestore().collection('creditContracts').doc(contractId)
  expect((await contractRef.get()).get('status')).toBe('PENDING')
  expect((await contractRef.get()).get('demandId')).toBe(demandId)

  await test.step('téléverser le contrat signé : le contrat devient actif', async () => {
    // La fiche reste bloquée tant que le contrat signé manque : le dépôt se
    // fait depuis la liste, filtrée sur le contrat de test.
    await page.goto(`/credit-speciale/contrats?search=${encodeURIComponent(contractId)}`)
    await page.getByRole('button', { name: `Actions du contrat ${contractId}` }).first().click()
    await page.getByRole('menuitem', { name: 'Téléverser le contrat signé' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.locator('#contractFile').setInputFiles(signedContract())
    await dialog.getByRole('button', { name: 'Uploader et activer' }).click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
    await expect.poll(async () => (await contractRef.get()).get('status'), { timeout: 30_000 }).toBe('ACTIVE')

    // Contrat signé : la fiche s'ouvre.
    await page.goto(`/credit-speciale/contrats/${contractId}`)
    await expect(page.getByText('Accès bloqué')).toHaveCount(0)
    await expect(page.getByText(contractId).first()).toBeVisible({ timeout: 30_000 })
  })
})
