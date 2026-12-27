/**
 * Tests d'intégration pour les statistiques des membres (V2)
 * 
 * Scénarios testés :
 * - INT-STATS-01 : Affichage des stats depuis useMembershipsListV2 (stats locales)
 * - INT-STATS-02 : Affichage correct de toutes les métriques (Total, Actifs, Expirés, Hommes, Femmes)
 * - INT-STATS-03 : Calcul correct des pourcentages
 * - INT-STATS-04 : Navigation carrousel des stats (précédent/suivant)
 * - INT-STATS-05 : Affichage avec stats vides (total = 0)
 * - INT-STATS-06 : useMembershipStats avec fetchGlobal (stats globales)
 * - INT-STATS-07 : Mise à jour des stats lors du changement de tab
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MembershipsListStats } from '@/domains/memberships/components/list/MembershipsListStats'
import { useMembershipStats } from '@/domains/memberships/hooks/useMembershipStats'
import { MembershipStatsService, type MembershipStatsV2 } from '@/domains/memberships/services/MembershipStatsService'
import type { PaginatedMembers, MemberWithSubscription } from '@/db/member.db'

// Mock Firebase
vi.mock('@/firebase/app', () => ({
  app: {},
}))

vi.mock('@/firebase/firestore', () => ({
  db: {},
  collection: vi.fn(() => ({})),
  query: vi.fn(() => ({})),
  where: vi.fn(() => ({})),
  orderBy: vi.fn(() => ({})),
  limit: vi.fn(() => ({})),
  getDocs: vi.fn(() => Promise.resolve({ docs: [], empty: true, size: 0 })),
  getCountFromServer: vi.fn(() => Promise.resolve({ data: () => ({ count: 0 }) })),
}))

// Mock useMembershipStats
vi.mock('@/domains/memberships/hooks/useMembershipStats')
const mockUseMembershipStats = vi.mocked(useMembershipStats)

// Mock MembersRepositoryV2
const mockGetAll = vi.fn()
vi.mock('@/domains/memberships/repositories/MembersRepositoryV2', () => ({
  MembersRepositoryV2: {
    getInstance: () => ({
      getAll: mockGetAll,
    }),
  },
}))

// Mock Next.js Image
vi.mock('next/image', () => ({
  default: ({ src, alt, ...props }: any) => <img src={src} alt={alt} {...props} />,
}))

// Mock recharts
vi.mock('recharts', () => ({
  PieChart: ({ children }: any) => <div data-testid="pie-chart">{children}</div>,
  Pie: ({ children }: any) => <div data-testid="pie">{children}</div>,
  Cell: ({ fill }: any) => <div data-testid="cell" style={{ fill }} />,
  ResponsiveContainer: ({ children }: any) => <div data-testid="responsive-container">{children}</div>,
}))

// Helper pour créer des stats de test
function createMockStats(overrides: Partial<MembershipStatsV2> = {}): MembershipStatsV2 {
  return {
    total: 100,
    active: 70,
    expired: 20,
    noSub: 10,
    activePercentage: 70,
    expiredPercentage: 20,
    noSubPercentage: 10,
    men: 60,
    women: 40,
    menPercentage: 60,
    womenPercentage: 40,
    ...overrides,
  }
}

// Helper pour créer un membre avec abonnement
function createMockMember(overrides: Partial<MemberWithSubscription> = {}): MemberWithSubscription {
  return {
    id: '1',
    firstName: 'Jean',
    lastName: 'Dupont',
    gender: 'Homme',
    isSubscriptionValid: true,
    lastSubscription: {
      id: 'sub1',
      userId: '1',
      dateStart: new Date(),
      dateEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      montant: 1000,
      currency: 'XOF',
      type: 'adherant',
      isValid: true,
    } as any,
    ...overrides,
  } as MemberWithSubscription
}

// Valeur d'une carte : le titre et le nombre sont deux <p> voisins. Les mêmes
// libellés et nombres reviennent dans les barres de répartition, d'où ce ciblage.
const cardValue = (title: string) =>
  screen
    .getAllByText(title, { selector: 'p' })
    .find((el) => el.nextElementSibling?.tagName === 'P')
    ?.nextElementSibling?.textContent

describe('Membership Stats - Tests d\'intégration', () => {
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
  })

  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )

  describe('INT-STATS-01: Affichage des stats depuis useMembershipsListV2', () => {
    it('devrait afficher toutes les métriques de base', async () => {
      render(<MembershipsListStats stats={createMockStats()} />, { wrapper })

      await waitFor(() => expect(cardValue('Total')).toBe('100'))
      expect(cardValue('Actifs')).toBe('70')
      expect(cardValue('Expirés')).toBe('20')
      expect(cardValue('Hommes')).toBe('60')
      expect(cardValue('Femmes')).toBe('40')
    })
  })

  describe('INT-STATS-02: Affichage correct de toutes les métriques', () => {
    it('devrait afficher Total, Actifs, Expirés, Hommes, Femmes avec leurs valeurs', async () => {
      const mockStats = createMockStats({ total: 250, active: 180, expired: 50, noSub: 20, men: 150, women: 100 })

      render(<MembershipsListStats stats={mockStats} />, { wrapper })

      await waitFor(() => expect(cardValue('Total')).toBe('250'))
      expect(cardValue('Actifs')).toBe('180')
      expect(cardValue('Expirés')).toBe('50')
      expect(cardValue('Hommes')).toBe('150')
      expect(cardValue('Femmes')).toBe('100')
    })
  })

  describe('INT-STATS-03: Calcul correct des pourcentages', () => {
    it('devrait afficher les pourcentages corrects pour chaque métrique', async () => {
      const mockStats = createMockStats({ total: 200, active: 120, expired: 60, noSub: 20, men: 100, women: 100 })

      render(<MembershipsListStats stats={mockStats} />, { wrapper })

      // Les barres de répartition décrivent chaque part en pourcentage du total.
      const bars = await screen.findAllByRole('img')
      const labels = bars.map((bar) => bar.getAttribute('aria-label'))
      expect(labels[0]).toContain('Actifs : 120 (60 %)')
      expect(labels[0]).toContain('Expirés : 60 (30 %)')
      expect(labels[0]).toContain('Sans abonnement : 20 (10 %)')
      expect(labels[1]).toContain('Hommes : 100 (50 %)')
      expect(labels[1]).toContain('Femmes : 100 (50 %)')
    })

    it('devrait gérer les cas où total = 0', async () => {
      const mockStats = createMockStats({
        total: 0,
        active: 0,
        expired: 0,
        noSub: 0,
        activePercentage: 0,
        expiredPercentage: 0,
        noSubPercentage: 0,
        men: 0,
        women: 0,
        menPercentage: 0,
        womenPercentage: 0,
      })

      render(<MembershipsListStats stats={mockStats} />, { wrapper })

      await waitFor(() => {
        // Vérifier que le composant s'affiche avec des valeurs à 0
        expect(screen.getByText(/TOTAL/i)).toBeInTheDocument()
        // Vérifier qu'il y a au moins une valeur 0 (il y en aura plusieurs)
        const zeroValues = screen.getAllByText('0')
        expect(zeroValues.length).toBeGreaterThanOrEqual(1)
      })
    })
  })

  describe('INT-STATS-04: Cartes et répartitions', () => {
    it('devrait afficher les répartitions par abonnement et par genre', async () => {
      render(<MembershipsListStats stats={createMockStats()} />, { wrapper })

      expect(await screen.findByText("Statut d'abonnement")).toBeInTheDocument()
      expect(screen.getByText('Répartition par genre')).toBeInTheDocument()
    })

    it('devrait permettre le drag/swipe sur mobile', async () => {
      const mockStats = createMockStats()

      const { container } = render(<MembershipsListStats stats={mockStats} />, { wrapper })

      await waitFor(() => {
        expect(screen.getByText(/TOTAL/i)).toBeInTheDocument()
      })

      // Trouver le conteneur du carrousel
      const carouselContainer = container.querySelector('.overflow-hidden')
      expect(carouselContainer).toBeInTheDocument()

      // Simuler un touch start
      if (carouselContainer) {
        fireEvent.touchStart(carouselContainer, {
          touches: [{ clientX: 100 }],
        })

        fireEvent.touchMove(carouselContainer, {
          touches: [{ clientX: 50 }],
        })

        fireEvent.touchEnd(carouselContainer)
      }
    })
  })

  describe('INT-STATS-05: Affichage avec stats vides', () => {
    it('devrait afficher 0 pour toutes les métriques quand total = 0', async () => {
      const mockStats = createMockStats({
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

      render(<MembershipsListStats stats={mockStats} />, { wrapper })

      await waitFor(() => {
        // Toutes les valeurs devraient être 0
        const zeroValues = screen.getAllByText('0')
        expect(zeroValues.length).toBeGreaterThanOrEqual(5) // Au moins 5 métriques à 0
      })
    })
  })

  describe('INT-STATS-06: useMembershipStats avec fetchGlobal', () => {
    it('devrait récupérer les stats globales depuis Firestore', async () => {
      const mockGlobalStats = createMockStats({
        total: 500,
        active: 350,
        expired: 100,
        noSub: 50,
      })

      // Le hook est mocké, donc on vérifie juste que les stats sont affichées
      mockUseMembershipStats.mockReturnValue({
        stats: mockGlobalStats,
        isLoading: false,
        isError: false,
        error: null,
        refetch: vi.fn(),
      })

      // Simuler l'utilisation du hook avec fetchGlobal
      const TestComponent = () => {
        const { stats } = useMembershipStats({ fetchGlobal: true })
        if (!stats) return <div>Loading...</div>
        return <MembershipsListStats stats={stats} />
      }

      render(<TestComponent />, { wrapper })

      await waitFor(() => {
        // Vérifier que le hook a été appelé avec fetchGlobal
        expect(mockUseMembershipStats).toHaveBeenCalledWith({ fetchGlobal: true })
        // Vérifier que les stats sont affichées
        expect(cardValue('Total')).toBe('500')
        expect(cardValue('Actifs')).toBe('350')
      })
    })

    it('devrait calculer les stats depuis les membres fournis', async () => {
      const mockMembers: MemberWithSubscription[] = [
        createMockMember({ id: '1', gender: 'Homme', isSubscriptionValid: true }),
        createMockMember({ id: '2', gender: 'Femme', isSubscriptionValid: true }),
        createMockMember({ id: '3', gender: 'Homme', isSubscriptionValid: false }),
        createMockMember({ id: '4', gender: 'Femme', lastSubscription: null, isSubscriptionValid: false }),
      ]

      const mockPaginatedMembers: PaginatedMembers = {
        data: mockMembers,
        pagination: {
          currentPage: 1,
          totalPages: 1,
          totalItems: 4,
          itemsPerPage: 10,
          hasNextPage: false,
          hasPrevPage: false,
          nextCursor: null,
          prevCursor: null,
        },
      }

      const calculatedStats = MembershipStatsService.calculateStats(mockPaginatedMembers)

      mockUseMembershipStats.mockReturnValue({
        stats: calculatedStats,
        isLoading: false,
        isError: false,
        error: null,
        refetch: vi.fn(),
      })

      const TestComponent = () => {
        const { stats } = useMembershipStats({ members: mockPaginatedMembers })
        if (!stats) return <div>Loading...</div>
        return <MembershipsListStats stats={stats} />
      }

      render(<TestComponent />, { wrapper })

      await waitFor(() => {
        expect(cardValue('Total')).toBe('4')
        expect(calculatedStats).not.toBeNull()
        expect(calculatedStats?.total).toBe(4)
        expect(calculatedStats?.men).toBe(2)
        expect(calculatedStats?.women).toBe(2)
      })
    })
  })

  describe('INT-STATS-07: Mise à jour des stats lors du changement de tab', () => {
    it('devrait mettre à jour les stats quand les données changent', async () => {
      const initialStats = createMockStats({ total: 100, active: 70 })
      const updatedStats = createMockStats({ total: 150, active: 120 })

      const { rerender } = render(<MembershipsListStats stats={initialStats} />, { wrapper })

      await waitFor(() => {
        expect(cardValue('Total')).toBe('100')
        expect(cardValue('Actifs')).toBe('70')
      })

      // Simuler un changement de tab qui met à jour les stats
      rerender(<MembershipsListStats stats={updatedStats} />)

      await waitFor(() => {
        expect(cardValue('Total')).toBe('150')
        expect(cardValue('Actifs')).toBe('120')
      })
    })
  })
})
