import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { MemberWithSubscription } from '@/db/member.db'

const record = vi.fn()
const log = vi.fn()
const toastError = vi.fn()
vi.mock('../service', () => ({
  recordSubscriptionReminder: (input: unknown) => record(input),
  listRecentSubscriptionReminders: vi.fn().mockResolvedValue([]),
}))
vi.mock('@/domains/auth/hooks/useAuth', () => ({ useAuth: () => ({ user: { uid: 'admin-1', displayName: 'Marie', email: 'm@x' } }) }))
vi.mock('@/hooks/useAuditLog', () => ({ useAuditLogger: () => ({ log }) }))
vi.mock('@/domains/messaging/hooks/useMessageTemplates', () => ({
  useRenderMessageTemplate: () => (key: string, vars: Record<string, string>) => `${key}:${vars.nom}:${vars.montant}`,
}))
vi.mock('sonner', () => ({ toast: { error: (msg: string) => toastError(msg) } }))
const quote = vi.fn()
vi.mock('../../subscription-pricing/hooks', () => ({ useSubscriptionRenewalQuote: () => ({ quoteFor: (m: unknown) => quote(m) }) }))

import { useSendSubscriptionReminder } from '../hooks'

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
}

function member(contacts: string[]): MemberWithSubscription {
  const end = new Date()
  end.setDate(end.getDate() + 5)
  return {
    id: 'm1', matricule: 'M1', firstName: 'Awa', lastName: 'ONDO', contacts, isActive: true,
    lastSubscription: { id: 's', userId: 'm1', dateStart: new Date(), dateEnd: end } as MemberWithSubscription['lastSubscription'],
    isSubscriptionValid: true,
  } as MemberWithSubscription
}

describe('useSendSubscriptionReminder', () => {
  beforeEach(() => {
    record.mockReset().mockResolvedValue('r1')
    log.mockReset()
    toastError.mockReset()
    quote.mockReset().mockReturnValue({ amount: 10_000, participated: true, amountLabel: '10 000 FCFA', reason: 'réduit' })
    vi.spyOn(window, 'open').mockImplementation(() => null)
  })

  it('ouvre WhatsApp, enregistre la relance et la journalise', async () => {
    const { result } = renderHook(() => useSendSubscriptionReminder(), { wrapper })
    act(() => {
      expect(result.current.remind(member(['066 12 34 56']))).toBe(true)
    })
    const url = vi.mocked(window.open).mock.calls[0][0] as string
    expect(url).toContain('24166123456')
    expect(decodeURIComponent(url)).toContain('subscriptionExpiring:Awa ONDO:10 000 FCFA')
    await waitFor(() => expect(record).toHaveBeenCalled())
    expect(record.mock.calls[0][0]).toEqual(expect.objectContaining({ memberId: 'm1', kind: 'expiring', sentBy: 'admin-1', sentByName: 'Marie' }))
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ module: 'members', targetId: 'm1', metadata: expect.objectContaining({ amount: 10_000, charityParticipation: true }) }))
  })

  it('attend le montant du renouvellement avant d’ouvrir WhatsApp', () => {
    quote.mockReturnValue(null)
    const { result } = renderHook(() => useSendSubscriptionReminder(), { wrapper })
    act(() => {
      expect(result.current.remind(member(['066 12 34 56']))).toBe(false)
    })
    expect(window.open).not.toHaveBeenCalled()
    expect(toastError).toHaveBeenCalledWith('Le montant du renouvellement est en cours de calcul. Réessayez dans un instant.')
  })

  it('ne fait rien sans numéro', () => {
    const { result } = renderHook(() => useSendSubscriptionReminder(), { wrapper })
    act(() => {
      expect(result.current.remind(member([]))).toBe(false)
    })
    expect(window.open).not.toHaveBeenCalled()
    expect(record).not.toHaveBeenCalled()
    expect(toastError).toHaveBeenCalledWith('Aucun numéro de téléphone pour ce membre')
  })
})
