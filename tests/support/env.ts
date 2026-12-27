/**
 * Environnement des tests qui touchent une vraie base (intégration et E2E).
 *
 * Ces tests ne tournent QUE sur le projet Firebase de dev. Les identifiants
 * viennent de `.env.local` (configuration de dev du site) et de
 * `.env.test.local` (comptes de test), deux fichiers ignorés par Git.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'

export const DEV_PROJECT_ID = 'kara-gabon-dev'

export function readEnvFile(file: string): Record<string, string> {
  try {
    return Object.fromEntries(
      readFileSync(path.resolve(process.cwd(), file), 'utf8')
        .split('\n')
        .filter((line) => /^[A-Z0-9_]+=/.test(line))
        .map((line) => {
          const value = line.slice(line.indexOf('=') + 1).trim()
          return [line.slice(0, line.indexOf('=')), value.replace(/^"([^]*)"$/, '$1')]
        }),
    )
  } catch {
    return {}
  }
}

/** Charge `.env.local` puis `.env.test.local` sans écraser une variable déjà définie. */
export function loadTestEnv(): void {
  for (const file of ['.env.local', '.env.test.local']) {
    for (const [key, value] of Object.entries(readEnvFile(file))) {
      if (process.env[key] === undefined) process.env[key] = value
    }
  }
}

/**
 * Garde anti-prod : arrête tout si le site, le SDK Admin ou les comptes de test
 * visent un autre projet que kara-gabon-dev.
 */
export function assertDevProject(): void {
  const projects = {
    'NEXT_PUBLIC_FIREBASE_PROJECT_ID (site)': process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    'FIREBASE_PROJECT_ID (SDK Admin)': process.env.FIREBASE_PROJECT_ID,
    'E2E_FIREBASE_PROJECT_ID (comptes de test)': process.env.E2E_FIREBASE_PROJECT_ID,
  }
  const wrong = Object.entries(projects).filter(([, value]) => value !== DEV_PROJECT_ID)
  if (wrong.length > 0) {
    throw new Error(
      `Tests refusés : ils ne tournent que sur ${DEV_PROJECT_ID}. ` +
        wrong.map(([name, value]) => `${name} = ${value ?? '(absent)'}`).join(', '),
    )
  }
}
