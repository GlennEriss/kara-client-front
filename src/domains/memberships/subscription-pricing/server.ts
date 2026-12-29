/**
 * Tarifs et participations aux œuvres de charité, lus avec le SDK admin
 * (admin web via son API, et app mobile).
 */
import type { Firestore } from 'firebase-admin/firestore'
import {
  SUBSCRIPTION_PRICING_DOC,
  subscriptionRenewalQuote,
  type SubscriptionPeriodLike,
  type SubscriptionRenewalQuote,
  contributionDate,
  isConfirmedContribution,
  parseSubscriptionPricing,
  type SubscriptionPricing,
} from './model'

export async function readSubscriptionPricing(db: Firestore): Promise<SubscriptionPricing> {
  const snapshot = await db.collection(SUBSCRIPTION_PRICING_DOC.collection).doc(SUBSCRIPTION_PRICING_DOC.id).get()
  return parseSubscriptionPricing(snapshot.data())
}

export async function writeSubscriptionPricing(
  db: Firestore,
  pricing: SubscriptionPricing,
  by: { id: string; name: string },
): Promise<void> {
  await db.collection(SUBSCRIPTION_PRICING_DOC.collection).doc(SUBSCRIPTION_PRICING_DOC.id).set({
    ...pricing,
    updatedAt: new Date(),
    updatedBy: by.id,
    updatedByName: by.name,
  })
}

/**
 * Dates des dons confirmés de chaque membre, dons faits en son nom propre
 * (participant de type membre). Les œuvres de charité restent peu nombreuses :
 * on lit leurs participants et leurs dons d'un coup.
 */
export async function readMemberCharityContributionDates(
  db: Firestore,
  memberIds?: readonly string[],
): Promise<Map<string, Date[]>> {
  const wanted = memberIds ? new Set(memberIds) : null
  // Sans filtre dans la requête : un filtre sur tous les participants
  // demanderait un index de groupe de collections en plus.
  const participants = await db.collectionGroup('participants').get()
  const memberByParticipant = new Map<string, string>()
  for (const doc of participants.docs) {
    const eventId = doc.ref.parent.parent?.id
    const memberId = doc.get('memberId')
    if (doc.get('participantType') !== 'member') continue
    if (!eventId || typeof memberId !== 'string' || !memberId) continue
    if (doc.ref.parent.parent?.parent.id !== 'charity-events') continue
    if (wanted && !wanted.has(memberId)) continue
    memberByParticipant.set(`${eventId}/${doc.id}`, memberId)
  }
  const result = new Map<string, Date[]>()
  if (memberByParticipant.size === 0) return result
  const contributions = await db.collectionGroup('contributions').get()
  for (const doc of contributions.docs) {
    const eventRef = doc.ref.parent.parent
    if (!eventRef || eventRef.parent.id !== 'charity-events') continue
    const data = doc.data()
    const memberId = memberByParticipant.get(`${eventRef.id}/${String(data.participantId ?? '')}`)
    if (!memberId || !isConfirmedContribution(data)) continue
    const date = contributionDate(data)
    if (!date) continue
    const list = result.get(memberId) ?? []
    list.push(date)
    result.set(memberId, list)
  }
  return result
}

/** Montant du renouvellement d'un membre (formulaire de renouvellement de l'app). */
export async function readMemberRenewalQuote(
  db: Firestore,
  member: { id: string; lastSubscription?: SubscriptionPeriodLike | null },
  now = new Date(),
): Promise<SubscriptionRenewalQuote> {
  const [pricing, contributions] = await Promise.all([
    readSubscriptionPricing(db),
    readMemberCharityContributionDates(db, [member.id]),
  ])
  return subscriptionRenewalQuote(member.lastSubscription, contributions.get(member.id), pricing, now)
}
