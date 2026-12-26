/**
 * Sessions des comptes de test, préparées par e2e/global-setup.ts.
 *
 * Exemple :
 *   test.use(asRole('relance'))
 */
import type { TestRole } from '../../tests/support/accounts'

export function storageStatePath(role: TestRole): string {
  return `playwright/.auth/${role}.json`
}

export function asRole(role: TestRole) {
  return { storageState: storageStatePath(role) }
}
