import { describe, expect, it } from 'vitest'
import type { UpcomingPayment } from '@/hooks/useUpcomingPayments'
import { personKeyOf, upcomingCallTargets } from '../upcoming-call-targets'
import { upcomingCallSituation } from '@/utils/call-plan-dates'

const payment = (over: Partial<UpcomingPayment>): UpcomingPayment => ({
  key: 'k',
  product: 'Caisse Spéciale',
  contractId: 'c1',
  memberId: 'm1',
  name: 'Jeanne',
  isGroup: false,
  typeLabel: 'Standard',
  amount: 10_000,
  dueAt: new Date(2026, 11, 24, 12),
  daysUntil: 6,
  paymentHref: '/x',
  ...over,
})

describe('lot d’appels avant échéance', () => {
  it('regroupe les échéances d’une même personne en une seule tâche', () => {
    const items = [
      payment({ key: 'a', amount: 10_000, dueAt: new Date(2026, 11, 30, 12) }),
      payment({ key: 'b', amount: 5_000, dueAt: new Date(2026, 11, 24, 12), phone: '077000000' }),
      payment({ key: 'c', memberId: 'm2', name: 'Paul', amount: 8_000 }),
    ]

    const targets = upcomingCallTargets(items, new Set([personKeyOf(items[0])]))

    expect(targets).toEqual([
      expect.objectContaining({
        personKey: 'uid:m1',
        name: 'Jeanne',
        product: 'Caisse Spéciale',
        phone: '077000000',
        reason: 'upcoming',
        upcomingAmount: 15_000,
        upcomingCount: 2,
        nextDueDate: '2026-12-24',
        totalOverdue: 0,
        overdueCount: 0,
        maxDaysOverdue: 0,
      }),
    ])
  })

  it('ne retient que les personnes sélectionnées', () => {
    expect(upcomingCallTargets([payment({})], new Set())).toEqual([])
  })

  it('décrit la situation d’un appel avant échéance', () => {
    expect(upcomingCallSituation(1, '2026-12-24')).toBe('1 échéance à venir • le 24/12/2026')
    expect(upcomingCallSituation(3, '2026-12-24')).toBe('3 échéances à venir • 1re le 24/12/2026')
    expect(upcomingCallSituation(2)).toBe('2 échéances à venir')
  })
})
