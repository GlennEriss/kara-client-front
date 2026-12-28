/**
 * Données de test permanentes sur kara-gabon-dev, créées au besoin par le SDK
 * Admin. Elles portent le marqueur TEST-AUTO et ne servent qu'aux tests.
 */
import { FieldValue } from 'firebase-admin/firestore'
import { TEST_MARKER } from '../../support/test-data'
import { deleteContractDocuments, deleteDocDeep, deleteTraces, devAdminBucket, devAdminFirestore } from './admin'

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

/**
 * Membre fictif, épargnant des caisses spéciale et imprévue de test. Même
 * principe : « 9996 … 010100 » ne correspond à aucun matricule généré.
 */
export const TEST_CAISSE_MEMBER = {
  id: '9996.MK.010100',
  matricule: '9996.MK.010100',
  firstName: 'Epargnant',
  lastName: TEST_MARKER,
  contacts: ['+24107999912'],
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

export function ensureTestCaisseMember() {
  return ensureTestMember(TEST_CAISSE_MEMBER, { membershipType: 'adherant', roles: ['Adherant'] })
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

/**
 * Supprime tout ce qui reste au nom de l'épargnant de test : contrats Caisse
 * spéciale (échéances, retraits, versements déclarés), demandes et historique
 * des paiements centralisés, contrats Caisse imprévue (mois, aides,
 * remboursements, documents) et leurs demandes, fichiers déposés, liens du
 * membre, notifications et journal d'audit. Renvoie les nombres supprimés.
 */
export async function purgeTestCaisseMember() {
  const db = devAdminFirestore()
  const id = TEST_CAISSE_MEMBER.id
  const [csContracts, csDemands, ciContracts, ciDemands] = await Promise.all([
    db.collection('caisseContracts').where('memberId', '==', id).get(),
    db.collection('caisseSpecialeDemands').where('memberId', '==', id).get(),
    db.collection('contractsCI').where('memberId', '==', id).get(),
    db.collection('caisseImprevueDemands').where('memberId', '==', id).get(),
  ])
  const bucket = devAdminBucket()
  for (const contract of csContracts.docs) {
    await bucket.deleteFiles({ prefix: `caisse/${contract.id}/` }).catch(() => undefined)
    // Contrat signé déposé depuis la fiche du contrat.
    await bucket.deleteFiles({ prefix: `contracts/${contract.id}/` }).catch(() => undefined)
    await deleteDocDeep('caisseContracts', contract.id)
  }
  for (const demand of csDemands.docs) {
    const history = await db.collection('payments').where('beneficiaryId', '==', demand.id).get()
    await Promise.all(history.docs.map((d) => d.ref.delete()))
    await demand.ref.delete()
  }
  for (const contract of ciContracts.docs) {
    await deleteContractDocuments(contract.id)
    // Preuves de remise d'un retrait anticipé ou d'un remboursement final.
    await bucket.deleteFiles({ prefix: `contracts-ci/refunds/${contract.id}/` }).catch(() => undefined)
    await deleteDocDeep('contractsCI', contract.id)
  }
  await Promise.all(ciDemands.docs.map((demand) => demand.ref.delete()))
  await bucket.deleteFiles({ prefix: `contracts-ci/${id}/` }).catch(() => undefined)
  await deleteTestEmergencyContactPhotos()
  // Fiches `documents` du membre (contrats signés CS et CI), y compris celles
  // dont le contrat a déjà disparu.
  const documents = await db.collection('documents').where('memberId', '==', id).get()
  for (const document of documents.docs) {
    const path = document.get('path')
    if (typeof path === 'string' && path) await bucket.file(path).delete({ ignoreNotFound: true })
    await document.ref.delete()
  }
  const member = db.collection('users').doc(id)
  if ((await member.get()).exists) await member.update({ caisseContractIds: FieldValue.delete() })
  await deleteTraces([...csContracts.docs, ...csDemands.docs, ...ciContracts.docs, ...ciDemands.docs].map((d) => d.id))
  return { csContracts: csContracts.size, csDemands: csDemands.size, ciContracts: ciContracts.size, ciDemands: ciDemands.size }
}

/**
 * Photos de pièce de contact d'urgence déposées par les parcours : le site les
 * range sous `emergency-contacts/` en gardant le nom du fichier choisi, que
 * les tests font commencer par le marqueur TEST-AUTO.
 */
export async function deleteTestEmergencyContactPhotos() {
  const [files] = await devAdminBucket().getFiles({ prefix: 'emergency-contacts/' })
  const mine = files.filter((file) => file.name.includes(`-${TEST_MARKER}`))
  await Promise.all(mine.map((file) => file.delete({ ignoreNotFound: true })))
  return mine.length
}
