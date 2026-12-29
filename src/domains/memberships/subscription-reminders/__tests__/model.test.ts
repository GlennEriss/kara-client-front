import { describe, expect, it, vi } from 'vitest'
import type { MemberWithSubscription } from '@/db/member.db'
import {
  buildReminderRows,
  daysUntilSubscriptionEnd,
  filterReminderRows,
  mapSubscriptionReminder,
  memberReminderPhone,
  reminderSummary,
  remindersForCurrentEnd,
  subscriptionEcheance,
  subscriptionReminderKind,
  subscriptionReminderTarget,
  subscriptionReminderTemplate,
  type SubscriptionReminder,
} from '../model'
import { remindersBannerText } from '../components/SubscriptionRemindersBanner'
import { createSubscriptionRemindersService } from '../service'
import { MESSAGE_TEMPLATES_BY_KEY } from '@/domains/messaging/constants/message-templates'
import { renderDefaultMessage } from '@/domains/messaging/utils/renderMessage'

vi.mock('@/firebase/firestore', () => ({ db: {} }))

/** Instant donné en heure de Libreville (UTC+1), quel que soit le fuseau de la machine. */
const lbv = (y: number, m: number, d: number, h = 12, min = 0) => new Date(Date.UTC(y, m, d, h - 1, min))
const NOW = lbv(2026, 11, 18, 10, 0)

function member(id: string, end: Date | null, extra: Partial<MemberWithSubscription> = {}): MemberWithSubscription {
  const valid = !!end && end.getTime() >= NOW.getTime()
  return {
    id,
    matricule: `M-${id}`,
    firstName: 'Awa',
    lastName: id.toUpperCase(),
    contacts: ['066 12 34 56'],
    isActive: true,
    lastSubscription: end ? ({ id: `s-${id}`, userId: id, dateStart: lbv(2025, 11, 20), dateEnd: end } as MemberWithSubscription['lastSubscription']) : null,
    isSubscriptionValid: valid,
    ...extra,
  } as MemberWithSubscription
}

function reminder(memberId: string, subscriptionEnd: string, sentAt: Date, sentByName = 'Marie'): SubscriptionReminder {
  return { id: `${memberId}-${sentAt.getTime()}`, memberId, memberName: '', phone: '', subscriptionEnd, kind: 'expiring', channel: 'whatsapp', sentBy: 'u1', sentByName, sentAt }
}

describe('relances d’abonnement — logique', () => {
  it('classe les membres : expire bientôt, expiré, ou rien à relancer', () => {
    expect(subscriptionReminderKind(member('a', lbv(2026, 11, 25)), NOW)).toBe('expiring')
    expect(subscriptionReminderKind(member('b', lbv(2026, 10, 1)), NOW)).toBe('expired')
    expect(subscriptionReminderKind(member('c', lbv(2027, 5, 1)), NOW)).toBeNull()
    expect(subscriptionReminderKind(member('d', null), NOW)).toBeNull()
  })

  it('formule l’échéance en jours calendaires', () => {
    expect(daysUntilSubscriptionEnd(lbv(2026, 11, 18, 23, 0), NOW)).toBe(0)
    expect(subscriptionEcheance(lbv(2026, 11, 18, 23, 0), NOW)).toBe("aujourd'hui")
    expect(subscriptionEcheance(lbv(2026, 11, 19, 1, 0), NOW)).toBe('demain')
    expect(subscriptionEcheance(lbv(2026, 11, 25), NOW)).toBe('dans 7 jours (le 25/12/2026)')
  })

  it('prépare le bon modèle et un message sans variable manquante', () => {
    const reduced = { amountLabel: '10 000 FCFA', reason: 'tarif réduit : merci pour votre participation à une œuvre de charité pendant votre abonnement' }
    const expiring = subscriptionReminderTemplate(member('a', lbv(2026, 11, 25)), reduced, NOW)!
    expect(expiring.key).toBe('subscriptionExpiring')
    const text = renderDefaultMessage(expiring.key, expiring.variables)
    expect(text).toContain('Bonjour Awa A')
    expect(text).toContain('dans 7 jours (le 25/12/2026)')
    expect(text).toContain('Montant du renouvellement : 10 000 FCFA (tarif réduit : merci pour votre participation')
    expect(text).not.toMatch(/\{\{/)

    const full = { amountLabel: '30 000 FCFA', reason: 'tarif sans participation à une œuvre de charité pendant votre abonnement' }
    const expired = subscriptionReminderTemplate(member('b', lbv(2026, 10, 1)), full, NOW)!
    expect(expired.key).toBe('subscriptionExpired')
    const expiredText = renderDefaultMessage(expired.key, expired.variables)
    expect(expiredText).toContain('a expiré le 01/11/2026')
    expect(expiredText).toContain('Montant du renouvellement : 30 000 FCFA (tarif sans participation')
    expect(expiredText).not.toMatch(/\{\{/)
    expect(MESSAGE_TEMPLATES_BY_KEY.subscriptionExpiring.category).toBe('abonnement')
  })

  it('préfère le numéro WhatsApp au premier contact', () => {
    expect(memberReminderPhone({ whatsappNumber: ' 077 00 00 00 ', contacts: ['066'] })).toBe('077 00 00 00')
    expect(memberReminderPhone({ whatsappNumber: '', contacts: ['', ' 066 '] })).toBe('066')
    expect(memberReminderPhone({ contacts: [] } as never)).toBe('')
  })

  it('enregistre l’échéance en date locale', () => {
    expect(subscriptionReminderTarget(member('a', lbv(2026, 11, 25)), NOW)).toEqual({
      memberId: 'a', memberName: 'Awa A', phone: '066 12 34 56', subscriptionEnd: '2026-12-25', kind: 'expiring',
    })
  })

  it('ne compte que les relances de l’échéance actuelle (un renouvellement remet à zéro)', () => {
    const m = member('a', lbv(2026, 11, 25))
    const list = [
      reminder('a', '2025-12-25', lbv(2025, 11, 20)),
      reminder('a', '2026-12-25', lbv(2026, 11, 10), 'Paul'),
      reminder('a', '2026-12-25', lbv(2026, 11, 15, 9, 5), 'Marie'),
      reminder('b', '2026-12-25', lbv(2026, 11, 16)),
    ]
    const current = remindersForCurrentEnd(m, list)
    expect(current.map((r) => r.sentByName)).toEqual(['Marie', 'Paul'])
    expect(reminderSummary(current)).toBe('Relancé le 15/12/2026 à 09:05 par Marie (2 relances)')
    expect(reminderSummary([])).toBe('Pas encore relancé')
  })

  it('construit le suivi trié, sans les comptes désactivés, et le filtre', () => {
    const members = [
      member('late', lbv(2027, 0, 10)),
      member('soon', lbv(2026, 11, 20)),
      member('off', lbv(2026, 11, 21), { isActive: false }),
      member('old', lbv(2026, 5, 1)),
      member('far', lbv(2027, 8, 1)),
    ]
    const reminders = [reminder('soon', '2026-12-20', lbv(2026, 11, 17))]
    const rows = buildReminderRows(members, 'expiring', reminders, NOW)
    expect(rows.map((r) => r.member.id)).toEqual(['soon', 'late'])
    expect(filterReminderRows(rows, 'todo').map((r) => r.member.id)).toEqual(['late'])
    expect(filterReminderRows(rows, 'done').map((r) => r.member.id)).toEqual(['soon'])
    expect(buildReminderRows(members, 'expired', reminders, NOW).map((r) => r.member.id)).toEqual(['old'])
  })

  it('rédige le bandeau', () => {
    expect(remindersBannerText(0, 0, 'expiring')).toBeNull()
    expect(remindersBannerText(3, 2, 'expiring')).toBe('3 abonnements expirent dans les 30 prochains jours : 2 pas encore relancés.')
    expect(remindersBannerText(1, 0, 'expiring')).toBe('1 abonnement expire dans les 30 prochains jours : tous ont été relancés.')
    expect(remindersBannerText(1, 1, 'expired')).toBe('1 membre a un abonnement expiré : 1 pas encore relancé.')
  })

  it('ignore un document de relance incomplet', () => {
    expect(mapSubscriptionReminder('x', { memberId: 'a' })).toBeNull()
    expect(mapSubscriptionReminder('x', { memberId: 'a', subscriptionEnd: '2026-12-25', sentAt: lbv(2026, 11, 1), kind: 'expired' })?.kind).toBe('expired')
  })
})

describe('relances d’abonnement — stockage', () => {
  it('enregistre une relance avec l’heure du serveur et lit la fenêtre récente', async () => {
    const addDoc = vi.fn().mockResolvedValue({ id: 'r1' })
    const where = vi.fn((...args: unknown[]) => args)
    const getDocs = vi.fn().mockResolvedValue({
      docs: [
        { id: 'old', data: () => ({ memberId: 'a', subscriptionEnd: '2026-12-25', sentAt: lbv(2026, 11, 1) }) },
        { id: 'bad', data: () => ({ memberId: 'a' }) },
        { id: 'new', data: () => ({ memberId: 'b', subscriptionEnd: '2026-12-26', sentAt: lbv(2026, 11, 17) }) },
      ],
    })
    const service = createSubscriptionRemindersService({
      addDoc: addDoc as never,
      collection: vi.fn(() => 'col') as never,
      getDocs: getDocs as never,
      query: vi.fn((...args: unknown[]) => args) as never,
      where: where as never,
      serverTimestamp: (() => 'SERVER_TIME') as never,
      Timestamp: { fromDate: (d: Date) => d } as never,
      db: {} as never,
    })

    await expect(
      service.recordSubscriptionReminder({ memberId: 'a', memberName: 'Awa A', phone: '066', subscriptionEnd: '2026-12-25', kind: 'expiring', sentBy: 'u1', sentByName: 'Marie' }),
    ).resolves.toBe('r1')
    expect(addDoc).toHaveBeenCalledWith('col', expect.objectContaining({ channel: 'whatsapp', sentAt: 'SERVER_TIME', sentBy: 'u1' }))

    const list = await service.listRecentSubscriptionReminders(NOW)
    expect(list.map((r) => r.id)).toEqual(['new', 'old'])
    expect(where).toHaveBeenCalledWith('sentAt', '>=', expect.any(Date))
  })
})
