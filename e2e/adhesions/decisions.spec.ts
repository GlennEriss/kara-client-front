/**
 * Demandes d'adhésion dans le navigateur, connecté comme super administrateur
 * de test, sur le site local branché sur la base de dev :
 * - paiement puis approbation : PDF des identifiants téléchargé, membre créé ;
 * - refus puis réouverture : la demande repasse en attente.
 *
 * Chaque demande est fictive (matricule 9991.MK.E2E-…), créée avant le test
 * et retrouvée dans la liste par son matricule ; la purge supprime aussi tout
 * ce que l'approbation a créé.
 */
import '../helpers/dev-env'
import { expect, test } from '@playwright/test'
import { devAdminAuth, devAdminFirestore } from '../../tests/integration/support/admin'
import { testName } from '../../tests/support/test-data'
import { openRequestCard, purgeE2ERequests, requestData, requestIdFor, seedPendingRequest } from '../helpers/adhesions'
import { asRole } from '../helpers/roles'

test.describe.configure({ mode: 'serial' })
test.use({ ...asRole('superadmin'), actionTimeout: 30_000 })

const signedForm = () => ({
  name: 'fiche-adhesion-signee.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'),
})

test.beforeAll(async () => {
  await purgeE2ERequests()
})

test.afterAll(async () => {
  await purgeE2ERequests()
  expect(await purgeE2ERequests()).toBe(0)
})

test('paiement puis approbation : PDF des identifiants et membre créé', async ({ page }) => {
  test.setTimeout(240_000)
  const id = requestIdFor('APPROBATION')
  await seedPendingRequest(id, 'Approbation')

  await test.step('enregistrer le paiement en espèces, sans preuve photo', async () => {
    const card = await openRequestCard(page, id)
    await expect(card.getByRole('button', { name: 'Approuver' })).toHaveCount(0)
    await card.getByRole('button', { name: 'Payer' }).click()
    const dialog = page.getByRole('dialog', { name: 'Enregistrer un paiement' })
    await expect(dialog.getByRole('spinbutton', { name: 'Montant (FCFA) *' })).toHaveValue('10300')
    await dialog.getByRole('combobox', { name: 'Moyen de paiement *' }).click()
    await page.getByRole('option', { name: 'Espèces' }).click()
    await dialog.getByRole('textbox', { name: /Justification/ }).fill(testName('paiement en espèces reçu au bureau, sans reçu photo'))
    await dialog.getByRole('button', { name: 'Enregistrer le paiement' }).click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect(card.getByText('Payé', { exact: true })).toBeVisible({ timeout: 30_000 })
  })

  const paid = await requestData(id)
  expect(paid).toMatchObject({ status: 'pending', isPaid: true })
  expect(paid?.payments).toEqual([expect.objectContaining({ amount: 10_300 })])

  await test.step('approuver comme adhérent : le PDF des identifiants se télécharge', async () => {
    const card = await openRequestCard(page, id)
    await card.getByRole('button', { name: 'Approuver' }).click()
    const dialog = page.getByRole('dialog', { name: "Approuver une Demande d'Adhésion" })
    const approve = dialog.getByRole('button', { name: 'Approuver', exact: true })
    await expect(approve).toBeDisabled()
    await dialog.getByRole('combobox').click()
    await page.getByRole('option', { name: 'Adhérent' }).click()
    await dialog.locator('input[type="file"]').setInputFiles(signedForm())

    const download = page.waitForEvent('download', { timeout: 120_000 })
    await approve.click()
    expect((await download).suggestedFilename()).toMatch(/\.pdf$/i)
    await expect(dialog).toBeHidden({ timeout: 60_000 })
  })

  await expect.poll(async () => (await requestData(id))?.status, { timeout: 30_000 }).toBe('approved')
  const member = await devAdminFirestore().collection('users').doc(id).get()
  expect(member.get('roles')).toEqual(['Adherant'])
  expect(member.get('membershipType')).toBe('adherant')
  expect((await devAdminAuth().getUser(id)).uid).toBe(id)
  const subscriptions = await devAdminFirestore().collection('subscriptions').where('userId', '==', id).get()
  expect(subscriptions.size).toBe(1)
  const archived = await devAdminFirestore().collection('documents').where('memberId', '==', id).get()
  expect(archived.size).toBe(1)
})

test('refus avec motif, puis réouverture : la demande repasse en attente', async ({ page }) => {
  test.setTimeout(180_000)
  const id = requestIdFor('REFUS')
  await seedPendingRequest(id, 'Refus')

  await test.step('rejeter la demande', async () => {
    const card = await openRequestCard(page, id)
    await card.getByRole('button', { name: /^Actions de / }).click()
    await page.getByRole('menuitem', { name: 'Rejeter' }).click()
    const dialog = page.getByRole('dialog', { name: "Rejeter la demande d'adhésion" })
    await dialog.getByRole('textbox', { name: 'Motif de rejet *' }).fill(testName('dossier incomplet'))
    await dialog.getByRole('button', { name: 'Rejeter', exact: true }).click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect(card.getByText('Rejetée', { exact: true })).toBeVisible({ timeout: 30_000 })
  })

  const rejected = await requestData(id)
  expect(rejected?.status).toBe('rejected')
  expect(rejected?.motifReject).toBe(testName('dossier incomplet'))

  await test.step('réouvrir la demande avec un motif', async () => {
    const card = await openRequestCard(page, id)
    await card.getByRole('button', { name: 'Réouvrir' }).click()
    const dialog = page.getByRole('dialog', { name: "Réouvrir la demande d'adhésion" })
    await expect(dialog).toContainText(testName('dossier incomplet'))
    await dialog.getByRole('textbox', { name: 'Motif de réouverture *' }).fill(testName('pièces reçues, dossier réouvert'))
    await dialog.getByRole('button', { name: 'Réouvrir', exact: true }).click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect(card.getByText('En attente', { exact: true })).toBeVisible({ timeout: 30_000 })
    await expect(card.getByRole('button', { name: 'Payer' })).toBeVisible()
  })

  await expect.poll(async () => (await requestData(id))?.status).toBe('pending')
  expect((await devAdminFirestore().collection('users').doc(id).get()).exists).toBe(false)
})
