/**
 * Règles côté membre et chargé de relance sur la base de dev : votes
 * d'événement, déclarations de contribution, participants des collectes,
 * journal anonyme, et écritures financières du chargé de relance.
 *
 * Un compte membre fictif (`9992.MK.TEST-…`) est créé par le SDK Admin, comme
 * le ferait une approbation, puis supprimé avec tout ce que le test a écrit.
 */
import { randomBytes } from 'crypto'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import {
  addDoc, collection, doc, getDoc, getDocs, increment, query, runTransaction, serverTimestamp, setDoc, updateDoc, where,
} from 'firebase/firestore'
import { auth, signInWithEmailAndPassword } from '@/firebase/auth'
import { db } from '@/firebase/firestore'
import { TEST_RUN_ID, testName } from '../../support/test-data'
import { deleteDocDeep, deleteTestDocs, devAdminAuth, devAdminFirestore } from '../support/admin'
import { signInAs, signOutTestUser } from '../support/session'

const denied = { code: 'permission-denied' }
const memberId = `9992.MK.TEST-${TEST_RUN_ID}`
const otherMemberId = `9992.MK.TEST-AUTRE-${TEST_RUN_ID}`
const email = `membre-${TEST_RUN_ID}@example.test`
const password = `Test-${randomBytes(9).toString('base64url')}`
const eventId = `TEST-AUTO_EVENEMENT_${TEST_RUN_ID}`
const charityId = `TEST-AUTO_COLLECTE_${TEST_RUN_ID}`
const groupId = `TEST-AUTO_GROUPE_${TEST_RUN_ID}`
const otherDeclarationId = `TEST-AUTO_DECLARATION_${TEST_RUN_ID}`
const createdDeclarations: string[] = []

const signInMember = () => signInWithEmailAndPassword(auth, email, password)

/** Même transaction que le vote de l'espace membre (kara-members-front). */
async function castVote(optionId: string) {
  const eventRef = doc(db, 'events', eventId)
  const voteRef = doc(db, 'events', eventId, 'votes', memberId)
  await runTransaction(db, async (tx) => {
    const vote = await tx.get(voteRef)
    const oldOption = vote.exists() ? vote.data().optionId : undefined
    if (oldOption === optionId) return
    tx.set(voteRef, { optionId, memberName: testName('Membre'), votedAt: serverTimestamp(), updatedAt: serverTimestamp() })
    const counters: Record<string, unknown> = { [`votesByOptionId.${optionId}`]: increment(1) }
    if (oldOption) counters[`votesByOptionId.${oldOption}`] = increment(-1)
    else counters.totalVotes = increment(1)
    tx.update(eventRef, counters)
  })
}

describe('Règles côté membre et chargé de relance', () => {
  beforeAll(async () => {
    const admin = devAdminFirestore()
    await devAdminAuth().createUser({ uid: memberId, email, password })
    await admin.collection('users').doc(memberId).set({ matricule: memberId, firstName: testName('Membre'), roles: ['Adherant'] })
    await admin.collection('events').doc(eventId).set({ title: testName('Sondage'), status: 'poll_open', votesByOptionId: { a: 0, b: 0 }, totalVotes: 0 })
    const charity = admin.collection('charity-events').doc(charityId)
    await charity.set({ title: testName('Collecte'), isPublic: true, status: 'ongoing' })
    await charity.collection('participants').doc('moi').set({ memberId, participantType: 'member' })
    await charity.collection('participants').doc('autre').set({ memberId: otherMemberId, participantType: 'member' })
    await admin.collection('charityContributions').doc(otherDeclarationId).set({ eventId: charityId, participantId: otherMemberId, status: 'pending', amount: 5000 })
    await admin.collection('groups').doc(groupId).set({ name: testName('Groupe') })
  })

  afterEach(signOutTestUser)

  afterAll(async () => {
    await deleteDocDeep('events', eventId)
    await deleteDocDeep('charity-events', charityId)
    await deleteTestDocs('charityContributions', [otherDeclarationId, ...createdDeclarations])
    await deleteTestDocs('groups', [groupId])
    await deleteTestDocs('users', [memberId])
    // Avant correction des règles, l'écriture anonyme passait : on la retire.
    const anonymous = await devAdminFirestore().collection('audit-logs').where('action', '==', testName(`anonyme ${TEST_RUN_ID}`)).get()
    await Promise.all(anonymous.docs.map((d) => d.ref.delete()))
    // Idem pour un abonnement écrit par le chargé de relance.
    await deleteTestDocs('subscriptions', [`TEST-AUTO_${TEST_RUN_ID}`])
    await devAdminAuth().deleteUser(memberId).catch(() => undefined)
  })

  it('compte le vote d’un membre, mais refuse des compteurs inventés', async () => {
    await signInMember()
    await castVote('a')
    await castVote('b')
    const event = (await getDoc(doc(db, 'events', eventId))).data()
    expect(event).toMatchObject({ totalVotes: 1, votesByOptionId: { a: 0, b: 1 } })

    const ref = doc(db, 'events', eventId)
    await expect(updateDoc(ref, { totalVotes: 999 })).rejects.toMatchObject(denied)
    await expect(updateDoc(ref, { 'votesByOptionId.a': increment(5) })).rejects.toMatchObject(denied)
    await expect(updateDoc(ref, { 'votesByOptionId.b': increment(1) })).rejects.toMatchObject(denied)
  })

  it('ne montre au membre que ses déclarations et ne le laisse déclarer qu’à son nom', async () => {
    await signInMember()
    const mine = await getDocs(query(collection(db, 'charityContributions'), where('participantId', '==', memberId)))
    expect(mine.docs.every((d) => d.data().participantId === memberId)).toBe(true)
    await expect(getDoc(doc(db, 'charityContributions', otherDeclarationId))).rejects.toMatchObject(denied)

    const declaration = { eventId: charityId, contributionType: 'money', amount: 1000, status: 'pending', createdAt: serverTimestamp() }
    await expect(addDoc(collection(db, 'charityContributions'), { ...declaration, participantId: otherMemberId, createdBy: otherMemberId }))
      .rejects.toMatchObject(denied)
    const ref = await addDoc(collection(db, 'charityContributions'), { ...declaration, participantId: memberId, createdBy: memberId })
    createdDeclarations.push(ref.id)
  })

  it('ne montre au membre que sa propre participation à une collecte', async () => {
    await signInMember()
    expect((await getDoc(doc(db, 'charity-events', charityId, 'participants', 'moi'))).exists()).toBe(true)
    await expect(getDoc(doc(db, 'charity-events', charityId, 'participants', 'autre'))).rejects.toMatchObject(denied)
  })

  it('n’accepte aucune écriture anonyme dans le journal audit-logs', async () => {
    await signOutTestUser()
    await expect(addDoc(collection(db, 'audit-logs'), { action: testName(`anonyme ${TEST_RUN_ID}`) })).rejects.toMatchObject(denied)
  })

  it('laisse le chargé de relance lire les groupes et collectes, pas les modifier', async () => {
    await signInAs('relance')
    expect((await getDoc(doc(db, 'groups', groupId))).exists()).toBe(true)
    await expect(updateDoc(doc(db, 'groups', groupId), { name: testName('Modifié') })).rejects.toMatchObject(denied)
    await expect(updateDoc(doc(db, 'charity-events', charityId), { title: testName('Modifié') })).rejects.toMatchObject(denied)
    await expect(setDoc(doc(db, 'subscriptions', `TEST-AUTO_${TEST_RUN_ID}`), { userId: memberId })).rejects.toMatchObject(denied)

    await signInAs('admin')
    await updateDoc(doc(db, 'groups', groupId), { name: testName('Modifié') })
  })
})
