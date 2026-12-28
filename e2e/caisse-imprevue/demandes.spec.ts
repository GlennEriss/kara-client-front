/**
 * Caisse imprévue — les demandes, dans le navigateur, connecté comme super
 * administrateur de test, sur le site local branché sur la base de dev.
 *
 * Chaque test prépare sa propre demande au nom de l'épargnant fictif
 * 9996.MK.010100 et n'ouvre que sa fiche ; tout ce qui est à son nom est
 * supprimé avant et après. Lancer une action seule : pnpm e2e caisse-imprevue refus
 */
import '../helpers/dev-env'
import { expect, test } from '@playwright/test'
import { devAdminFirestore } from '../../tests/integration/support/admin'
import { TEST_CAISSE_MEMBER, deleteTestEmergencyContactPhotos, purgeTestCaisseMember } from '../../tests/integration/support/fixtures'
import { testName } from '../../tests/support/test-data'
import { EMERGENCY_PHOTO_NAME, type Forfait, ciDemandRef, createCIDemand, onlyTestMemberDoc, submitNewDemand, testForfait } from '../helpers/caisse-imprevue'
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
  expect(await deleteTestEmergencyContactPhotos()).toBe(0)
})

test('créer une demande avec un contact d’urgence complet et la photo de sa pièce', { tag: ['@creation', '@contact-complet'] }, async ({ page }) => {
  test.setTimeout(180_000)
  const cause = testName('demande avec contact complet')
  await submitNewDemand(page, { forfait, cause, contact: 'complet' })

  const demandId = await onlyTestMemberDoc('caisseImprevueDemands')
  await page.waitForURL(new RegExp(`/caisse-imprevue/demandes(/${demandId})?$`), { timeout: 30_000 }).catch(() => undefined)
  const demand = (await ciDemandRef(demandId).get()).data()!
  expect(demand).toMatchObject({
    status: 'PENDING',
    cause,
    paymentFrequency: 'MONTHLY',
    subscriptionCIID: forfait.id,
    subscriptionCIAmountPerMonth: forfait.amountPerMonth,
    emergencyContact: expect.objectContaining({
      lastName: 'Contact TEST-AUTO',
      relationship: 'Ami',
      typeId: 'CNI',
      idNumber: 'TEST-AUTO-CNI-001',
    }),
  })
  expect(String(demand.emergencyContact.phone1).replace(/\D/g, '')).toContain('77999915')
  // La photo est bien déposée sous le nom choisi (le nettoyage la retrouve ainsi).
  expect(decodeURIComponent(demand.emergencyContact.documentPhotoUrl)).toContain(EMERGENCY_PHOTO_NAME)

  await page.goto(`/caisse-imprevue/demandes/${demandId}`)
  await expect(page.getByText('Urgence Contact TEST-AUTO')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(cause).first()).toBeVisible()
})

test('refuser une demande, la réouvrir puis l’accepter', { tag: ['@refus', '@reouverture'] }, async ({ page }) => {
  test.setTimeout(180_000)
  const { id: demandId } = await createCIDemand(forfait)
  const demandRef = ciDemandRef(demandId)
  await page.goto(`/caisse-imprevue/demandes/${demandId}`)

  await test.step('refuser : motif de 10 caractères minimum', async () => {
    await page.getByRole('button', { name: 'Refuser la demande' }).click()
    const dialog = page.getByRole('dialog', { name: 'Refuser la demande' })
    const confirm = dialog.getByRole('button', { name: 'Refuser', exact: true })
    const reason = dialog.getByPlaceholder('Indiquez le motif de refus de cette demande...')
    await reason.fill('court')
    await expect(confirm).toBeDisabled()
    const rejection = testName('pièces du dossier incomplètes')
    await reason.fill(rejection)
    await confirm.click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect.poll(async () => (await demandRef.get()).get('status')).toBe('REJECTED')
    expect((await demandRef.get()).get('decisionReason')).toBe(rejection)
    await expect(page.getByText('Refusée').first()).toBeVisible()
    // Une demande refusée ne peut plus être acceptée ni refusée.
    await expect(page.getByRole('button', { name: 'Accepter la demande' })).toHaveCount(0)
  })

  await test.step('réouvrir : le motif du refus est rappelé', async () => {
    await page.getByRole('button', { name: 'Réouvrir la demande' }).click()
    const dialog = page.getByRole('dialog', { name: 'Réouvrir la demande' })
    await expect(dialog).toContainText('pièces du dossier incomplètes')
    const reopening = testName('pièces reçues, nouvel examen')
    await dialog.getByPlaceholder('Indiquez le motif de réouverture (optionnel)...').fill(reopening)
    await dialog.getByRole('button', { name: 'Réouvrir', exact: true }).click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect.poll(async () => (await demandRef.get()).get('status')).toBe('REOPENED')
    expect((await demandRef.get()).get('reopenReason')).toBe(reopening)
  })

  await test.step('accepter la demande réouverte', async () => {
    await page.getByRole('button', { name: 'Accepter la demande' }).click()
    const dialog = page.getByRole('dialog', { name: 'Accepter la demande' })
    await dialog.getByRole('textbox').fill(testName('dossier complet, demande acceptée'))
    await dialog.getByRole('button', { name: 'Accepter', exact: true }).click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect.poll(async () => (await demandRef.get()).get('status')).toBe('APPROVED')
    await expect(page.getByRole('button', { name: 'Créer le contrat' })).toBeVisible()
  })
})

test('modifier le motif d’une demande en attente', { tag: ['@modification'] }, async ({ page }) => {
  test.setTimeout(120_000)
  const { id: demandId } = await createCIDemand(forfait)
  await page.goto(`/caisse-imprevue/demandes/${demandId}`)
  await page.getByRole('button', { name: 'Modifier', exact: true }).click()
  await page.waitForURL(`**/caisse-imprevue/demandes/${demandId}/edit`)

  const motif = page.getByRole('textbox', { name: 'Motif de la demande *' })
  // Le formulaire est pré-rempli avec la demande.
  await expect(motif).toHaveValue(/TEST-AUTO demande de caisse imprévue/, { timeout: 30_000 })
  const cause = testName('motif corrigé depuis la fiche')
  await motif.fill(cause)
  await page.getByRole('button', { name: 'Suivant' }).click()
  await page.getByRole('button', { name: 'Suivant' }).click()
  // Le bouton d'envoi garde le libellé du formulaire de création.
  await page.getByRole('button', { name: 'Créer la demande' }).click()

  await page.waitForURL(new RegExp(`/caisse-imprevue/demandes/${demandId}$`), { timeout: 30_000 })
  await expect(page.getByText(cause).first()).toBeVisible()
  const demand = (await ciDemandRef(demandId).get()).data()!
  expect(demand).toMatchObject({ cause, status: 'PENDING', subscriptionCIID: forfait.id })
})

test('supprimer une demande en recopiant son identifiant', { tag: ['@suppression'] }, async ({ page }) => {
  test.setTimeout(120_000)
  const { id: demandId } = await createCIDemand(forfait)
  await page.goto(`/caisse-imprevue/demandes/${demandId}`)
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click()

  const dialog = page.getByRole('dialog', { name: 'Supprimer la demande' })
  const confirm = dialog.getByRole('button', { name: 'Supprimer', exact: true })
  await expect(confirm).toBeDisabled()
  await dialog.getByPlaceholder("Collez l'ID de la demande").fill(`${demandId}-x`)
  await expect(confirm).toBeDisabled()
  await dialog.getByPlaceholder("Collez l'ID de la demande").fill(demandId)
  await confirm.click()

  await page.waitForURL(/\/caisse-imprevue\/demandes$/, { timeout: 30_000 })
  await expect.poll(async () => (await ciDemandRef(demandId).get()).exists).toBe(false)
})

test('liste des demandes : recherche, filtres par statut, tableau et compteurs', { tag: ['@liste'] }, async ({ page }) => {
  test.setTimeout(120_000)
  const cause = testName('demande pour la liste')
  const { id: demandId } = await createCIDemand(forfait, 'MONTHLY', cause)
  await page.goto('/caisse-imprevue/demandes')

  await test.step('le compteur « Total » suit la base', async () => {
    const all = await devAdminFirestore().collection('caisseImprevueDemands').count().get()
    await expect(page.getByRole('button', { name: /^Total \d+/ })).toContainText(String(all.data().count), { timeout: 30_000 })
  })

  const search = page.getByRole('textbox', { name: 'Nom, prénom, matricule...' })
  const found = page.getByText(/\d+ demandes? trouvées?/)

  await test.step('recherche par matricule : seule la demande de test', async () => {
    await search.fill(TEST_CAISSE_MEMBER.matricule)
    await expect(found).toHaveText('1 demande trouvée', { timeout: 30_000 })
    await expect(page.getByText(cause)).toBeVisible()
  })

  await test.step('filtres par statut', async () => {
    await page.getByRole('button', { name: 'Refusées', exact: true }).click()
    await expect(found).toHaveText('0 demande trouvée')
    await page.getByRole('button', { name: 'En attente', exact: true }).click()
    await expect(found).toHaveText('1 demande trouvée')
    await page.getByRole('button', { name: 'Toutes', exact: true }).click()
    await expect(found).toHaveText('1 demande trouvée')
  })

  await test.step('vue tableau, puis la fiche depuis la carte', async () => {
    await page.getByTestId('view-mode-table').click()
    await expect(page.getByRole('row').filter({ hasText: TEST_CAISSE_MEMBER.lastName })).toHaveCount(1)
    await page.getByTestId('view-mode-grid').click()
    await page.getByRole('button', { name: 'Voir les détails' }).click()
    await page.waitForURL(`**/caisse-imprevue/demandes/${demandId}`)
  })
})
