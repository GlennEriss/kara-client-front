import { describe, expect, it, vi } from 'vitest'
import type { MemberWithSubscription } from '@/db/member.db'

vi.mock('firebase-admin/firestore', () => ({
  FieldValue: { serverTimestamp: () => 'SERVER_TIME' },
  Timestamp: { fromDate: (date: Date) => date },
}))

import {
  readReminderMessageRenderer,
  subscriptionRemindersPage,
  writeSubscriptionReminder,
} from '../server'
import type { SubscriptionReminder } from '../model'

const lbv = (y: number, m: number, d: number, h = 12, min = 0) => new Date(Date.UTC(y, m, d, h - 1, min))
const NOW = lbv(2026, 11, 18, 10)

// Les lignes du serveur mobile arrivent sérialisées : dates en chaînes ISO.
function row(id: string, end: Date, extra: Record<string, unknown> = {}) {
  return {
    id,
    matricule: `M-${id}`,
    firstName: 'Awa',
    lastName: id.toUpperCase(),
    contacts: ['066 12 34 56'],
    lastSubscription: { id: `s-${id}`, dateEnd: end.toISOString() },
    isSubscriptionValid: end.getTime() >= NOW.getTime(),
    ...extra,
  } as unknown as MemberWithSubscription
}

const sent = (memberId: string, subscriptionEnd: string): SubscriptionReminder => ({
  id: memberId, memberId, memberName: '', phone: '', subscriptionEnd, kind: 'expiring', channel: 'whatsapp', sentBy: 'u', sentByName: 'Paul', sentAt: lbv(2026, 11, 17, 8, 30),
})

describe('relances d’abonnement — serveur mobile', () => {
  // Fin le 25/12 à minuit à Libreville = 24/12 23:00 UTC : la clé doit rester le 25.
  const members = [row('a', new Date(Date.UTC(2026, 11, 24, 23))), row('b', lbv(2026, 11, 30)), row('c', lbv(2026, 5, 1)), row('far', lbv(2027, 8, 1))]
  const render = (key: string, variables: Record<string, string>) => `${key}|${variables.nom}|${variables.echeance ?? variables.dateFin}|${variables.montant}`
  // Seul « a » a fait un don à une œuvre de charité pendant son abonnement.
  const quoteFor = (member: MemberWithSubscription) =>
    member.id === 'a'
      ? { amount: 10_000, participated: true, amountLabel: '10 000 FCFA', reason: 'réduit' }
      : { amount: 30_000, participated: false, amountLabel: '30 000 FCFA', reason: 'plein' }

  it('donne les nombres, les lignes filtrées et le message prêt', () => {
    const page = subscriptionRemindersPage(members, [sent('a', '2026-12-25')], { kind: 'expiring', filter: 'all' }, render, quoteFor, NOW)
    expect(page.counts).toEqual({ expiring: { total: 2, todo: 1 }, expired: { total: 1, todo: 1 } })
    expect(page.items.map((item) => item.memberId)).toEqual(['a', 'b'])
    expect(page.items[0]).toMatchObject({
      reminded: true,
      echeance: 'Expire dans 7 jours (25/12/2026)',
      summary: 'Relancé le 17/12/2026 à 08:30 par Paul',
      amount: 10_000,
      charityParticipation: true,
      message: 'subscriptionExpiring|Awa A|dans 7 jours (le 25/12/2026)|10 000 FCFA',
    })
    expect(subscriptionRemindersPage(members, [sent('a', '2026-12-25')], { kind: 'expiring', filter: 'todo' }, render, quoteFor, NOW).items.map((i) => i.memberId)).toEqual(['b'])
    expect(subscriptionRemindersPage(members, [], { kind: 'expired', filter: 'todo', search: 'm-c' }, render, quoteFor, NOW).items[0]).toMatchObject({
      memberId: 'c',
      amount: 30_000,
      charityParticipation: false,
      message: 'subscriptionExpired|Awa C|01/06/2026|30 000 FCFA',
    })
  })

  it('renvoie la ligne d’un membre précis, et rien pour un abonnement loin de sa fin', () => {
    expect(subscriptionRemindersPage(members, [], { kind: 'expiring', filter: 'todo', memberId: 'c' }, render, quoteFor, NOW).items[0].kind).toBe('expired')
    expect(subscriptionRemindersPage(members, [], { kind: 'expiring', filter: 'all', memberId: 'far' }, render, quoteFor, NOW).items).toEqual([])
  })

  it('utilise le texte personnalisé s’il existe', async () => {
    const db = {
      collection: () => ({ doc: () => ({ get: async () => ({ data: () => ({ templates: { subscriptionExpired: 'Salut {{nom}}' } }) }) }) }),
    }
    const renderMessage = await readReminderMessageRenderer(db as never)
    expect(renderMessage('subscriptionExpired', { nom: 'Awa' })).toBe('Salut Awa')
    expect(renderMessage('subscriptionExpiring', { nom: 'Awa', echeance: 'demain' })).toContain('arrive à expiration demain')
  })

  it('enregistre la relance avec l’heure du serveur', async () => {
    const add = vi.fn().mockResolvedValue({ id: 'r1' })
    const db = { collection: vi.fn(() => ({ add })) }
    await expect(
      writeSubscriptionReminder(db as never, { memberId: 'a', memberName: 'Awa A', phone: '066', subscriptionEnd: '2026-12-25', kind: 'expiring', sentBy: 'u1', sentByName: 'Marie' }),
    ).resolves.toBe('r1')
    expect(db.collection).toHaveBeenCalledWith('subscriptionReminders')
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ sentAt: 'SERVER_TIME', channel: 'whatsapp', sentBy: 'u1' }))
  })
})
