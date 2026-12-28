/**
 * Désactivation du compte d'un membre, connecté comme super administrateur de
 * test, sur le site local branché sur la base de dev : la fiche passe
 * « désactivée » ET la connexion Firebase est refusée (espace membre comme
 * apps), puis la réactivation rouvre la connexion.
 *
 * Le membre est fictif (nom TEST-AUTO, testData), créé par ce test avec son
 * compte de connexion, puis supprimé ; aucun autre membre n'est touché.
 */
import '../helpers/dev-env'
import { expect, test } from '@playwright/test'
import { FieldValue } from 'firebase-admin/firestore'
import { devAdminAuth, devAdminFirestore } from '../../tests/integration/support/admin'
import { TEST_MARKER, TEST_RUN_ID } from '../../tests/support/test-data'
import { asRole } from '../helpers/roles'

test.describe.configure({ mode: 'serial' })
test.use({ ...asRole('superadmin'), actionTimeout: 30_000 })

const MEMBER_ID = `9989.MK.${TEST_RUN_ID.slice(-6)}`
const EMAIL = `e2e-membre-${TEST_RUN_ID}@example.test`
const PASSWORD = `Test-${TEST_RUN_ID}-Aa1!`
const memberRef = () => devAdminFirestore().collection('users').doc(MEMBER_ID)

/** Connexion Firebase par email et mot de passe, comme l'espace membre. */
async function signInError() {
  const key = process.env.NEXT_PUBLIC_FIREBASE_API_KEY
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${key}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD, returnSecureToken: true }),
  })
  if (response.ok) return null
  return ((await response.json()) as { error?: { message?: string } }).error?.message ?? 'UNKNOWN'
}

async function removeTestMember() {
  const snap = await memberRef().get()
  if (snap.exists && snap.data()?.testData === true) await snap.ref.delete()
  await devAdminAuth().deleteUser(MEMBER_ID).catch(() => undefined)
  // Le journal d'audit trace la désactivation et la réactivation.
  const traces = await devAdminFirestore().collection('auditLogs').where('targetId', '==', MEMBER_ID).get()
  await Promise.all(traces.docs.map((trace) => trace.ref.delete()))
}

test.beforeAll(async () => {
  const existing = await memberRef().get()
  if (existing.exists && existing.data()?.testData !== true) throw new Error(`${MEMBER_ID} existe déjà et n'est pas un membre de test`)
  await removeTestMember()
  await devAdminAuth().createUser({ uid: MEMBER_ID, email: EMAIL, password: PASSWORD })
  await memberRef().set({
    id: MEMBER_ID,
    matricule: MEMBER_ID,
    firstName: 'Statut',
    lastName: TEST_MARKER,
    email: EMAIL,
    contacts: ['+24107999913'],
    civility: 'Monsieur',
    gender: 'Homme',
    membershipType: 'adherant',
    roles: ['Adherant'],
    isActive: true,
    testData: true,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  })
})

test.afterAll(async () => {
  await removeTestMember()
  expect((await memberRef().get()).exists).toBe(false)
})

test('un membre désactivé ne peut plus se connecter, réactivé il le peut', async ({ page }) => {
  test.setTimeout(180_000)
  expect(await signInError()).toBeNull()

  await test.step('désactiver le compte depuis la fiche', async () => {
    await page.goto(`/memberships/${MEMBER_ID}`, { timeout: 120_000 })
    await page.getByTestId('member-details-deactivate-button').click()
    const dialog = page.getByTestId('member-account-status-dialog')
    await dialog.getByTestId('member-account-reason').fill(`Parcours automatique ${TEST_MARKER}`)
    await dialog.getByTestId('member-account-confirm').click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
    await expect(page.getByTestId('member-account-disabled-banner')).toBeVisible({ timeout: 30_000 })
  })

  await expect.poll(async () => (await memberRef().get()).data()?.isActive).toBe(false)
  await expect.poll(async () => (await devAdminAuth().getUser(MEMBER_ID)).disabled, { timeout: 30_000 }).toBe(true)
  expect(await signInError()).toBe('USER_DISABLED')

  await test.step('réactiver le compte', async () => {
    await page.getByTestId('member-account-disabled-banner').getByRole('button', { name: 'Réactiver le compte' }).click()
    const dialog = page.getByTestId('member-account-status-dialog')
    await dialog.getByTestId('member-account-confirm').click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
    await expect(page.getByTestId('member-account-disabled-banner')).toBeHidden({ timeout: 30_000 })
  })

  await expect.poll(async () => (await memberRef().get()).data()?.isActive).toBe(true)
  await expect.poll(async () => (await devAdminAuth().getUser(MEMBER_ID)).disabled, { timeout: 30_000 }).toBe(false)
  expect(await signInError()).toBeNull()
})
