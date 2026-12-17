import { describe, expect, it } from 'vitest'
import type {
  CaisseImprevueDemand,
  CaisseSpecialeDemand,
  ContractCI,
  CreditContract,
  CreditDemand,
  Placement,
  PlacementDemand,
} from '@/types/types'
import {
  caisseImprevueContractTotals,
  caisseImprevueDemandTotals,
  caisseSpecialeContractTotals,
  caisseSpecialeDemandTotals,
  creditContractTotals,
  creditDemandTotals,
  formatTotalValue,
  placementDemandTotals,
  placementTotals,
  type SelectionTotal,
} from './selection-totals'

const NOW = new Date('2026-12-14T10:00:00')
const value = (totals: SelectionTotal[], label: string) => totals.find((t) => t.label === label)?.value
const labels = (totals: SelectionTotal[]) => totals.map((t) => t.label)

describe('formatTotalValue', () => {
  it('formate les francs, les comptes et les pourcentages', () => {
    expect(formatTotalValue({ value: 1250000 })).toMatch(/^1\s250\s000 FCFA$/)
    expect(formatTotalValue({ value: 3, unit: 'count' })).toBe('3')
    expect(formatTotalValue({ value: 66.6, unit: 'percent' })).toBe('67 %')
    expect(formatTotalValue({ value: Number.NaN })).toBe('0 FCFA')
  })
})

describe('creditContractTotals', () => {
  const contract = (over: Partial<CreditContract>) =>
    ({
      status: 'ACTIVE',
      amount: 100000,
      totalAmount: 120000,
      amountPaid: 20000,
      amountRemaining: 100000,
      monthlyPaymentAmount: 20000,
      ...over,
    }) as CreditContract

  it('somme capital, intérêts, remboursé et reste des contrats en cours', () => {
    const totals = creditContractTotals(
      [
        contract({}),
        contract({ status: 'CLOSED', amountPaid: 120000, amountRemaining: 0, monthlyPaymentAmount: 20000 }),
      ],
      NOW,
    )
    expect(value(totals, 'Capital prêté')).toBe(200000)
    expect(value(totals, 'Intérêts prévus')).toBe(40000)
    expect(value(totals, 'Déjà remboursé')).toBe(140000)
    expect(value(totals, 'Reste à recouvrer')).toBe(100000)
    expect(value(totals, 'Mensualités attendues')).toBe(20000)
    expect(Math.round(value(totals, 'Taux de recouvrement') ?? 0)).toBe(58)
  })

  it('ajoute le reste dû en retard et les pertes seulement quand il y en a', () => {
    const plain = creditContractTotals([contract({ nextDueAt: new Date('2026-12-20') })], NOW)
    expect(labels(plain).some((l) => l.startsWith('Reste dû en retard'))).toBe(false)
    expect(labels(plain).some((l) => l.startsWith('Pertes'))).toBe(false)

    const totals = creditContractTotals(
      [
        contract({ nextDueAt: new Date('2026-12-01'), amountRemaining: 70000 }),
        contract({
          status: 'WRITTEN_OFF',
          writeOff: { amountRemaining: 50000 } as CreditContract['writeOff'],
          writeOffRecoveries: [{ amount: 5000 }, { amount: 2500 }] as CreditContract['writeOffRecoveries'],
        }),
      ],
      NOW,
    )
    expect(value(totals, 'Reste dû en retard (1)')).toBe(70000)
    expect(value(totals, 'Pertes (1)')).toBe(50000)
    expect(value(totals, 'Récupéré sur pertes')).toBe(7500)
  })

  it('ne casse pas sur une liste vide', () => {
    expect(value(creditContractTotals([], NOW), 'Taux de recouvrement')).toBe(0)
  })

  it('ajoute la ligne Pénalités, juste après le reste à recouvrer, quand elles sont connues', () => {
    const list = [contract({ id: 'a' }), contract({ id: 'b', status: 'CLOSED' })]
    const penalties = new Map([['a', 12000], ['b', 3000]])

    const totals = creditContractTotals(list, NOW, undefined, (c) => penalties.get(c.id))
    expect(value(totals, 'Pénalités')).toBe(15000)
    expect(labels(totals).indexOf('Pénalités')).toBe(labels(totals).indexOf('Reste à recouvrer') + 1)

    // Sans pénalités, ou tant qu'un contrat n'est pas calculé : pas de ligne.
    expect(labels(creditContractTotals(list, NOW))).not.toContain('Pénalités')
    expect(labels(creditContractTotals(list, NOW, undefined, (c) => (c.id === 'a' ? 1 : undefined)))).not.toContain('Pénalités')
  })
})

describe('caisseSpecialeContractTotals', () => {
  it('calcule objectif, reste à verser et versements attendus des contrats en cours', () => {
    const totals = caisseSpecialeContractTotals([
      { status: 'ACTIVE', monthlyAmount: 10000, monthsPlanned: 12, nominalPaid: 30000, bonusAccrued: 500 },
      { status: 'LATE_NO_PENALTY', monthlyAmount: 5000, monthsPlanned: 10, nominalPaid: 10000, penaltiesTotal: 300 },
      { status: 'CLOSED', monthlyAmount: 10000, monthsPlanned: 2, nominalPaid: 20000 },
    ])
    expect(value(totals, 'Épargne encaissée')).toBe(60000)
    expect(value(totals, 'Objectif')).toBe(190000)
    expect(value(totals, 'Reste à verser')).toBe(90000 + 40000)
    expect(value(totals, 'Versements mensuels attendus')).toBe(15000)
    expect(value(totals, 'Bonus acquis')).toBe(500)
    expect(value(totals, 'Pénalités')).toBe(300)
    expect(value(totals, 'Épargne des contrats en retard (1)')).toBe(10000)
  })

  it('totalise les demandes par statut', () => {
    const demand = (status: string, monthlyAmount: number, monthsPlanned: number) =>
      ({ status, monthlyAmount, monthsPlanned }) as CaisseSpecialeDemand
    const totals = caisseSpecialeDemandTotals([demand('PENDING', 10000, 6), demand('APPROVED', 5000, 12)])
    expect(value(totals, 'Épargne visée')).toBe(120000)
    expect(value(totals, 'En attente (1)')).toBe(60000)
    expect(value(totals, 'Approuvé (1)')).toBe(60000)
  })
})

describe('caisseImprevueContractTotals', () => {
  const contract = (over: Partial<ContractCI>) =>
    ({
      id: 'c1',
      status: 'ACTIVE',
      totalMonthsPaid: 3,
      subscriptionCIAmountPerMonth: 10000,
      subscriptionCINominal: 120000,
      ...over,
    }) as ContractCI

  it('calcule cotisations, reste à cotiser et aides en cours', () => {
    const totals = caisseImprevueContractTotals(
      [contract({ currentSupportId: 's1' }), contract({ id: 'c2', status: 'FINISHED', totalMonthsPaid: 12 })],
      new Map([['c1', 45000]]),
    )
    expect(value(totals, 'Cotisations encaissées')).toBe(150000)
    expect(value(totals, 'Reste à cotiser')).toBe(90000)
    expect(value(totals, 'Cotisations mensuelles attendues')).toBe(10000)
    expect(value(totals, 'Contrats avec aide en cours')).toBe(1)
    expect(value(totals, 'Aides à rembourser')).toBe(45000)
  })

  it('affiche le retard quand les contrats portent leur résumé de retard', () => {
    const totals = caisseImprevueContractTotals([
      contract({ overdueSummary: { count: 2, totalDue: 20000, maxDaysLate: 40 } }),
    ])
    expect(value(totals, 'Montant en retard (1)')).toBe(20000)
    expect(value(totals, 'Retard maximal (jours)')).toBe(40)
  })

  it('totalise les demandes, réouvertes comprises dans l’attente', () => {
    const demand = (status: string) =>
      ({ status, subscriptionCIAmountPerMonth: 5000, subscriptionCINominal: 60000 }) as CaisseImprevueDemand
    const totals = caisseImprevueDemandTotals([demand('PENDING'), demand('REOPENED'), demand('CONVERTED')])
    expect(value(totals, 'En attente (2)')).toBe(10000)
    expect(value(totals, 'Nominal demandé')).toBe(180000)
  })
})

describe('placementTotals', () => {
  const placement = (over: Partial<Placement>) =>
    ({
      status: 'Active',
      amount: 1000000,
      rate: 2,
      periodMonths: 6,
      payoutMode: 'MonthlyCommission_CapitalEnd',
      ...over,
    }) as Placement

  it('calcule capital, commissions et échéances à 30 jours', () => {
    const totals = placementTotals(
      [
        placement({ endDate: new Date('2026-12-30'), nextCommissionDate: new Date('2026-12-20') }),
        placement({ status: 'Closed', capitalRepaidAmount: 1000000, payoutMode: 'CapitalPlusCommission_End' }),
      ],
      NOW,
    )
    expect(value(totals, 'Capital placé')).toBe(2000000)
    expect(value(totals, 'Commissions prévues')).toBe(240000)
    expect(value(totals, 'Total contractuel')).toBe(2240000)
    expect(value(totals, 'Capital à restituer')).toBe(1000000)
    expect(value(totals, 'Commissions mensuelles')).toBe(20000)
    expect(value(totals, 'Capital restitué')).toBe(1000000)
    expect(value(totals, 'Capital à rendre sous 30 j (1)')).toBe(1000000)
    expect(value(totals, 'Commissions sous 30 j (1)')).toBe(20000)
  })

  it('ignore les échéances au-delà de 30 jours ou déjà passées', () => {
    const totals = placementTotals(
      [placement({ endDate: new Date('2027-03-01'), nextCommissionDate: new Date('2026-12-01') })],
      NOW,
    )
    expect(labels(totals).some((l) => l.includes('sous 30 j'))).toBe(false)
  })

  it('totalise les demandes de placement', () => {
    const totals = placementDemandTotals([
      { status: 'PENDING', amount: 500000, rate: 2, periodMonths: 3 } as PlacementDemand,
    ])
    expect(value(totals, 'En attente (1)')).toBe(500000)
    expect(value(totals, 'Commissions demandées')).toBe(30000)
  })
})

describe('creditDemandTotals', () => {
  it('tolère les montants absents', () => {
    const totals = creditDemandTotals([
      { status: 'PENDING', amount: 200000, monthlyPaymentAmount: 40000 } as CreditDemand,
      { status: 'APPROVED' } as CreditDemand,
    ])
    expect(value(totals, 'Montant demandé')).toBe(200000)
    expect(value(totals, 'Approuvé (1)')).toBe(0)
    expect(value(totals, 'Mensualités demandées')).toBe(40000)
  })
})
