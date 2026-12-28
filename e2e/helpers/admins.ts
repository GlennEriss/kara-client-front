/**
 * Administrateurs fictifs créés par les parcours : email `e2e-admin-…@example.test`
 * et nom commençant par TEST-AUTO. La purge ne touche qu'aux fiches qui
 * remplissent les deux conditions (jamais un vrai admin ni un compte de test
 * permanent).
 */
import { deleteTraces, devAdminAuth, devAdminBucket, devAdminFirestore } from '../../tests/integration/support/admin'
import { TEST_MARKER, TEST_RUN_ID } from '../../tests/support/test-data'

export const E2E_ADMIN_EMAIL_PREFIX = 'e2e-admin-'

/** Email propre au lancement, en minuscules comme l'enregistre le formulaire. */
export const adminEmailFor = (suffix: string) => `${E2E_ADMIN_EMAIL_PREFIX}${TEST_RUN_ID}-${suffix}@example.test`.toLowerCase()

/** Fiche `admins` créée pour cet email, ou null. */
export async function adminByEmail(email: string) {
  const snap = await devAdminFirestore().collection('admins').where('email', '==', email).get()
  return snap.docs[0] ?? null
}

export async function purgeE2EAdmins() {
  const db = devAdminFirestore()
  const snap = await db.collection('admins')
    .where('email', '>=', E2E_ADMIN_EMAIL_PREFIX)
    .where('email', '<', `${E2E_ADMIN_EMAIL_PREFIX}\uf8ff`)
    .get()
  const fictitious = snap.docs.filter((d) => String(d.get('lastName') ?? '').startsWith(TEST_MARKER))
  for (const admin of fictitious) {
    await devAdminAuth().deleteUser(admin.id).catch(() => undefined)
    await db.collection('users').doc(admin.id).delete()
    await devAdminBucket().deleteFiles({ prefix: `admins-photo/${admin.id}/` }).catch(() => undefined)
    await deleteTraces([admin.id])
    await admin.ref.delete()
  }
  return fictitious.length
}
