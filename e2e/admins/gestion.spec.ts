/**
 * Gestion des administrateurs dans le navigateur, connecté comme super
 * administrateur de test, sur le site local branché sur la base de dev :
 * création d'une secrétaire avec une seule permission (PDF des identifiants
 * téléchargé), ajout d'une permission, désactivation (connexion refusée) puis réactivation,
 * suppression.
 *
 * L'admin est fictif (email e2e-admin-…@example.test, nom TEST-AUTO) et
 * retrouvé par son email ; aucun autre admin n'est touché.
 */
import '../helpers/dev-env'
import { expect, test, type Page } from '@playwright/test'
import { devAdminAuth, devAdminFirestore } from '../../tests/integration/support/admin'
import { testName } from '../../tests/support/test-data'
import { adminByEmail, adminEmailFor, purgeE2EAdmins } from '../helpers/admins'
import { asRole } from '../helpers/roles'

test.describe.configure({ mode: 'serial' })
test.use({ ...asRole('superadmin'), actionTimeout: 30_000 })

const FIRST_NAME = 'Gestion'
const LAST_NAME = testName('Admin')
const FULL_NAME = `${FIRST_NAME} ${LAST_NAME}`
const email = adminEmailFor('gestion')

/** Carte de l'admin de test, après recherche sur son email. */
async function openAdminCard(page: Page) {
  await page.goto('/admin')
  const search = page.getByPlaceholder('Rechercher par nom ou email...')
  await search.fill(email)
  await search.press('Enter')
  const card = page.locator('[data-slot="card"]').filter({ hasText: email })
  await expect(card).toHaveCount(1, { timeout: 30_000 })
  return card
}

const adminDoc = async () => (await adminByEmail(email))?.data()

test.beforeAll(async () => {
  await purgeE2EAdmins()
})

test.afterAll(async () => {
  await purgeE2EAdmins()
  expect(await purgeE2EAdmins()).toBe(0)
})

test('créer, modifier les permissions, désactiver, réactiver puis supprimer un admin', async ({ page, browser }) => {
  test.setTimeout(300_000)

  await test.step('créer une secrétaire qui ne peut que consulter les demandes d’adhésion', async () => {
    await page.goto('/admin')
    await page.getByRole('button', { name: 'Nouvel Admin' }).click()
    const dialog = page.getByRole('dialog', { name: 'Ajouter un administrateur' })
    await dialog.getByRole('textbox', { name: 'Nom', exact: true }).fill(LAST_NAME)
    await dialog.getByRole('textbox', { name: 'Prénom', exact: true }).fill(FIRST_NAME)
    await dialog.getByRole('textbox', { name: 'Date de naissance' }).fill('1990-01-01')
    await dialog.getByRole('textbox', { name: 'Email', exact: true }).fill(email)
    await dialog.getByPlaceholder('XX XX XX XX').pressSequentially('77999914')
    await dialog.getByRole('combobox', { name: 'Rôle', exact: true }).click()
    await page.getByRole('option', { name: 'Secrétaire', exact: true }).click()
    await expect(dialog.getByText('0 permissions accordées')).toBeVisible()
    await dialog.locator('[data-permission-module="memberRequests"]').getByRole('checkbox', { name: 'Consulter' }).check()
    await expect(dialog.getByText('1 permission accordée')).toBeVisible()

    const download = page.waitForEvent('download', { timeout: 120_000 })
    await dialog.getByRole('button', { name: 'Enregistrer' }).click()
    expect((await download).suggestedFilename()).toMatch(/^identifiants-admin-\d{4}\.MK\.\d{6}\.pdf$/)
    await expect(dialog).toBeHidden({ timeout: 60_000 })
  })

  await expect.poll(async () => (await adminDoc())?.roles, { timeout: 30_000 }).toEqual(['Secretary'])
  const created = (await adminByEmail(email))!
  const id = created.id
  expect(id).toMatch(/^\d{4}\.MK\.\d{6}$/)
  expect(created.data()).toMatchObject({
    firstName: FIRST_NAME,
    lastName: LAST_NAME,
    permissions: ['memberRequests.view'],
    isActive: true,
    mustChangePassword: true,
  })
  const account = await devAdminAuth().getUser(id)
  expect(account.email).toBe(email)
  expect(account.customClaims?.role).toBe('Secretary')

  await test.step('ajouter la validation des demandes d’adhésion', async () => {
    const card = await openAdminCard(page)
    await card.getByRole('button', { name: `Modifier ${FULL_NAME}` }).click()
    const dialog = page.getByRole('dialog', { name: 'Modifier un administrateur' })
    const module = dialog.locator('[data-permission-module="memberRequests"]')
    await expect(module.getByRole('checkbox', { name: 'Consulter' })).toBeChecked()
    await module.getByRole('checkbox', { name: 'Valider' }).check()
    await dialog.getByRole('button', { name: 'Mettre à jour' }).click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
  })

  await expect
    .poll(async () => [...((await adminDoc())?.permissions ?? [])].sort(), { timeout: 30_000 })
    .toEqual(['memberRequests.validate', 'memberRequests.view'])

  await test.step('désactiver', async () => {
    const card = await openAdminCard(page)
    await card.getByRole('button', { name: `Désactiver ${FULL_NAME}` }).click()
    await expect(card.getByText('Inactif', { exact: true })).toBeVisible({ timeout: 30_000 })
    await expect.poll(async () => (await adminDoc())?.isActive).toBe(false)
    // Le compte de connexion est bloqué aussi, ses sessions révoquées.
    await expect.poll(async () => (await devAdminAuth().getUser(id)).disabled, { timeout: 30_000 }).toBe(true)
  })

  await test.step('un admin désactivé ne peut plus se connecter', async () => {
    // Mot de passe connu, posé sur ce seul compte fictif.
    const password = `Test-${Date.now()}-Aa1!`
    await devAdminAuth().updateUser(id, { password })
    const visitor = await browser.newContext({ storageState: { cookies: [], origins: [] } })
    try {
      const login = await visitor.newPage()
      await login.goto('/login', { timeout: 120_000 })
      await login.locator('#login-matricule').fill(id)
      await login.locator('#login-email').fill(email)
      await login.locator('#login-password').fill(password)
      await login.locator('button[type="submit"]').click()
      await expect(login.getByText('Compte désactivé')).toBeVisible({ timeout: 30_000 })
      await expect(login).toHaveURL(/\/login/)
    } finally {
      await visitor.close()
    }
  })

  await test.step('réactiver', async () => {
    const card = await openAdminCard(page)
    await card.getByRole('button', { name: `Activer ${FULL_NAME}` }).click()
    await expect(card.getByText('Actif', { exact: true })).toBeVisible({ timeout: 30_000 })
    await expect.poll(async () => (await adminDoc())?.isActive).toBe(true)
    await expect.poll(async () => (await devAdminAuth().getUser(id)).disabled, { timeout: 30_000 }).toBe(false)
  })

  await test.step('supprimer : fiche et compte de connexion disparaissent', async () => {
    const card = await openAdminCard(page)
    await card.getByRole('button', { name: `Supprimer ${FULL_NAME}` }).click()
    const dialog = page.getByRole('dialog', { name: 'Confirmer la suppression' })
    await expect(dialog).toContainText(id)
    await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
  })

  await expect.poll(async () => (await devAdminFirestore().collection('admins').doc(id).get()).exists, { timeout: 30_000 }).toBe(false)
  expect(await devAdminAuth().getUser(id).then(() => true, () => false)).toBe(false)
})
