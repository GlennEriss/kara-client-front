/**
 * Agent de prospection désactivé, contre la base de dev avec les vraies règles
 * Firestore : même avec une session encore ouverte, il ne lit ni ne publie
 * plus ses rapports d'activité.
 *
 * L'agent est fictif (email e2e-admin-…@example.test, nom TEST-AUTO), créé
 * puis supprimé par ce test avec ses rapports.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { FieldValue } from 'firebase-admin/firestore'
import { activityReportId, activityReportToday } from '@/domains/activity-reports/model'
import { listActivityReports, saveActivityReport } from '@/domains/activity-reports/service'
import { auth, signInWithEmailAndPassword, signOut } from '@/firebase/auth'
import { TEST_MARKER, TEST_RUN_ID, testName } from '../../support/test-data'
import { deleteTestDocs, devAdminAuth, devAdminFirestore } from '../support/admin'

const AGENT_ID = `9988.MK.${TEST_RUN_ID.slice(-6)}`
const EMAIL = `e2e-admin-${TEST_RUN_ID}-prospection@example.test`
const PASSWORD = `Test-${TEST_RUN_ID}-Aa1!`
const today = activityReportToday()
const agentRef = () => devAdminFirestore().collection('admins').doc(AGENT_ID)

const publish = () =>
  saveActivityReport({
    authorId: AGENT_ID,
    authorEmail: EMAIL,
    authorName: testName('Agent prospection'),
    periodType: 'day',
    date: today,
    sections: { done: `${testName('rapport')} : vérification automatique.` },
  })

async function removeAgent() {
  if (auth.currentUser) await signOut(auth)
  await deleteTestDocs('activityReports', [activityReportId(AGENT_ID, 'day', today)])
  const snap = await agentRef().get()
  if (snap.exists && String(snap.get('lastName')).startsWith(TEST_MARKER)) await snap.ref.delete()
  await devAdminAuth().deleteUser(AGENT_ID).catch(() => undefined)
}

describe("Rapports d'activité : agent de prospection désactivé", () => {
  beforeAll(async () => {
    const existing = await agentRef().get()
    if (existing.exists && !String(existing.get('lastName')).startsWith(TEST_MARKER)) {
      throw new Error(`${AGENT_ID} existe déjà et n'est pas un compte de test`)
    }
    await removeAgent()
    await devAdminAuth().createUser({ uid: AGENT_ID, email: EMAIL, password: PASSWORD })
    await devAdminAuth().setCustomUserClaims(AGENT_ID, { role: 'AgentProspection' })
    await agentRef().set({
      email: EMAIL,
      firstName: 'Agent',
      lastName: testName('Prospection'),
      roles: ['AgentProspection'],
      isActive: true,
      mustChangePassword: false,
      createdAt: FieldValue.serverTimestamp(),
    })
    await signInWithEmailAndPassword(auth, EMAIL, PASSWORD)
  })

  afterAll(removeAgent)

  it('actif, il publie et relit son rapport', async () => {
    const { report } = await publish()
    expect(report.authorId).toBe(AGENT_ID)
    expect((await listActivityReports({ authorId: AGENT_ID, all: false })).length).toBeGreaterThan(0)
  })

  it('désactivé, sa session encore ouverte ne lit ni ne publie plus', async () => {
    await agentRef().update({ isActive: false })
    await expect(listActivityReports({ authorId: AGENT_ID, all: false })).rejects.toThrow()
    await expect(publish()).rejects.toThrow()
  })
})
