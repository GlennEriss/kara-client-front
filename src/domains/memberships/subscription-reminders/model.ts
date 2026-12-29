/**
 * Relances WhatsApp des abonnements.
 *
 * L'administrateur ouvre WhatsApp avec un message prêt (modèle modifiable dans
 * Système → Modèles de messages) ; chaque ouverture est enregistrée pour savoir
 * qui a été relancé, quand, par qui et pour quelle échéance. Quand le membre
 * renouvelle, la date de fin change : la relance précédente ne compte plus.
 */
import { messageCivility } from '@/domains/messaging/utils/renderTemplate'
import type { MemberWithSubscription } from '@/db/member.db'
import { isSubscriptionExpiringSoon, subscriptionSituation } from '../services/MembershipsListService'
import type { SubscriptionRenewalQuote } from '../subscription-pricing/model'

export type SubscriptionReminderKind = 'expiring' | 'expired'

export interface SubscriptionReminder {
  id: string
  memberId: string
  memberName: string
  phone: string
  /** Fin de l'abonnement visé, en date locale `aaaa-mm-jj`. */
  subscriptionEnd: string
  kind: SubscriptionReminderKind
  channel: 'whatsapp'
  sentBy: string
  sentByName: string
  sentAt: Date
}

/** Ce qu'on enregistre à l'ouverture de WhatsApp (l'auteur et l'heure sont ajoutés au stockage). */
export interface SubscriptionReminderTarget {
  memberId: string
  memberName: string
  phone: string
  subscriptionEnd: string
  kind: SubscriptionReminderKind
}

const DAY_MS = 24 * 60 * 60 * 1000

function toDate(value: unknown): Date | null {
  if (!value) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (typeof (value as { toDate?: unknown }).toDate === 'function') return (value as { toDate: () => Date }).toDate()
  const date = new Date(value as string)
  return Number.isNaN(date.getTime()) ? null : date
}

/**
 * Les dates du suivi sont celles de Libreville, que le calcul se fasse dans le
 * navigateur de l'admin ou sur le serveur (UTC) pour l'app mobile : une même
 * échéance donne ainsi la même clé partout.
 */
export const REMINDER_TIME_ZONE = 'Africa/Libreville'
const dayKeyFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: REMINDER_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Jour `aaaa-mm-jj` à Libreville. */
export function localDayKey(date: Date): string {
  return dayKeyFormat.format(date)
}

/** « 25/12/2026 » (jour à Libreville). */
export function reminderDateLabel(date: Date): string {
  return date.toLocaleDateString('fr-FR', { timeZone: REMINDER_TIME_ZONE })
}

/** « 09:05 » (heure de Libreville). */
export function reminderTimeLabel(date: Date): string {
  return date.toLocaleTimeString('fr-FR', { timeZone: REMINDER_TIME_ZONE, hour: '2-digit', minute: '2-digit' })
}

function dayNumber(date: Date): number {
  const [y, m, d] = localDayKey(date).split('-').map(Number)
  return Date.UTC(y, m - 1, d) / DAY_MS
}

/** Nom affiché dans le message et le suivi. */
export function memberReminderName(member: Pick<MemberWithSubscription, 'firstName' | 'lastName'>): string {
  return [member.firstName, member.lastName].map((part) => part?.trim()).filter(Boolean).join(' ')
}

/** Numéro WhatsApp du membre, sinon son premier contact. */
export function memberReminderPhone(member: Pick<MemberWithSubscription, 'whatsappNumber' | 'contacts'>): string {
  return (member.whatsappNumber?.trim() || member.contacts?.find((phone) => phone?.trim())?.trim() || '')
}

/** Fin de l'abonnement en cours ou du dernier abonnement. */
export function subscriptionEndDate(member: MemberWithSubscription): Date | null {
  return toDate(member.lastSubscription?.dateEnd)
}

/**
 * Le membre peut-il être relancé, et pour quoi ?
 * - `expiring` : abonnement valide qui se termine dans les 30 jours ;
 * - `expired` : dernier abonnement terminé ;
 * - `null` : abonnement valide encore loin de sa fin, ou aucun abonnement.
 */
export function subscriptionReminderKind(member: MemberWithSubscription, now = new Date()): SubscriptionReminderKind | null {
  if (!subscriptionEndDate(member)) return null
  if (isSubscriptionExpiringSoon(member, now)) return 'expiring'
  return subscriptionSituation(member) === 'expired' ? 'expired' : null
}

/** Jours calendaires restants avant la fin (0 = aujourd'hui, négatif = passée). */
export function daysUntilSubscriptionEnd(end: Date, now = new Date()): number {
  return dayNumber(end) - dayNumber(now)
}

/** « aujourd'hui », « demain », « dans N jours (le jj/mm/aaaa) ». */
export function subscriptionEcheance(end: Date, now = new Date()): string {
  const days = daysUntilSubscriptionEnd(end, now)
  if (days <= 0) return "aujourd'hui"
  if (days === 1) return 'demain'
  return `dans ${days} jours (le ${reminderDateLabel(end)})`
}

/**
 * Modèle de message et variables de la relance, ou `null` si le membre n'est
 * pas à relancer. Le texte lui-même est celui de Système → Modèles de messages.
 * `quote` : montant du renouvellement (tarif réduit si don à une œuvre de
 * charité pendant l'abonnement).
 */
export function subscriptionReminderTemplate(
  member: MemberWithSubscription,
  quote: Pick<SubscriptionRenewalQuote, 'amountLabel' | 'reason'>,
  now = new Date(),
): { key: 'subscriptionExpiring' | 'subscriptionExpired'; kind: SubscriptionReminderKind; variables: Record<string, string> } | null {
  const kind = subscriptionReminderKind(member, now)
  const end = subscriptionEndDate(member)
  if (!kind || !end) return null
  const common = {
    civilite: messageCivility(member.gender),
    nom: memberReminderName(member) || 'cher membre',
    dateFin: reminderDateLabel(end),
    montant: quote.amountLabel,
    tarif: quote.reason,
  }
  if (kind === 'expired') return { key: 'subscriptionExpired', kind, variables: common }
  return { key: 'subscriptionExpiring', kind, variables: { ...common, echeance: subscriptionEcheance(end, now) } }
}

/** Données à enregistrer pour une relance, ou `null` si elle n'a pas lieu d'être. */
export function subscriptionReminderTarget(member: MemberWithSubscription, now = new Date()): SubscriptionReminderTarget | null {
  const kind = subscriptionReminderKind(member, now)
  const end = subscriptionEndDate(member)
  if (!kind || !end) return null
  return {
    memberId: member.id,
    memberName: memberReminderName(member),
    phone: memberReminderPhone(member),
    subscriptionEnd: localDayKey(end),
    kind,
  }
}

/**
 * Relances qui portent sur l'échéance actuelle de chaque membre, de la plus
 * récente à la plus ancienne. Une relance faite avant un renouvellement visait
 * une autre date de fin : elle est ignorée.
 */
export function remindersForCurrentEnd(
  member: MemberWithSubscription,
  reminders: readonly SubscriptionReminder[] | undefined,
): SubscriptionReminder[] {
  const end = subscriptionEndDate(member)
  if (!end || !reminders?.length) return []
  const key = localDayKey(end)
  return reminders
    .filter((reminder) => reminder.memberId === member.id && reminder.subscriptionEnd === key)
    .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())
}

/** Regroupe les relances par membre, pour une lecture rapide dans la liste. */
export function groupRemindersByMember(reminders: readonly SubscriptionReminder[] | undefined): Map<string, SubscriptionReminder[]> {
  const map = new Map<string, SubscriptionReminder[]>()
  for (const reminder of reminders ?? []) {
    const list = map.get(reminder.memberId) ?? []
    list.push(reminder)
    map.set(reminder.memberId, list)
  }
  return map
}

/** « Relancé le 18/12/2026 à 10:42 par Awa » (avec le nombre de relances s'il y en a plusieurs). */
export function reminderSummary(reminders: readonly SubscriptionReminder[]): string {
  const latest = reminders[0]
  if (!latest) return 'Pas encore relancé'
  const when = reminderDateLabel(latest.sentAt)
  const hour = reminderTimeLabel(latest.sentAt)
  const times = reminders.length > 1 ? ` (${reminders.length} relances)` : ''
  return `Relancé le ${when} à ${hour} par ${latest.sentByName || 'un administrateur'}${times}`
}

export type ReminderFollowUpFilter = 'todo' | 'done' | 'all'

export interface ReminderRow {
  member: MemberWithSubscription
  kind: SubscriptionReminderKind
  end: Date
  daysLeft: number
  phone: string
  reminders: SubscriptionReminder[]
}

/**
 * Lignes du suivi des relances pour un type de relance : membres concernés,
 * triés par échéance (la plus proche d'abord pour « expire bientôt », la plus
 * récente d'abord pour « expiré »).
 */
export function buildReminderRows(
  members: readonly MemberWithSubscription[],
  kind: SubscriptionReminderKind,
  reminders: readonly SubscriptionReminder[] | undefined,
  now = new Date(),
): ReminderRow[] {
  const byMember = groupRemindersByMember(reminders)
  const rows: ReminderRow[] = []
  for (const member of members) {
    if (member.isActive === false) continue
    if (subscriptionReminderKind(member, now) !== kind) continue
    const end = subscriptionEndDate(member)
    if (!end) continue
    rows.push({
      member,
      kind,
      end,
      daysLeft: daysUntilSubscriptionEnd(end, now),
      phone: memberReminderPhone(member),
      reminders: remindersForCurrentEnd(member, byMember.get(member.id)),
    })
  }
  return rows.sort((a, b) => (kind === 'expiring' ? a.end.getTime() - b.end.getTime() : b.end.getTime() - a.end.getTime()))
}

export function filterReminderRows(rows: readonly ReminderRow[], filter: ReminderFollowUpFilter): ReminderRow[] {
  if (filter === 'todo') return rows.filter((row) => row.reminders.length === 0)
  if (filter === 'done') return rows.filter((row) => row.reminders.length > 0)
  return [...rows]
}

/** « Expire dans 5 jours (23/12/2026) », « Expiré le … (il y a N jours) ». */
export function echeanceLabel(row: Pick<ReminderRow, 'daysLeft' | 'end'>): string {
  const date = reminderDateLabel(row.end)
  if (row.daysLeft < 0) {
    const ago = -row.daysLeft
    return `Expiré le ${date} (il y a ${ago} jour${ago > 1 ? 's' : ''})`
  }
  if (row.daysLeft === 0) return `Expire aujourd'hui (${date})`
  if (row.daysLeft === 1) return `Expire demain (${date})`
  return `Expire dans ${row.daysLeft} jours (${date})`
}

function normalizedText(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

/** Recherche sur le nom, le matricule et le téléphone. */
export function matchesReminderSearch(row: ReminderRow, search: string): boolean {
  const term = normalizedText(search.trim())
  if (!term) return true
  return normalizedText(`${memberReminderName(row.member)} ${row.member.matricule ?? ''} ${row.phone}`).includes(term)
}

/** Accepte un document Firestore de relance ; `null` s'il est incomplet. */
export function mapSubscriptionReminder(id: string, data: Record<string, unknown>): SubscriptionReminder | null {
  const sentAt = toDate(data.sentAt)
  if (typeof data.memberId !== 'string' || typeof data.subscriptionEnd !== 'string' || !sentAt) return null
  return {
    id,
    memberId: data.memberId,
    memberName: typeof data.memberName === 'string' ? data.memberName : '',
    phone: typeof data.phone === 'string' ? data.phone : '',
    subscriptionEnd: data.subscriptionEnd,
    kind: data.kind === 'expired' ? 'expired' : 'expiring',
    channel: 'whatsapp',
    sentBy: typeof data.sentBy === 'string' ? data.sentBy : '',
    sentByName: typeof data.sentByName === 'string' ? data.sentByName : '',
    sentAt,
  }
}
