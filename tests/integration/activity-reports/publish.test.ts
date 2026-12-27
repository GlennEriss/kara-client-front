/**
 * Rapports d'activité contre la base de dev, avec les vraies règles Firestore.
 *
 * Règle métier : tout compte d'administration publie ses rapports (super admin
 * compris) ; seul le super admin voit les rapports de tout le monde.
 * Régression couverte : le premier rapport d'une période était refusé à tout
 * compte autre que le super admin (« permissions insuffisantes »).
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { activityReportId, activityReportToday } from '@/domains/activity-reports/model'
import { listActivityReports, saveActivityReport } from '@/domains/activity-reports/service'
import { TEST_ROLES, type TestRole } from '../../support/accounts'
import { testName } from '../../support/test-data'
import { deleteTestDocs } from '../support/admin'
import { signInAs, signOutTestUser } from '../support/session'

const today = activityReportToday()
const created: string[] = []

async function publishAs(role: TestRole) {
  const user = await signInAs(role)
  const result = await saveActivityReport({
    authorId: user.uid,
    authorEmail: user.email ?? undefined,
    authorName: testName(TEST_ROLES[role].label),
    periodType: 'day',
    date: today,
    sections: { done: `${testName('rapport')} : vérification automatique de la publication.` },
  })
  created.push(activityReportId(user.uid, 'day', today))
  return { user, result }
}

describe("Rapports d'activité : publication et lecture par rôle", () => {
  afterEach(signOutTestUser)
  afterAll(() => deleteTestDocs('activityReports', created))

  it.each(['relance', 'admin', 'secretary', 'assurances', 'superadmin'] as TestRole[])(
    '%s publie le rapport du jour',
    async (role) => {
      const { user, result } = await publishAs(role)
      expect(result.report.authorId).toBe(user.uid)
      expect(result.report.sections.done).toContain('vérification automatique')
    },
  )

  it('le chargé de relance ne voit que ses propres rapports', async () => {
    const user = await signInAs('relance')
    const reports = await listActivityReports({ authorId: user.uid, all: false })
    expect(reports.length).toBeGreaterThan(0)
    expect(reports.every((report) => report.authorId === user.uid)).toBe(true)
  })

  it('le chargé de relance ne peut pas lire la liste de tout le monde', async () => {
    const user = await signInAs('relance')
    await expect(listActivityReports({ authorId: user.uid, all: true })).rejects.toThrow()
  })

  it('le super admin voit les rapports des autres comptes', async () => {
    const relance = await signInAs('relance')
    const superadmin = await signInAs('superadmin')
    const reports = await listActivityReports({ authorId: superadmin.uid, all: true })
    expect(reports.some((report) => report.authorId === relance.uid)).toBe(true)
  })
})
