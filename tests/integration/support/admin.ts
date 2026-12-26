/**
 * SDK Admin du projet de dev, réservé au nettoyage des données créées par les
 * tests (certaines collections interdisent la suppression aux comptes admin).
 */
import { adminFirestore } from '@/firebase/adminFirestore'
import { DEV_PROJECT_ID } from '../../support/env'

export function devAdminFirestore() {
  if (!adminFirestore) throw new Error('SDK Admin indisponible : vérifiez FIREBASE_CLIENT_EMAIL et FIREBASE_PRIVATE_KEY dans .env.local.')
  const projectId = (adminFirestore as unknown as { projectId?: string }).projectId ?? process.env.FIREBASE_PROJECT_ID
  if (projectId !== DEV_PROJECT_ID) throw new Error(`SDK Admin refusé : projet ${projectId}.`)
  return adminFirestore
}

/** Supprime des documents créés par un test, puis vérifie qu'il n'en reste aucun. */
export async function deleteTestDocs(collection: string, ids: string[]) {
  const db = devAdminFirestore()
  await Promise.all(ids.map((id) => db.collection(collection).doc(id).delete()))
  const left = (await Promise.all(ids.map((id) => db.collection(collection).doc(id).get()))).filter((d) => d.exists)
  if (left.length > 0) throw new Error(`Nettoyage incomplet dans ${collection} : ${left.map((d) => d.id).join(', ')}`)
}
