/**
 * Caisse spéciale — la liste des contrats et les actions de chaque ligne
 * (contrat signé : voir, remplacer ; contrat à remplir ; suppression), dans le
 * navigateur, connecté comme super administrateur de test, sur la base de dev.
 *
 * La liste est toujours filtrée sur le matricule de l'épargnant fictif
 * 9996.MK.010100 : le test n'agit que sur la ligne de son propre contrat.
 * Une action seule : pnpm e2e caisse-speciale suppression-contrat
 */
import '../helpers/dev-env'
import { expect, test, type Page } from '@playwright/test'
import { devAdminBucket, devAdminFirestore } from '../../tests/integration/support/admin'
import { TEST_CAISSE_MEMBER, ensureTestCaisseMember, purgeTestCaisseMember } from '../../tests/integration/support/fixtures'
import { createCSContract, csContractRef, csDemandRef } from '../helpers/caisse-speciale'
import { signedContractPdf } from '../helpers/caisse-imprevue'
import { asRole } from '../helpers/roles'

test.use({ ...asRole('superadmin'), actionTimeout: 30_000 })

test.beforeEach(async () => {
  await purgeTestCaisseMember()
  await ensureTestCaisseMember()
})
test.afterAll(async () => {
  await purgeTestCaisseMember()
  expect(await purgeTestCaisseMember()).toEqual({ csContracts: 0, csDemands: 0, ciContracts: 0, ciDemands: 0 })
})

const search = (page: Page) => page.getByRole('textbox', { name: 'Nom, prénom ou matricule...' })

/** Liste des contrats filtrée sur le membre de test ; renvoie le bouton « Actions » de sa ligne. */
async function openTestContractRow(page: Page, contractId: string) {
  await page.goto('/caisse-speciale')
  await search(page).fill(TEST_CAISSE_MEMBER.matricule)
  const actions = page.getByRole('button', { name: `Actions du contrat ${contractId}` })
  await expect(actions).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(/^\d+ contrats? • Page 1$/)).toHaveText('1 contrat • Page 1')
  return actions
}

const menuItem = (page: Page, contractId: string, name: string) =>
  page.getByRole('menu', { name: `Actions du contrat ${contractId}` }).getByRole('menuitem', { name })

test('liste des contrats : compteur, recherche, onglets, vue tableau et ouverture de la fiche', { tag: ['@liste-contrats'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { contractId } = await createCSContract()
  await openTestContractRow(page, contractId)

  await test.step('le compteur « Total » suit la base', async () => {
    await search(page).clear()
    const all = await devAdminFirestore().collection('caisseContracts').count().get()
    await expect(page.getByRole('button', { name: /^Total \d+/ })).toContainText(String(all.data().count), { timeout: 30_000 })
    await search(page).fill(TEST_CAISSE_MEMBER.matricule)
  })

  const row = page.getByRole('button', { name: `Actions du contrat ${contractId}` })
  await test.step('onglets : Standard oui, Libre non', async () => {
    await page.getByRole('tab', { name: 'Libre' }).click()
    await expect(row).toHaveCount(0, { timeout: 30_000 })
    await page.getByRole('tab', { name: 'Standard' }).click()
    await expect(row).toBeVisible({ timeout: 30_000 })
    await page.getByRole('tab', { name: 'Tous' }).click()
    await expect(row).toBeVisible({ timeout: 30_000 })
  })

  await test.step('vue tableau', async () => {
    await page.getByRole('button', { name: 'Table', exact: true }).click()
    const line = page.getByRole('row', { name: new RegExp(contractId) })
    await expect(line).toContainText(TEST_CAISSE_MEMBER.matricule)
    await expect(line).toContainText(/10\s000 FCFA/)
    await expect(line).toContainText('12 mois')
    await page.getByRole('button', { name: 'Cards', exact: true }).click()
  })

  await test.step('« Ouvrir » mène à la fiche', async () => {
    await page.getByRole('button', { name: 'Ouvrir', exact: true }).click()
    await page.waitForURL(`**/caisse-speciale/contrats/${contractId}`)
    await expect(page.getByRole('button', { name: 'Historique des versements' })).toBeVisible({ timeout: 30_000 })
  })
})

test('voir le contrat signé, le remplacer, puis générer le contrat à remplir', {
  tag: ['@voir-contrat', '@remplacer-contrat', '@contrat-pdf'],
}, async ({ page }) => {
  test.setTimeout(150_000)
  const { contractId } = await createCSContract()
  const before = (await csContractRef(contractId).get()).get('contractPdf') as { path: string }
  expect(before.path).toBeTruthy()
  const actions = await openTestContractRow(page, contractId)

  // Le contrat signé déposé par l'administration compte comme signé.
  await expect(page.getByText('Contrat signé', { exact: true })).toBeVisible()
  await expect(page.getByText('En attente signature membre')).toHaveCount(0)

  await test.step('voir le contrat téléversé', async () => {
    await actions.click()
    await menuItem(page, contractId, 'Voir le contrat signé').click()
    const dialog = page.getByRole('dialog', { name: 'Contrat Téléversé' })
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
    await dialog.locator('input[type="file"]').setInputFiles({ ...signedContractPdf(), name: 'contrat-cs-remplace.pdf' })
    await replace.click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
  })

  await expect.poll(async () => (await csContractRef(contractId).get()).get('contractPdf.path'), { timeout: 30_000 }).not.toBe(before.path)
  const after = (await csContractRef(contractId).get()).get('contractPdf') as Record<string, unknown>
  expect(after).toMatchObject({ originalFileName: 'contrat-cs-remplace.pdf' })
  const [oldFileExists] = await devAdminBucket().file(before.path).exists()
  expect(oldFileExists).toBe(false)

  await test.step('le contrat à remplir se génère en PDF sans rien écrire', async () => {
    const updatedAt = (await csContractRef(contractId).get()).get('updatedAt')
    await actions.click()
    await menuItem(page, contractId, 'Générer le contrat à remplir').click()
    const dialog = page.getByRole('dialog', { name: 'Contrat Caisse Spéciale' })
    await dialog.getByRole('textbox', { name: 'Owendo' }).fill('Libreville')
    const downloading = page.waitForEvent('download')
    await dialog.getByRole('button', { name: 'Télécharger PDF' }).click()
    expect((await downloading).suggestedFilename()).toMatch(/\.pdf$/)
    expect((await csContractRef(contractId).get()).get('updatedAt')).toEqual(updatedAt)
  })
})

test('supprimer un contrat en recopiant son identifiant', { tag: ['@suppression-contrat'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { contractId, demandId } = await createCSContract()
  const pdfPath = (await csContractRef(contractId).get()).get('contractPdf.path') as string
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

  await expect.poll(async () => (await csContractRef(contractId).get()).exists, { timeout: 30_000 }).toBe(false)
  await expect(page.getByRole('button', { name: `Actions du contrat ${contractId}` })).toHaveCount(0)
  const [pdfExists] = await devAdminBucket().file(pdfPath).exists()
  expect(pdfExists).toBe(false)
  // La demande d'origine reste, mais n'est plus rattachée au contrat supprimé.
  const demand = await csDemandRef(demandId).get()
  if (demand.exists) expect(demand.get('contractId') ?? null).not.toBe(contractId)
})
