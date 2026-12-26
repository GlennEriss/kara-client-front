/**
 * Données de test permanentes sur kara-gabon-dev, créées au besoin par le SDK
 * Admin. Elles portent le marqueur TEST-AUTO et ne servent qu'aux tests.
 */
import { FieldValue } from 'firebase-admin/firestore'
import { TEST_MARKER } from '../../support/test-data'
import { deleteContractDocuments, deleteDocDeep, deleteTraces, devAdminFirestore } from './admin'

/**
 * Bienfaiteur fictif. Le document `users` a pour identifiant le matricule, comme
 * les vrais membres ; « 9998 … 010100 » ne correspond à aucun matricule généré.
 */
export const TEST_BENEFACTOR = {
  id: '9998.MK.010100',
  matricule: '9998.MK.010100',
  firstName: 'Bienfaiteur',
  lastName: TEST_MARKER,
  contacts: ['+24107999910'],
} as const

export async function ensureTestBenefactor() {
  const ref = devAdminFirestore().collection('users').doc(TEST_BENEFACTOR.id)
  const snap = await ref.get()
  if (!snap.exists) {
    await ref.set({
      ...TEST_BENEFACTOR,
      contacts: [...TEST_BENEFACTOR.contacts],
      civility: 'Monsieur',
      gender: 'Homme',
      membershipType: 'bienfaiteur',
      roles: ['Bienfaiteur'],
      isActive: true,
      testData: true,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    })
  }
  return TEST_BENEFACTOR
}

/**
 * Supprime tout ce qui reste au nom du bienfaiteur de test : placements (avec
 * échéancier et contrats), demandes, notifications et journal d'audit.
 * Renvoie le nombre de placements et de demandes supprimés.
 */
export async function purgeTestBenefactorPlacements() {
  const db = devAdminFirestore()
  const [placements, demands] = await Promise.all([
    db.collection('placements').where('benefactorId', '==', TEST_BENEFACTOR.id).get(),
    db.collection('placementDemands').where('benefactorId', '==', TEST_BENEFACTOR.id).get(),
  ])
  for (const placement of placements.docs) {
    await deleteContractDocuments(placement.id)
    await deleteDocDeep('placements', placement.id)
  }
  await Promise.all(demands.docs.map((demand) => demand.ref.delete()))
  await deleteTraces([...placements.docs, ...demands.docs].map((d) => d.id))
  return { placements: placements.size, demands: demands.size }
}
