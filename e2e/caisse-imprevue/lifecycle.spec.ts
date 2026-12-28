/**
 * Parcours complet d'une caisse imprévue dans le navigateur, connecté comme
 * super administrateur de test, sur le site local branché sur la base de dev :
 * nouvelle demande (contact d'urgence « INCONNU ») → acceptation → contrat →
 * contrat signé téléversé → versement du premier mois en espèces.
 *
 * Le membre fictif 9996.MK.010100 sert de témoin : avant et après le parcours,
 * tout ce qui est à son nom est supprimé. Le test n'ouvre que les fiches de sa
 * propre demande et de son propre contrat.
 * Seul : pnpm e2e caisse-imprevue parcours-complet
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
  name: 'contrat-ci-signe.pdf',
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

/** Date du jour au format du champ date (heure locale). */
const today = () => {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/** Identifiant du seul document de `collection` au nom du membre de test. */
async function onlyIdFor(collection: 'caisseImprevueDemands' | 'contractsCI') {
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

const contractRef = (id: string) => devAdminFirestore().collection('contractsCI').doc(id)
let forfait: { label: string; amountPerMonth: number; durationInMonths: number }

test.beforeAll(async () => {
  await purgeTestCaisseMember()
  await ensureTestCaisseMember()
  // Premier forfait mensuel actif de la base de dev, comme le test d'intégration.
  const subscriptions = await devAdminFirestore().collection('subscriptionsCI').where('status', '==', 'ACTIVE').get()
  const found = subscriptions.docs.find((d) => d.get('paymentFrequency') !== 'DAILY' && d.get('label'))
  if (!found) throw new Error('Aucun forfait Caisse imprévue actif sur la base de dev')
  forfait = { label: found.get('label'), amountPerMonth: found.get('amountPerMonth'), durationInMonths: found.get('durationInMonths') }
})

test.afterAll(async () => {
  await purgeTestCaisseMember()
  expect(await purgeTestCaisseMember()).toEqual({ csContracts: 0, csDemands: 0, ciContracts: 0, ciDemands: 0 })
})

test('demande avec contact inconnu, acceptation, contrat signé et premier versement', { tag: ['@parcours-complet'] }, async ({ page }) => {
  test.setTimeout(300_000)

  await test.step('créer la demande pour le membre de test', async () => {
    await page.goto('/caisse-imprevue/demandes/add')
    await page.getByPlaceholder('Rechercher par nom, prénom ou matricule...').fill(TEST_CAISSE_MEMBER.matricule)
    await page.getByText(TEST_CAISSE_MEMBER.matricule).first().click()
    await page.getByRole('textbox', { name: 'Motif de la demande *' }).fill(testName('parcours caisse imprévue'))
    await page.getByRole('button', { name: 'Suivant' }).click()

    await page.getByRole('heading', { name: forfait.label, exact: true }).click()
    await page.getByRole('heading', { name: 'Mensuel', exact: true }).click()
    await page.getByRole('textbox', { name: 'Sélectionnez une date' }).fill(today())
    await page.getByRole('button', { name: 'Suivant' }).click()

    // Sans téléphone, lien de parenté ni pièce : refusé par les règles avant
    // le correctif « contact INCONNU ».
    await page.getByRole('button', { name: 'Contact inconnu' }).click()
    await expect(page.getByText('Membre sélectionné')).toBeVisible({ timeout: 30_000 })
    await page.getByRole('button', { name: 'Créer la demande' }).click()
  })

  const demandId = await onlyIdFor('caisseImprevueDemands')
  expect(demandId).toMatch(/^MK_DEMANDE_CI_9996_/)
  const demandRef = devAdminFirestore().collection('caisseImprevueDemands').doc(demandId)
  const demand = (await demandRef.get()).data()!
  expect(demand).toMatchObject({ status: 'PENDING', paymentFrequency: 'MONTHLY', subscriptionCIAmountPerMonth: forfait.amountPerMonth })
  expect(String(demand.emergencyContact?.lastName)).toMatch(/^INCONNU/)

  await test.step('accepter la demande', async () => {
    await page.goto(`/caisse-imprevue/demandes/${demandId}`)
    await page.getByRole('button', { name: 'Accepter la demande' }).click()
    const dialog = page.getByRole('dialog', { name: 'Accepter la demande' })
    await dialog.getByRole('textbox').fill(testName('membre à jour, demande acceptée'))
    await dialog.getByRole('button', { name: 'Accepter', exact: true }).click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect.poll(async () => (await demandRef.get()).get('status')).toBe('APPROVED')
  })

  await test.step('créer le contrat depuis la demande acceptée', async () => {
    await page.getByRole('button', { name: 'Créer le contrat' }).click()
    const dialog = page.getByRole('dialog', { name: 'Créer un contrat' })
    await expect(dialog).toContainText(demandId)
    await dialog.getByRole('button', { name: 'Créer le contrat' }).click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
  })

  const contractId = await onlyIdFor('contractsCI')
  expect(contractId).toMatch(/^MK_CI_CONTRACT_9996\.MK\.010100_/)
  await expect.poll(async () => (await demandRef.get()).get('status')).toBe('CONVERTED')
  expect((await demandRef.get()).get('contractId')).toBe(contractId)
  expect((await contractRef(contractId).get()).get('status')).toBe('ACTIVE')

  await test.step('téléverser le contrat signé : la fiche complète s’ouvre', async () => {
    await page.goto(`/caisse-imprevue/contrats/${contractId}`)
    await expect(page.getByRole('heading', { name: 'Document PDF requis' })).toBeVisible({ timeout: 30_000 })
    await page.getByRole('button', { name: 'Téléverser le PDF signé' }).click()
    const dialog = page.getByRole('dialog', { name: 'Téléverser le contrat' })
    const send = dialog.getByRole('button', { name: 'Téléverser', exact: true })
    await expect(send).toBeDisabled()
    await dialog.locator('input[type="file"]').setInputFiles(signedContract())
    await send.click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
    await expect(page.getByRole('button', { name: 'Historique des versements' })).toBeVisible({ timeout: 30_000 })
    await expect.poll(async () => (await contractRef(contractId).get()).get('contractStartId'), { timeout: 30_000 }).toBeTruthy()
  })

  await test.step('enregistrer le versement de M1 en espèces : la fiche se met à jour', async () => {
    await page.getByText('M1', { exact: true }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Versement pour le mois M1' })
    // Contrat mensuel : montant fixé par le forfait.
    await expect(dialog.getByRole('textbox', { name: /Montant du versement/ })).toHaveValue(String(forfait.amountPerMonth))
    await dialog.getByRole('radio', { name: 'Espèce' }).click()
    await dialog.locator('input[type="file"]').setInputFiles(paymentProof())
    await dialog.getByRole('button', { name: 'Enregistrer le versement' }).click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
    // Sans recharger la page (espace insécable avant les deux-points).
    await expect(page.getByText(new RegExp(`Mois payés\\s*:\\s*1\\s*/\\s*${forfait.durationInMonths}`)).first()).toBeVisible({ timeout: 30_000 })
  })

  const month = (await contractRef(contractId).collection('payments').doc('month-0').get()).data()
  expect(month).toMatchObject({ status: 'PAID', accumulatedAmount: forfait.amountPerMonth })
  expect(month?.versements).toEqual([expect.objectContaining({ amount: forfait.amountPerMonth, mode: 'cash' })])
})
