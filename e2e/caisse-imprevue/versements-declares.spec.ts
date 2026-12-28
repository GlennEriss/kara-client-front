/**
 * Caisse imprévue — versements déclarés par le membre depuis son espace,
 * traités dans le navigateur par le super administrateur de test, sur la base
 * de dev : validation ou refus motivé.
 *
 * La déclaration est déposée par le SDK Admin avec les champs qu'écrit
 * l'espace membre (statut PENDING_MEMBER), sur le contrat de l'épargnant
 * fictif 9996.MK.010100. Tout est supprimé avant et après.
 * Une action seule : pnpm e2e caisse-imprevue validation-declaration
 */
import '../helpers/dev-env'
import { expect, test, type Page } from '@playwright/test'
import { FieldValue } from 'firebase-admin/firestore'
import { TEST_CAISSE_MEMBER, purgeTestCaisseMember } from '../../tests/integration/support/fixtures'
import { testName } from '../../tests/support/test-data'
import { type Forfait, ciContractRef, ciMonth, createSignedCIContract, testForfait, todayISO } from '../helpers/caisse-imprevue'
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

/** Déclaration du mois M1, comme l'écrit l'action « declare » de l'espace membre. */
async function declareVersement(contractId: string) {
  const ref = ciContractRef(contractId).collection('declaredVersements').doc(`TEST-AUTO-declaration-${Date.now()}`)
  await ref.set({
    monthIndex: 0,
    amount: forfait.amountPerMonth,
    mode: 'airtel_money',
    withFees: false,
    date: todayISO(),
    time: '09:15',
    comment: testName('versement fait par Airtel Money'),
    contractId,
    memberId: TEST_CAISSE_MEMBER.id,
    proofUrl: 'https://example.invalid/preuve-TEST-AUTO.png',
    status: 'PENDING_MEMBER',
    _submittedByMember: true,
    declaredAt: FieldValue.serverTimestamp(),
    createdAt: FieldValue.serverTimestamp(),
  })
  return ref
}

async function openDeclaration(page: Page, contractId: string) {
  await page.goto(`/caisse-imprevue/contrats/${contractId}`)
  await expect(page.getByText('Versement déclaré en attente de validation')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(/Le membre a déclaré un versement de/)).toContainText('(Mois 1)')
  await page.getByRole('button', { name: 'Traiter la déclaration' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Détails de la déclaration')
  await expect(dialog).toContainText('versement fait par Airtel Money')
  return dialog
}

test('valider un versement déclaré par le membre', { tag: ['@validation-declaration'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { contractId } = await createSignedCIContract(forfait)
  const declaration = await declareVersement(contractId)

  const dialog = await openDeclaration(page, contractId)
  await dialog.getByRole('button', { name: /^Valider/ }).click()
  await expect(page.getByText('Déclaration validée')).toBeVisible({ timeout: 30_000 })
  await expect(dialog).toBeHidden()

  await expect.poll(async () => (await declaration.get()).get('status'), { timeout: 30_000 }).toBe('VALIDATED')
  expect((await declaration.get()).get('validatedByName')).toMatch(/TEST-AUTO/)
  await expect(page.getByText('Versement déclaré en attente de validation')).toHaveCount(0)
  // Comportement actuel : la validation ne crédite pas le mois ; l'administrateur
  // enregistre ensuite le versement lui-même.
  expect((await ciMonth(contractId, 0))?.status).not.toBe('PAID')
})

test('refuser un versement déclaré, avec un motif', { tag: ['@refus-declaration'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { contractId } = await createSignedCIContract(forfait)
  const declaration = await declareVersement(contractId)

  const dialog = await openDeclaration(page, contractId)
  await dialog.getByRole('button', { name: 'Refuser', exact: true }).click()
  const confirm = dialog.getByRole('button', { name: 'Confirmer le refus' })
  const reason = dialog.getByPlaceholder('Expliquez pourquoi la déclaration est refusée (min. 10 caractères)...')
  await reason.fill('court')
  await expect(confirm).toBeDisabled()
  const rejection = testName('aucun versement reçu sur Airtel Money')
  await reason.fill(rejection)
  await confirm.click()
  await expect(page.getByText('Déclaration refusée')).toBeVisible({ timeout: 30_000 })

  await expect.poll(async () => (await declaration.get()).get('status'), { timeout: 30_000 }).toBe('REJECTED')
  expect(JSON.stringify((await declaration.get()).data())).toContain(rejection)
  await expect(page.getByText('Versement déclaré en attente de validation')).toHaveCount(0)
})
