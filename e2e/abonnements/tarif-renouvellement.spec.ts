/**
 * Montant du renouvellement d'abonnement, dans le navigateur, connecté comme
 * super administrateur de test, sur la base de dev.
 *
 * Deux membres fictifs (TEST-AUTO, testData) au dernier abonnement expiré :
 * l'un a fait un don confirmé à une œuvre de charité fictive pendant cet
 * abonnement, l'autre non. Le formulaire « Renouveler l'abonnement » propose
 * le tarif réduit au premier, le tarif plein au second. Rien n'est enregistré :
 * le formulaire est refermé. Tout ce que le test crée est supprimé.
 */
import '../helpers/dev-env'
import { expect, test, type Page } from '@playwright/test'
import { devAdminFirestore } from '../../tests/integration/support/admin'
import { TEST_MARKER, TEST_RUN_ID, testName } from '../../tests/support/test-data'
import { asRole } from '../helpers/roles'

test.use({ ...asRole('superadmin'), actionTimeout: 30_000 })

const suffix = TEST_RUN_ID.slice(-6)
const DONOR = `9987.MK.${suffix}`
const OTHER = `9986.MK.${suffix}`
const EVENT = `TEST-AUTO-charite-${TEST_RUN_ID}`
const db = () => devAdminFirestore()
const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000)

async function cleanUp() {
  for (const id of [DONOR, OTHER]) {
    const user = await db().collection('users').doc(id).get()
    if (user.exists && user.get('testData') === true) await user.ref.delete()
    const subs = await db().collection('subscriptions').where('userId', '==', id).get()
    await Promise.all(subs.docs.filter((d) => d.get('testData') === true).map((d) => d.ref.delete()))
    await db().collection('member-charity-summary').doc(id).delete()
  }
  const event = db().collection('charity-events').doc(EVENT)
  for (const sub of ['contributions', 'participants']) {
    const docs = await event.collection(sub).get()
    await Promise.all(docs.docs.map((d) => d.ref.delete()))
  }
  await event.delete()
}

async function seedMember(id: string, firstName: string) {
  const existing = await db().collection('users').doc(id).get()
  if (existing.exists && existing.get('testData') !== true) throw new Error(`${id} existe déjà et n'est pas un membre de test`)
  await db().collection('users').doc(id).set({
    id, matricule: id, firstName, lastName: TEST_MARKER, contacts: ['+24107999915'], civility: 'Monsieur', gender: 'Homme',
    membershipType: 'adherant', roles: ['Adherant'], isActive: true, testData: true, createdAt: daysAgo(400), updatedAt: new Date(),
  })
  // Dernier abonnement : du J-380 au J-15, donc expiré.
  await db().collection('subscriptions').add({
    userId: id, dateStart: daysAgo(380), dateEnd: daysAgo(15), montant: 10_300, currency: 'XOF', type: 'adherant',
    isValid: true, createdBy: 'e2e', createdAt: daysAgo(380), updatedAt: daysAgo(380), testData: true,
  })
}

test.beforeAll(async () => {
  await cleanUp()
  await seedMember(DONOR, 'Donateur')
  await seedMember(OTHER, 'SansDon')
  const event = db().collection('charity-events').doc(EVENT)
  await event.set({ title: testName('œuvre de charité'), status: 'closed', currency: 'XOF', createdAt: daysAgo(100), updatedAt: daysAgo(100), createdBy: 'e2e', testData: true })
  await event.collection('participants').doc('p-donor').set({ eventId: EVENT, participantType: 'member', memberId: DONOR, totalAmount: 5_000, contributionsCount: 1, createdAt: daysAgo(100), updatedAt: daysAgo(100), createdBy: 'e2e' })
  // Dates en simple objet { seconds, nanoseconds }, comme les dons importés en prod.
  const plainDate = (date: Date) => ({ seconds: Math.floor(date.getTime() / 1000), nanoseconds: 0 })
  await event.collection('contributions').doc('c-donor').set({ eventId: EVENT, participantId: 'p-donor', contributionType: 'money', status: 'confirmed', contributionDate: plainDate(daysAgo(100)), createdAt: plainDate(daysAgo(100)), updatedAt: daysAgo(100), createdBy: 'e2e' })
})

test.afterAll(async () => {
  test.setTimeout(120_000)
  await cleanUp()
  expect((await db().collection('users').doc(DONOR).get()).exists).toBe(false)
  // La fonction des étoiles de charité réécrit le résumé du donateur après la
  // suppression de son don : on attend qu'elle ait tourné pour l'effacer.
  const summary = db().collection('member-charity-summary').doc(DONOR)
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5_000))
    await summary.delete()
  }
  expect((await summary.get()).exists).toBe(false)
})

async function proposedAmount(page: Page, memberId: string) {
  await page.goto(`/memberships/${memberId}/subscriptions`, { timeout: 120_000 })
  await page.getByRole('button', { name: "Renouveler l'abonnement" }).first().click()
  const reason = page.getByTestId('renew-amount-reason')
  await expect(reason).toContainText('Proposé', { timeout: 30_000 })
  const value = await page.getByLabel('Montant (FCFA)').inputValue()
  const text = (await reason.textContent()) ?? ''
  await page.getByRole('button', { name: 'Annuler' }).click()
  return { value: Number(value), text }
}

test('le renouvellement propose le tarif réduit au membre qui a fait un don pendant son abonnement', { tag: ['@tarif'] }, async ({ page }) => {
  test.setTimeout(180_000)
  const stored = (await db().collection('settings').doc('subscriptionPricing').get()).data()
  const withCharity = typeof stored?.withCharity === 'number' ? stored.withCharity : 10_000
  const withoutCharity = typeof stored?.withoutCharity === 'number' ? stored.withoutCharity : 30_000

  const donor = await proposedAmount(page, DONOR)
  expect(donor.value).toBe(withCharity)
  expect(donor.text).toContain('don à une œuvre de charité pendant l’abonnement')
  expect(donor.text).not.toContain('aucun don')

  const other = await proposedAmount(page, OTHER)
  expect(other.value).toBe(withoutCharity)
  expect(other.text).toContain('aucun don à une œuvre de charité')

  // Le super admin voit les tarifs en vigueur (lecture seule ici : on n'enregistre rien).
  await page.goto('/parametres-messages', { timeout: 120_000 })
  const card = page.getByTestId('subscription-pricing-settings')
  await expect(card.getByLabel('Avec participation à une œuvre de charité (FCFA)')).toHaveValue(String(withCharity), { timeout: 30_000 })
  await expect(card.getByLabel('Sans participation (FCFA)')).toHaveValue(String(withoutCharity))
  const texts = { withCharityText: 'tarif réduit : merci pour votre participation à une œuvre de charité pendant votre abonnement', withoutCharityText: 'tarif sans participation à une œuvre de charité pendant votre abonnement' }
  const withText = typeof stored?.withCharityText === 'string' && stored.withCharityText.trim() ? stored.withCharityText.trim() : texts.withCharityText
  const withoutText = typeof stored?.withoutCharityText === 'string' && stored.withoutCharityText.trim() ? stored.withoutCharityText.trim() : texts.withoutCharityText
  await expect(card.getByLabel('Texte de {{tarif}} avec participation')).toHaveValue(withText)
  await expect(card.getByLabel('Texte de {{tarif}} sans participation')).toHaveValue(withoutText)
  await expect(card.getByRole('button', { name: 'Enregistrer les tarifs et les textes' })).toBeDisabled()

  // Rien n'a été enregistré : chaque membre garde son seul abonnement de test.
  expect((await db().collection('subscriptions').where('userId', '==', DONOR).get()).size).toBe(1)
})
