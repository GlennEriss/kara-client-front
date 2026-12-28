/**
 * Caisse imprévue — la liste des contrats et les actions de chaque ligne
 * (contrat signé : voir, remplacer ; suppression du contrat), dans le
 * navigateur, connecté comme super administrateur de test, sur la base de dev.
 *
 * La liste est toujours filtrée sur le matricule de l'épargnant fictif
 * 9996.MK.010100 : le test n'agit que sur la ligne de son propre contrat.
 * Une action seule : pnpm e2e caisse-imprevue suppression-contrat
 */
import '../helpers/dev-env'
import { expect, test, type Page } from '@playwright/test'
import { devAdminBucket, devAdminFirestore } from '../../tests/integration/support/admin'
import { TEST_CAISSE_MEMBER, purgeTestCaisseMember } from '../../tests/integration/support/fixtures'
import { type Forfait, ciContractRef, ciDemandRef, createSignedCIContract, signedContractPdf, testForfait } from '../helpers/caisse-imprevue'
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

/** Liste des contrats filtrée sur le membre de test ; renvoie le menu « Actions » de sa ligne. */
async function openTestContractRow(page: Page, contractId: string) {
  await page.goto('/caisse-imprevue')
  await page.getByRole('textbox', { name: 'Matricule contrat, membre...' }).fill(TEST_CAISSE_MEMBER.matricule)
  const actions = page.getByRole('button', { name: `Actions du contrat ${contractId}` })
  await expect(actions).toBeVisible({ timeout: 30_000 })
  // Seule la ligne du membre de test reste affichée.
  await expect(page.getByRole('button', { name: /^Actions du contrat / })).toHaveCount(1)
  return actions
}

const menuItem = (page: Page, contractId: string, name: string) =>
  page.getByRole('menu', { name: `Actions du contrat ${contractId}` }).getByRole('menuitem', { name })

test('liste des contrats : recherche, onglets et ouverture de la fiche', { tag: ['@liste-contrats'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { contractId } = await createSignedCIContract(forfait)
  await openTestContractRow(page, contractId)

  await test.step('le compteur « Total » suit la base', async () => {
    await page.getByRole('textbox', { name: 'Matricule contrat, membre...' }).clear()
    const all = await devAdminFirestore().collection('contractsCI').count().get()
    await expect(page.getByRole('button', { name: /^Total \d+/ })).toContainText(String(all.data().count), { timeout: 30_000 })
    await page.getByRole('textbox', { name: 'Matricule contrat, membre...' }).fill(TEST_CAISSE_MEMBER.matricule)
  })

  const row = page.getByRole('button', { name: `Actions du contrat ${contractId}` })
  await test.step('onglets : mensuel oui, journalier non', async () => {
    await page.getByRole('tab', { name: 'Journalier' }).click()
    await expect(row).toHaveCount(0, { timeout: 30_000 })
    await page.getByRole('tab', { name: 'Mensuel' }).click()
    await expect(row).toBeVisible({ timeout: 30_000 })
    await page.getByRole('tab', { name: 'Actifs' }).click()
    await expect(row).toBeVisible({ timeout: 30_000 })
  })

  await test.step('« Voir les informations » résume le contrat, « Ouvrir » mène à la fiche', async () => {
    await row.click()
    await menuItem(page, contractId, 'Voir les informations').click()
    const details = page.getByRole('dialog', { name: 'Détails complets du contrat' })
    await expect(details).toContainText(TEST_CAISSE_MEMBER.matricule)
    await expect(details).toContainText('Mensuel')
    await details.getByRole('button', { name: 'Fermer' }).first().click()
    await expect(details).toBeHidden()
    await page.getByRole('button', { name: 'Ouvrir', exact: true }).click()
    await page.waitForURL(`**/caisse-imprevue/contrats/${contractId}`)
    await expect(page.getByRole('button', { name: 'Historique des versements' })).toBeVisible({ timeout: 30_000 })
  })
})

test('voir le contrat signé puis le remplacer par un nouveau PDF', { tag: ['@telecharger-contrat', '@remplacer-contrat'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { contractId } = await createSignedCIContract(forfait)
  const documents = devAdminFirestore().collection('documents')
  const startId = (await ciContractRef(contractId).get()).get('contractStartId') as string
  const before = (await documents.doc(startId).get()).get('path') as string
  expect(before).toBeTruthy()
  const actions = await openTestContractRow(page, contractId)

  await test.step('voir le contrat téléversé', async () => {
    await actions.click()
    await menuItem(page, contractId, 'Télécharger le contrat PDF').click()
    const dialog = page.getByRole('dialog', { name: 'Contrat Téléversé' })
    await expect(dialog).toContainText('Epargnant TEST-AUTO')
    await expect(dialog.getByRole('button', { name: 'Télécharger' })).toBeEnabled()
    await expect(dialog.locator('iframe')).toBeVisible()
    await dialog.getByRole('button', { name: 'Fermer' }).first().click()
    await expect(dialog).toBeHidden()
  })

  await test.step('remplacer le contrat signé', async () => {
    await actions.click()
    await menuItem(page, contractId, 'Remplacer le contrat signé').click()
    const dialog = page.getByRole('dialog', { name: 'Modifier le contrat' })
    const replace = dialog.getByRole('button', { name: 'Remplacer' })
    await expect(replace).toBeDisabled()
    await dialog.locator('input[type="file"]').setInputFiles({ ...signedContractPdf(), name: 'contrat-ci-remplace.pdf' })
    await replace.click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
  })

  // Nouveau fichier, nouvelle fiche `documents` (son identifiant est daté à la
  // minute : il peut rester le même), l'ancien fichier disparaît.
  const currentDocument = async () => {
    const id = (await ciContractRef(contractId).get()).get('contractStartId') as string
    return (await documents.doc(id).get()).data()
  }
  await expect.poll(async () => (await currentDocument())?.path, { timeout: 30_000 }).not.toBe(before)
  expect(await currentDocument()).toMatchObject({ type: 'ADHESION_CI', contractId, memberId: TEST_CAISSE_MEMBER.id })
  expect(String((await currentDocument())?.path)).toContain('contrat-ci-remplace')
  const [oldFileExists] = await devAdminBucket().file(before).exists()
  expect(oldFileExists).toBe(false)
  // Le statut du contrat ne change pas.
  expect((await ciContractRef(contractId).get()).get('status')).toBe('ACTIVE')
})

test('supprimer un contrat en recopiant son identifiant', { tag: ['@suppression-contrat'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { contractId, demandId } = await createSignedCIContract(forfait)
  const actions = await openTestContractRow(page, contractId)

  await actions.click()
  await menuItem(page, contractId, 'Supprimer le contrat').click()
  const dialog = page.getByRole('dialog', { name: 'Supprimer le contrat' })
  const confirm = dialog.getByRole('button', { name: 'Supprimer', exact: true })
  const typed = dialog.getByRole('textbox', { name: 'ID du contrat à supprimer' })
  await expect(confirm).toBeDisabled()
  await typed.fill(contractId.slice(0, -1))
  await expect(confirm).toBeDisabled()
  await typed.fill(contractId)
  await confirm.click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })

  await expect.poll(async () => (await ciContractRef(contractId).get()).exists, { timeout: 30_000 }).toBe(false)
  await expect(page.getByRole('button', { name: `Actions du contrat ${contractId}` })).toHaveCount(0)
  // Le contrat signé disparaît avec le contrat.
  const documents = await devAdminFirestore().collection('documents').where('contractId', '==', contractId).get()
  expect(documents.size).toBe(0)
  // La demande d'origine reste, mais n'est plus rattachée à un contrat actif.
  const demand = await ciDemandRef(demandId).get()
  if (demand.exists) expect(demand.get('contractId') ?? null).not.toBe(contractId)
})
