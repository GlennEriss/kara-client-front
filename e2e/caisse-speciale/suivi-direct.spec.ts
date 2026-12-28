/**
 * Suivi en direct entre admins, sur la base de dev : la liste des demandes de
 * caisse spéciale, ouverte et filtrée sur l'épargnant fictif 9996.MK.010100,
 * se met à jour sans actualiser la page quand une demande est ajoutée puis
 * supprimée ailleurs (ici par le code, comme le ferait un autre admin).
 *
 * L'écran n'écoute que le marqueur syncMarkers/caisseSpecialeDemands, tenu à
 * jour par une fonction serveur.
 */
import '../helpers/dev-env'
import { expect, test } from '@playwright/test'
import { devAdminFirestore } from '../../tests/integration/support/admin'
import { TEST_CAISSE_MEMBER, ensureTestCaisseMember, purgeTestCaisseMember } from '../../tests/integration/support/fixtures'
import { createCSDemand } from '../helpers/caisse-speciale'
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

test('la liste suit les ajouts et suppressions faits par un autre admin', { tag: ['@suivi-direct'] }, async ({ page }) => {
  test.setTimeout(180_000)
  await createCSDemand()

  await page.goto('/caisse-speciale/demandes')
  await page.getByRole('textbox', { name: 'Nom, prénom, matricule...' }).fill(TEST_CAISSE_MEMBER.matricule)
  const count = page.getByText(/^\d+ demandes? trouvées?$/)
  await expect(count).toHaveText('1 demande trouvée', { timeout: 30_000 })

  // Les marqueurs sont lus une seule fois à l'ouverture, pas la collection.
  const marker = await devAdminFirestore().collection('syncMarkers').doc('caisseSpecialeDemands').get()
  expect(marker.exists).toBe(true)

  const added = await createCSDemand()
  await expect(count).toHaveText('2 demandes trouvées', { timeout: 60_000 })

  await devAdminFirestore().collection('caisseSpecialeDemands').doc(added.id).delete()
  await expect(count).toHaveText('1 demande trouvée', { timeout: 60_000 })
})
