#!/usr/bin/env node
/**
 * Lanceur des parcours navigateur (Playwright), voir e2e/GUIDE.md.
 *
 *   pnpm e2e                          tous les parcours
 *   pnpm e2e caisse-imprevue          toute une section
 *   pnpm e2e caisse-imprevue refus    une ou plusieurs actions (étiquettes) de la section
 *   pnpm e2e:voir caisse-imprevue refus   la même chose dans Chrome, au ralenti
 *   pnpm e2e --liste                  sections et actions disponibles
 *
 * Le site local doit tourner (pnpm dev) ; son adresse vient de
 * PLAYWRIGHT_TEST_BASE_URL (par défaut http://localhost:3000).
 */
/* global fetch, AbortSignal */
import console from 'node:console'
import process from 'node:process'
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const E2E_DIR = 'e2e'
/** Dossiers qui ne sont pas des sections (outils, anciens scénarios mis de côté). */
const NOT_SECTIONS = new Set(['helpers', 'smoke', 'membership-requests-v2', 'memberships', 'registration'])

const args = process.argv.slice(2)
const watch = args.includes('--voir')
const positional = args.filter((arg) => !arg.startsWith('--'))
const extra = args.filter((arg) => arg.startsWith('--') && arg !== '--voir' && arg !== '--liste')

const sections = readdirSync(E2E_DIR)
  .filter((name) => statSync(join(E2E_DIR, name)).isDirectory() && !NOT_SECTIONS.has(name))
  .sort()

/** Étiquettes déclarées dans les fichiers d'une section : tag: ['@x', …] ou tag: '@x'. */
function tagsOf(section) {
  const tags = new Set()
  for (const file of readdirSync(join(E2E_DIR, section)).filter((f) => f.endsWith('.spec.ts'))) {
    const source = readFileSync(join(E2E_DIR, section, file), 'utf8')
    for (const match of source.matchAll(/'@([a-z0-9-]+)'/g)) if (match[1] !== section) tags.add(match[1])
  }
  return [...tags].sort()
}

if (args.includes('--liste')) {
  for (const section of sections) {
    console.log(`${section}`)
    const tags = tagsOf(section)
    console.log(tags.length ? `  actions : ${tags.join(', ')}` : '  (pas encore d’étiquettes)')
  }
  process.exit(0)
}

const [section, ...actions] = positional
const target = []
if (section && section !== 'tout') {
  if (!sections.includes(section)) {
    console.error(`Section inconnue : « ${section} ». Sections : ${sections.join(', ')}`)
    process.exit(1)
  }
  target.push(join(E2E_DIR, section))
  const known = tagsOf(section)
  const unknown = actions.filter((action) => !known.includes(action))
  if (unknown.length) {
    console.error(`Action(s) inconnue(s) dans ${section} : ${unknown.join(', ')}. Actions : ${known.join(', ') || 'aucune'}`)
    process.exit(1)
  }
} else if (actions.length) {
  console.error('Précisez la section avant les actions, par exemple : pnpm e2e caisse-imprevue refus')
  process.exit(1)
}

const baseURL = process.env.PLAYWRIGHT_TEST_BASE_URL || 'http://localhost:3000'
try {
  const response = await fetch(`${baseURL}/login`, { redirect: 'manual', signal: AbortSignal.timeout(15_000) })
  if (response.status >= 500) throw new Error(`HTTP ${response.status}`)
} catch (error) {
  console.error(`Le site local ne répond pas sur ${baseURL} (${error.message}).`)
  console.error('Lancez « pnpm dev » ou indiquez son adresse : PLAYWRIGHT_TEST_BASE_URL=http://localhost:3001 pnpm e2e …')
  process.exit(1)
}

const playwrightArgs = ['exec', 'playwright', 'test', ...target, '--project=chromium', '--reporter=list', ...extra]
if (actions.length) playwrightArgs.push('--grep', actions.map((action) => `@${action}(?![\\w-])`).join('|'))
if (watch) playwrightArgs.push('--headed')

const env = { ...process.env, PLAYWRIGHT_TEST_BASE_URL: baseURL }
if (watch && !env.PLAYWRIGHT_SLOWMO) env.PLAYWRIGHT_SLOWMO = '500'

if (!existsSync('playwright.config.ts')) {
  console.error('À lancer depuis kara-client-front.')
  process.exit(1)
}
console.log(`Parcours : ${target.join(' ') || 'tous'}${actions.length ? ` — actions : ${actions.join(', ')}` : ''}${watch ? ' (Chrome visible, ralenti)' : ''}`)
const result = spawnSync('pnpm', playwrightArgs, { stdio: 'inherit', env })
process.exit(result.status ?? 1)
