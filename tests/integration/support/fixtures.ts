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

/**
 * Membre fictif, client des crédits de test. Même principe que le bienfaiteur :
 * « 9997 … 010100 » ne correspond à aucun matricule généré.
 */
export const TEST_CREDIT_CLIENT = {
  id: '9997.MK.010100',
  matricule: '9997.MK.010100',
  firstName: 'Client',
  lastName: TEST_MARKER,
  contacts: ['+24107999911'],
} as const

type TestMember = { id: string; matricule: string; firstName: string; lastName: string; contacts: readonly string[] }

async function ensureTestMember<T extends TestMember>(member: T, extra: Record<string, unknown>): Promise<T> {
  const ref = devAdminFirestore().collection('users').doc(member.id)
  const snap = await ref.get()
  if (!snap.exists) {
    await ref.set({
      ...member,
      contacts: [...member.contacts],
      civility: 'Monsieur',
      gender: 'Homme',
      isActive: true,
      testData: true,
      ...extra,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    })
  }
  return member
}

export function ensureTestBenefactor() {
  return ensureTestMember(TEST_BENEFACTOR, { membershipType: 'bienfaiteur', roles: ['Bienfaiteur'] })
}

export function ensureTestCreditClient() {
  return ensureTestMember(TEST_CREDIT_CLIENT, { membershipType: 'adherant', roles: ['Adherant'] })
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

/**
 * Supprime tout ce qui reste au nom du client de crédit de test : contrats avec
 * leurs versements, pénalités, échéances, rémunérations du garant et documents
 * (fiches et fichiers), demandes, notifications et journal d'audit.
 * Renvoie le nombre de contrats et de demandes supprimés.
 */
export async function purgeTestCreditClient() {
  const db = devAdminFirestore()
  const [contracts, demands] = await Promise.all([
    db.collection('creditContracts').where('clientId', '==', TEST_CREDIT_CLIENT.id).get(),
    db.collection('creditDemands').where('clientId', '==', TEST_CREDIT_CLIENT.id).get(),
  ])
  for (const contract of contracts.docs) {
    for (const collection of ['creditPayments', 'creditPenalties', 'creditInstallments', 'guarantorRemunerations', 'guarantorPayments']) {
      const linked = await db.collection(collection).where('creditId', '==', contract.id).get()
      await Promise.all(linked.docs.map((d) => d.ref.delete()))
    }
    await deleteContractDocuments(contract.id)
    await deleteDocDeep('creditContracts', contract.id)
  }
  await Promise.all(demands.docs.map((demand) => demand.ref.delete()))
  await deleteTraces([...contracts.docs, ...demands.docs].map((d) => d.id))
  return { contracts: contracts.size, demands: demands.size }
}
