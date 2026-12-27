/**
 * Demandes d'adhésion fictives pour les parcours dans le navigateur. Leur
 * matricule (aussi ID de la demande, du membre et du compte de connexion)
 * commence par 9991.MK.E2E- : la purge ne touche que ces dossiers.
 */
import { FieldPath } from 'firebase-admin/firestore'
import { expect, type Page } from '@playwright/test'
import { deleteTraces, devAdminAuth, devAdminBucket, devAdminFirestore } from '../../tests/integration/support/admin'
import { TEST_RUN_ID, testName } from '../../tests/support/test-data'

export const E2E_REQUEST_PREFIX = '9991.MK.E2E-'

/** Matricule propre au lancement : `9991.MK.E2E-<série>-<suffixe>`. */
export const requestIdFor = (suffix: string) => `${E2E_REQUEST_PREFIX}${TEST_RUN_ID}-${suffix}`

/** Demande en attente, non payée, au nom « <prénom> TEST-AUTO Adhérent ». */
export async function seedPendingRequest(id: string, firstName: string) {
  const now = new Date()
  await devAdminFirestore().collection('membership-requests').doc(id).set({
    matricule: id,
    status: 'pending',
    isPaid: false,
    identity: {
      civility: 'Monsieur',
      firstName,
      lastName: testName('Adhérent'),
      birthDate: '1990-01-15',
      birthPlace: 'Libreville',
      birthCertificateNumber: 'TEST-AUTO',
      prayerPlace: 'Église',
      religion: 'Christianisme',
      contacts: ['+24107999991'],
      email: `e2e-adhesion-${firstName.toLowerCase()}@example.test`,
      gender: 'Homme',
      nationality: 'GA',
      maritalStatus: 'Célibataire',
      hasCar: false,
      photoURL: null,
      photoPath: null,
    },
    address: { province: 'Estuaire', city: 'Libreville', district: 'Centre-Ville', arrondissement: '1er Arrondissement', additionalInfo: 'TEST-AUTO' },
    company: { isEmployed: false },
    documents: {
      identityDocument: 'CNI',
      identityDocumentNumber: 'TEST-AUTO',
      documentPhotoFrontURL: null,
      documentPhotoBackURL: null,
      expirationDate: '2030-12-31',
      issuingPlace: 'Libreville',
      issuingDate: '2020-01-01',
    },
    payments: [],
    createdAt: now,
    updatedAt: now,
  })
}

export const requestData = async (id: string) =>
  (await devAdminFirestore().collection('membership-requests').doc(id).get()).data()

/**
 * Supprime toutes les demandes 9991.MK.E2E-… et ce que leur approbation a
 * créé : compte de connexion, fiche membre, abonnement, fiche d'adhésion
 * archivée (et son PDF), notifications et journal d'audit. Renvoie le nombre
 * de demandes supprimées.
 */
export async function purgeE2ERequests() {
  const db = devAdminFirestore()
  const requests = await db
    .collection('membership-requests')
    .where(FieldPath.documentId(), '>=', E2E_REQUEST_PREFIX)
    .where(FieldPath.documentId(), '<', `${E2E_REQUEST_PREFIX}\uf8ff`)
    .get()
  for (const request of requests.docs) {
    const id = request.id
    await devAdminAuth().deleteUser(id).catch(() => undefined)
    await db.collection('users').doc(id).delete()
    for (const [collection, field] of [['subscriptions', 'userId'], ['documents', 'memberId'], ['notifications', 'entityId']] as const) {
      const snap = await db.collection(collection).where(field, '==', id).get()
      await Promise.all(snap.docs.map((d) => d.ref.delete()))
    }
    await devAdminBucket().deleteFiles({ prefix: `membership-adhesion-pdfs/${id}/` }).catch(() => undefined)
    await deleteTraces([id])
    await request.ref.delete()
  }
  return requests.size
}

/**
 * Carte de la demande dans la liste, filtrée sur son matricule. La recherche
 * passe par l'index Algolia, alimenté en différé : une demande toute neuve
 * peut mettre quelques secondes à y apparaître, d'où les rechargements.
 */
export async function openRequestCard(page: Page, id: string) {
  const card = page.locator(`[data-request-id="${id}"]`)
  await expect(async () => {
    await page.goto(`/membership-requests?q=${encodeURIComponent(id)}`)
    await expect(card).toBeVisible({ timeout: 8_000 })
  }).toPass({ timeout: 90_000, intervals: [2_000] })
  return card
}
