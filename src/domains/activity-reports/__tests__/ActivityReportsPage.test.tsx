import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActivityReport } from '../model'

const mock = vi.hoisted(() => ({ reports: [] as unknown[], superAdmin: false, save: vi.fn(), params: new URLSearchParams() }))
vi.mock('../hooks', () => ({
  useActivityReports: () => ({ data: mock.reports, isLoading: false, isError: false, isFetching: false, refetch: vi.fn() }),
  useSaveActivityReport: () => ({ mutateAsync: mock.save, isPending: false }),
}))
vi.mock('../pdf', () => ({ downloadActivityReportsPdf: vi.fn() }))
vi.mock('@/domains/auth/hooks/useAuth', () => ({ useAuth: () => ({ user: { uid: 'u1', email: 'awa@example.test' } }) }))
vi.mock('@/hooks/useMyAccess', () => ({ useMyAccess: () => ({ isSuperAdmin: mock.superAdmin, isLoading: false }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }), useSearchParams: () => mock.params }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { ActivityReportsPage } from '../components/ActivityReportsPage'

const report = (overrides: Partial<ActivityReport>): ActivityReport => ({
  id: 'u1_day_2026-12-18',
  authorId: 'u1',
  authorName: 'Awa Ndong',
  periodType: 'day',
  periodStart: '2026-12-18',
  periodEnd: '2026-12-18',
  sections: { done: 'Relances des retards.' },
  writtenOn: '2026-12-18',
  createdAt: new Date('2026-12-18T09:00:00+01:00'),
  updatedAt: new Date('2026-12-18T09:00:00+01:00'),
  editableUntil: new Date('2026-12-18T23:59:59.999+01:00'),
  ...overrides,
})

beforeEach(() => {
  vi.clearAllMocks()
  mock.superAdmin = false
  mock.params = new URLSearchParams()
  mock.save.mockResolvedValue({ created: true, report: report({}) })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-18T15:00:00+01:00'))
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('section Rapports d’activité', () => {
  it('montre au super administrateur les rapports de tous, avec auteur, recherche et rubriques', () => {
    mock.superAdmin = true
    mock.reports = [
      report({}),
      report({ id: 'u2_week_2026-12-07', authorId: 'u2', authorName: 'Jean Obiang', periodType: 'week', periodStart: '2026-12-07', periodEnd: '2026-12-13', sections: { done: 'Adhésions', recommendations: 'Ouvrir un guichet à Owendo' } }),
    ]
    render(<ActivityReportsPage />)
    expect(screen.getAllByTestId('activity-report')).toHaveLength(2)
    expect(screen.getByText(/Jean Obiang ·/)).toBeInTheDocument()
    expect(screen.getByText('2 rapports · 1 avec recommandations')).toBeInTheDocument()
    // Le super admin ne corrige pas les rapports des autres.
    const jean = screen.getAllByTestId('activity-report')[1]
    expect(within(jean).queryByRole('button', { name: /Corriger/ })).not.toBeInTheDocument()
  })

  it('laisse l’auteur corriger son rapport le jour même seulement', () => {
    mock.reports = [
      report({}),
      report({ id: 'u1_day_2026-12-17', periodStart: '2026-12-17', periodEnd: '2026-12-17', writtenOn: '2026-12-17', editableUntil: new Date('2026-12-17T23:59:59.999+01:00') }),
    ]
    render(<ActivityReportsPage />)
    const [today, yesterday] = screen.getAllByTestId('activity-report')
    expect(within(today).getByRole('button', { name: /Corriger/ })).toBeInTheDocument()
    expect(within(yesterday).queryByRole('button', { name: /Corriger/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/Awa Ndong ·/)).not.toBeInTheDocument()
  })

  it('rédige un rapport rubrique par rubrique', async () => {
    mock.reports = []
    render(<ActivityReportsPage />)
    fireEvent.click(screen.getByRole('button', { name: /Rédiger un rapport/ }))
    expect(screen.getByText('Vendredi 18/12/2026')).toBeInTheDocument()
    const send = screen.getByRole('button', { name: 'Envoyer le rapport' })
    expect(send).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Travail réalisé *'), { target: { value: '12 appels, 4 promesses.' } })
    fireEvent.change(screen.getByLabelText('Recommandations (facultatif)'), { target: { value: 'Relancer par SMS.' } })
    fireEvent.click(send)
    await waitFor(() =>
      expect(mock.save).toHaveBeenCalledWith({
        periodType: 'day',
        date: '2026-12-18',
        sections: { done: '12 appels, 4 promesses.', results: '', difficulties: '', recommendations: 'Relancer par SMS.', nextSteps: '' },
      }),
    )
  })

  it('ouvre directement le rapport d’une notification', () => {
    mock.superAdmin = true
    mock.params = new URLSearchParams({ rapport: 'u1_day_2026-12-18' })
    mock.reports = [report({}), report({ id: 'autre', authorId: 'u2', authorName: 'Jean' })]
    render(<ActivityReportsPage />)
    expect(screen.getAllByTestId('activity-report')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Voir tous les rapports' })).toBeInTheDocument()
  })
})
