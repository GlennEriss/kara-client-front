/**
 * Efface la « prochaine échéance » (`nextDueAt`) des crédits terminés.
 *
 * Le versement qui soldait un crédit, ou qui transformait un crédit aide,
 * voulait effacer cette date mais écrivait `undefined`, ignoré par Firestore :
 * l'ancienne date restait. L'app mobile admin la montrait encore (carte, onglet
 * « Ce mois-ci », filtre par échéance), et l'espace membre mobile aussi.
 *
 * Concerne les statuts soldé, clos, passé en perte et transformé. Les crédits en
 * cours et les crédits augmentés (EXTENDED, encore suivis au calendrier du
 * membre) ne sont pas touchés. `updatedAt` n'est pas modifié.
 *
 * Par défaut, simulation seule (aucune écriture). Ajouter --apply pour écrire :
 * les anciennes valeurs sont d'abord sauvegardées dans scripts/backups/.
 *
 * Usage :
 *   pnpm tsx scripts/clear-ended-credit-next-due.ts dev
 *   pnpm tsx scripts/clear-ended-credit-next-due.ts prod --apply
 */
import * as fs from 'fs'
import * as path from 'path'
import { parseEnv } from 'util'
import { cert, initializeApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'

const ENVIRONMENTS = {
  dev: { projectId: 'kara-gabon-dev', envFile: '.env.local' },
  prod: { projectId: 'kara-gabon', envFile: '.env.production.local' },
} as const

const ENDED_STATUSES = ['DISCHARGED', 'CLOSED', 'WRITTEN_OFF', 'TRANSFORMED']

function adminFirestore(env: keyof typeof ENVIRONMENTS) {
  const { projectId, envFile } = ENVIRONMENTS[env]
  const vars = parseEnv(fs.readFileSync(path.join(process.cwd(), envFile), 'utf8')) as Record<string, string | undefined>
  if (vars.FIREBASE_PROJECT_ID !== projectId) {
    throw new Error(`${envFile} vise ${vars.FIREBASE_PROJECT_ID}, pas ${projectId} : arrêt.`)
  }
  if (!vars.FIREBASE_CLIENT_EMAIL || !vars.FIREBASE_PRIVATE_KEY) throw new Error(`Identifiants Admin absents de ${envFile}.`)
  const app = initializeApp(
    { credential: cert({ projectId, clientEmail: vars.FIREBASE_CLIENT_EMAIL, privateKey: vars.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n') }), projectId },
    `clear-next-due-${env}`,
  )
  return getFirestore(app)
}

const iso = (value: unknown) =>
  value instanceof Timestamp ? value.toDate().toISOString() : value ? new Date(value as string).toISOString() : null

async function run() {
  const env = process.argv[2] as keyof typeof ENVIRONMENTS
  const apply = process.argv.includes('--apply')
  if (!ENVIRONMENTS[env]) {
    console.error('Usage : pnpm tsx scripts/clear-ended-credit-next-due.ts [dev|prod] [--apply]')
    process.exit(1)
  }

  const db = adminFirestore(env)
  const findStale = async () =>
    (await db.collection('creditContracts').where('status', 'in', ENDED_STATUSES).get()).docs.filter((d) => d.get('nextDueAt') != null)

  const stale = await findStale()
  const byKind = new Map<string, number>()
  for (const d of stale) {
    const key = `${d.get('creditType') ?? '?'} ${d.get('status')}`
    byKind.set(key, (byKind.get(key) ?? 0) + 1)
  }
  console.log(`${ENVIRONMENTS[env].projectId} : ${stale.length} crédit(s) terminé(s) avec une prochaine échéance.`)
  for (const [key, count] of [...byKind].sort()) console.log(`  ${key} : ${count}`)

  if (!apply) {
    console.log('Simulation : rien n’a été écrit. Ajouter --apply pour effacer ces dates.')
    return
  }
  if (stale.length === 0) return

  const backupDir = path.join(process.cwd(), 'scripts', 'backups')
  fs.mkdirSync(backupDir, { recursive: true })
  const backupFile = path.join(backupDir, `credit-next-due-${env}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
  fs.writeFileSync(
    backupFile,
    JSON.stringify(stale.map((d) => ({ id: d.id, creditType: d.get('creditType'), status: d.get('status'), nextDueAt: iso(d.get('nextDueAt')) })), null, 2),
  )
  console.log(`Sauvegarde : ${backupFile}`)

  for (let start = 0; start < stale.length; start += 400) {
    const batch = db.batch()
    for (const d of stale.slice(start, start + 400)) batch.update(d.ref, { nextDueAt: null })
    await batch.commit()
  }

  const left = await findStale()
  console.log(`Effacées : ${stale.length - left.length}. Restantes : ${left.length}.`)
  if (left.length > 0) process.exit(1)
}

run().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
