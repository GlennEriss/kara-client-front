/**
 * Caisse imprévue — la fiche d'un contrat mensuel, dans le navigateur,
 * connecté comme super administrateur de test, sur la base de dev.
 *
 * Chaque test prépare son propre contrat signé au nom de l'épargnant fictif
 * 9996.MK.010100 (demande → acceptation → contrat → PDF signé, par le code de
 * l'application) et n'ouvre que sa fiche. Tout ce qui est à son nom est
 * supprimé avant et après. Une action seule : pnpm e2e caisse-imprevue facture
 */
import '../helpers/dev-env'
import { expect, test, type Page } from '@playwright/test'
import { devAdminFirestore } from '../../tests/integration/support/admin'
import { purgeTestCaisseMember } from '../../tests/integration/support/fixtures'
import { testName } from '../../tests/support/test-data'
import { type Forfait, ciContractRef, ciMonth, createSignedCIContract, payCIMonths, pngImage, testForfait } from '../helpers/caisse-imprevue'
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

/** Ouvre la fiche complète (contrat signé) du contrat de test. */
async function openContract(page: Page, contractId: string) {
  await page.goto(`/caisse-imprevue/contrats/${contractId}`)
  await expect(page.getByRole('button', { name: 'Historique des versements' })).toBeVisible({ timeout: 30_000 })
}

const paidMonthsText = (count: number) => new RegExp(`Mois payés\\s*:\\s*${count}\\s*/\\s*\\d+`)

test('versement d’un mois en espèces, visible dans l’historique des versements', { tag: ['@versement', '@historique'] }, async ({ page }) => {
  test.setTimeout(180_000)
  const { contractId } = await createSignedCIContract(forfait)
  await openContract(page, contractId)

  await test.step('enregistrer le versement de M1', async () => {
    await page.getByText('M1', { exact: true }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Versement pour le mois M1' })
    // Contrat mensuel : montant imposé par le forfait, non modifiable.
    const amount = dialog.getByRole('textbox', { name: /Montant du versement/ })
    await expect(amount).toHaveValue(String(forfait.amountPerMonth))
    await expect(amount).toBeDisabled()
    const save = dialog.getByRole('button', { name: 'Enregistrer le versement' })
    await dialog.getByRole('radio', { name: 'Espèce' }).click()
    // Sans preuve de paiement, l'enregistrement reste impossible.
    await expect(save).toBeDisabled()
    await dialog.locator('input[type="file"]').setInputFiles(pngImage('preuve-TEST-AUTO.png'))
    await save.click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
    await expect(page.getByText(paidMonthsText(1)).first()).toBeVisible({ timeout: 30_000 })
  })
  expect(await ciMonth(contractId, 0)).toMatchObject({ status: 'PAID', accumulatedAmount: forfait.amountPerMonth })

  await test.step('le versement apparaît dans l’historique', async () => {
    await page.getByRole('button', { name: 'Historique des versements' }).click()
    await page.waitForURL(`**/caisse-imprevue/contrats/${contractId}/versements`)
    await expect(page.getByText('Historique des Versements')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole('heading', { name: 'Détails des 1 versement' })).toBeVisible()
    await expect(page.getByText('Versement #1', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Retour au contrat' }).click()
    await page.waitForURL(`**/caisse-imprevue/contrats/${contractId}`)
  })
})

test('voir la facture d’un mois payé et la télécharger en PDF', { tag: ['@facture'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { contractId } = await createSignedCIContract(forfait)
  await payCIMonths(contractId, forfait.amountPerMonth, 1)
  await openContract(page, contractId)

  await page.getByRole('button', { name: 'Voir la facture' }).click()
  const dialog = page.getByRole('dialog', { name: 'Reçu de Paiement' })
  await expect(dialog).toContainText('Récapitulatif des versements pour le mois M1')
  await expect(dialog).toContainText('Epargnant TEST-AUTO')
  await expect(dialog).toContainText('Paiement Complété')
  await expect(dialog).toContainText('1 versement enregistré')
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await dialog.getByRole('button', { name: 'Télécharger en PDF' }).click()
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/)
})

test('modifier puis supprimer le versement d’un mois', { tag: ['@modification-versement', '@suppression-versement'] }, async ({ page }) => {
  test.setTimeout(180_000)
  const { contractId } = await createSignedCIContract(forfait)
  await payCIMonths(contractId, forfait.amountPerMonth, 1)
  await openContract(page, contractId)

  await test.step('modifier l’heure : le motif est obligatoire, le montant reste figé', async () => {
    await page.getByRole('button', { name: 'Modifier', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Modifier le versement – Mois M1' })
    await expect(dialog.getByRole('textbox', { name: /Montant du versement/ })).toBeDisabled()
    await dialog.getByRole('textbox', { name: 'Heure de paiement *' }).fill('11:30')
    const save = dialog.getByRole('button', { name: 'Modifier le versement' })
    await expect(save).toBeDisabled()
    const reason = testName('heure de paiement corrigée')
    await dialog.getByRole('textbox', { name: 'Motif de la modification *' }).fill(reason)
    await save.click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
    await expect
      .poll(async () => (await ciMonth(contractId, 0))?.versements?.[0]?.time, { timeout: 30_000 })
      .toBe('11:30')
    expect(JSON.stringify(await ciMonth(contractId, 0))).toContain(reason)
  })

  await test.step('supprimer le versement : le mois redevient à payer', async () => {
    page.once('dialog', (confirm) => confirm.accept())
    await page.getByRole('button', { name: 'Supprimer', exact: true }).click()
    await expect.poll(async () => (await ciMonth(contractId, 0))?.versements?.length ?? 0, { timeout: 30_000 }).toBe(0)
    expect((await ciMonth(contractId, 0))?.status).not.toBe('PAID')
    await expect(page.getByText(paidMonthsText(0)).first()).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole('button', { name: 'Voir la facture' })).toHaveCount(0)
  })
})

test('changer la catégorie (forfait) du contrat', { tag: ['@categorie'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { contractId } = await createSignedCIContract(forfait)
  const others = await devAdminFirestore().collection('subscriptionsCI').where('status', '==', 'ACTIVE').get()
  const target = others.docs.find((d) => d.id !== forfait.id && d.get('label') && d.get('amountPerMonth') > 0 && !String(d.get('label')).startsWith('TEST-AUTO'))
  if (!target) throw new Error('Il faut un deuxième forfait actif sur la base de dev')
  await openContract(page, contractId)

  await page.getByRole('button', { name: 'Modifier la catégorie' }).click()
  const dialog = page.getByRole('dialog', { name: 'Modifier la catégorie du contrat' })
  const save = dialog.getByRole('button', { name: 'Enregistrer la catégorie' })
  // Le forfait actuel est grisé ; rien à enregistrer tant qu'on n'a pas choisi.
  await expect(dialog.getByRole('button', { name: /\(actuel\)/ })).toBeDisabled()
  await expect(save).toBeDisabled()
  await dialog.getByRole('button', { name: new RegExp(`^${target.get('code')}${target.get('label')} `) }).click()
  await save.click()
  await expect(dialog).toBeHidden({ timeout: 30_000 })

  await expect.poll(async () => (await ciContractRef(contractId).get()).get('subscriptionCIID'), { timeout: 30_000 }).toBe(target.id)
  expect((await ciContractRef(contractId).get()).data()).toMatchObject({
    subscriptionCICode: target.get('code'),
    subscriptionCIAmountPerMonth: target.get('amountPerMonth'),
  })
})

test('modifier le contact d’urgence du contrat', { tag: ['@contact-urgence'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { contractId } = await createSignedCIContract(forfait)
  await openContract(page, contractId)

  await page.getByRole('button', { name: "Contact d'urgence" }).click()
  const dialog = page.getByRole('dialog', { name: "Contact d'urgence" })
  await expect(dialog).toContainText('INCONNU(E)')
  await dialog.getByRole('button', { name: 'Modifier', exact: true }).click()
  const textboxes = dialog.getByRole('textbox')
  await textboxes.nth(0).fill('Proche TEST-AUTO')
  await textboxes.nth(1).fill('Urgence')
  await dialog.getByRole('combobox').first().selectOption('Frère')
  const phone = dialog.getByRole('textbox', { name: 'XX XX XX XX' }).first()
  await phone.clear()
  await phone.pressSequentially('77999916')
  await dialog.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByText("Contact d'urgence mis à jour")).toBeVisible({ timeout: 30_000 })

  const contact = (await ciContractRef(contractId).get()).get('emergencyContact')
  expect(contact).toMatchObject({ lastName: 'Proche TEST-AUTO', firstName: 'Urgence', relationship: 'Frère' })
  expect(String(contact.phone1).replace(/\D/g, '')).toContain('77999916')
})

test('corriger les informations du membre affichées sur le contrat', { tag: ['@infos-membre'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { contractId } = await createSignedCIContract(forfait)
  await openContract(page, contractId)

  await page.getByRole('button', { name: 'Modifier les infos' }).click()
  const dialog = page.getByRole('dialog', { name: 'Informations du membre (contrat)' })
  const field = (label: string) => dialog.getByText(label, { exact: true }).locator('..').getByRole('textbox')
  await field('Profession').fill('Testeur TEST-AUTO')
  await field('Nationalité').fill('Gabonaise')
  await dialog.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(dialog).toBeHidden({ timeout: 30_000 })

  await expect.poll(async () => (await ciContractRef(contractId).get()).get('memberProfession'), { timeout: 30_000 }).toBe('Testeur TEST-AUTO')
  expect((await ciContractRef(contractId).get()).get('memberNationality')).toBe('Gabonaise')
  // La fiche du membre n'est pas modifiée.
  expect((await devAdminFirestore().collection('users').doc('9996.MK.010100').get()).get('profession')).not.toBe('Testeur TEST-AUTO')
})
