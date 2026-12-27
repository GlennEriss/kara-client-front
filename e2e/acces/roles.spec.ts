/**
 * Accès par rôle dans le navigateur, sur le site local branché sur la base de
 * dev :
 * - chargé de relance : ne voit et n'ouvre que ses pages (calendrier,
 *   relances, rapports…) ; toute autre adresse le ramène au calendrier ;
 * - secrétaire : n'ouvre que les modules que le super admin lui accorde, et
 *   dans un module, seulement les actions accordées.
 *
 * La page Réinitialisation n'est jamais ouverte. Les permissions de la
 * secrétaire de test sont modifiées le temps du test puis remises à
 * l'identique ; la demande d'adhésion affichée est fictive (9991.MK.E2E-…).
 */
import '../helpers/dev-env'
import { expect, test, type Page } from '@playwright/test'
import { devAdminAuth, devAdminFirestore } from '../../tests/integration/support/admin'
import { credentialsFor } from '../../tests/support/accounts'
import { openRequestCard, purgeE2ERequests, requestIdFor, seedPendingRequest } from '../helpers/adhesions'
import { asRole } from '../helpers/roles'

test.describe.configure({ mode: 'serial' })

/** Pages réservées, hors Réinitialisation (jamais ouverte par un test). */
const RESERVED = [
  '/caisse-speciale',
  '/caisse-imprevue',
  '/credit-speciale',
  '/placements',
  '/membership-requests',
  '/memberships',
  '/groups',
  '/parametres-messages',
  '/bilans-financiers',
  '/admin',
]

async function expectRedirected(page: Page, path: string, home: RegExp) {
  await page.goto(path)
  await expect(page, `${path} doit être refusée`).toHaveURL(home, { timeout: 30_000 })
}

const sidebar = (page: Page) => page.getByRole('complementary').or(page.locator('[data-sidebar="sidebar"]')).first()

test.describe('chargé de relance', () => {
  test.use({ ...asRole('relance'), actionTimeout: 30_000 })

  test('n’ouvre que ses pages ; les autres le ramènent au calendrier', async ({ page }) => {
    test.setTimeout(240_000)

    await test.step('ses pages s’ouvrent', async () => {
      for (const path of ['/calendrier', '/rapports-activite', '/events']) {
        await page.goto(path)
        await expect(page, `${path} doit s’ouvrir`).toHaveURL(new RegExp(`${path}$`), { timeout: 30_000 })
      }
    })

    await test.step('le menu ne montre pas les modules réservés', async () => {
      await page.goto('/calendrier')
      const menu = sidebar(page)
      await expect(menu.getByRole('link', { name: 'Calendrier' })).toBeVisible({ timeout: 30_000 })
      // « Administration » sous le logo n'est pas une entrée du menu : on ne
      // compte que les liens et boutons.
      for (const name of ['Caisse Spéciale', 'Caisse imprévue', 'Placements', 'Bilans financiers', 'Administration', /Demandes d.adhésion/]) {
        await expect(menu.getByRole('link', { name, exact: typeof name === 'string' })).toHaveCount(0)
        await expect(menu.getByRole('button', { name, exact: typeof name === 'string' })).toHaveCount(0)
      }
    })

    await test.step('les pages réservées le ramènent au calendrier', async () => {
      for (const path of [...RESERVED, '/dashboard']) await expectRedirected(page, path, /\/calendrier$/)
    })
  })
})

test.describe('secrétaire', () => {
  test.use({ ...asRole('secretary'), actionTimeout: 30_000 })

  let secretaryRef: FirebaseFirestore.DocumentReference
  let originalPermissions: unknown
  const requestId = requestIdFor('ACCES')

  test.beforeAll(async () => {
    const user = await devAdminAuth().getUserByEmail(credentialsFor('secretary').email)
    secretaryRef = devAdminFirestore().collection('admins').doc(user.uid)
    const snap = await secretaryRef.get()
    if (!snap.exists) throw new Error('Fiche admins de la secrétaire de test absente : lancez pnpm test:accounts.')
    originalPermissions = snap.get('permissions')
    await purgeE2ERequests()
    await seedPendingRequest(requestId, 'Acces')
    // Demande payée : le bouton « Approuver » s'afficherait pour qui a le droit.
    await devAdminFirestore().collection('membership-requests').doc(requestId).update({
      isPaid: true,
      payments: [{ date: new Date(), mode: 'cash', amount: 10_300, paymentType: 'Membership', time: '10:00', withFees: false }],
    })
  })

  test.afterAll(async () => {
    await secretaryRef?.update({ permissions: originalPermissions ?? [] })
    await purgeE2ERequests()
  })

  test('sans permission : seul le tableau de bord s’ouvre', async ({ page }) => {
    test.setTimeout(240_000)
    await secretaryRef.update({ permissions: [] })

    await page.goto('/dashboard')
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 })
    await expect(sidebar(page).getByRole('link', { name: /Demandes d.adhésion/ })).toHaveCount(0)
    for (const path of RESERVED) await expectRedirected(page, path, /\/dashboard$/)
  })

  test('avec la seule lecture des demandes d’adhésion : la liste s’ouvre, sans décision possible', async ({ page }) => {
    test.setTimeout(180_000)
    await secretaryRef.update({ permissions: ['memberRequests.view'] })

    const card = await openRequestCard(page, requestId)
    await expect(page).toHaveURL(/\/membership-requests/, { timeout: 30_000 })
    await expect(card).toBeVisible({ timeout: 30_000 })
    await expect(card.getByRole('button', { name: 'Approuver' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Nouvelle demande' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Exporter' })).toHaveCount(0)

    await card.getByRole('button', { name: /^Actions de / }).click()
    await expect(page.getByRole('menuitem', { name: 'Rejeter' })).toHaveCount(0)
    await expect(page.getByRole('menuitem', { name: 'Supprimer' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    // Les autres modules restent fermés.
    await expectRedirected(page, '/caisse-speciale', /\/dashboard$/)
  })

  test('avec le droit de valider : le bouton « Approuver » apparaît', async ({ page }) => {
    test.setTimeout(120_000)
    await secretaryRef.update({ permissions: ['memberRequests.view', 'memberRequests.validate'] })

    const card = await openRequestCard(page, requestId)
    await expect(card.getByRole('button', { name: 'Approuver' })).toBeVisible({ timeout: 30_000 })
  })
})
