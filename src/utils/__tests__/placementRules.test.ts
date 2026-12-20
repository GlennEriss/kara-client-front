import { describe, expect, it } from 'vitest'
import {
  earlyExitSettlement,
  firstCommissionInputBounds,
  isPlacementOverdue,
  isPlacementTermReached,
  validateFirstCommissionDate,
} from '../placementRules'

// Dates de début lues comme « AAAA-MM-JJ » (minuit UTC), comme à la conversion.
const day = (value: string) => new Date(value)

describe('règles des placements', () => {
  describe('date de 1re commission', () => {
    const start = day('2026-01-31')

    it('accepte une date après le début et au plus tard un mois après', () => {
      expect(validateFirstCommissionDate(start, day('2026-02-01')).getTime()).toBe(day('2026-02-01').getTime())
      // 31 janvier + 1 mois = 28 février (dernier jour du mois).
      expect(validateFirstCommissionDate(start, day('2026-02-28')).getTime()).toBe(day('2026-02-28').getTime())
    })

    it('refuse le jour du début, une date antérieure ou trop tardive', () => {
      expect(() => validateFirstCommissionDate(start, day('2026-01-31'))).toThrow('après la date de début')
      expect(() => validateFirstCommissionDate(start, day('2026-01-15'))).toThrow('après la date de début')
      expect(() => validateFirstCommissionDate(start, day('2026-03-01'))).toThrow('au plus tard un mois')
      expect(() => validateFirstCommissionDate(start, 'pas une date')).toThrow('invalide')
    })

    it('propose les bornes du champ de saisie', () => {
      expect(firstCommissionInputBounds('2026-01-31')).toEqual({ value: '2026-02-28', min: '2026-02-01', max: '2026-02-28' })
      expect(firstCommissionInputBounds('2026-08-06')).toEqual({ value: '2026-09-06', min: '2026-08-07', max: '2026-09-06' })
      expect(firstCommissionInputBounds('')).toBeNull()
    })
  })

  describe('sortie anticipée', () => {
    const base = { amount: 1_000_000, rate: 5, startDate: day('2026-01-01'), createdAt: day('2026-01-01') }
    const commission = (id: string, due: string, status: 'Due' | 'Paid' | 'Canceled' = 'Due') => ({
      id,
      dueDate: day(due),
      status,
      amount: 50_000,
    })

    it('versements mensuels : capital + commissions échues non payées, sans commission en plus', () => {
      const commissions = [commission('c1', '2026-02-01', 'Paid'), commission('c2', '2026-03-01'), commission('c3', '2026-04-01')]
      expect(earlyExitSettlement({ ...base, payoutMode: 'MonthlyCommission_CapitalEnd' }, commissions, day('2026-03-01'))).toEqual({
        commissionDue: 50_000,
        payoutAmount: 1_050_000,
        settledCommissionIds: ['c2'],
      })
      // Aucune échue impayée : le capital seul.
      expect(
        earlyExitSettlement({ ...base, payoutMode: 'MonthlyCommission_CapitalEnd' }, commissions, day('2026-02-20')).payoutAmount
      ).toBe(1_000_000)
    })

    it('tout à la fin : une commission seulement après un mois complet', () => {
      const end = [commission('end', '2026-04-01')]
      const mode = { ...base, payoutMode: 'CapitalPlusCommission_End' as const }
      expect(earlyExitSettlement(mode, end, day('2026-01-25')).commissionDue).toBe(0)
      expect(earlyExitSettlement(mode, end, day('2026-03-20'))).toEqual({
        commissionDue: 50_000,
        payoutAmount: 1_050_000,
        settledCommissionIds: [],
      })
    })
  })

  it('terme atteint au jour de la date de fin', () => {
    const placement = { endDate: day('2026-04-01') }
    expect(isPlacementTermReached(placement, [], new Date('2026-03-31T12:00:00Z'))).toBe(false)
    expect(isPlacementTermReached(placement, [], new Date('2026-04-01T12:00:00Z'))).toBe(true)
  })

  it('retard calculé sur la plus ancienne commission due, même si l’indicateur enregistré est faux', () => {
    const now = new Date('2026-03-10T12:00:00Z')
    expect(isPlacementOverdue({ status: 'Active', nextCommissionDate: day('2026-03-01'), hasOverdueCommission: false }, now)).toBe(true)
    expect(isPlacementOverdue({ status: 'Active', nextCommissionDate: day('2026-03-10') }, now)).toBe(false)
    expect(isPlacementOverdue({ status: 'Closed', nextCommissionDate: day('2026-03-01') }, now)).toBe(false)
    // Document Firestore brut (Timestamp).
    expect(isPlacementOverdue({ status: 'Active', nextCommissionDate: { toDate: () => day('2026-02-01') } }, now)).toBe(true)
  })
})
