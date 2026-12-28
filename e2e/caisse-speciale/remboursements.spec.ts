/**
 * Caisse spéciale — retrait anticipé et remboursement final, dans le
 * navigateur, connecté comme super administrateur de test, sur la base de dev.
 *
 * Chaque test prépare son propre contrat signé au nom de l'épargnant fictif
 * 9996.MK.010100 (versements enregistrés par le code) et n'ouvre que sa fiche.
 * Tout ce qui est à son nom est supprimé avant et après.
 * Une action seule : pnpm e2e caisse-speciale retrait-anticipe
 */
import '../helpers/dev-env'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { ensureTestCaisseMember, purgeTestCaisseMember } from '../../tests/integration/support/fixtures'
import { testName } from '../../tests/support/test-data'
import { createCSContract, csContractRef, payCSMonths, pngImage } from '../helpers/caisse-speciale'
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

const signedPdf = { name: 'demande-signee-TEST-AUTO.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') }

const refundsOf = async (contractId: string) =>
  (await csContractRef(contractId).collection('refunds').get()).docs.map((d) => ({ id: d.id, ...d.data() }) as Record<string, any>)

/** Enregistre la demande à faire signer, la télécharge, puis dépose la version signée. */
async function prepareAndSubmit(page: Page, dialog: Locator, motif: { label: RegExp | string; text: string }) {
  await dialog.getByRole('textbox', { name: motif.label }).fill(motif.text)
  await dialog.getByRole('button', { name: 'Enregistrer pour signature' }).click()

  const downloading = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Télécharger la demande à faire signer' }).click()
  expect((await downloading).suggestedFilename()).toMatch(/\.pdf$/)

  // Après l'enregistrement, la fenêtre se met à jour une fois et vide les
  // fichiers déjà choisis : on recommence jusqu'à ce que la confirmation tienne.
  await expect(async () => {
    const inputs = dialog.locator('input[type=file]')
    for (let i = 0; i < await inputs.count(); i++) {
      const accept = (await inputs.nth(i).getAttribute('accept')) ?? ''
      await inputs.nth(i).setInputFiles(accept.includes('image') ? pngImage('justificatif-retrait-TEST-AUTO.png') : signedPdf)
    }
    await dialog.getByRole('checkbox', { name: /Je confirme/ }).check({ timeout: 5_000 })
    await expect(dialog.getByRole('button', { name: 'Soumettre pour validation' })).toBeEnabled({ timeout: 2_000 })
  }).toPass({ timeout: 45_000 })
  await dialog.getByRole('button', { name: 'Soumettre pour validation' }).click()
  await expect(page.getByText('Demande signée · En attente de validation')).toBeVisible({ timeout: 30_000 })
}

/** Remise des fonds : preuve, confirmation, clôture. */
async function confirmHandover(dialog: Locator) {
  await expect(dialog.getByRole('textbox', { name: 'Date réelle de remise *' })).toHaveValue(/^\d{4}-\d{2}-\d{2}$/)
  await dialog.locator('input[type=file]').setInputFiles(pngImage('preuve-remise-TEST-AUTO.png'))
  await dialog.getByRole('checkbox', { name: /^Je confirme que l’argent a réellement été remis/ }).check()
  await dialog.getByRole('button', { name: 'Confirmer la remise et clôturer' }).click()
  await expect(dialog).toBeHidden({ timeout: 30_000 })
}

test('retrait anticipé : préparation, signature, approbation puis remise qui clôture le contrat', {
  tag: ['@retrait-anticipe', '@approbation', '@remise'],
}, async ({ page }) => {
  test.setTimeout(240_000)
  const { contractId } = await createCSContract()
  await payCSMonths(contractId, 1)

  await page.goto(`/caisse-speciale/contrats/${contractId}`)
  await page.getByRole('button', { name: 'Préparer un retrait anticipé' }).click()
  const preparation = page.getByRole('dialog', { name: 'Demande de retrait anticipé' })
  await prepareAndSubmit(page, preparation, { label: /Motif du retrait/, text: testName('besoin urgent du membre') })

  await expect.poll(async () => (await refundsOf(contractId)).map((r) => [r.type, r.status]), { timeout: 30_000 })
    .toEqual([['EARLY', 'PENDING']])

  await page.getByRole('button', { name: 'Approuver le retrait' }).click()
  await page.getByRole('button', { name: 'Confirmer l’approbation' }).click()
  await expect(page.getByText('Retrait anticipé · remise en attente')).toBeVisible({ timeout: 30_000 })
  await expect.poll(async () => (await refundsOf(contractId))[0]?.status, { timeout: 30_000 }).toBe('APPROVED')

  // Le super administrateur peut confirmer la remise avant la fin du délai de 30 jours.
  await page.getByRole('button', { name: 'Finaliser la remise' }).click()
  const handover = page.getByRole('dialog', { name: 'Finaliser le retrait et la clôture' })
  await expect(handover.getByText(/Cette décision anticipée est réservée au superadmin/)).toBeVisible()
  await confirmHandover(handover)

  await expect.poll(async () => (await refundsOf(contractId))[0], { timeout: 30_000 })
    .toMatchObject({ type: 'EARLY', status: 'PAID', withdrawalMode: 'cash' })
  // Le recalcul de la fiche, relancé après la remise, ne doit pas rouvrir le contrat.
  await page.reload()
  await expect(page.getByRole('region', { name: 'Navigation et état du contrat' })).toContainText('Clos', { timeout: 30_000 })
  await expect.poll(async () => (await csContractRef(contractId).get()).get('status'), { timeout: 15_000 }).toBe('CLOSED')
})

test('remboursement final : préparation, approbation puis remise depuis la fiche du contrat', {
  tag: ['@remboursement-final', '@remise'],
}, async ({ page }) => {
  test.setTimeout(300_000)
  const { contractId } = await createCSContract()
  await page.goto(`/caisse-speciale/contrats/${contractId}`)
  // Contrat non soldé : le remboursement final n'est pas encore possible.
  await expect(page.getByRole('button', { name: 'Préparer ou reprendre le remboursement final' })).toBeDisabled({ timeout: 30_000 })

  await payCSMonths(contractId, 12)
  await page.reload()
  await page.getByRole('button', { name: 'Préparer ou reprendre le remboursement final' }).click()
  const preparation = page.getByRole('dialog', { name: 'Préparer le remboursement final' })
  await expect(preparation.getByText('PDF à signer · 120 000 FCFA')).toBeVisible()
  await prepareAndSubmit(page, preparation, { label: 'Motif de la demande', text: testName('fin de contrat') })

  await page.getByRole('button', { name: 'Approuver le remboursement' }).click()
  await page.getByRole('button', { name: 'Confirmer l’approbation' }).click()
  await expect.poll(async () => (await refundsOf(contractId))[0], { timeout: 30_000 })
    .toMatchObject({ type: 'FINAL', status: 'APPROVED' })

  // La page « Remboursements » propose la remise…
  await page.getByRole('button', { name: 'Remboursements', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/contrats/${contractId}/remboursements$`))
  await expect(page.getByRole('button', { name: 'Confirmer la remise' })).toBeEnabled({ timeout: 30_000 })
  // … et la fiche du contrat aussi, avec la même fenêtre.
  await page.getByRole('button', { name: 'Retour au contrat' }).click()
  await page.getByRole('button', { name: 'Confirmer la remise' }).click()
  await confirmHandover(page.getByRole('dialog', { name: 'Confirmer la remise d’argent' }))

  await expect.poll(async () => (await refundsOf(contractId))[0], { timeout: 30_000 })
    .toMatchObject({ type: 'FINAL', status: 'PAID', amountNominal: 120_000 })
  await expect.poll(async () => (await csContractRef(contractId).get()).get('status'), { timeout: 15_000 }).toBe('CLOSED')
})

test('procès-verbal de liquidation en PDF, sans rien écrire sur le contrat', { tag: ['@proces-verbal'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { contractId } = await createCSContract()
  await payCSMonths(contractId, 1)

  await page.goto(`/caisse-speciale/contrats/${contractId}`)
  await expect(page.getByText('Mois payés : 1 / 12')).toBeVisible({ timeout: 30_000 })
  // L'ouverture de la fiche recalcule le contrat : on attend qu'il ne bouge plus.
  const stamp = async () => String((await csContractRef(contractId).get()).get('updatedAt')?.toMillis())
  let updatedAt = await stamp()
  await expect.poll(async () => { const previous = updatedAt; updatedAt = await stamp(); return updatedAt === previous }, { intervals: [2_000], timeout: 20_000 }).toBe(true)
  await page.getByRole('button', { name: 'Générer le procès-verbal de liquidation' }).click()
  const dialog = page.getByRole('dialog', { name: 'Procès-verbal de liquidation du contrat' })
  await expect(dialog.locator('iframe')).toBeVisible({ timeout: 30_000 })
  await dialog.getByRole('textbox', { name: 'Owendo' }).fill('Libreville')
  const downloading = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Télécharger PDF' }).click()
  expect((await downloading).suggestedFilename()).toMatch(/\.pdf$/)

  // « Ce qui est saisi ici apparaît sur le PDF sans modifier la fiche. »
  expect(await stamp()).toBe(updatedAt)
})
