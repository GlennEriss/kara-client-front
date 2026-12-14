import { describe, expect, it, vi } from 'vitest'
import { CaisseContractsRepository } from './CaisseContractsRepository'

describe('Lecture complète des contrats de Caisse spéciale pour l’export', () => {
  it.each(['', 'membre'])('récupère tous les résultats, recherche « %s »', async (search) => {
    const documents = Array.from({ length: 13 }, (_, index) => ({
      id: `CS-TEST-${index + 1}`,
      data: () => ({ status: 'ACTIVE', createdAt: new Date(2026, 10, 1) }),
    }))
    const limit = vi.fn((size: number) => size)
    const firestore = {
      collection: () => 'caisseContracts',
      where: (...constraint: unknown[]) => constraint,
      orderBy: (...constraint: unknown[]) => constraint,
      fbLimit: limit,
      query: (_collection: string, ...constraints: unknown[]) => constraints,
      getDocs: async (constraints: unknown[]) => {
        const max = constraints.find((value): value is number => typeof value === 'number')
        return max === undefined ? documents : documents.slice(0, max)
      },
      getCountFromServer: async () => ({ data: () => ({ count: documents.length }) }),
    }
    const repository = new CaisseContractsRepository(
      firestore as unknown as ConstructorParameters<typeof CaisseContractsRepository>[0],
    )
    const firstPage = await repository.getContractsWithFilters({ search }, { limit: 12 })
    expect(firstPage.items).toHaveLength(12)

    limit.mockClear()
    const all = await repository.getContractsWithFilters({ search }, null)
    expect(all.items.map(row => row.id)).toEqual(documents.map(doc => doc.id))
    expect(all.nextCursor).toBeNull()
    expect(limit).not.toHaveBeenCalled()
  })
})
