/**
 * SDK Admin du projet de dev, réservé au nettoyage des données créées par les
 * tests (certaines collections interdisent la suppression aux comptes admin).
 * Il a sa propre instance, initialisée par l'API modulaire : elle se charge
 * aussi bien sous Vitest que sous Playwright.
 */
import { cert, getApp, getApps, initializeApp, type App } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { getStorage } from 'firebase-admin/storage'
import { DEV_PROJECT_ID } from '../../support/env'

const TEST_APP_NAME = 'kara-tests'

function devAdminApp(): App {
  if (getApps().some((app) => app.name === TEST_APP_NAME)) return getApp(TEST_APP_NAME)
  const { FIREBASE_PROJECT_ID: projectId, FIREBASE_CLIENT_EMAIL: clientEmail, FIREBASE_PRIVATE_KEY: privateKey } = process.env
  if (!clientEmail || !privateKey) throw new Error('SDK Admin indisponible : vérifiez FIREBASE_CLIENT_EMAIL et FIREBASE_PRIVATE_KEY dans .env.local.')
  if (projectId !== DEV_PROJECT_ID) throw new Error(`SDK Admin refusé : projet ${projectId}.`)
  return initializeApp(
    {
      credential: cert({ projectId, clientEmail, privateKey: privateKey.replace(/\\n/g, '\n') }),
      projectId,
      storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    },
    TEST_APP_NAME,
  )
}

export function devAdminFirestore() {
  return getFirestore(devAdminApp())
}

/** Comptes de connexion du projet de dev (membres créés par une approbation testée). */
export function devAdminAuth() {
  return getAuth(devAdminApp())
}

/** Bucket Storage du projet de dev, pour retirer les fichiers déposés par les tests. */
export function devAdminBucket() {
  return getStorage(devAdminApp()).bucket()
}

/** Supprime des documents créés par un test, puis vérifie qu'il n'en reste aucun. */
export async function deleteTestDocs(collection: string, ids: string[]) {
  const db = devAdminFirestore()
  await Promise.all(ids.map((id) => db.collection(collection).doc(id).delete()))
  const left = (await Promise.all(ids.map((id) => db.collection(collection).doc(id).get()))).filter((d) => d.exists)
  if (left.length > 0) throw new Error(`Nettoyage incomplet dans ${collection} : ${left.map((d) => d.id).join(', ')}`)
}

/** Supprime un document et toutes ses sous-collections (placements, contrats…). */
export async function deleteDocDeep(collection: string, id: string) {
  const db = devAdminFirestore()
  await db.recursiveDelete(db.collection(collection).doc(id))
}

/**
 * Supprime les traces annexes laissées par une action de test : notifications
 * envoyées aux admins et entrées du journal d'audit qui visent ces documents.
 */
export async function deleteTraces(entityIds: string[]) {
  const db = devAdminFirestore()
  for (const id of entityIds) {
    const [notifications, audits] = await Promise.all([
      db.collection('notifications').where('entityId', '==', id).get(),
      db.collection('auditLogs').where('targetId', '==', id).get(),
    ])
    await Promise.all([...notifications.docs, ...audits.docs].map((d) => d.ref.delete()))
  }
}

/**
 * Supprime les documents (fiche `documents` et fichier Storage) rattachés à un
 * dossier de test, par exemple le contrat signé d'un placement.
 */
export async function deleteContractDocuments(contractId: string) {
  const db = devAdminFirestore()
  const bucket = getStorage(devAdminApp()).bucket()
  const documents = await db.collection('documents').where('contractId', '==', contractId).get()
  for (const document of documents.docs) {
    const path = document.get('path')
    if (typeof path === 'string' && path) await bucket.file(path).delete({ ignoreNotFound: true })
    await document.ref.delete()
  }
}
