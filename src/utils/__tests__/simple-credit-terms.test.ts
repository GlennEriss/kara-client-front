import { describe, expect, it } from 'vitest'
import { simpleCreditTermsError, simpleCreditTotal } from '../simple-credit-terms'

const terms = (overrides = {}) => ({ amount: 100_000, interestRate: 5, duration: 3, totalAmount: 105_000, ...overrides })

describe('simpleCreditTotal', () => {
  it('ajoute un intérêt unique au montant prêté', () => {
    expect(simpleCreditTotal(100_000, 20)).toBe(120_000)
    expect(simpleCreditTotal(33_333, 5)).toBe(35_000)
  })
})

describe('simpleCreditTermsError', () => {
  it('accepte un crédit aide dans ses limites', () => {
    expect(simpleCreditTermsError('AIDE', terms())).toBeNull()
  })

  it('refuse un crédit aide au-delà de 5 %', () => {
    expect(simpleCreditTermsError('AIDE', terms({ interestRate: 6, totalAmount: 106_000 }))).toMatch('entre 0 et 5 %')
  })

  it('refuse un crédit aide de plus de 3 échéances, échéancier personnalisé compris', () => {
    expect(simpleCreditTermsError('AIDE', terms({ duration: 4 }))).toMatch('de 1 à 3 échéances')
    expect(simpleCreditTermsError('AIDE', terms({ duration: 2, customSchedule: [{ month: 1, amount: 50_000 }, { month: 4, amount: 55_000 }] }))).toMatch('de 1 à 3 échéances')
  })

  it('accepte un crédit fixe jusqu’à 14 mois et 50 %', () => {
    expect(simpleCreditTermsError('FIXE', terms({ interestRate: 50, duration: 14, totalAmount: 150_000 }))).toBeNull()
    expect(simpleCreditTermsError('FIXE', terms({ interestRate: 20, duration: 15, totalAmount: 120_000 }))).toMatch('de 1 à 14 échéances')
  })

  it('refuse un total qui ne correspond pas au montant plus l’intérêt', () => {
    expect(simpleCreditTermsError('FIXE', terms({ interestRate: 20, totalAmount: 100_000 }))).toMatch(/120\s000 FCFA/)
  })

  it('tolère un franc d’arrondi', () => {
    expect(simpleCreditTermsError('AIDE', terms({ amount: 33_333, totalAmount: 34_999 }))).toBeNull()
  })

  it('ne s’applique pas au crédit spécial', () => {
    expect(simpleCreditTermsError('SPECIALE', terms({ interestRate: 80, duration: 20, totalAmount: 1 }))).toBeNull()
  })
})
