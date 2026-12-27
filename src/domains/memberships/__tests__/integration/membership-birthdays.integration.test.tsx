/**
 * Tests d'intégration de la page Anniversaires
 *
 * La page regroupe les anniversaires par proximité :
 * - INT-BIRTHDAYS-01 : Aujourd'hui, Cette semaine, À venir ce mois-ci, Passés récemment
 * - INT-BIRTHDAYS-02 : les anniversaires hors de ces fenêtres ne sont pas affichés
 * - INT-BIRTHDAYS-03 : état vide quand aucun anniversaire n'est proche
 * - INT-BIRTHDAYS-04 : boutons d'export réservés à la permission birthdays.export
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BirthdaysPage } from '../../components/birthdays/BirthdaysPage'
import { createBirthdayFixture } from '../fixtures/birthday.fixture'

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
  getDocs: vi.fn(() => Promise.resolve({ docs: [], empty: true, size: 0 })),
  getCountFromServer: vi.fn(() => Promise.resolve({ data: () => ({ count: 0 }) })),
}))

// Mock next/image
vi.mock('next/image', () => ({
  default: ({ src, alt, ...props }: any) => <img src={src} alt={alt} {...props} />,
}))

// Mock BirthdaysRepository
const mockGetPaginated = vi.fn()
const mockGetByMonth = vi.fn()

vi.mock('../../repositories/BirthdaysRepository', () => ({
  BirthdaysRepository: {
    getInstance: vi.fn(() => ({
      getPaginated: mockGetPaginated,
      getByMonth: mockGetByMonth,
    })),
  },
}))

// Mock BirthdaysAlgoliaService
vi.mock('../../services/BirthdaysAlgoliaService', () => ({
  BirthdaysAlgoliaService: {
    search: vi.fn(),
    isAvailable: vi.fn(() => true),
  },
}))

// Mock sonner
vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}))

// Permissions : export autorisé par défaut
const access = vi.hoisted(() => ({ canExport: true }))
vi.mock('@/hooks/useMyAccess', () => ({
  useMyAccess: () => ({ can: (key: string) => key !== 'birthdays.export' || access.canExport, isSuperAdmin: true, isLoading: false }),
}))

// Mock next/navigation
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
  }),
  usePathname: () => '/memberships/birthdays',
  useSearchParams: () => new URLSearchParams(),
}))

describe('Anniversaires - Tests d\'intégration', () => {
  let queryClient: QueryClient

  beforeEach(() => {
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
    vi.clearAllMocks()
    access.canExport = true
  })

  const renderPage = (members: ReturnType<typeof createBirthdayFixture>[]) => {
    mockGetPaginated.mockResolvedValue({
      data: members,
      pagination: { currentPage: 1, totalPages: 1, totalItems: members.length, hasNextPage: false, hasPrevPage: false, itemsPerPage: 100000 },
    })
    return render(
      <QueryClientProvider client={queryClient}>
        <BirthdaysPage />
      </QueryClientProvider>,
    )
  }

  const member = (matricule: string, daysUntil: number) =>
    createBirthdayFixture({ id: matricule, matricule, firstName: `Prenom${matricule}`, lastName: 'Test', daysUntil })

  const section = (title: string) => screen.getByRole('heading', { level: 3, name: title }).closest('section') as HTMLElement

  it('INT-BIRTHDAYS-01: regroupe les anniversaires par proximité', async () => {
    renderPage([member('A', 0), member('B', 3), member('C', 15), member('D', 362)])

    await waitFor(() => expect(screen.getByRole('heading', { level: 3, name: "Aujourd'hui" })).toBeInTheDocument())

    expect(within(section("Aujourd'hui")).getByTestId('birthday-card-A')).toBeInTheDocument()
    expect(within(section('Cette semaine')).getByTestId('birthday-card-B')).toBeInTheDocument()
    expect(within(section('À venir ce mois-ci')).getByTestId('birthday-card-C')).toBeInTheDocument()
    expect(within(section('Passés récemment')).getByTestId('birthday-card-D')).toBeInTheDocument()
    expect(screen.getByText("1 anniversaire aujourd'hui 🎉")).toBeInTheDocument()
  })

  it('INT-BIRTHDAYS-02: ignore les anniversaires hors des fenêtres affichées', async () => {
    renderPage([member('B', 5), member('LOIN', 120)])

    await waitFor(() => expect(screen.getByTestId('birthday-card-B')).toBeInTheDocument())
    expect(screen.queryByTestId('birthday-card-LOIN')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 3, name: "Aujourd'hui" })).not.toBeInTheDocument()
    expect(screen.getByText('Les anniversaires à venir et récents')).toBeInTheDocument()
  })

  it("INT-BIRTHDAYS-03: affiche l'état vide quand aucun anniversaire n'est proche", async () => {
    renderPage([member('LOIN', 120)])

    await waitFor(() => expect(screen.getByText('Aucun anniversaire proche')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /Excel/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /PDF/ })).toBeDisabled()
  })

  it("INT-BIRTHDAYS-04: réserve les exports à la permission birthdays.export", async () => {
    renderPage([member('A', 0)])
    await waitFor(() => expect(screen.getByTestId('birthday-card-A')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /Excel/ })).toBeEnabled()
    expect(screen.getByRole('button', { name: /PDF/ })).toBeEnabled()
  })

  it("INT-BIRTHDAYS-05: masque les exports sans la permission", async () => {
    access.canExport = false
    renderPage([member('A', 0)])
    await waitFor(() => expect(screen.getByTestId('birthday-card-A')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /Excel/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /PDF/ })).not.toBeInTheDocument()
  })
})
