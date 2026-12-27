/**
 * Chaque compte de test arrive sur la page de son rôle, sans redemander de mot
 * de passe : vérifie les comptes, les sessions et le site local branché sur dev.
 */
import { expect, test } from '@playwright/test'
import { TEST_ROLES, type TestRole } from '../../tests/support/accounts'
import { asRole } from '../helpers/roles'

for (const role of Object.keys(TEST_ROLES) as TestRole[]) {
  test.describe(TEST_ROLES[role].label, () => {
    test.use(asRole(role))

    test(`arrive sur ${TEST_ROLES[role].home}`, async ({ page }) => {
      await page.goto('/')
      await expect(page).toHaveURL(new RegExp(`${TEST_ROLES[role].home}$`), { timeout: 60_000 })
      await expect(page.locator('#admin-new-password')).toHaveCount(0)
    })
  })
}
