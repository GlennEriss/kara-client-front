/**
 * Caisse spéciale — les demandes, dans le navigateur, connecté comme super
 * administrateur de test, sur la base de dev.
 *
 * Chaque test prépare sa propre demande au nom de l'épargnant fictif
 * 9996.MK.010100 et n'ouvre que sa fiche, ou la liste filtrée sur son
 * matricule. Tout ce qui est à son nom est supprimé avant et après.
 * Une action seule : pnpm e2e caisse-speciale refus
 */
import '../helpers/dev-env'
import { expect, test, type Page } from '@playwright/test'
import { devAdminFirestore } from '../../tests/integration/support/admin'
import { TEST_CAISSE_MEMBER, ensureTestCaisseMember, purgeTestCaisseMember } from '../../tests/integration/support/fixtures'
import { testName } from '../../tests/support/test-data'
import { createCSDemand, csContractRef, csDemandRef } from '../helpers/caisse-speciale'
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

const demandsOfTestMember = async () =>
  (await devAdminFirestore().collection('caisseSpecialeDemands').where('memberId', '==', TEST_CAISSE_MEMBER.id).get()).docs

/** Liste filtrée sur le matricule de l'épargnant de test. */
async function openFilteredList(page: Page) {
  await page.goto('/caisse-speciale/demandes')
  await page.getByRole('textbox', { name: 'Nom, prénom, matricule...' }).fill(TEST_CAISSE_MEMBER.matricule)
  await expect(page.getByText(/^\d+ demandes? trouvées?$/)).toHaveText('1 demande trouvée', { timeout: 30_000 })
}

test('créer une demande (contact inconnu) depuis « Nouvelle demande »', { tag: ['@creation'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const cause = testName('nouvelle demande de caisse spéciale')
  await page.goto('/caisse-speciale/demandes/nouvelle')
  await page.getByPlaceholder('Rechercher par nom, prénom ou matricule...').fill(TEST_CAISSE_MEMBER.matricule)
  await page.getByText(`Matricule: ${TEST_CAISSE_MEMBER.matricule}`).first().click()
  await page.getByRole('button', { name: 'Suivant' }).click()

  await page.getByRole('spinbutton', { name: 'Montant mensuel (FCFA)' }).fill('15000')
  await page.getByRole('spinbutton', { name: 'Durée prévue (mois)' }).fill('6')
  await page.getByPlaceholder('Décrivez la raison de la demande...').fill(cause)
  await page.getByRole('button', { name: 'Suivant' }).click()

  await page.getByRole('button', { name: 'Contact inconnu' }).click()
  await expect(page.getByText('Membre sélectionné')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Créer la demande' }).click()
  await expect(page).toHaveURL(/\/caisse-speciale\/demandes$/, { timeout: 30_000 })

  await expect.poll(async () => (await demandsOfTestMember()).length, { timeout: 30_000 }).toBe(1)
  const [demand] = await demandsOfTestMember()
  expect(demand.id).toMatch(/^MK_DEMANDE_CS_9996_/)
  expect(demand.data()).toMatchObject({
    status: 'PENDING', caisseType: 'STANDARD', monthlyAmount: 15_000, monthsPlanned: 6, cause,
    emergencyContact: expect.objectContaining({ lastName: 'INCONNU(E)' }),
  })
  // Le numéro de la fiche INCONNU n'est pas recopié : pas de téléphone à prévenir.
  expect(demand.get('emergencyContact.phone1') ?? '').toBe('')
})

test('accepter une demande : le contrat est créé aussitôt', { tag: ['@acceptation'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const demand = await createCSDemand()
  await page.goto(`/caisse-speciale/demandes/${demand.id}`)
  await page.getByRole('button', { name: 'Accepter la demande' }).click()
  const dialog = page.getByRole('dialog', { name: 'Accepter la demande' })
  await dialog.getByRole('textbox').fill(testName('membre à jour, demande acceptée'))
  await dialog.getByRole('button', { name: 'Accepter', exact: true }).click()
  await expect(dialog).toBeHidden({ timeout: 30_000 })
  await expect(page.getByText('Contrat créé', { exact: true })).toBeVisible({ timeout: 30_000 })

  await expect.poll(async () => (await csDemandRef(demand.id).get()).get('status'), { timeout: 30_000 }).toBe('CONVERTED')
  const contractId = (await csDemandRef(demand.id).get()).get('contractId')
  expect(contractId).toMatch(/^MK_CS_STANDARD_9996\.MK\.010100_/)
  expect((await csContractRef(contractId).get()).get('status')).toBe('DRAFT')
})

test('refuser une demande avec un motif, puis la réouvrir', { tag: ['@refus', '@reouverture'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const demand = await createCSDemand()
  const reason = testName('épargne déjà en cours')

  await test.step('refuser : le motif est obligatoire', async () => {
    await page.goto(`/caisse-speciale/demandes/${demand.id}`)
    await page.getByRole('button', { name: 'Refuser la demande' }).click()
    const dialog = page.getByRole('dialog', { name: 'Refuser la demande' })
    const refuse = dialog.getByRole('button', { name: 'Refuser', exact: true })
    await expect(refuse).toBeDisabled()
    await dialog.getByPlaceholder('Indiquez le motif du refus de cette demande...').fill(reason)
    await refuse.click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect.poll(async () => (await csDemandRef(demand.id).get()).get('status'), { timeout: 30_000 }).toBe('REJECTED')
    expect(JSON.stringify((await csDemandRef(demand.id).get()).data())).toContain(reason)
  })

  await test.step('réouvrir : la demande revient en attente', async () => {
    await page.goto(`/caisse-speciale/demandes/${demand.id}`)
    await expect(page.getByRole('button', { name: 'Accepter la demande' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Réouvrir la demande' }).click()
    const dialog = page.getByRole('dialog', { name: 'Réouvrir la demande' })
    await dialog.getByPlaceholder('Indiquez le motif de réouverture de cette demande...').fill(testName('situation régularisée'))
    await dialog.getByRole('button', { name: 'Réouvrir', exact: true }).click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect.poll(async () => (await csDemandRef(demand.id).get()).get('status'), { timeout: 30_000 }).toBe('PENDING')
    await page.goto(`/caisse-speciale/demandes/${demand.id}`)
    await expect(page.getByRole('button', { name: 'Accepter la demande' })).toBeVisible({ timeout: 30_000 })
  })
})

test('modifier le montant, la durée et le motif d’une demande', { tag: ['@modification'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const demand = await createCSDemand()
  const cause = testName('motif corrigé')
  await page.goto(`/caisse-speciale/demandes/${demand.id}`)
  await page.getByRole('button', { name: 'Modifier la demande' }).click()
  await page.waitForURL(`**/caisse-speciale/demandes/${demand.id}/edit`)
  await expect(page.getByText(`Matricule: ${TEST_CAISSE_MEMBER.matricule}`)).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Suivant' }).click()

  const amount = page.getByRole('spinbutton', { name: 'Montant mensuel (FCFA)' })
  await expect(amount).toHaveValue('10000')
  await amount.fill('20000')
  await page.getByRole('spinbutton', { name: 'Durée prévue (mois)' }).fill('10')
  await page.getByRole('textbox', { name: 'Cause / Motif (optionnel)' }).fill(cause)
  await page.getByRole('button', { name: 'Suivant' }).click()
  await page.getByRole('button', { name: 'Modifier la demande' }).click()
  await page.waitForURL(`**/caisse-speciale/demandes/${demand.id}`, { timeout: 30_000 })

  await expect.poll(async () => (await csDemandRef(demand.id).get()).get('monthlyAmount'), { timeout: 30_000 }).toBe(20_000)
  expect((await csDemandRef(demand.id).get()).data()).toMatchObject({ monthsPlanned: 10, cause, status: 'PENDING' })
})

test('supprimer une demande depuis la liste en recopiant son identifiant', { tag: ['@suppression'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const demand = await createCSDemand()
  await openFilteredList(page)
  await page.getByRole('button', { name: 'Actions' }).click()
  await page.getByRole('menuitem', { name: 'Supprimer' }).click()
  const dialog = page.getByRole('dialog', { name: 'Supprimer définitivement la demande' })
  const submit = dialog.getByRole('button', { name: 'Supprimer définitivement' })
  await dialog.getByPlaceholder("Recopiez l'ID de la demande").fill('MK_DEMANDE_CS_MAUVAIS')
  await expect(submit).toBeDisabled()
  await dialog.getByPlaceholder("Recopiez l'ID de la demande").fill(demand.id)
  await submit.click()
  await expect(dialog).toBeHidden({ timeout: 30_000 })
  await expect.poll(async () => (await csDemandRef(demand.id).get()).exists, { timeout: 30_000 }).toBe(false)
})

test('liste des demandes : recherche, onglets par statut et fiche', { tag: ['@liste'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const cause = testName('demande pour la liste')
  const demand = await createCSDemand({ cause })
  await openFilteredList(page)
  await expect(page.getByText(`Motif: ${cause}`)).toBeVisible()

  const found = page.getByText(/^\d+ demandes? trouvées?$/)
  await page.getByRole('tab', { name: /^Refusées/ }).click()
  await expect(found).toHaveText('0 demande trouvée', { timeout: 30_000 })
  await page.getByRole('tab', { name: /^En attente/ }).click()
  await expect(found).toHaveText('1 demande trouvée', { timeout: 30_000 })

  await page.getByRole('button', { name: 'Table', exact: true }).click()
  await expect(page.getByRole('row').filter({ hasText: TEST_CAISSE_MEMBER.matricule })).toHaveCount(1)
  await page.getByRole('button', { name: 'Cards', exact: true }).click()
  await page.getByRole('button', { name: 'Voir détails' }).click()
  await page.waitForURL(`**/caisse-speciale/demandes/${demand.id}`)
})

test('exporter la fiche d’une demande en PDF', { tag: ['@export-pdf'] }, async ({ page }) => {
  test.setTimeout(120_000)
  const demand = await createCSDemand()
  await page.goto(`/caisse-speciale/demandes/${demand.id}`)
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Exporter en PDF' }).click()
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/)
})
