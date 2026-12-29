/**
 * Relances d'abonnement côté serveur (app mobile). Mêmes règles et même
 * collection que le site : le SDK admin ne passe pas par les règles Firestore,
 * donc l'auteur et l'heure sont fixés ici.
 */
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore'
import { firebaseCollectionNames as names } from '@/constantes/firebase-collection-names'
import type { MemberWithSubscription } from '@/db/member.db'
import { readMessageRenderer } from '@/domains/messaging/server/readMessageRenderer'
import {
  buildReminderRows,
  echeanceLabel,
  filterReminderRows,
  mapSubscriptionReminder,
  matchesReminderSearch,
  memberReminderName,
  reminderSummary,
  subscriptionReminderTemplate,
  type ReminderFollowUpFilter,
  type ReminderRow,
  type SubscriptionReminder,
  type SubscriptionReminderKind,
  type SubscriptionReminderTarget,
} from './model'
import { SUBSCRIPTION_REMINDERS_WINDOW_DAYS } from './window'
import { subscriptionRenewalQuote, type SubscriptionPricing, type SubscriptionRenewalQuote } from '../subscription-pricing/model'
import { readMemberCharityContributionDates, readSubscriptionPricing } from '../subscription-pricing/server'

/** Montant du renouvellement de chaque membre : tarifs et dons aux œuvres de charité. */
export async function readRenewalQuoter(db: Firestore, now = new Date()): Promise<(member: MemberWithSubscription) => SubscriptionRenewalQuote> {
  const [pricing, contributions]: [SubscriptionPricing, Map<string, Date[]>] = await Promise.all([
    readSubscriptionPricing(db),
    readMemberCharityContributionDates(db),
  ])
  return (member) => subscriptionRenewalQuote(member.lastSubscription, contributions.get(member.id), pricing, now)
}

export async function readSubscriptionReminders(db: Firestore, now = new Date()): Promise<SubscriptionReminder[]> {
  const since = new Date(now.getTime() - SUBSCRIPTION_REMINDERS_WINDOW_DAYS * 24 * 60 * 60 * 1000)
  const snapshot = await db.collection(names.subscriptionReminders).where('sentAt', '>=', Timestamp.fromDate(since)).get()
  return snapshot.docs
    .map((item) => mapSubscriptionReminder(item.id, item.data()))
    .filter((item): item is SubscriptionReminder => item !== null)
    .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())
}

export async function writeSubscriptionReminder(
  db: Firestore,
  input: SubscriptionReminderTarget & { sentBy: string; sentByName: string },
): Promise<string> {
  const ref = await db.collection(names.subscriptionReminders).add({
    memberId: input.memberId,
    memberName: input.memberName,
    phone: input.phone,
    subscriptionEnd: input.subscriptionEnd,
    kind: input.kind,
    channel: 'whatsapp',
    sentBy: input.sentBy,
    sentByName: input.sentByName,
    sentAt: FieldValue.serverTimestamp(),
  })
  return ref.id
}

/** Textes personnalisés (Système → Modèles de messages), sinon le texte par défaut. */
export async function readReminderMessageRenderer(db: Firestore) {
  const render = await readMessageRenderer(db)
  return (key: string, variables: Record<string, string>) => render(key, variables)
}

export interface ReminderFollowUpQuery {
  kind: SubscriptionReminderKind
  filter: ReminderFollowUpFilter
  search?: string
  memberId?: string
}

/** Une ligne du suivi telle que l'app l'affiche, avec le message prêt à envoyer. */
export interface ReminderFollowUpItem {
  memberId: string
  name: string
  matricule: string
  phone: string
  kind: SubscriptionReminderKind
  end: string
  daysLeft: number
  echeance: string
  reminded: boolean
  reminderCount: number
  summary: string
  /** Montant du renouvellement, en FCFA. */
  amount: number
  /** Le membre a fait un don à une œuvre de charité pendant son abonnement. */
  charityParticipation: boolean
  message: string
}

const MAX_ITEMS = 500

function presentRow(
  row: ReminderRow,
  render: (key: string, variables: Record<string, string>) => string,
  quoteFor: (member: MemberWithSubscription) => SubscriptionRenewalQuote,
  now: Date,
): ReminderFollowUpItem {
  const quote = quoteFor(row.member)
  const template = subscriptionReminderTemplate(row.member, quote, now)
  return {
    memberId: row.member.id,
    name: memberReminderName(row.member) || row.member.matricule || row.member.id,
    matricule: row.member.matricule || '',
    phone: row.phone,
    kind: row.kind,
    end: row.end.toISOString(),
    daysLeft: row.daysLeft,
    echeance: echeanceLabel(row),
    reminded: row.reminders.length > 0,
    reminderCount: row.reminders.length,
    summary: reminderSummary(row.reminders),
    amount: quote.amount,
    charityParticipation: quote.participated,
    message: template ? render(template.key, template.variables) : '',
  }
}

/**
 * Suivi des relances pour l'app : nombres par type (à relancer / total) et
 * lignes du type demandé, filtrées. Avec `memberId`, la ligne de ce membre seul
 * (bouton « Relancer » d'une carte), quel que soit le filtre.
 */
export function subscriptionRemindersPage(
  members: readonly MemberWithSubscription[],
  reminders: readonly SubscriptionReminder[],
  query: ReminderFollowUpQuery,
  render: (key: string, variables: Record<string, string>) => string,
  quoteFor: (member: MemberWithSubscription) => SubscriptionRenewalQuote,
  now = new Date(),
) {
  const expiring = buildReminderRows(members, 'expiring', reminders, now)
  const expired = buildReminderRows(members, 'expired', reminders, now)
  const count = (rows: ReminderRow[]) => ({ total: rows.length, todo: rows.filter((row) => row.reminders.length === 0).length })
  const source = query.kind === 'expired' ? expired : expiring
  const selected = query.memberId
    ? [...expiring, ...expired].filter((row) => row.member.id === query.memberId)
    : filterReminderRows(source, query.filter).filter((row) => matchesReminderSearch(row, query.search ?? ''))
  return {
    counts: { expiring: count(expiring), expired: count(expired) },
    total: selected.length,
    more: selected.length > MAX_ITEMS,
    items: selected.slice(0, MAX_ITEMS).map((row) => presentRow(row, render, quoteFor, now)),
  }
}
