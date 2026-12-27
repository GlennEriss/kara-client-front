/**
 * Relances sur la base de dev : comptes rendus d'appel et planning des appels,
 * avec les vrais comptes de test et les vraies règles Firestore.
 *
 * Tout porte une clé de personne fictive (`TEST-AUTO:…`), jamais un vrai
 * retardataire ; les documents sont supprimés par le SDK Admin à la fin.
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { doc, getDoc, updateDoc, serverTimestamp } from 'firebase/firestore'
import { addDays, format } from 'date-fns'
import { db } from '@/firebase/firestore'
import { createCallLog, type CallLogInput } from '@/services/call-logs/callLog'
import {
  completeCallPlan,
  createCallPlanBatch,
  deleteCallPlan,
  listCallPlans,
  rescheduleCallPlan,
  type CallPlanTarget,
} from '@/services/call-logs/callPlan'
import { callPlanToday } from '@/utils/call-plan-dates'
import { TEST_MARKER, TEST_RUN_ID, testName } from '../../support/test-data'
import { devAdminFirestore } from '../support/admin'
import { signInAs, signOutTestUser } from '../support/session'

const personKey = `${TEST_MARKER}:relance-${TEST_RUN_ID}`
const otherPersonKey = `${TEST_MARKER}:relance-autre-${TEST_RUN_ID}`
const denied = { code: 'permission-denied' }
const dayAfter = (days: number) => format(addDays(new Date(`${callPlanToday()}T12:00:00`), days), 'yyyy-MM-dd')

const target = (key = personKey): CallPlanTarget => ({
  personKey: key,
  name: testName('Retardataire'),
  isGroup: false,
  product: 'Caisse spéciale',
  totalOverdue: 20_000,
  overdueCount: 2,
  maxDaysOverdue: 12,
})

const logOf = (adminId: string, key = personKey, overrides: Partial<CallLogInput> = {}): CallLogInput => ({
  ...target(key),
  channel: 'call',
  outcome: 'promesse_paiement',
  summary: testName('A promis de payer vendredi'),
  adminId,
  adminName: testName('Agent'),
  ...overrides,
})

/** Planifie un appel pour la personne de test (super admin) et renvoie son ID. */
async function planCall(scheduledDate = dayAfter(1), key = personKey) {
  const superAdmin = await signInAs('superadmin')
  expect(await createCallPlanBatch({
    scheduledDate,
    targets: [target(key)],
    createdById: superAdmin.uid,
    createdByName: testName('Super admin'),
  })).toBe(1)
  const plans = await listCallPlans(scheduledDate, scheduledDate)
  const plan = plans.find((item) => item.personKey === key && item.status === 'planned')
  expect(plan).toBeDefined()
  return plan!
}

async function purge() {
  const admin = devAdminFirestore()
  for (const collection of ['callPlans', 'callLogs']) {
    for (const key of [personKey, otherPersonKey]) {
      const snap = await admin.collection(collection).where('personKey', '==', key).get()
      await Promise.all(snap.docs.map((item) => item.ref.delete()))
    }
  }
}

describe('Relances : comptes rendus et planning sur la base de dev', () => {
  afterEach(signOutTestUser)
  afterAll(purge)

  it('enregistre un compte rendu au nom de l’agent connecté, jamais au nom d’un autre', async () => {
    const agent = await signInAs('relance')
    const id = await createCallLog(logOf(agent.uid))
    const saved = (await devAdminFirestore().collection('callLogs').doc(id).get()).data()
    expect(saved).toMatchObject({ personKey, adminId: agent.uid, outcome: 'promesse_paiement' })
    expect(saved?.createdAt?.toDate()).toBeInstanceOf(Date)

    await expect(createCallLog(logOf('un-autre-admin'))).rejects.toMatchObject(denied)
    await expect(createCallLog(logOf(agent.uid, personKey, { summary: '   ' }))).rejects.toMatchObject(denied)
    // Le journal ne se réécrit pas.
    await expect(updateDoc(doc(db, 'callLogs', id), { summary: 'modifié' })).rejects.toMatchObject(denied)
  })

  it('réserve la planification, le report et la suppression au super admin', async () => {
    const plan = await planCall()
    const agent = await signInAs('relance')
    await expect(createCallPlanBatch({
      scheduledDate: dayAfter(1), targets: [target(otherPersonKey)], createdById: agent.uid, createdByName: testName('Agent'),
    })).rejects.toMatchObject(denied)
    await expect(rescheduleCallPlan({ id: plan.id, scheduledDate: dayAfter(3), byId: agent.uid, byName: 'Agent' })).rejects.toMatchObject(denied)
    await expect(deleteCallPlan(plan.id)).rejects.toMatchObject(denied)

    const superAdmin = await signInAs('superadmin')
    expect(await rescheduleCallPlan({ id: plan.id, scheduledDate: dayAfter(3), reason: testName('report'), byId: superAdmin.uid, byName: 'Super admin' })).toBe(1)
    const moved = (await getDoc(doc(db, 'callPlans', plan.id))).data()
    expect(moved).toMatchObject({ scheduledDate: dayAfter(3), originalScheduledDate: dayAfter(1), status: 'planned' })
    expect(moved?.rescheduleHistory).toHaveLength(1)
    await deleteCallPlan(plan.id)
    expect((await getDoc(doc(db, 'callPlans', plan.id))).exists()).toBe(false)
  })

  it('termine un appel une seule fois, avec le compte rendu de la même personne', async () => {
    const plan = await planCall(dayAfter(2))
    const agent = await signInAs('relance')
    const callLogId = await createCallLog(logOf(agent.uid))
    const otherLogId = await createCallLog(logOf(agent.uid, otherPersonKey))
    const ref = doc(db, 'callPlans', plan.id)
    const completion = (fields: Record<string, unknown>) =>
      updateDoc(ref, { status: 'completed', completedAt: serverTimestamp(), completedByName: 'Agent', updatedAt: serverTimestamp(), ...fields })

    // Ni au nom d'un autre, ni avec le compte rendu d'une autre personne, ni sans compte rendu.
    await expect(completion({ completedById: 'un-autre-admin', callLogId })).rejects.toMatchObject(denied)
    await expect(completion({ completedById: agent.uid, callLogId: otherLogId })).rejects.toMatchObject(denied)
    await expect(completion({ completedById: agent.uid, callLogId: 'compte-rendu-absent' })).rejects.toMatchObject(denied)

    await completeCallPlan(plan.id, { completedById: agent.uid, completedByName: testName('Agent'), callLogId })
    expect((await getDoc(ref)).data()).toMatchObject({ status: 'completed', completedById: agent.uid, callLogId })

    // Un second agent (ici le super admin, que les règles laissent écrire) ne réécrit pas la clôture.
    const superAdmin = await signInAs('superadmin')
    await expect(completeCallPlan(plan.id, { completedById: superAdmin.uid, completedByName: 'Super admin', callLogId: otherLogId }))
      .rejects.toThrow('déjà terminé')
    expect((await getDoc(ref)).data()).toMatchObject({ completedById: agent.uid, callLogId })
  })

  it('garde un seul appel par personne et par produit le même jour', async () => {
    const plan = await planCall(dayAfter(4))
    const superAdmin = await signInAs('superadmin')
    expect(await createCallPlanBatch({
      scheduledDate: dayAfter(4),
      targets: [{ ...target(), reason: 'upcoming', upcomingAmount: 10_000, upcomingCount: 1, nextDueDate: dayAfter(10) }],
      createdById: superAdmin.uid,
      createdByName: testName('Super admin'),
    })).toBe(1)
    const sameDay = (await listCallPlans(dayAfter(4), dayAfter(4))).filter((item) => item.personKey === personKey)
    expect(sameDay).toHaveLength(1)
    expect(sameDay[0]).toMatchObject({ id: plan.id, reason: 'overdue', overdueCount: 2, upcomingCount: 1, nextDueDate: dayAfter(10) })
  })
})
