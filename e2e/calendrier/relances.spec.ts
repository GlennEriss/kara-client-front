/**
 * Relances dans le navigateur, sur le site local branché sur la base de dev :
 * - super admin : appel du jour → compte rendu « A promis de payer » avec
 *   relance planifiée à la date promise → appel terminé ;
 * - chargé de relance : appel qui lui est attribué → compte rendu
 *   « Injoignable » → appel terminé à son nom.
 *
 * Les appels planifiés sont fictifs (clé de personne `TEST-AUTO:…`, jamais un
 * vrai retardataire), créés par le SDK Admin ; tout ce qui porte ces clés est
 * supprimé avant et après.
 */
import '../helpers/dev-env'
import { expect, test } from '@playwright/test'
import { addDays, format } from 'date-fns'
import { deleteTraces, devAdminAuth, devAdminFirestore } from '../../tests/integration/support/admin'
import { credentialsFor } from '../../tests/support/accounts'
import { TEST_MARKER, TEST_RUN_ID, testName } from '../../tests/support/test-data'
import { callPlanToday } from '../../src/utils/call-plan-dates'
import { asRole } from '../helpers/roles'

test.describe.configure({ mode: 'serial' })

const KEY_PREFIX = `${TEST_MARKER}:relance-e2e-`
const promiseKey = `${KEY_PREFIX}promesse-${TEST_RUN_ID}`
const agentKey = `${KEY_PREFIX}agent-${TEST_RUN_ID}`
const tomorrow = () => format(addDays(new Date(`${callPlanToday()}T12:00:00`), 1), 'yyyy-MM-dd')

type Assignee = { adminId: string; email: string; name: string }

/** Appel prévu aujourd'hui pour une personne fictive ; renvoie son ID. */
async function seedCallPlan(personKey: string, name: string, assignee?: Assignee) {
  const ref = devAdminFirestore().collection('callPlans').doc()
  const now = new Date()
  await ref.set({
    personKey,
    name,
    isGroup: false,
    product: 'Caisse spéciale',
    phone: '+24107999992',
    totalOverdue: 20_000,
    overdueCount: 2,
    maxDaysOverdue: 12,
    reason: 'overdue',
    batchId: `test-auto-${TEST_RUN_ID}`,
    scheduledDate: callPlanToday(),
    originalScheduledDate: callPlanToday(),
    status: 'planned',
    ...(assignee ? { assignee } : {}),
    createdById: TEST_MARKER,
    createdByName: testName('Planificateur'),
    createdAt: now,
    updatedAt: now,
  })
  return ref.id
}

const plansOf = async (personKey: string) =>
  (await devAdminFirestore().collection('callPlans').where('personKey', '==', personKey).get()).docs
const logsOf = async (personKey: string) =>
  (await devAdminFirestore().collection('callLogs').where('personKey', '==', personKey).get()).docs

/** Supprime appels planifiés, comptes rendus et leurs traces des clés `TEST-AUTO:relance-e2e-…`. */
async function purge() {
  const db = devAdminFirestore()
  let removed = 0
  for (const collection of ['callPlans', 'callLogs']) {
    const snap = await db.collection(collection)
      .where('personKey', '>=', KEY_PREFIX)
      .where('personKey', '<', `${KEY_PREFIX}\uf8ff`)
      .get()
    await deleteTraces(snap.docs.map((d) => d.id))
    await Promise.all(snap.docs.map((d) => d.ref.delete()))
    removed += snap.size
  }
  return removed
}

/** Ligne de l'appel dans le planning du jour (vue par défaut du calendrier). */
async function openPlanRow(page: import('@playwright/test').Page, name: string) {
  await page.goto('/calendrier')
  const row = page.getByRole('row').filter({ hasText: name })
  await expect(row).toBeVisible({ timeout: 30_000 })
  return row
}

test.beforeAll(async () => {
  await purge()
})

test.afterAll(async () => {
  await purge()
  expect(await purge()).toBe(0)
})

test.describe('super administrateur', () => {
  test.use({ ...asRole('superadmin'), actionTimeout: 30_000 })

  test('compte rendu avec promesse : appel terminé et relance planifiée à la date promise', async ({ page }) => {
    test.setTimeout(180_000)
    const name = testName('Retardataire Promesse')
    const planId = await seedCallPlan(promiseKey, name)
    const promiseDate = tomorrow()

    await test.step('appeler puis enregistrer le compte rendu', async () => {
      const row = await openPlanRow(page, name)
      await row.getByRole('button', { name: 'Appeler' }).click()
      const dialog = page.getByRole('dialog', { name: 'Compte rendu — Appel' })
      await expect(dialog).toContainText(name)
      await dialog.getByRole('button', { name: 'A promis de payer' }).click()
      await dialog.getByRole('textbox', { name: 'Date promise' }).fill(promiseDate)
      await dialog.getByRole('textbox', { name: 'Montant promis (facultatif)' }).fill('20000')
      await dialog.getByRole('checkbox', { name: /Prévoir une relance à cette date/ }).check()
      await dialog.getByRole('textbox', { name: 'Votre commentaire' }).fill(testName('a promis de payer demain après sa paie'))
      await dialog.getByRole('button', { name: 'Enregistrer le compte rendu' }).click()
      await expect(dialog).toBeHidden({ timeout: 30_000 })
    })

    await expect.poll(async () => (await logsOf(promiseKey)).length, { timeout: 30_000 }).toBe(1)
    const [log] = await logsOf(promiseKey)
    expect(log.data()).toMatchObject({ outcome: 'promesse_paiement', channel: 'call', promiseAmount: 20_000 })

    await expect
      .poll(async () => (await devAdminFirestore().collection('callPlans').doc(planId).get()).get('status'), { timeout: 30_000 })
      .toBe('completed')
    const followUps = (await plansOf(promiseKey)).filter((d) => d.id !== planId)
    expect(followUps.map((d) => d.data())).toEqual([
      expect.objectContaining({ status: 'planned', scheduledDate: promiseDate, sourceCallLogId: log.id }),
    ])

    await test.step('le planning montre l’appel terminé', async () => {
      const row = await openPlanRow(page, name)
      await expect(row.getByRole('button', { name: 'Appeler' })).toHaveCount(0)
    })
  })
})

test.describe('chargé de relance', () => {
  test.use({ ...asRole('relance'), actionTimeout: 30_000 })

  test('termine un appel qui lui est attribué', async ({ page }) => {
    test.setTimeout(180_000)
    const { email } = credentialsFor('relance')
    const agent = await devAdminAuth().getUserByEmail(email)
    const name = testName('Retardataire Agent')
    const planId = await seedCallPlan(agentKey, name, { adminId: agent.uid, email, name: testName('Chargé de relance') })

    await test.step('appeler puis enregistrer « Injoignable »', async () => {
      const row = await openPlanRow(page, name)
      // Le chargé de relance ne replanifie ni ne retire un appel.
      await expect(row.getByRole('button', { name: 'Replanifier' })).toHaveCount(0)
      await expect(row.getByRole('button', { name: 'Retirer du planning' })).toHaveCount(0)
      await row.getByRole('button', { name: 'Appeler' }).click()
      const dialog = page.getByRole('dialog', { name: 'Compte rendu — Appel' })
      await dialog.getByRole('button', { name: 'Injoignable' }).click()
      await dialog.getByRole('textbox', { name: 'Votre commentaire' }).fill(testName('messagerie pleine, à rappeler'))
      await dialog.getByRole('button', { name: 'Enregistrer le compte rendu' }).click()
      await expect(dialog).toBeHidden({ timeout: 30_000 })
    })

    await expect.poll(async () => (await logsOf(agentKey)).length, { timeout: 30_000 }).toBe(1)
    const [log] = await logsOf(agentKey)
    expect(log.data()).toMatchObject({ outcome: 'injoignable', adminId: agent.uid })
    await expect
      .poll(async () => (await devAdminFirestore().collection('callPlans').doc(planId).get()).data(), { timeout: 30_000 })
      .toMatchObject({ status: 'completed', completedById: agent.uid, callLogId: log.id })
  })
})
