import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SUBSCRIPTION_PRICING,
  contributionDate,
  formatFcfa,
  isConfirmedContribution,
  parseSubscriptionPricing,
  participationPeriod,
  subscriptionPricingError,
  subscriptionRenewalQuote,
} from '../model'

const pricing = DEFAULT_SUBSCRIPTION_PRICING
const subscription = { dateStart: new Date('2026-01-10T00:00:00Z'), dateEnd: new Date('2027-01-10T00:00:00Z') }

describe('montant du renouvellement', () => {
  it('tarif réduit pour un don confirmé pendant l’abonnement', () => {
    const quote = subscriptionRenewalQuote(subscription, [new Date('2026-06-01T10:00:00Z')], pricing)
    expect(quote).toMatchObject({ amount: 10_000, participated: true, amountLabel: '10 000 FCFA' })
    expect(quote.reason).toContain('merci pour votre participation')
  })

  it('tarif plein sans don, ou pour un don hors de la période', () => {
    expect(subscriptionRenewalQuote(subscription, [], pricing)).toMatchObject({ amount: 30_000, participated: false, amountLabel: '30 000 FCFA' })
    expect(subscriptionRenewalQuote(subscription, undefined, pricing).amount).toBe(30_000)
    // Avant le début et après la fin : la participation doit tomber pendant l'abonnement.
    expect(subscriptionRenewalQuote(subscription, ['2026-01-09T23:00:00Z', '2027-01-11T00:00:00Z'], pricing).amount).toBe(30_000)
  })

  it('le texte de {{tarif}} est celui réglé par le super admin pour chaque cas', () => {
    const custom = { ...pricing, withCharityText: 'tarif solidaire, merci !', withoutCharityText: 'tarif normal' }
    expect(subscriptionRenewalQuote(subscription, [new Date('2026-06-01T10:00:00Z')], custom).reason).toBe('tarif solidaire, merci !')
    expect(subscriptionRenewalQuote(subscription, [], custom).reason).toBe('tarif normal')
  })

  it('compte les bornes de la période', () => {
    expect(subscriptionRenewalQuote(subscription, [subscription.dateStart], pricing).amount).toBe(10_000)
    expect(subscriptionRenewalQuote(subscription, [subscription.dateEnd], pricing).amount).toBe(10_000)
  })

  it('accepte les dates sérialisées et les Timestamp Firestore', () => {
    const serialized = { dateStart: '2026-01-10T00:00:00.000Z', dateEnd: '2027-01-10T00:00:00.000Z' }
    expect(subscriptionRenewalQuote(serialized, ['2026-03-01T00:00:00.000Z'], pricing).participated).toBe(true)
    const timestamp = (iso: string) => ({ toDate: () => new Date(iso) })
    expect(subscriptionRenewalQuote({ dateStart: timestamp('2026-01-10T00:00:00Z'), dateEnd: timestamp('2027-01-10T00:00:00Z') }, ['2026-03-01T00:00:00Z'], pricing).participated).toBe(true)
  })

  it('lit les dates de don enregistrées comme simples objets { seconds, nanoseconds }', () => {
    // Cas réel : don confirmé le 30/05/2026, saisi par un import.
    const don = { status: 'confirmed', contributionDate: { seconds: 1780099200, nanoseconds: 0 }, createdAt: { seconds: 1783163492, nanoseconds: 490000000 } }
    expect(contributionDate(don)?.toISOString()).toBe('2026-05-30T00:00:00.000Z')
    expect(contributionDate({ createdAt: { _seconds: 1783163492, _nanoseconds: 0 } })?.toISOString()).toBe('2026-07-04T11:11:32.000Z')
    expect(contributionDate({ contributionDate: { nanoseconds: 0 } })).toBeNull()
    const abonnement = { dateStart: { seconds: Date.parse('2025-12-29') / 1000, nanoseconds: 0 }, dateEnd: { seconds: Date.parse('2026-12-29') / 1000, nanoseconds: 0 } }
    expect(subscriptionRenewalQuote(abonnement, [contributionDate(don)!], pricing).amount).toBe(10_000)
  })
  it('sans date de début : l’année avant la fin ; sans abonnement : les 12 derniers mois', () => {
    const now = new Date('2026-12-29T12:00:00Z')
    expect(participationPeriod({ dateEnd: new Date('2027-01-10T00:00:00Z') }, now).start.toISOString()).toBe('2026-01-10T00:00:00.000Z')
    const none = participationPeriod(null, now)
    expect(none.end).toEqual(now)
    expect(none.start.toISOString()).toBe('2025-12-29T12:00:00.000Z')
  })
})

describe('tarifs enregistrés', () => {
  it('reprend les valeurs valides, sinon celles par défaut', () => {
    expect(parseSubscriptionPricing(undefined)).toEqual(DEFAULT_SUBSCRIPTION_PRICING)
    expect(DEFAULT_SUBSCRIPTION_PRICING).toMatchObject({ withCharity: 10_000, withoutCharity: 30_000 })
    expect(DEFAULT_SUBSCRIPTION_PRICING.withCharityText).toBe('tarif réduit : merci pour votre participation à une œuvre de charité pendant votre abonnement')
    expect(DEFAULT_SUBSCRIPTION_PRICING.withoutCharityText).toBe('tarif sans participation à une œuvre de charité pendant votre abonnement')
    expect(parseSubscriptionPricing({ withCharity: 12_000, withoutCharity: 'x' })).toEqual({ ...DEFAULT_SUBSCRIPTION_PRICING, withCharity: 12_000 })
    expect(parseSubscriptionPricing({ withCharity: -5, withoutCharity: 1.5 })).toEqual(DEFAULT_SUBSCRIPTION_PRICING)
  })

  it('reprend les textes enregistrés (sans espaces autour), sinon ceux par défaut', () => {
    expect(parseSubscriptionPricing({ withCharityText: '  tarif solidaire  ', withoutCharityText: 'tarif normal' })).toMatchObject({ withCharityText: 'tarif solidaire', withoutCharityText: 'tarif normal' })
    expect(parseSubscriptionPricing({ withCharityText: '   ', withoutCharityText: 'x'.repeat(301) })).toMatchObject({
      withCharityText: DEFAULT_SUBSCRIPTION_PRICING.withCharityText,
      withoutCharityText: DEFAULT_SUBSCRIPTION_PRICING.withoutCharityText,
    })
  })

  it('refuse les montants négatifs, décimaux ou démesurés, et les textes vides ou trop longs', () => {
    const ok = DEFAULT_SUBSCRIPTION_PRICING
    expect(subscriptionPricingError(ok)).toBeNull()
    expect(subscriptionPricingError({ ...ok, withCharity: -1 })).not.toBeNull()
    expect(subscriptionPricingError({ ...ok, withCharity: 10_000.5 })).not.toBeNull()
    expect(subscriptionPricingError({ ...ok, withoutCharity: 20_000_000 })).not.toBeNull()
    expect(subscriptionPricingError({ ...ok, withCharityText: ' ' })).toContain('deux textes')
    expect(subscriptionPricingError({ ...ok, withoutCharityText: 'x'.repeat(301) })).toContain('deux textes')
  })

  it('formate en FCFA avec des espaces ordinaires', () => {
    expect(formatFcfa(30_000)).toBe('30 000 FCFA')
    expect(formatFcfa(1_250_000)).toBe('1 250 000 FCFA')
  })

  it('un don sans statut (ancien) compte, un don en attente ou annulé non', () => {
    expect(isConfirmedContribution({})).toBe(true)
    expect(isConfirmedContribution({ status: 'confirmed' })).toBe(true)
    expect(isConfirmedContribution({ status: 'pending' })).toBe(false)
    expect(isConfirmedContribution({ status: 'canceled' })).toBe(false)
  })
})
