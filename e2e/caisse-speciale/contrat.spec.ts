/**
 * Caisse spéciale — la fiche d'un contrat (versements, facture, contact
 * d'urgence, historique), dans le navigateur, connecté comme super
 * administrateur de test, sur la base de dev.
 *
 * Chaque test prépare son propre contrat signé au nom de l'épargnant fictif
 * 9996.MK.010100 et n'ouvre que sa fiche. Les boutons « Outils de Test -
 * Paiements » de la fiche ne sont jamais utilisés.
 * Une action seule : pnpm e2e caisse-speciale versement
 */
import '../helpers/dev-env'
import { expect, test, type Page } from '@playwright/test'
import { ensureTestCaisseMember, purgeTestCaisseMember } from '../../tests/integration/support/fixtures'
import { testName } from '../../tests/support/test-data'
import { createCSContract, csContractRef, csPayments, payCSMonths, pngImage, todayISO } from '../helpers/caisse-speciale'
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

const localDay = (value: { toDate(): Date }) => {
  const date = value.toDate()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

async function openContract(page: Page, contractId: string) {
  await page.goto(`/caisse-speciale/contrats/${contractId}`)
  await expect(page.getByText(`Contrat #${contractId}`)).toBeVisible({ timeout: 30_000 })
}

test('enregistrer le versement du premier mois en espèces', { tag: ['@versement'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { contractId } = await createCSContract()
  await openContract(page, contractId)

  await page.getByText('Cliquez pour payer').first().click()
  const dialog = page.getByRole('dialog', { name: 'Versement pour le mois M1' })
  await expect(dialog.getByRole('textbox', { name: 'Date de paiement *' })).toHaveValue(todayISO())
  await expect(dialog.getByRole('spinbutton', { name: 'Montant du versement (FCFA) *' })).toHaveValue('10000')
  await dialog.getByRole('radio', { name: 'Espèce' }).check()
  await dialog.locator('input[type=file]').setInputFiles(pngImage('preuve-versement-TEST-AUTO.png'))
  await dialog.getByRole('button', { name: 'Enregistrer le versement' }).click()
  await expect(dialog).toBeHidden({ timeout: 30_000 })

  await expect.poll(async () => (await csContractRef(contractId).get()).get('nominalPaid'), { timeout: 30_000 }).toBe(10_000)
  const [first, second] = await csPayments(contractId)
  expect(first).toMatchObject({ status: 'PAID', dueMonthIndex: 0 })
  expect(first.contribs?.[0]).toMatchObject({ amount: 10_000, mode: 'cash' })
  expect(first.contribs?.[0].proofUrl).toBeTruthy()
  expect(second.status).toBe('DUE')
  await expect(page.getByText('Mois payés : 1 / 12')).toBeVisible({ timeout: 30_000 })
})

test('voir et télécharger la facture d’un versement', { tag: ['@facture'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { contractId } = await createCSContract()
  await payCSMonths(contractId, 1)
  await openContract(page, contractId)

  await page.getByRole('button', { name: 'Voir la facture' }).first().click()
  const invoice = page.getByRole('dialog', { name: 'Facture de paiement - Échéance M1' })
  await expect(invoice).toContainText(/10\s000/)
  const downloading = page.waitForEvent('download')
  await invoice.getByRole('button', { name: 'Télécharger PDF' }).click()
  expect((await downloading).suggestedFilename()).toMatch(/\.pdf$/)
})

test('modifier l’heure d’un versement sans décaler sa date', { tag: ['@modification-versement'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { contractId } = await createCSContract()
  // 00:30 heure locale : en UTC c'est encore la veille. La date affichée doit rester celle du jour.
  const earlyToday = new Date()
  earlyToday.setHours(0, 30, 0, 0)
  await payCSMonths(contractId, 1, 0, 10_000, earlyToday)
  await openContract(page, contractId)

  await page.getByRole('button', { name: 'Modifier', exact: true }).first().click()
  const dialog = page.getByRole('dialog', { name: /^Modifier le versement – mois M1/ })
  await expect(dialog.getByRole('textbox', { name: 'Date de paiement *' })).toHaveValue(todayISO())
  await expect(dialog.getByRole('textbox', { name: 'Heure de paiement *' })).toHaveValue('00:30')
  await dialog.getByRole('textbox', { name: 'Heure de paiement *' }).fill('00:45')
  const submit = dialog.getByRole('button', { name: 'Modifier le versement' })
  await expect(submit).toBeDisabled()
  await dialog.getByRole('textbox', { name: 'Motif de la modification *' }).fill(testName('correction de l’heure'))
  await submit.click()
  await expect(dialog).toBeHidden({ timeout: 30_000 })

  await expect.poll(async () => (await csPayments(contractId))[0].contribs?.[0]?.time, { timeout: 30_000 }).toBe('00:45')
  const [payment] = await csPayments(contractId)
  expect(localDay(payment.contribs[0].paidAt)).toBe(todayISO())
  expect(payment.contribs[0].amount).toBe(10_000)
})

test('supprimer le dernier versement', { tag: ['@suppression-versement'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { contractId } = await createCSContract()
  await payCSMonths(contractId, 1)
  await openContract(page, contractId)

  page.once('dialog', (confirm) => {
    expect(confirm.message()).toMatch(/^Supprimer ce versement/)
    void confirm.accept()
  })
  await page.getByRole('button', { name: 'Supprimer', exact: true }).first().click()

  await expect.poll(async () => (await csPayments(contractId))[0].status, { timeout: 30_000 }).toBe('DUE')
  await expect.poll(async () => (await csContractRef(contractId).get()).get('nominalPaid'), { timeout: 30_000 }).toBe(0)
})

test('modifier le contact d’urgence du contrat', { tag: ['@contact-urgence'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { contractId } = await createCSContract()
  await openContract(page, contractId)

  await page.getByRole('button', { name: "Contact d'urgence" }).click()
  const dialog = page.getByRole('dialog', { name: "Contact d'urgence" })
  await dialog.getByRole('button', { name: 'Modifier' }).click()
  // Le lien du contact inconnu est vide : la liste ne doit pas afficher « Ami ».
  await expect(dialog.getByLabel('Lien')).toHaveValue('')
  await dialog.getByLabel('Nom', { exact: true }).fill('TEST-AUTO URGENCE')
  await dialog.getByLabel('Prénom').fill('Contact')
  await dialog.getByLabel('Lien').selectOption('Frère')
  await dialog.getByLabel('Téléphone principal').fill('77123456')
  await dialog.getByLabel('Type de document').selectOption({ label: 'CNI' })
  await dialog.getByLabel('N° de document').fill('TEST-AUTO-123')
  await dialog.getByRole('button', { name: 'Enregistrer' }).click()

  await expect.poll(async () => (await csContractRef(contractId).get()).get('emergencyContact'), { timeout: 30_000 })
    .toMatchObject({ lastName: 'TEST-AUTO URGENCE', firstName: 'Contact', relationship: 'Frère', phone1: '+24177123456', idNumber: 'TEST-AUTO-123' })
  await expect(dialog).toContainText('TEST-AUTO URGENCE')
})

test('historique des versements : affichage et exports PDF et Excel', { tag: ['@historique'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { contractId } = await createCSContract()
  await payCSMonths(contractId, 2)
  await openContract(page, contractId)

  await page.getByRole('button', { name: 'Historique des versements' }).click()
  await expect(page).toHaveURL(new RegExp(`/contrats/${contractId}/versements$`), { timeout: 30_000 })
  for (const [button, extension] of [['Exporter PDF', /\.pdf$/], ['Exporter Excel', /\.xlsx$/]] as const) {
    const downloading = page.waitForEvent('download')
    await page.getByRole('button', { name: button }).click()
    expect((await downloading).suggestedFilename()).toMatch(extension)
  }
})
