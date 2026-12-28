/**
 * Demandes d'adhésion sur la base de dev : décisions par les vrais comptes de
 * test, règles Firestore et Cloud Function d'approbation déployées.
 *
 * Chaque demande a un matricule fictif propre à la série (`9994.MK.TEST-…`).
 * L'approbation crée un compte de connexion, une fiche membre, un abonnement,
 * une archive du PDF et une notification : tout est supprimé à la fin.
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore'
import { getFunctions, httpsCallable } from 'firebase/functions'
import { app } from '@/firebase/app'
import { auth, signInWithEmailAndPassword } from '@/firebase/auth'
import { db } from '@/firebase/firestore'
import { MembershipServiceV2 } from '@/domains/memberships/services/MembershipServiceV2'
import { TEST_RUN_ID, testName } from '../../support/test-data'
import { devAdminAuth, devAdminFirestore } from '../support/admin'
import { signInAs, signOutTestUser } from '../support/session'

const denied = { code: 'permission-denied' }
const created: string[] = []
const NAMES = ['Un', 'Deux', 'Trois', 'Quatre', 'Cinq', 'Six']

type Approval = { success: boolean; matricule: string; email: string; password: string; subscriptionId: string }
const approveCF = () => httpsCallable<Record<string, unknown>, Approval>(getFunctions(app), 'approveMembershipRequest')

/** Demande fictive écrite par le SDK Admin ; le matricule sert aussi d'ID et d'UID. */
async function seedRequest(status: 'pending' | 'approved' | 'rejected', extra: Record<string, unknown> = {}) {
  const matricule = `9994.MK.TEST-${TEST_RUN_ID}-${created.length + 1}`
  created.push(matricule)
  await devAdminFirestore().collection('membership-requests').doc(matricule).set({
    matricule,
    status,
    isPaid: true,
    identity: {
      firstName: 'Adherent',
      lastName: testName(NAMES[created.length - 1] ?? 'Autre'),
      birthDate: '1990-05-17',
      contacts: ['+24107999990'],
      gender: 'Homme',
      nationality: 'GA',
    },
    address: { province: 'Estuaire', city: 'Libreville' },
    documents: { identityDocument: 'CNI', identityDocumentNumber: `TEST-${TEST_RUN_ID}` },
    payments: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...extra,
  })
  return matricule
}

const requestData = async (id: string) => (await devAdminFirestore().collection('membership-requests').doc(id).get()).data()

async function approve(requestId: string, adminId: string) {
  return (await approveCF()({ requestId, adminId, membershipType: 'adherant', adhesionPdfURL: `https://example.test/${requestId}.pdf` })).data
}

async function purge() {
  const admin = devAdminFirestore()
  for (const matricule of created) {
    await devAdminAuth().deleteUser(matricule).catch(() => undefined)
    await admin.collection('users').doc(matricule).delete()
    for (const [collection, field, value] of [
      ['subscriptions', 'userId', matricule],
      ['documents', 'memberId', matricule],
      ['notifications', 'entityId', matricule],
    ] as const) {
      const snap = await admin.collection(collection).where(field, '==', value).get()
      await Promise.all(snap.docs.map((item) => item.ref.delete()))
    }
    await admin.collection('membership-requests').doc(matricule).delete()
  }
}

describe('Demandes d’adhésion : décisions sur la base de dev', () => {
  afterEach(signOutTestUser)
  afterAll(purge)

  it('ne refuse ni ne renvoie en correction une demande déjà approuvée', async () => {
    const id = await seedRequest('approved', { approvedBy: 'admin-test', approvedAt: new Date() })
    const admin = await signInAs('admin')
    const service = MembershipServiceV2.getInstance()
    await expect(service.rejectMembershipRequest({ requestId: id, adminId: admin.uid, reason: testName('Refus après approbation') }))
      .rejects.toThrow('en attente ou en correction')
    await expect(service.requestCorrections({ requestId: id, adminId: admin.uid, corrections: [testName('Photo')] }))
      .rejects.toThrow('en attente ou en correction')

    // Les règles le refusent aussi à un client qui écrirait directement.
    const ref = doc(db, 'membership-requests', id)
    await expect(updateDoc(ref, {
      status: 'rejected', processedBy: admin.uid, processedAt: serverTimestamp(), motifReject: testName('Refus après approbation'),
    })).rejects.toMatchObject(denied)
    await expect(updateDoc(ref, { status: 'under_review', reviewNote: testName('Photo') })).rejects.toMatchObject(denied)
    expect(await requestData(id)).toMatchObject({ status: 'approved' })
  })

  it('ne renvoie une demande refusée qu’en attente, par une réouverture motivée', async () => {
    const id = await seedRequest('pending')
    const admin = await signInAs('admin')
    const service = MembershipServiceV2.getInstance()
    await service.rejectMembershipRequest({ requestId: id, adminId: admin.uid, reason: testName('Pièce illisible') })
    expect(await requestData(id)).toMatchObject({ status: 'rejected', processedBy: admin.uid })

    await expect(updateDoc(doc(db, 'membership-requests', id), { status: 'under_review' })).rejects.toMatchObject(denied)
    await service.reopenMembershipRequest({ requestId: id, adminId: admin.uid, reason: testName('Nouvelle pièce reçue') })
    expect(await requestData(id)).toMatchObject({ status: 'pending', reopenedBy: admin.uid })
  })

  it('approuve une seule fois une demande validée en même temps par deux admins', async () => {
    const id = await seedRequest('pending')
    const admin = await signInAs('admin')
    const results = await Promise.allSettled([approve(id, admin.uid), approve(id, admin.uid)])
    const ok = results.filter((result): result is PromiseFulfilledResult<Approval> => result.status === 'fulfilled')
    expect(ok).toHaveLength(1)
    const refused = results.find((result) => result.status === 'rejected') as PromiseRejectedResult
    expect(String(refused.reason?.message)).toMatch(/en cours|Statut actuel/)

    const admins = devAdminFirestore()
    expect((await admins.collection('subscriptions').where('userId', '==', id).get()).size).toBe(1)
    const request = await requestData(id)
    expect(request).toMatchObject({ status: 'approved', approvedBy: admin.uid })
    expect(request?.approvalInProgressAt).toBeUndefined()

    // Les identifiants remis à l'admin ouvrent bien le compte du membre.
    const { email, password } = ok[0].value
    const member = await signInWithEmailAndPassword(auth, email, password)
    expect(member.user.uid).toBe(id)
  })

  it('remet des identifiants valides quand un compte de connexion existait déjà', async () => {
    const id = await seedRequest('pending')
    await devAdminAuth().createUser({ uid: id, email: `ancien-${TEST_RUN_ID}-${created.length}@example.test`, password: `Ancien-${TEST_RUN_ID}` })
    const admin = await signInAs('admin')
    const { email, password } = await approve(id, admin.uid)
    const member = await signInWithEmailAndPassword(auth, email, password)
    expect(member.user.uid).toBe(id)
  })

  it('refuse d’approuver quand une fiche membre existe déjà, sans la toucher', async () => {
    const id = await seedRequest('pending')
    await devAdminFirestore().collection('users').doc(id).set({ matricule: id, firstName: testName('Existant'), caisseContractIds: ['contrat-existant'] })
    const admin = await signInAs('admin')
    await expect(approve(id, admin.uid)).rejects.toThrow('existe déjà')

    const user = (await devAdminFirestore().collection('users').doc(id).get()).data()
    expect(user).toMatchObject({ firstName: testName('Existant'), caisseContractIds: ['contrat-existant'] })
    const request = await requestData(id)
    expect(request).toMatchObject({ status: 'pending' })
    expect(request?.approvalInProgressAt).toBeUndefined()
    expect((await getDoc(doc(db, 'membership-requests', id))).exists()).toBe(true)
  })
})
