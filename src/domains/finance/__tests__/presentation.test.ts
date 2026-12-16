import { describe, it, expect, vi } from 'vitest'
import {
  filterPresentedRows,
  summarizePresentedRows,
  financeTimeline,
  projectFinanceContract,
  presentedContracts,
} from '../server/presentation'
import type { FinanceServices } from '../server/services'
const row = (
  id: string,
  type = 'STANDARD',
  status = 'ACTIVE',
  paid = 10000,
) => ({
  id,
  status,
  memberName: 'André de test',
  createdAt: '2026-11-01T12:00:00Z',
  financeView: {
    type,
    paid,
    total: 100000,
    remaining: 100000 - paid,
    monthly: 10000,
    duration: 10,
    nextDueAt: '2026-11-20T12:00:00Z',
    overdue: status === 'OVERDUE',
    earlyWithdrawals: [],
    fixedPhase: false,
  },
})
describe('lecture financière pour les cartes natives', () => {
  it('conserve le périmètre du membre pour les listes et exports de contrats', () => {
    const rows = [
      { ...row('C1'), memberId: 'A' },
      { ...row('C2'), clientId: 'A' },
      { ...row('C3'), memberId: 'B' },
    ]
    expect(
      filterPresentedRows(rows, { memberId: 'A' }).map((r) => r.id),
    ).toEqual(['C1', 'C2'])
  })
  it('conserve les périodes du site et les coordonnées des versements réels dans l’échéancier', () => {
    const rows = financeTimeline(
      'caisse-speciale',
      {
        monthsPlanned: 2,
        monthlyAmount: 10000,
        contractStartAt: '2026-01-31',
        caisseType: 'STANDARD',
        status: 'ACTIVE',
      },
      [
        {
          id: 'P1',
          dueMonthIndex: 0,
          status: 'PAID',
          amount: 10000,
          paidAt: '2026-02-01T09:00:00Z',
          time: '10:00',
          mode: 'airtel_money',
          contribs: [
            {
              id: 'V1',
              amount: 10000,
              paidAt: '2026-02-01T09:00:00Z',
              time: '10:00',
              mode: 'airtel_money',
            },
          ],
        },
      ],
    )
    expect(rows[0].period).toEqual({
      startDate: '2026-01-31T00:00:00.000Z',
      endDate: '2026-02-27T00:00:00.000Z',
    })
    expect(rows[0].recordedPayments).toEqual([
      {
        id: 'V1',
        amount: 10000,
        date: '2026-02-01T09:00:00.000Z',
        time: '10:00',
        mode: 'airtel_money',
        withFees: null,
      },
    ])
    expect(rows[1].recordedPayments).toEqual([])
    expect(rows[1].period?.startDate).toBe('2026-02-28T00:00:00.000Z')
  })
  it('refuse une statistique tronquée si le plafond de lecture est dépassé', async () => {
    const services = {
      db: {
        collection: () => ({
          limit: () => ({ get: async () => ({ size: 5001 }) }),
        }),
      },
    } as unknown as FinanceServices
    await expect(
      presentedContracts(services, 'caisse-speciale', { limit: 25 }),
    ).rejects.toThrow('agrégation serveur')
  })
  it('limite les lectures liées aux contrats du membre et conserve les catégories globales', async () => {
    const docs = [
      { id: 'CI-A', data: () => ({ memberId: 'A', subscriptionCIID: 'C', subscriptionCILabel: 'Forfait C' }) },
      { id: 'CI-B', data: () => ({ memberId: 'B', subscriptionCIID: 'D', subscriptionCILabel: 'Forfait D' }) },
    ]
    const getMemberById = vi.fn().mockResolvedValue(null)
    const getPaymentsByContractId = vi.fn().mockResolvedValue([])
    const getEarlyRefundsByContractId = vi.fn().mockResolvedValue([])
    const services = {
      db: { collection: () => ({ limit: () => ({ get: async () => ({ size: docs.length, docs }) }) }) },
      members: { getMemberById },
      caisseImprevue: { getPaymentsByContractId },
      ciRefunds: { getEarlyRefundsByContractId },
    } as unknown as FinanceServices

    const result = await presentedContracts(services, 'caisse-imprevue', { memberId: 'A', limit: 25 })

    expect(result.items.map((item) => item.id)).toEqual(['CI-A'])
    expect(result.summary.total).toBe(1)
    expect(result.categories.map((category) => category.value)).toEqual(['C', 'D'])
    expect(getMemberById.mock.calls).toEqual([['A']])
    expect(getPaymentsByContractId.mock.calls).toEqual([['CI-A']])
    expect(getEarlyRefundsByContractId.mock.calls).toEqual([['CI-A']])
  })
  it('ne marque pas un crédit en attente comme en retard et somme ses pénalités réelles', async () => {
    const services = {
      creditSpeciale: {
        getPaymentsByCreditId: async () => [],
        getPenaltiesByCreditId: async () => [{ amount: 40 }, { amount: 10 }],
      },
    } as unknown as FinanceServices
    const contract = {
      id: 'C1',
      creditType: 'SPECIALE',
      status: 'PENDING',
      firstPaymentDate: '2026-01-01',
      createdAt: '2026-01-01',
      amount: 10000,
      monthlyPaymentAmount: 11000,
      totalAmount: 11000,
      amountPaid: 0,
      amountRemaining: 11000,
      duration: 1,
      interestRate: 10,
    }
    const presented = await projectFinanceContract(
      services,
      'credit-speciale',
      contract,
      new Date('2026-11-17T12:00:00Z'),
    )
    expect(presented.financeView).toMatchObject({
      overdue: false,
      penalties: 50,
    })
  })
  it('conserve le nominal du forfait CI même si les cotisations historiques divergent', async () => {
    const result = await projectFinanceContract(
      {} as FinanceServices,
      'caisse-imprevue',
      {
        id: 'ci',
        status: 'ACTIVE',
        paymentFrequency: 'MONTHLY',
        firstPaymentDate: '2026-05-20',
        subscriptionCIAmountPerMonth: 10000,
        subscriptionCIDuration: 5,
        subscriptionCINominal: 120000,
      },
      new Date('2026-11-18T12:00:00Z'),
      {
        payments: [
          {
            monthIndex: 0,
            accumulatedAmount: 10000,
            targetAmount: 10000,
            status: 'PAID',
          },
        ],
        refunds: [],
      },
    )
    expect(result.financeView).toMatchObject({
      total: 120000,
      paid: 10000,
      remaining: 110000,
      paidPeriods: 1,
    })
  })
  it('calcule les indicateurs sur tous les dossiers, au-delà de la première page', () => {
    const rows = Array.from({ length: 37 }, (_, i) => row(String(i)))
    expect(summarizePresentedRows(rows, 'caisse-speciale')).toMatchObject({
      total: 37,
      paid: 370000,
      distribution: [{ key: 'STANDARD', value: 37 }],
    })
  })
  it('crédit spécial : onglet « Hors partie fixe » et carte Actifs alignée sur l’onglet', () => {
    const credit = (id: string, status: string, fixedPhase = false) => ({
      ...row(id, 'SPECIALE', status),
      financeView: { ...row(id, 'SPECIALE', status).financeView, fixedPhase },
    })
    const rows = [
      credit('A', 'ACTIVE'),
      credit('B', 'PARTIAL'),
      credit('C', 'PARTIAL', true),
      credit('D', 'CLOSED'),
    ]
    expect(filterPresentedRows(rows, { tab: 'nonFixed' }).map((r) => r.id)).toEqual(['A', 'B'])
    expect(summarizePresentedRows(rows, 'credit-speciale').active).toBe(3)
  })
  it('onglet « Aide en cours » : contrats avec une aide non remboursée, clos compris', () => {
    const rows = [
      { ...row('A'), currentSupportId: 'S1' },
      { ...row('B', 'STANDARD', 'FINISHED'), currentSupportId: 'S2' },
      row('C'),
      { ...row('D'), currentSupportId: null },
    ]
    expect(filterPresentedRows(rows, { tab: 'support' }).map((r) => r.id)).toEqual(['A', 'B'])
  })
  it('conserve les variantes charitables dans l’onglet de famille et permet le type exact', () => {
    const rows = [row('A'), row('B', 'STANDARD_CHARITABLE'), row('C', 'LIBRE')]
    expect(
      filterPresentedRows(rows, { type: 'STANDARD_FAMILY' }).map((r) => r.id),
    ).toEqual(['A', 'B'])
    expect(
      filterPresentedRows(rows, { type: 'STANDARD' }).map((r) => r.id),
    ).toEqual(['A'])
  })
  it('distingue retards, clôtures CI et partie fixe sans confondre les statuts des modules', () => {
    const rows = [
      row('A', 'MONTHLY', 'FINISHED'),
      row('B', 'MONTHLY', 'CANCELED'),
      row('C', 'MONTHLY', 'ACTIVE'),
      row('D', 'SPECIALE', 'OVERDUE'),
    ]
    expect(
      filterPresentedRows(rows, { tab: 'closed' }).map((r) => r.id),
    ).toEqual(['A', 'B'])
    expect(
      filterPresentedRows(rows, { tab: 'overdue' }).map((r) => r.id),
    ).toEqual(['D'])
    expect(filterPresentedRows(rows, { tab: 'fixed' })).toEqual([])
  })
  it('croise recherche accentuée, montants et bornes de dates inclusives', () => {
    expect(
      filterPresentedRows([row('A')], {
        search: 'andre',
        paidMin: 10000,
        createdFrom: '2026-11-01',
        createdTo: '2026-11-01',
      }),
    ).toHaveLength(1)
    expect(filterPresentedRows([row('A')], { paidMin: 10001 })).toHaveLength(0)
  })
  it('affiche un paiement CI partiel et les mois non encore créés dans l’échéancier', () => {
    const result = financeTimeline(
      'caisse-imprevue',
      {
        status: 'ACTIVE',
        subscriptionCIDuration: 3,
        subscriptionCIAmountPerMonth: 10000,
        firstPaymentDate: '2026-10-31',
        paymentFrequency: 'MONTHLY',
      },
      [
        {
          id: 'p0',
          monthIndex: 0,
          accumulatedAmount: 5000,
          targetAmount: 10000,
          status: 'PARTIAL',
        },
      ],
      new Date('2026-11-17T12:00:00Z'),
    )
    expect(result).toHaveLength(3)
    expect(result[0]).toMatchObject({
      installmentNumber: 1,
      paidAmount: 5000,
      remainingAmount: 5000,
      status: 'OVERDUE',
      paymentId: 'p0',
    })
    expect(result[1]).toMatchObject({
      installmentNumber: 2,
      paidAmount: 0,
      status: 'DUE',
    })
    expect(result[1].dueDate?.slice(0, 10)).toBe('2026-11-30')
  })
})


it('compte les crédits spéciale non clos hors partie fixe, sans inclure les dossiers terminés',()=>{
 const rows=[['ACTIVE',false],['OVERDUE',true],['PARTIAL',false],['CLOSED',false],['DISCHARGED',false],['WRITTEN_OFF',false]].map(([status,fixed],i)=>({id:String(i),status,financeView:{fixedPhase:fixed}}))
 expect(summarizePresentedRows(rows as never,'credit-speciale')).toMatchObject({fixed:1,nonFixed:2})
})

it('compte le retard calculé et retire les statuts masqués de la répartition spéciale', () => {
  const rows = [
    { id: 'late', status: 'ACTIVE', financeView: { overdue: true } },
    { id: 'current', status: 'ACTIVE', financeView: { overdue: false } },
    { id: 'transformed', status: 'TRANSFORMED', financeView: {} },
    { id: 'discharged', status: 'DISCHARGED', financeView: {} },
  ]
  expect(summarizePresentedRows(rows, 'credit-speciale')).toMatchObject({
    overdue: 1,
    distribution: [{ key: 'OVERDUE', value: 1 }, { key: 'ACTIVE', value: 1 }],
  })
})

describe('onglets des caisses, alignés sur l’admin web', () => {
  const caisseRow = (id: string, status: string, overdueBand: 'J0_3' | 'J4_PLUS' | null = null) => {
    const base = row(id, 'STANDARD', status)
    return {
      ...base,
      financeView: { ...base.financeView, overdue: overdueBand !== null, overdueBand, isCaisse: true },
    }
  }

  it('« Actifs » retient les contrats de caisse en cours, sans brouillons ; les onglets de type gardent les brouillons', () => {
    const rows = [
      caisseRow('A', 'ACTIVE'),
      caisseRow('B', 'EARLY_REFUND_PENDING'),
      caisseRow('C', 'DRAFT'),
      caisseRow('D', 'CLOSED'),
      caisseRow('E', 'CANCELED'),
    ]
    expect(filterPresentedRows(rows, { tab: 'active' }).map((r) => r.id)).toEqual(['A', 'B'])
    expect(filterPresentedRows(rows, { tab: 'open' }).map((r) => r.id)).toEqual(['A', 'B', 'C'])
  })

  it('filtre l’onglet Retard par tranche', () => {
    const rows = [caisseRow('A', 'ACTIVE', 'J0_3'), caisseRow('B', 'LATE_WITH_PENALTY', 'J4_PLUS'), caisseRow('C', 'ACTIVE')]
    expect(filterPresentedRows(rows, { tab: 'overdue' }).map((r) => r.id)).toEqual(['A', 'B'])
    expect(filterPresentedRows(rows, { tab: 'overdue', overdueBand: 'J4_PLUS' }).map((r) => r.id)).toEqual(['B'])
  })

  it('compte une échéance dépassée comme un retard, même si le statut est resté Actif', async () => {
    const services = {
      csPayments: { listPayments: async () => [] },
      csRefunds: { listRefunds: async () => [] },
    } as unknown as FinanceServices
    const presented = await projectFinanceContract(
      services,
      'caisse-speciale',
      {
        id: 'CS1',
        status: 'ACTIVE',
        caisseType: 'STANDARD',
        monthlyAmount: 10000,
        monthsPlanned: 12,
        contractStartAt: '2026-01-10T00:00:00+01:00',
        nextDueAt: '2026-12-10T00:00:00+01:00',
        createdAt: '2026-01-01',
      },
      new Date('2026-12-16T12:00:00Z'),
    )
    expect(presented.financeView).toMatchObject({ overdue: true, overdueBand: 'J4_PLUS', isCaisse: true })
  })
})
