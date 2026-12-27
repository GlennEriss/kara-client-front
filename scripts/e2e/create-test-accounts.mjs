#!/usr/bin/env node
/**
 * Crée les comptes de test par rôle sur le projet Firebase de DEV, en passant
 * par le vrai formulaire « Ajouter un administrateur » (connecté en super admin),
 * puis fait la première connexion de chaque compte pour choisir son mot de passe.
 *
 * Prérequis :
 *   - le site tourne en local sur le projet de dev : `pnpm dev` (http://localhost:3000) ;
 *   - `.env.test.local` contient E2E_FIREBASE_PROJECT_ID=kara-gabon-dev et les
 *     identifiants E2E_SUPERADMIN_*.
 *
 * Utilisation : node scripts/e2e/create-test-accounts.mjs
 *
 * Idempotent : un rôle déjà présent dans `.env.test.local` n'est pas recréé.
 * Les identifiants créés y sont ajoutés (fichier ignoré par Git).
 */
import { chromium } from 'playwright'
import { appendFileSync, readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import console from 'node:console'
import process from 'node:process'

const ENV_FILE = '.env.test.local'
const BASE_URL = process.env.PLAYWRIGHT_TEST_BASE_URL || 'http://localhost:3000'
const DEV_PROJECT = 'kara-gabon-dev'

/** Comptes de l'admin web (l'agent de prospection utilise l'espace membre). */
const ACCOUNTS = [
  { key: 'SUPERADMIN_TEST', role: 'Super Administrateur', firstName: 'Superadmin', phone: '07999901' },
  { key: 'ADMIN', role: 'Administrateur', firstName: 'Admin', phone: '07999902' },
  { key: 'SECRETARY', role: 'Secrétaire', firstName: 'Secretaire', phone: '07999903' },
  { key: 'RELANCE', role: 'Chargé de relance', firstName: 'Relance', phone: '07999904' },
  { key: 'ASSURANCES', role: 'Gestionnaire assurances et prospections', firstName: 'Assurances', phone: '07999905' },
]

function readEnv(file) {
  try {
    return Object.fromEntries(
      readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => /^[A-Z0-9_]+=/.test(line))
        .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
    )
  } catch {
    return {}
  }
}

/** Refuse de tourner ailleurs que sur le projet de dev, en local. */
function assertDevOnly(env) {
  const appProject = readEnv('.env.local').NEXT_PUBLIC_FIREBASE_PROJECT_ID
  if (env.E2E_FIREBASE_PROJECT_ID !== DEV_PROJECT || appProject !== DEV_PROJECT) {
    throw new Error(`Projet refusé : les tests ne tournent que sur ${DEV_PROJECT} (trouvé : ${env.E2E_FIREBASE_PROJECT_ID} / ${appProject}).`)
  }
  if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE_URL)) {
    throw new Error(`Adresse refusée : ${BASE_URL}. Les comptes de test se créent sur le site local.`)
  }
}

async function login(page, { matricule, email, password }) {
  await page.goto(`${BASE_URL}/login`, { timeout: 120_000 })
  await page.locator('#login-matricule').fill(matricule)
  await page.locator('#login-email').fill(email)
  await page.locator('#login-password').fill(password)
  await page.locator('button[type="submit"]').click()
}

async function pickOption(page, label, optionName) {
  await page.getByRole('dialog').getByRole('combobox', { name: label, exact: true }).click()
  const option = optionName
    ? page.getByRole('option', { name: optionName, exact: true })
    : page.getByRole('option').first()
  await option.click()
}

async function createAccount(adminPage, account) {
  const email = `e2e-${account.key.toLowerCase().replace(/_/g, '-')}@example.com`
  await adminPage.goto(`${BASE_URL}/admin`, { timeout: 120_000 })
  await adminPage.getByRole('button', { name: /^(Nouvel Admin|Ajouter un administrateur)$/ }).first().click({ timeout: 120_000 })

  const dialog = adminPage.getByRole('dialog')
  await pickOption(adminPage, 'Civilité') // le sexe en découle (champ grisé)
  await dialog.getByPlaceholder('Nom', { exact: true }).fill('TEST-AUTO') // marqueur des comptes de test (lettres et tirets seulement)
  await dialog.getByPlaceholder('Prénom', { exact: true }).fill(account.firstName)
  await dialog.getByLabel('Date de naissance').fill('1990-01-01')
  await dialog.getByLabel('Email').fill(email)
  await dialog.getByPlaceholder('XX XX XX XX').fill(account.phone) // 8 chiffres après +241
  await pickOption(adminPage, 'Rôle', account.role)

  const [response] = await Promise.all([
    adminPage.waitForResponse((r) => r.url().includes('/api/auth/create-admin/by-email'), { timeout: 120_000 }),
    adminPage.locator('button[type="submit"][form="admin-form"]').click(),
  ])
  const body = await response.json()
  if (!response.ok()) throw new Error(`Création refusée pour ${account.role} : ${body.error || response.status()}`)
  const matricule = JSON.parse(response.request().postData() || '{}').uid
  await dialog.waitFor({ state: 'hidden', timeout: 120_000 })
  return { matricule, email, temporaryPassword: body.temporaryPassword }
}

/** Première connexion : le mot de passe temporaire doit être remplacé. */
async function choosePassword(browser, { matricule, email, temporaryPassword }) {
  const context = await browser.newContext()
  const page = await context.newPage()
  const password = `E2e-${randomBytes(9).toString('base64url')}9`
  await login(page, { matricule, email, password: temporaryPassword })
  await page.locator('#admin-new-password').fill(password, { timeout: 120_000 })
  await page.locator('#admin-confirm-password').fill(password)
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/auth/admin/change-initial-password') && r.ok(), { timeout: 120_000 }),
    page.locator('#admin-confirm-password').press('Enter'),
  ])
  await context.close()
  return password
}

const env = readEnv(ENV_FILE)
assertDevOnly(env)

const browser = await chromium.launch()
const superContext = await browser.newContext()
const superPage = await superContext.newPage()
await login(superPage, {
  matricule: env.E2E_SUPERADMIN_MATRICULE,
  email: env.E2E_SUPERADMIN_EMAIL,
  password: env.E2E_SUPERADMIN_PASSWORD,
})
await superPage.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 120_000 })

try {
  for (const account of ACCOUNTS) {
    const prefix = `E2E_${account.key}`
    if (env[`${prefix}_PASSWORD`]) {
      console.log(`= ${account.role} : déjà prêt (${env[`${prefix}_MATRICULE`]})`)
      continue
    }
    // Noté dès la création : une interruption reprend au changement de mot de passe.
    let created = env[`${prefix}_MATRICULE`]
      ? { matricule: env[`${prefix}_MATRICULE`], email: env[`${prefix}_EMAIL`], temporaryPassword: env[`${prefix}_TEMP_PASSWORD`] }
      : null
    if (!created) {
      try {
        created = await createAccount(superPage, account)
      } catch (error) {
        // Capture pour comprendre un formulaire refusé (dossier ignoré par Git).
        await superPage.screenshot({ path: `test-results/create-${account.key.toLowerCase()}.png`, fullPage: true }).catch(() => {})
        throw error
      }
      appendFileSync(
        ENV_FILE,
        `\n# ${account.role} (compte de test, créé le ${new Date().toISOString().slice(0, 10)})\n` +
          `${prefix}_MATRICULE=${created.matricule}\n` +
          `${prefix}_EMAIL=${created.email}\n` +
          `${prefix}_TEMP_PASSWORD=${created.temporaryPassword}\n`,
      )
      console.log(`+ ${account.role} : créé (${created.matricule})`)
    }
    const password = await choosePassword(browser, created)
    appendFileSync(ENV_FILE, `${prefix}_PASSWORD=${password}\n`)
    console.log(`+ ${account.role} : mot de passe choisi`)
  }
} finally {
  await browser.close()
}
