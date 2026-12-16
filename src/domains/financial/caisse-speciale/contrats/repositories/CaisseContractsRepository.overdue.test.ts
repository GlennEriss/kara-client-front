import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CaisseContractsRepository } from './CaisseContractsRepository'
import { caisseContractOverdueBand } from '../utils/overdue-band'

const now = new Date(2026, 11, 16, 15, 0)
const daysAgo = (days: number) => new Date(2026, 11, 16 - days, 9, 0)

describe('Tranche de retard d’un contrat de Caisse spéciale', () => {
  it('se calcule sur l’échéance dépassée, même si le statut enregistré est resté Actif', () => {
    expect(caisseContractOverdueBand({ status: 'ACTIVE', nextDueAt: daysAgo(2) }, now)).toBe('J0_3')
    expect(caisseContractOverdueBand({ status: 'ACTIVE', nextDueAt: daysAgo(3) }, now)).toBe('J0_3')
    expect(caisseContractOverdueBand({ status: 'ACTIVE', nextDueAt: daysAgo(4) }, now)).toBe('J4_PLUS')
    expect(caisseContractOverdueBand({ status: 'LATE_NO_PENALTY', nextDueAt: daysAgo(20) }, now)).toBe('J4_PLUS')
  })

  it('n’est pas en retard le jour de l’échéance ni avant', () => {
    expect(caisseContractOverdueBand({ status: 'ACTIVE', nextDueAt: daysAgo(0) }, now)).toBeNull()
    expect(caisseContractOverdueBand({ status: 'ACTIVE', nextDueAt: daysAgo(-5) }, now)).toBeNull()
  })

  it('reprend le statut de retard enregistré quand l’échéance ne dit rien', () => {
    expect(caisseContractOverdueBand({ status: 'LATE_NO_PENALTY', nextDueAt: undefined }, now)).toBe('J0_3')
    expect(caisseContractOverdueBand({ status: 'LATE_WITH_PENALTY', nextDueAt: daysAgo(-2) }, now)).toBe('J4_PLUS')
  })

  it('ignore les contrats clos ou en remboursement', () => {
    expect(caisseContractOverdueBand({ status: 'CLOSED', nextDueAt: daysAgo(30) }, now)).toBeNull()
    expect(caisseContractOverdueBand({ status: 'EARLY_REFUND_PENDING', nextDueAt: daysAgo(30) }, now)).toBeNull()
  })

  it('ne modifie pas la date d’échéance du contrat', () => {
    const nextDueAt = daysAgo(5)
    const before = nextDueAt.getTime()
    caisseContractOverdueBand({ status: 'ACTIVE', nextDueAt }, now)
    expect(nextDueAt.getTime()).toBe(before)
  })
})

describe('Onglet Retard de la Caisse spéciale', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
  })
  afterEach(() => vi.useRealTimers())

  const contracts = [
    { id: 'A', status: 'ACTIVE', nextDueAt: daysAgo(2) },
    { id: 'B', status: 'ACTIVE', nextDueAt: daysAgo(8) },
    { id: 'C', status: 'LATE_NO_PENALTY', nextDueAt: daysAgo(1) },
    { id: 'D', status: 'LATE_WITH_PENALTY', nextDueAt: daysAgo(6) },
    { id: 'E', status: 'ACTIVE', nextDueAt: daysAgo(-3) },
  ]
  const repository = () => {
    const firestore = {
      collection: () => 'caisseContracts',
      where: (...constraint: unknown[]) => constraint,
      orderBy: (...constraint: unknown[]) => constraint,
      fbLimit: (size: number) => size,
      query: (_collection: string, ...constraints: unknown[]) => constraints,
      getDocs: async () =>
        contracts.map(({ id, ...data }) => ({ id, data: () => ({ ...data, createdAt: new Date(2026, 0, 1) }) })),
      getCountFromServer: async () => ({ data: () => ({ count: contracts.length }) }),
    }
    return new CaisseContractsRepository(
      firestore as unknown as ConstructorParameters<typeof CaisseContractsRepository>[0],
    )
  }

  it.each([
    ['all', ['A', 'B', 'C', 'D']],
    ['J0_3', ['A', 'C']],
    ['J4_PLUS', ['B', 'D']],
  ] as const)('tranche %s', async (overdueBand, expected) => {
    const page = await repository().getContractsWithFilters({ overdueOnly: true, overdueBand }, null)
    expect(page.items.map((c) => c.id)).toEqual(expected)
  })
})

describe('Onglet Actifs de la Caisse spéciale', () => {
  it('compte comme la carte Actifs : contrats en cours, sans les brouillons ni les clos', async () => {
    const constraints: unknown[][] = []
    const firestore = {
      collection: () => 'caisseContracts',
      where: (...constraint: unknown[]) => constraint,
      orderBy: (...constraint: unknown[]) => constraint,
      fbLimit: (size: number) => size,
      query: (_collection: string, ...parts: unknown[]) => {
        constraints.push(parts)
        return parts
      },
      getDocs: async () => [],
      getCountFromServer: async () => ({ data: () => ({ count: 0 }) }),
    }
    const repository = new CaisseContractsRepository(
      firestore as unknown as ConstructorParameters<typeof CaisseContractsRepository>[0],
    )
    await repository.getContractsWithFilters({ status: 'RUNNING' as never }, null)
    const statusFilter = constraints[0].find(
      (part) => Array.isArray(part) && part[0] === 'status',
    ) as [string, string, string[]]
    expect(statusFilter[1]).toBe('in')
    expect(statusFilter[2]).toContain('ACTIVE')
    expect(statusFilter[2]).toContain('EARLY_REFUND_PENDING')
    expect(statusFilter[2]).not.toContain('DRAFT')
    expect(statusFilter[2]).not.toContain('CLOSED')
  })
})
