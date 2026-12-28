/**
 * Parcours complet d'une caisse spéciale dans le navigateur, connecté comme
 * super administrateur de test, sur le site local branché sur la base de dev :
 * nouvelle demande → acceptation (contrat brouillon) → contrat signé
 * téléversé → versement du premier mois en espèces → contrat actif.
 *
 * Le membre fictif 9996.MK.010100 sert de témoin : avant et après le parcours,
 * tout ce qui est à son nom est supprimé. Le test n'ouvre que les fiches de sa
 * propre demande et de son propre contrat.
 */
import '../helpers/dev-env'
import { expect, test } from '@playwright/test'
import { devAdminFirestore } from '../../tests/integration/support/admin'
import { TEST_CAISSE_MEMBER, ensureTestCaisseMember, purgeTestCaisseMember } from '../../tests/integration/support/fixtures'
import { testName } from '../../tests/support/test-data'
import { asRole } from '../helpers/roles'

test.describe.configure({ mode: 'serial' })
test.use({ ...asRole('superadmin'), actionTimeout: 30_000 })

const signedContract = () => ({
  name: 'contrat-caisse-signe.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'),
})

/** Image PNG de 1 × 1 pixel : la preuve de paiement doit être une vraie image. */
const paymentProof = () => ({
  name: 'preuve-versement.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  ),
})

/** Identifiant du seul document de `collection` au nom du membre de test. */
async function onlyIdFor(collection: 'caisseSpecialeDemands' | 'caisseContracts') {
  let ids: string[] = []
  await expect
    .poll(async () => {
      const snap = await devAdminFirestore().collection(collection).where('memberId', '==', TEST_CAISSE_MEMBER.id).get()
      ids = snap.docs.map((d) => d.id)
      return ids.length
    }, { timeout: 30_000 })
    .toBe(1)
  return ids[0]
}

const contractRef = (id: string) => devAdminFirestore().collection('caisseContracts').doc(id)

test.beforeAll(async () => {
  await purgeTestCaisseMember()
  await ensureTestCaisseMember()
})

test.afterAll(async () => {
  await purgeTestCaisseMember()
  expect(await purgeTestCaisseMember()).toEqual({ csContracts: 0, csDemands: 0, ciContracts: 0, ciDemands: 0 })
})

test('demande, acceptation, contrat signé et premier versement', { tag: ['@parcours-complet'] }, async ({ page }) => {
  test.setTimeout(300_000)

  await test.step('créer la demande pour le membre de test', async () => {
    await page.goto('/caisse-speciale/demandes/nouvelle')
    await page.getByPlaceholder('Rechercher par nom, prénom ou matricule...').fill(TEST_CAISSE_MEMBER.matricule)
    await page.getByText(`Matricule: ${TEST_CAISSE_MEMBER.matricule}`).first().click()
    await page.getByRole('button', { name: 'Suivant' }).click()

    await page.getByRole('spinbutton', { name: 'Montant mensuel (FCFA)' }).fill('10000')
    await expect(page.getByRole('spinbutton', { name: 'Durée prévue (mois)' })).toHaveValue('12')
    await page.getByPlaceholder('Décrivez la raison de la demande...').fill(testName('parcours caisse spéciale'))
    await page.getByRole('button', { name: 'Suivant' }).click()

    await page.getByRole('button', { name: 'Contact inconnu' }).click()
    await expect(page.getByText('Membre sélectionné')).toBeVisible({ timeout: 30_000 })
    await page.getByRole('button', { name: 'Créer la demande' }).click()
    await expect(page).toHaveURL(/\/caisse-speciale\/demandes$/, { timeout: 30_000 })
  })

  const demandId = await onlyIdFor('caisseSpecialeDemands')
  expect(demandId).toMatch(/^MK_DEMANDE_CS_9996_/)
  const demandRef = devAdminFirestore().collection('caisseSpecialeDemands').doc(demandId)
  expect((await demandRef.get()).data()).toMatchObject({ status: 'PENDING', monthlyAmount: 10_000 })

  await test.step('accepter la demande : un contrat brouillon est créé', async () => {
    await page.goto(`/caisse-speciale/demandes/${demandId}`)
    await page.getByRole('button', { name: 'Accepter la demande' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox').fill(testName('membre à jour, demande acceptée'))
    await dialog.getByRole('button', { name: 'Accepter', exact: true }).click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect(page.getByText('Contrat créé', { exact: true })).toBeVisible({ timeout: 30_000 })
  })

  const contractId = await onlyIdFor('caisseContracts')
  expect(contractId).toMatch(/^MK_CS_STANDARD_9996\.MK\.010100_/)
  await expect.poll(async () => (await demandRef.get()).get('status')).toBe('CONVERTED')
  expect((await demandRef.get()).get('contractId')).toBe(contractId)
  expect((await contractRef(contractId).get()).get('status')).toBe('DRAFT')

  await test.step('téléverser le contrat signé', async () => {
    await page.goto(`/caisse-speciale/contrats/${contractId}`)
    await page.getByRole('button', { name: 'Téléverser le PDF signé' }).click()
    const dialog = page.getByRole('dialog')
    const send = dialog.getByRole('button', { name: 'Téléverser', exact: true })
    await expect(send).toBeDisabled()
    await dialog.locator('input[type="file"]').setInputFiles(signedContract())
    await send.click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
    await expect
      .poll(async () => (await contractRef(contractId).get()).get('contractPdf.originalFileName'), { timeout: 30_000 })
      .toBe('contrat-caisse-signe.pdf')
    // Le contrat démarre aujourd'hui : M1 est attendu, rien n'est encore payé.
    expect((await contractRef(contractId).get()).get('status')).not.toBe('DRAFT')
  })

  await test.step("la fiche ouverte n'écrit plus le contrat en boucle", async () => {
    // Chaque lecture de la fiche réécrivait le contrat, ce qui relançait
    // l'écoute temps réel : une écriture par seconde tant que la fiche restait
    // ouverte. Après le premier recalcul, plus rien ne doit changer.
    await page.goto(`/caisse-speciale/contrats/${contractId}`)
    await expect(page.getByText('Cliquez pour payer')).toBeVisible({ timeout: 30_000 })
    await page.waitForTimeout(3_000)
    const before = (await contractRef(contractId).get()).get('updatedAt')?.toMillis()
    await page.waitForTimeout(4_000)
    expect((await contractRef(contractId).get()).get('updatedAt')?.toMillis()).toBe(before)
  })

  await test.step('enregistrer le versement de M1 en espèces : la fiche se met à jour', async () => {
    await page.getByText('Cliquez pour payer').click()
    const dialog = page.getByRole('dialog', { name: 'Versement pour le mois M1' })
    // Montant fixé par le contrat standard.
    await expect(dialog.getByRole('spinbutton', { name: /Montant du versement/ })).toHaveValue('10000')
    await dialog.getByRole('radio', { name: 'Espèce' }).click()
    await dialog.locator('input[type="file"]').setInputFiles(paymentProof())
    await dialog.getByRole('button', { name: 'Enregistrer le versement' }).click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
    // Sans recharger la page (espace insécable avant les deux-points).
    await expect(page.getByText(/Mois payés\s*:\s*1\s*\/\s*12/)).toBeVisible({ timeout: 30_000 })
  })

  await expect.poll(async () => (await contractRef(contractId).get()).get('status'), { timeout: 30_000 }).toBe('ACTIVE')
  const contract = (await contractRef(contractId).get()).data()!
  expect(contract.nominalPaid).toBe(10_000)
  const first = await contractRef(contractId).collection('payments').where('dueMonthIndex', '==', 0).get()
  expect(first.docs.map((d) => d.data())).toEqual([expect.objectContaining({ status: 'PAID', amount: 10_000, mode: 'cash' })])
})
