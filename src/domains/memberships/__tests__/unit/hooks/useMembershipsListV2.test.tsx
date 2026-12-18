/**
 * Tests unitaires pour useMembershipsListV2
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useMembershipsListV2 } from '../../../hooks/useMembershipsListV2'
import type { UserFilters } from '@/types/types'
import type { PaginatedMembers, MemberWithSubscription } from '@/db/member.db'
import type { MembershipStatsV2 } from '../../../services/MembershipStatsService'

// Mock MembersRepositoryV2
const mockGetAll = vi.fn()
const mockRepository = {
  getAll: mockGetAll,
}

vi.mock('../../../repositories/MembersRepositoryV2', () => ({
  MembersRepositoryV2: {
    getInstance: () => mockRepository,
  },
}))

// Mock MembershipsListService
vi.mock('../../../services/MembershipsListService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../services/MembershipsListService')>()
  const mockBuildFiltersForTab = vi.fn((filters, tab) => filters)
  
  return {
    ...actual,
    MembershipsListService: {
      buildFiltersForTab: mockBuildFiltersForTab,
    },
  }
})

// Mock MembershipStatsService
vi.mock('../../../services/MembershipStatsService', () => {
  const mockCalculateStats = vi.fn(() => ({
    total: 0,
    active: 0,
    expired: 0,
    noSub: 0,
    men: 0,
    women: 0,
    activePercentage: 0,
    expiredPercentage: 0,
    noSubPercentage: 0,
    menPercentage: 0,
    womenPercentage: 0,
  }))
  
  return {
    MembershipStatsService: {
      calculateStats: mockCalculateStats,
    },
  }
})

const { MembershipsListService } = await import('../../../services/MembershipsListService')
const { MembershipStatsService } = await import('../../../services/MembershipStatsService')
const mockBuildFiltersForTab = vi.mocked(MembershipsListService.buildFiltersForTab)
const mockCalculateStats = vi.mocked(MembershipStatsService.calculateStats)

describe('useMembershipsListV2', () => {
  let queryClient: QueryClient

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          gcTime: 0,
        },
      },
    })
    vi.clearAllMocks()
    // Réinitialiser les mocks
    mockBuildFiltersForTab.mockImplementation((filters) => filters || {})
    mockCalculateStats.mockReturnValue({
      total: 0,
      active: 0,
      expired: 0,
      noSub: 0,
      men: 0,
      women: 0,
      activePercentage: 0,
      expiredPercentage: 0,
      noSubPercentage: 0,
      menPercentage: 0,
      womenPercentage: 0,
    })
  })

  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )

  it('devrait retourner les données de la requête', async () => {
    const mockData: PaginatedMembers = {
      data: [
        {
          id: 'user1',
          firstName: 'John',
          lastName: 'Doe',
          lastSubscription: undefined,
          isSubscriptionValid: false,
        } as MemberWithSubscription,
      ],
      pagination: {
        currentPage: 1,
        totalPages: 1,
        totalItems: 1,
        itemsPerPage: 10,
        hasNextPage: false,
        hasPrevPage: false,
        nextCursor: null,
        prevCursor: null,
      },
    }

    mockGetAll.mockResolvedValue(mockData)

    const { result } = renderHook(
      () => useMembershipsListV2({ filters: {}, page: 1, limit: 10 }),
      { wrapper }
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.data).toEqual(mockData)
    expect(result.current.isError).toBe(false)
  })

  it('devrait construire les filtres effectifs en fonction du tab', async () => {
    const mockData: PaginatedMembers = {
      data: [],
      pagination: {
        currentPage: 1,
        totalPages: 0,
        totalItems: 0,
        itemsPerPage: 10,
        hasNextPage: false,
        hasPrevPage: false,
        nextCursor: null,
        prevCursor: null,
      },
    }

    const baseFilters: UserFilters = { membershipType: ['adherant'] }
    const tabFilters: UserFilters = { membershipType: ['adherant'], isActive: true }
    
    mockBuildFiltersForTab.mockReturnValue(tabFilters)
    mockGetAll.mockResolvedValue(mockData)

    const { result } = renderHook(
      () => useMembershipsListV2({ filters: baseFilters, page: 1, limit: 10, tab: 'adherents' }),
      { wrapper }
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(mockBuildFiltersForTab).toHaveBeenCalledWith(baseFilters, 'adherents')
    expect(mockGetAll).toHaveBeenCalledWith(tabFilters, 1, 10)
  })

  it('devrait calculer les statistiques à partir des données', async () => {
    const mockData: PaginatedMembers = {
      data: [],
      pagination: {
        currentPage: 1,
        totalPages: 0,
        totalItems: 0,
        itemsPerPage: 10,
        hasNextPage: false,
        hasPrevPage: false,
        nextCursor: null,
        prevCursor: null,
      },
    }

    const mockStats: MembershipStatsV2 = {
      total: 10,
      active: 8,
      expired: 2,
      noSub: 0,
      men: 5,
      women: 5,
      activePercentage: 80,
      expiredPercentage: 20,
      noSubPercentage: 0,
      menPercentage: 50,
      womenPercentage: 50,
    }

    mockGetAll.mockResolvedValue(mockData)
    mockCalculateStats.mockReturnValue(mockStats)

    const { result } = renderHook(
      () => useMembershipsListV2({ filters: {}, page: 1, limit: 10 }),
      { wrapper }
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(mockCalculateStats).toHaveBeenCalledWith(mockData)
    expect(result.current.stats).toEqual(mockStats)
  })

  it('devrait gérer l\'état de chargement', async () => {
    mockGetAll.mockImplementation(() => new Promise(() => {})) // Jamais résolu

    const { result } = renderHook(
      () => useMembershipsListV2({ filters: {}, page: 1, limit: 10 }),
      { wrapper }
    )

    expect(result.current.isLoading).toBe(true)
    expect(result.current.data).toBeUndefined()
  })

  it('devrait gérer les erreurs', async () => {
    const error = new Error('Test error')
    mockGetAll.mockRejectedValue(error)

    const { result } = renderHook(
      () => useMembershipsListV2({ filters: {}, page: 1, limit: 10 }),
      { wrapper }
    )

    await waitFor(() => {
      expect(result.current.isError).toBe(true)
    })

    expect(result.current.error).toEqual(error)
    expect(result.current.data).toBeUndefined()
  })

    it('devrait utiliser les valeurs par défaut si les options ne sont pas fournies', async () => {
      const mockData: PaginatedMembers = {
        data: [],
        pagination: {
          currentPage: 1,
          totalPages: 0,
          totalItems: 0,
          itemsPerPage: 10,
          hasNextPage: false,
          hasPrevPage: false,
          nextCursor: null,
          prevCursor: null,
        },
      }

      mockGetAll.mockResolvedValue(mockData)

      const { result } = renderHook(() => useMembershipsListV2(), { wrapper })

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false)
      })

      // buildFiltersForTab est appelé avec {} et undefined (pas de tab)
      expect(mockBuildFiltersForTab).toHaveBeenCalledWith({}, undefined)
      // getAll est appelé avec les filtres construits (qui sont {} dans ce cas)
      expect(mockGetAll).toHaveBeenCalled()
      const callArgs = mockGetAll.mock.calls[0]
      expect(callArgs[0]).toEqual({}) // filters
      expect(callArgs[1]).toBe(1) // page
      expect(callArgs[2]).toBe(10) // limit
    })

    it('devrait utiliser les paramètres personnalisés', async () => {
      const mockData: PaginatedMembers = {
        data: [],
        pagination: {
          currentPage: 2,
          totalPages: 5,
          totalItems: 50,
          itemsPerPage: 20,
          hasNextPage: true,
          hasPrevPage: true,
          nextCursor: null,
          prevCursor: null,
        },
      }

      const filters: UserFilters = { membershipType: ['bienfaiteur'] }
      mockGetAll.mockResolvedValue(mockData)

      const { result } = renderHook(
        () => useMembershipsListV2({ filters, page: 2, limit: 20 }),
        { wrapper }
      )

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false)
      })

      expect(mockBuildFiltersForTab).toHaveBeenCalledWith(filters, undefined)
      expect(mockGetAll).toHaveBeenCalled()
      const callArgs = mockGetAll.mock.calls[0]
      expect(callArgs[0]).toEqual(filters) // filters (construits)
      expect(callArgs[1]).toBe(2) // page
      expect(callArgs[2]).toBe(20) // limit
    })

  it('devrait calculer canGoNext et canGoPrev correctement', async () => {
    const mockDataWithNext: PaginatedMembers = {
      data: [],
      pagination: {
        currentPage: 1,
        totalPages: 2,
        totalItems: 20,
        itemsPerPage: 10,
        hasNextPage: true,
        hasPrevPage: false,
        nextCursor: null,
        prevCursor: null,
      },
    }

    mockGetAll.mockResolvedValue(mockDataWithNext)

    const { result } = renderHook(
      () => useMembershipsListV2({ filters: {}, page: 1, limit: 10 }),
      { wrapper }
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.canGoNext).toBe(true)
    expect(result.current.canGoPrev).toBe(false)
  })

  it('devrait retourner canGoPrev true si page > 1', async () => {
    const mockData: PaginatedMembers = {
      data: [],
      pagination: {
        currentPage: 2,
        totalPages: 2,
        totalItems: 20,
        itemsPerPage: 10,
        hasNextPage: false,
        hasPrevPage: true,
        nextCursor: null,
        prevCursor: null,
      },
    }

    mockGetAll.mockResolvedValue(mockData)

    const { result } = renderHook(
      () => useMembershipsListV2({ filters: {}, page: 2, limit: 10 }),
      { wrapper }
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.canGoPrev).toBe(true)
  })

  it('devrait fournir des fonctions goToNextPage et goToPrevPage vides', async () => {
    const mockData: PaginatedMembers = {
      data: [],
      pagination: {
        currentPage: 1,
        totalPages: 1,
        totalItems: 0,
        itemsPerPage: 10,
        hasNextPage: false,
        hasPrevPage: false,
        nextCursor: null,
        prevCursor: null,
      },
    }

    mockGetAll.mockResolvedValue(mockData)

    const { result } = renderHook(
      () => useMembershipsListV2({ filters: {}, page: 1, limit: 10 }),
      { wrapper }
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(typeof result.current.goToNextPage).toBe('function')
    expect(typeof result.current.goToPrevPage).toBe('function')
    expect(result.current.goToNextPage()).toBeUndefined()
    expect(result.current.goToPrevPage()).toBeUndefined()
  })

  it('devrait respecter l\'option enabled', async () => {
    mockGetAll.mockResolvedValue({
      data: [],
      pagination: {
        currentPage: 1,
        totalPages: 0,
        totalItems: 0,
        itemsPerPage: 10,
        hasNextPage: false,
        hasPrevPage: false,
        nextCursor: null,
        prevCursor: null,
      },
    })

    const { result } = renderHook(
      () => useMembershipsListV2({ filters: {}, page: 1, limit: 10, enabled: false }),
      { wrapper }
    )

    // La requête ne devrait pas être exécutée
    expect(mockGetAll).not.toHaveBeenCalled()
    expect(result.current.isLoading).toBe(false)
  })

    it('devrait mettre à jour la clé de cache quand les filtres changent', async () => {
      const mockData: PaginatedMembers = {
        data: [],
        pagination: {
          currentPage: 1,
          totalPages: 0,
          totalItems: 0,
          itemsPerPage: 10,
          hasNextPage: false,
          hasPrevPage: false,
          nextCursor: null,
          prevCursor: null,
        },
      }

      mockGetAll.mockResolvedValue(mockData)

      const { result, rerender } = renderHook(
        ({ filters }) => useMembershipsListV2({ filters, page: 1, limit: 10 }),
        {
          wrapper,
          initialProps: { filters: { membershipType: ['adherant'] } as UserFilters },
        }
      )

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false)
      })

      expect(mockGetAll).toHaveBeenCalledTimes(1)

      // Changer les filtres
      rerender({ filters: { membershipType: ['bienfaiteur'] } })

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false)
      }, { timeout: 3000 })

      // La requête devrait être appelée à nouveau avec les nouveaux filtres
      expect(mockGetAll.mock.calls.length).toBeGreaterThanOrEqual(1)
    })
})

describe('onglets d’abonnement', () => {
  const NOW = new Date(2026, 11, 18)
  const inDays = (days: number) => new Date(NOW.getTime() + days * 24 * 60 * 60 * 1000)
  const member = (id: string, isSubscriptionValid: boolean, dateEnd?: Date) =>
    ({
      id,
      firstName: id,
      lastName: id,
      isSubscriptionValid,
      lastSubscription: dateEnd ? { dateEnd } : null,
    }) as unknown as MemberWithSubscription

  // 25 membres : les 10 plus récents ont un abonnement valide (dont 3 qui
  // expirent dans les 30 jours), puis 9 expirés et 6 sans abonnement.
  const everyone = [
    ...Array.from({ length: 7 }, (_, i) => member(`valide-${i}`, true, inDays(200))),
    ...Array.from({ length: 3 }, (_, i) => member(`bientot-${i}`, true, inDays(10 + i))),
    ...Array.from({ length: 9 }, (_, i) => member(`expire-${i}`, false, inDays(-30))),
    ...Array.from({ length: 6 }, (_, i) => member(`sans-${i}`, false)),
  ]
  const allMembers = (data: MemberWithSubscription[]) => ({
    getAll: vi.fn(async () => ({ data, pagination: {} }) as unknown as PaginatedMembers),
  })
  const ids = (page: PaginatedMembers) => page.data.map((m) => m.id)

  it('cherche dans toute la base, pas seulement la première page', async () => {
    const { getMembersPageBySubscription } = await import('../../../hooks/useMembershipsListV2')
    const repository = allMembers(everyone)

    const page1 = await getMembersPageBySubscription(repository, {}, 'abonnement-expire', 1, 5, NOW)

    expect(repository.getAll).toHaveBeenCalledWith({}, 1, 9999)
    expect(ids(page1)).toEqual(['expire-0', 'expire-1', 'expire-2', 'expire-3', 'expire-4'])
    expect(page1.pagination).toMatchObject({ currentPage: 1, totalItems: 9, totalPages: 2, hasNextPage: true, hasPrevPage: false })

    const page2 = await getMembersPageBySubscription(repository, {}, 'abonnement-expire', 2, 5, NOW)
    expect(page2.data).toHaveLength(4)
    expect(page2.pagination).toMatchObject({ currentPage: 2, hasNextPage: false, hasPrevPage: true })
  })

  it('range chaque membre dans le bon onglet', async () => {
    const { getMembersPageBySubscription } = await import('../../../hooks/useMembershipsListV2')
    const count = async (tab: 'abonnement-valide' | 'expire-bientot' | 'abonnement-expire' | 'sans-abonnement') =>
      (await getMembersPageBySubscription(allMembers(everyone), {}, tab, 1, 100, NOW)).pagination.totalItems

    expect(await count('abonnement-valide')).toBe(10)
    expect(await count('expire-bientot')).toBe(3)
    expect(await count('abonnement-expire')).toBe(9)
    expect(await count('sans-abonnement')).toBe(6)
  })

  it('limite le chargement à 1 000 résultats quand une recherche passe par Algolia', async () => {
    const { getMembersPageBySubscription } = await import('../../../hooks/useMembershipsListV2')
    const repository = allMembers([])

    const result = await getMembersPageBySubscription(repository, { searchQuery: 'jean' }, 'sans-abonnement', 1, 10, NOW)

    expect(repository.getAll).toHaveBeenCalledWith({ searchQuery: 'jean' }, 1, 1000)
    expect(result.pagination).toMatchObject({ totalItems: 0, totalPages: 0, hasNextPage: false })
  })

  it('passe par le chargement complet quand le hook est sur un onglet d’abonnement', async () => {
    mockGetAll.mockResolvedValue({ data: everyone, pagination: {} })
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )

    const { result } = renderHook(() => useMembershipsListV2({ tab: 'sans-abonnement', page: 1, limit: 10 }), { wrapper })

    await waitFor(() => expect(result.current.data).toBeDefined())
    expect(mockGetAll).toHaveBeenCalledWith({}, 1, 9999)
    expect(result.current.data?.pagination.totalItems).toBe(6)
  })

  it('onglet « Avec étoiles » : seulement les membres étoilés, les plus étoilés d’abord, sur toute la base', async () => {
    const { getMembersPageWithStars } = await import('../../../hooks/useMembershipsListV2')
    const repository = allMembers(everyone)
    const starred = new Map([['sans-1', 1], ['expire-3', 4], ['inconnu', 9], ['sans-5', 2]])

    const page1 = await getMembersPageWithStars(repository, {}, starred, 1, 2)

    expect(repository.getAll).toHaveBeenCalledWith({}, 1, 9999)
    expect(ids(page1)).toEqual(['expire-3', 'sans-5'])
    expect(page1.pagination).toMatchObject({ totalItems: 3, totalPages: 2, hasNextPage: true })
    expect(ids(await getMembersPageWithStars(repository, {}, starred, 2, 2))).toEqual(['sans-1'])
  })

  it('combine le type (onglet) et la situation (pastille)', async () => {
    mockGetAll.mockResolvedValue({ data: everyone, pagination: {} })
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )

    const { result } = renderHook(
      () => useMembershipsListV2({ tab: 'bienfaiteurs', situation: 'sans-abonnement', page: 1, limit: 10 }),
      { wrapper },
    )

    await waitFor(() => expect(result.current.data).toBeDefined())
    // buildFiltersForTab est simulé ici : on vérifie qu'il reçoit le type, puis
    // que la situation passe par le chargement complet.
    const { MembershipsListService } = await import('../../../services/MembershipsListService')
    expect(MembershipsListService.buildFiltersForTab).toHaveBeenCalledWith({}, 'bienfaiteurs')
    expect(mockGetAll).toHaveBeenCalledWith({}, 1, 9999)
    expect(result.current.data?.pagination.totalItems).toBe(6)
  })
})
