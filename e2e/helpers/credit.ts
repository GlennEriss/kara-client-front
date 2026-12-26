/**
 * Outils communs aux parcours de crédit dans le navigateur (spécial, fixe, aide).
 * Tout se fait au nom du client fictif 9997.MK.010100, purgé avant et après.
 */
import { expect, type Locator, type Page } from '@playwright/test'
import { devAdminFirestore } from '../../tests/integration/support/admin'
import { TEST_CREDIT_CLIENT } from '../../tests/integration/support/fixtures'

/** Identifiant du seul document de `collection` au nom du client de test. */
export async function onlyIdFor(collection: 'creditDemands' | 'creditContracts') {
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

export async function chooseOption(page: Page, trigger: Locator, option: string | RegExp) {
  await trigger.click()
  await page.getByRole('option', { name: option }).first().click()
}

export async function fillIfEditable(field: Locator, value: string) {
  if (await field.isEditable()) await field.fill(value)
}

export const isoDay = (days: number) => {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toISOString().slice(0, 10)
}

export const signedContract = () => ({
  name: 'contrat-credit-signe.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'),
})

/**
 * « Nouvelle Demande » depuis la liste du module, pour le client de test, garant
 * « Contact inconnu ». Sans mensualité pour le fixe et l'aide : le champ n'existe pas.
 */
export async function createDemandForTestClient(page: Page, listPath: string, amount: string, monthly: string | null, cause: string) {
  await page.goto(listPath)
  await page.getByRole('button', { name: 'Nouvelle Demande' }).click()
  const dialog = page.getByRole('dialog')

  await dialog.getByPlaceholder('Nom, prénom ou matricule...').first().fill(TEST_CREDIT_CLIENT.matricule)
  await dialog.getByText(`Matricule: ${TEST_CREDIT_CLIENT.matricule}`).first().click()
  await expect(dialog.getByText('Client sélectionné')).toBeVisible()

  await dialog.getByPlaceholder('Ex: 500000').fill(amount)
  if (monthly) await dialog.getByPlaceholder('Ex: 100000').fill(monthly)
  else await expect(dialog.getByPlaceholder('Ex: 100000')).toHaveCount(0)
  await dialog.getByPlaceholder('Décrivez la raison de la demande de crédit...').fill(cause)

  await dialog.getByRole('button', { name: 'Contact inconnu' }).click()
  await expect(dialog.getByText('Garant sélectionné')).toBeVisible({ timeout: 30_000 })
  await chooseOption(page, dialog.getByRole('combobox', { name: /lien de parenté/i }).or(dialog.getByRole('combobox').last()), 'Ami')

  await dialog.getByRole('button', { name: 'Créer la demande' }).click()
  await expect(dialog).toBeHidden({ timeout: 30_000 })
}

/** Approbation depuis la fiche de la demande, au montant demandé. */
export async function approveDemand(page: Page, demandPath: string, demandId: string, amount: string) {
  await page.goto(demandPath)
  await page.getByRole('button', { name: 'Approuver la demande' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('#amount')).toHaveValue(amount)
  await dialog.locator('#comments').fill('Dossier complet, approuvé par le test automatique.')
  await dialog.getByRole('button', { name: /Approuver/ }).last().click()
  await expect(dialog).toBeHidden({ timeout: 30_000 })
  await expect
    .poll(async () => (await devAdminFirestore().collection('creditDemands').doc(demandId).get()).get('status'))
    .toBe('APPROVED')
}

/**
 * Assistant de création du contrat, une fois la simulation retenue :
 * récapitulatif, contact d'urgence « Contact inconnu », remise des fonds en espèces.
 */
export async function completeContractWizard(page: Page) {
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
}

/**
 * La fiche reste bloquée tant que le contrat signé manque : le dépôt se fait
 * depuis la liste, filtrée sur le contrat de test. Le contrat devient actif.
 */
export async function uploadSignedContractFromList(page: Page, contractsPath: string, contractId: string) {
  await page.goto(`${contractsPath}?search=${encodeURIComponent(contractId)}`)
  await page.getByRole('button', { name: `Actions du contrat ${contractId}` }).first().click()
  await page.getByRole('menuitem', { name: 'Téléverser le contrat signé' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('#contractFile').setInputFiles(signedContract())
  await dialog.getByRole('button', { name: 'Uploader et activer' }).click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })
  const contractRef = devAdminFirestore().collection('creditContracts').doc(contractId)
  await expect.poll(async () => (await contractRef.get()).get('status'), { timeout: 30_000 }).toBe('ACTIVE')

  await page.goto(`${contractsPath}/${contractId}`)
  await expect(page.getByText('Accès bloqué')).toHaveCount(0)
  await expect(page.getByText(contractId).first()).toBeVisible({ timeout: 30_000 })
}
