/**
 * Montant du renouvellement d'abonnement.
 *
 * Règle : un membre qui a fait au moins un don confirmé à une œuvre de charité
 * pendant l'abonnement qui se termine (entre sa date de début et sa date de
 * fin) renouvelle au tarif réduit ; les autres paient le tarif plein. Les deux
 * montants se règlent par le super admin (Modèles de messages → Tarifs).
 *
 * Le montant calculé sert au message de relance et pré-remplit le formulaire de
 * renouvellement ; l'administrateur garde la main pour une exception.
 */

export interface SubscriptionPricing {
  /** A participé à une œuvre de charité pendant son abonnement. */
  withCharity: number
  /** N'a pas participé. */
  withoutCharity: number
}

export const DEFAULT_SUBSCRIPTION_PRICING: SubscriptionPricing = { withCharity: 10_000, withoutCharity: 30_000 }

/** Document Firestore des tarifs (lu et écrit seulement côté serveur). */
export const SUBSCRIPTION_PRICING_DOC = { collection: 'settings', id: 'subscriptionPricing' } as const

export const MAX_SUBSCRIPTION_AMOUNT = 10_000_000

function validAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_SUBSCRIPTION_AMOUNT
}

/** Tarifs enregistrés, sinon ceux par défaut (champ par champ). */
export function parseSubscriptionPricing(data: Record<string, unknown> | undefined | null): SubscriptionPricing {
  return {
    withCharity: validAmount(data?.withCharity) ? data.withCharity : DEFAULT_SUBSCRIPTION_PRICING.withCharity,
    withoutCharity: validAmount(data?.withoutCharity) ? data.withoutCharity : DEFAULT_SUBSCRIPTION_PRICING.withoutCharity,
  }
}

/** Erreur à afficher si les montants saisis ne conviennent pas, sinon null. */
export function subscriptionPricingError(pricing: { withCharity: unknown; withoutCharity: unknown }): string | null {
  if (!validAmount(pricing.withCharity) || !validAmount(pricing.withoutCharity)) {
    return 'Saisissez des montants entiers en FCFA (entre 0 et 10 000 000).'
  }
  return null
}

/** « 10 000 FCFA » (espaces ordinaires, lisibles dans WhatsApp). */
export function formatFcfa(amount: number): string {
  return `${Math.round(amount).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')} FCFA`
}

function toDate(value: unknown): Date | null {
  if (!value) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (typeof (value as { toDate?: unknown }).toDate === 'function') return (value as { toDate: () => Date }).toDate()
  // Horodatage enregistré comme simple objet ({ seconds, nanoseconds }), par
  // exemple par un import : ce n'est pas un Timestamp Firestore.
  if (typeof value === 'object') {
    const { seconds, _seconds } = value as { seconds?: unknown; _seconds?: unknown }
    const secs = typeof seconds === 'number' ? seconds : typeof _seconds === 'number' ? _seconds : null
    return secs == null ? null : new Date(secs * 1000)
  }
  const date = new Date(value as string)
  return Number.isNaN(date.getTime()) ? null : date
}

export interface SubscriptionPeriodLike {
  dateStart?: unknown
  dateEnd?: unknown
}

/**
 * Période sur laquelle on regarde la participation : celle du dernier
 * abonnement. Sans date de début, l'année qui précède sa fin ; sans abonnement,
 * les 12 mois qui précèdent aujourd'hui.
 */
export function participationPeriod(subscription: SubscriptionPeriodLike | null | undefined, now = new Date()): { start: Date; end: Date } {
  const end = toDate(subscription?.dateEnd) ?? now
  const start = toDate(subscription?.dateStart) ?? new Date(new Date(end).setFullYear(end.getFullYear() - 1))
  return { start, end }
}

export interface SubscriptionRenewalQuote {
  amount: number
  participated: boolean
  /** Montant formaté, pour le message. */
  amountLabel: string
  /** Pourquoi ce montant, pour l'admin et le membre. */
  reason: string
}

/** Montant du renouvellement d'après les dates des dons confirmés du membre. */
export function subscriptionRenewalQuote(
  subscription: SubscriptionPeriodLike | null | undefined,
  contributionDates: readonly (Date | string)[] | undefined,
  pricing: SubscriptionPricing,
  now = new Date(),
): SubscriptionRenewalQuote {
  const { start, end } = participationPeriod(subscription, now)
  const participated = (contributionDates ?? []).some((value) => {
    const date = toDate(value)
    return !!date && date >= start && date <= end
  })
  const amount = participated ? pricing.withCharity : pricing.withoutCharity
  return {
    amount,
    participated,
    amountLabel: formatFcfa(amount),
    reason: participated
      ? 'tarif réduit : merci pour votre participation à une œuvre de charité pendant votre abonnement'
      : 'tarif sans participation à une œuvre de charité pendant votre abonnement',
  }
}

/**
 * Un don compte s'il est confirmé. Les dons antérieurs à l'introduction du
 * statut n'en portent pas : ils sont comptés (comme pour les étoiles).
 */
export function isConfirmedContribution(data: Record<string, unknown> | undefined): boolean {
  if (!data) return false
  return data.status == null || data.status === 'confirmed'
}

/** Date retenue pour un don : celle saisie, sinon sa création. */
export function contributionDate(data: Record<string, unknown>): Date | null {
  return toDate(data.contributionDate) ?? toDate(data.createdAt)
}
