/**
 * Comptes de test par rôle, créés sur kara-gabon-dev par
 * `pnpm test:accounts` (scripts/e2e/create-test-accounts.mjs).
 * Leurs identifiants sont dans `.env.test.local`.
 */
export const TEST_ROLES = {
  superadmin: { envPrefix: 'E2E_SUPERADMIN_TEST', label: 'Super administrateur', home: '/dashboard' },
  admin: { envPrefix: 'E2E_ADMIN', label: 'Administrateur', home: '/dashboard' },
  secretary: { envPrefix: 'E2E_SECRETARY', label: 'Secrétaire', home: '/dashboard' },
  relance: { envPrefix: 'E2E_RELANCE', label: 'Chargé de relance', home: '/calendrier' },
  assurances: { envPrefix: 'E2E_ASSURANCES', label: 'Gestionnaire assurances et prospections', home: '/vehicules' },
} as const

export type TestRole = keyof typeof TEST_ROLES

export type TestCredentials = { matricule: string; email: string; password: string }

export function credentialsFor(role: TestRole): TestCredentials {
  const prefix = TEST_ROLES[role].envPrefix
  const credentials = {
    matricule: process.env[`${prefix}_MATRICULE`] ?? '',
    email: process.env[`${prefix}_EMAIL`] ?? '',
    password: process.env[`${prefix}_PASSWORD`] ?? '',
  }
  if (!credentials.matricule || !credentials.email || !credentials.password) {
    throw new Error(`Compte de test « ${TEST_ROLES[role].label} » absent de .env.test.local : lancez pnpm test:accounts.`)
  }
  return credentials
}
