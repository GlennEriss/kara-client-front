/**
 * Nettoyage global des données de test sur kara-gabon-dev : lancé au début de
 * chaque passage Playwright (global-setup) et par `pnpm test:purge`.
 *
 * Ne supprime que des données marquées comme fictives : membres et dossiers
 * des matricules de test (9996, 9997, 9998), demandes d'adhésion
 * 9991.MK.E2E-…, appels et comptes rendus `TEST-AUTO:…`, textes de modèles de
 * messages commençant par TEST-AUTO, admins e2e-admin-… nommés TEST-AUTO,
 * forfaits Caisse imprévue nommés TEST-AUTO. Chaque nouvelle section ajoute
 * ici la purge de ses propres données.
 */
import { FieldPath, FieldValue } from 'firebase-admin/firestore'
import { deleteTraces, devAdminFirestore } from '../../tests/integration/support/admin'
import {
  purgeTestBenefactorPlacements,
  purgeTestCaisseMember,
  purgeTestCreditClient,
} from '../../tests/integration/support/fixtures'
import { TEST_MARKER } from '../../tests/support/test-data'
import { purgeE2ERequests } from './adhesions'
import { purgeE2EAdmins } from './admins'

/** Appels planifiés et comptes rendus dont la clé de personne commence par `TEST-AUTO:`. */
export async function purgeTestCalls(prefix = `${TEST_MARKER}:`) {
  const db = devAdminFirestore()
  let removed = 0
  for (const collection of ['callPlans', 'callLogs']) {
    const snap = await db.collection(collection)
      .where('personKey', '>=', prefix)
      .where('personKey', '<', `${prefix}\uf8ff`)
      .get()
    await deleteTraces(snap.docs.map((d) => d.id))
    await Promise.all(snap.docs.map((d) => d.ref.delete()))
    removed += snap.size
  }
  return removed
}

/** Textes de modèles de messages laissés par un test (clé ou texte marqué TEST-AUTO). */
export async function purgeTestMessageTemplates() {
  const ref = devAdminFirestore().collection('settings').doc('messageTemplates')
  const templates = ((await ref.get()).get('templates') ?? {}) as Record<string, unknown>
  const keys = Object.entries(templates)
    .filter(([key, value]) => key.startsWith(TEST_MARKER) || (typeof value === 'string' && value.startsWith(TEST_MARKER)))
    .map(([key]) => key)
  if (keys.length > 0) {
    const pairs = keys.flatMap((key) => [new FieldPath('templates', key), FieldValue.delete()])
    await (ref.update as (...args: unknown[]) => Promise<unknown>).apply(ref, pairs)
  }
  return keys.length
}

/** Forfaits Caisse imprévue dont le libellé commence par TEST-AUTO. */
export async function purgeTestForfaitsCI() {
  const snap = await devAdminFirestore().collection('subscriptionsCI')
    .where('label', '>=', TEST_MARKER)
    .where('label', '<', `${TEST_MARKER}\uf8ff`)
    .get()
  await deleteTraces(snap.docs.map((d) => d.id))
  await Promise.all(snap.docs.map((d) => d.ref.delete()))
  return snap.size
}

export async function purgeAllTestData() {
  return {
    caisses: await purgeTestCaisseMember(),
    credits: await purgeTestCreditClient(),
    placements: await purgeTestBenefactorPlacements(),
    adhesions: await purgeE2ERequests(),
    appels: await purgeTestCalls(),
    modelesMessages: await purgeTestMessageTemplates(),
    admins: await purgeE2EAdmins(),
    forfaitsCI: await purgeTestForfaitsCI(),
  }
}
