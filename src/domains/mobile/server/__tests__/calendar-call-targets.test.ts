import { describe, expect, it, vi } from 'vitest'

vi.mock('@/firebase/adminFirestore', () => ({ adminFirestore: null }))
vi.mock('../calendar-service', () => ({ getMobileCalendar: vi.fn() }))

import type { MobileCalendarEvent } from '../../contracts'
import { buildCalendarCallTargets, calendarCallTargets, callPersonKey, readCallOwner } from '../calendar-call-targets'

const event = (id: string, date: string, overrides: Partial<MobileCalendarEvent> = {}): MobileCalendarEvent => ({
  id: `credit-speciale:c1:${id}`,
  contractId: 'c1',
  date,
  module: 'credit-speciale',
  memberName: 'Jeanne Mba',
  label: `Échéance ${id}`,
  status: date < '2026-11-08' ? 'overdue' : 'upcoming',
  amount: 50_000,
  paidAmount: 0,
  remainingAmount: 50_000,
  ...overrides,
})
const owner = { memberId: 'm1', matricule: 'MAT-1', name: 'Jeanne Mba', isGroup: false, phone: '060000000' }
const now = new Date('2026-11-08T12:00:00+01:00')

describe('appels planifiés depuis le calendrier mobile', () => {
  it('fusionne retards et échéances à venir d’une personne en un seul appel, comme sur le site', () => {
    const targets = buildCalendarCallTargets('credit-speciale', [
      { event: event('3', '2026-11-20'), owner },
      { event: event('1', '2026-10-29'), owner },
      { event: event('2', '2026-11-05', { status: 'partial', remainingAmount: 20_000 }), owner },
      { event: event('4', '2026-12-20'), owner },
      { event: event('5', '2026-11-01', { status: 'paid', remainingAmount: 0 }), owner },
    ], '2026-11-08')
    expect(targets).toEqual([{
      personKey: 'uid:m1', memberId: 'm1', groupId: undefined, matricule: 'MAT-1', name: 'Jeanne Mba', isGroup: false,
      product: 'Crédit Spéciale', phone: '060000000', whatsappNumber: undefined,
      reason: 'overdue', totalOverdue: 70_000, overdueCount: 2, maxDaysOverdue: 10,
      upcomingAmount: 100_000, upcomingCount: 2, nextDueDate: '2026-11-20',
    }])
  })

  it('crée un rappel avant échéance sans retard, et sépare les personnes', () => {
    const targets = buildCalendarCallTargets('caisse-speciale', [
      { event: event('1', '2026-11-15'), owner: { groupId: 'g1', isGroup: true, name: 'Tontine A' } },
      { event: event('2', '2026-11-16'), owner },
    ], '2026-11-08')
    expect(targets.map((t) => [t.personKey, t.product, t.reason, t.totalOverdue, t.upcomingAmount])).toEqual([
      ['gid:g1', 'Caisse Spéciale', 'upcoming', 0, 50_000],
      ['uid:m1', 'Caisse Spéciale', 'upcoming', 0, 50_000],
    ])
  })

  it('utilise la même clé de personne que le site', () => {
    expect(callPersonKey({ isGroup: false, matricule: ' MAT-9 ' }, 'X')).toBe('mat:MAT-9')
    expect(callPersonKey({ isGroup: true }, ' Groupe B ')).toBe('g:groupe b')
  })

  it('relit les échéances sur le serveur et refuse une sélection périmée ou réglée', async () => {
    const loadCalendar = vi.fn(async (month: string) =>
      month === '2026-10' ? [event('1', '2026-10-29')] : [event('3', '2026-11-20'), event('5', '2026-11-01', { status: 'paid', remainingAmount: 0 })])
    const readOwner = vi.fn(async () => owner)
    const targets = await calendarCallTargets('credit-speciale', [
      { id: 'credit-speciale:c1:1', date: '2026-10-29' },
      { id: 'credit-speciale:c1:3', date: '2026-11-20' },
    ], now, { loadCalendar, readOwner })
    expect(loadCalendar).toHaveBeenCalledTimes(2)
    expect(readOwner).toHaveBeenCalledTimes(1)
    expect(targets[0]).toMatchObject({ totalOverdue: 50_000, upcomingAmount: 50_000 })

    await expect(calendarCallTargets('credit-speciale', [{ id: 'credit-speciale:c1:absent', date: '2026-11-20' }], now, { loadCalendar, readOwner }))
      .rejects.toThrow('a changé')
    await expect(calendarCallTargets('credit-speciale', [{ id: 'credit-speciale:c1:5', date: '2026-11-01' }], now, { loadCalendar, readOwner }))
      .rejects.toThrow('déjà réglées')
  })

  it('retrouve le titulaire et ses coordonnées selon l’activité', async () => {
    const docs: Record<string, Record<string, unknown>> = {
      'creditContracts/c1': { clientId: 'm1', clientFirstName: 'Jeanne', clientLastName: 'Mba', clientContacts: ['077000000'] },
      'caisseContracts/c2': { contractType: 'GROUP', groupeId: 'g1' },
      'groups/g1': { name: 'Tontine A' },
      'users/m1': { firstName: 'J', lastName: 'M', matricule: 'MAT-1', contacts: ['066000000'], whatsappNumber: '+241066' },
    }
    const db = { collection: (name: string) => ({ doc: (id: string) => ({ get: async () => ({ data: () => docs[`${name}/${id}`] }) }) }) }
    expect(await readCallOwner(db as never, 'credit-speciale', 'c1')).toEqual({
      memberId: 'm1', isGroup: false, matricule: 'MAT-1', name: 'Jeanne Mba', phone: '077000000', whatsappNumber: '+241066',
    })
    expect(await readCallOwner(db as never, 'caisse-speciale', 'c2')).toEqual({ groupId: 'g1', isGroup: true, name: 'Tontine A' })
  })
})
