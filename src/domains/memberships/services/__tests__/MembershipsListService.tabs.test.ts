import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MemberWithSubscription } from '@/db/member.db'
import {
  isSubscriptionExpiringSoon,
  matchesSubscriptionTab,
  MembershipsListService,
  parseMembersTab,
  subscriptionSituation,
} from '../MembershipsListService'
import { MembershipStatsService } from '../MembershipStatsService'

const NOW = new Date(2026, 11, 18, 12)
const inDays = (days: number) => new Date(NOW.getTime() + days * 24 * 60 * 60 * 1000)
const member = (over: Partial<MemberWithSubscription>) => ({ id: 'm', ...over }) as MemberWithSubscription

describe('onglets de la liste des membres', () => {
  it('distingue valide, expiré et sans abonnement', () => {
    expect(subscriptionSituation(member({ isSubscriptionValid: true, lastSubscription: { dateEnd: inDays(90) } as never }))).toBe('valid')
    expect(subscriptionSituation(member({ isSubscriptionValid: false, lastSubscription: { dateEnd: inDays(-1) } as never }))).toBe('expired')
    expect(subscriptionSituation(member({ isSubscriptionValid: false, lastSubscription: null }))).toBe('none')
  })

  it('« Expire bientôt » : abonnement valide qui finit dans les 30 jours', () => {
    const ending = (days: number) => member({ isSubscriptionValid: true, lastSubscription: { dateEnd: inDays(days) } as never })

    expect(isSubscriptionExpiringSoon(ending(1), NOW)).toBe(true)
    expect(isSubscriptionExpiringSoon(ending(30), NOW)).toBe(true)
    expect(isSubscriptionExpiringSoon(ending(31), NOW)).toBe(false)
    // Fin lue depuis un Timestamp Firestore.
    expect(isSubscriptionExpiringSoon(member({ isSubscriptionValid: true, lastSubscription: { dateEnd: { toDate: () => inDays(5) } } as never }), NOW)).toBe(true)
    // Un abonnement expiré n'expire plus « bientôt ».
    expect(isSubscriptionExpiringSoon(member({ isSubscriptionValid: false, lastSubscription: { dateEnd: inDays(5) } as never }), NOW)).toBe(false)
  })

  it('un abonnement qui expire bientôt reste dans « Abonnement valide »', () => {
    const soon = member({ isSubscriptionValid: true, lastSubscription: { dateEnd: inDays(10) } as never })

    expect(matchesSubscriptionTab(soon, 'abonnement-valide', NOW)).toBe(true)
    expect(matchesSubscriptionTab(soon, 'expire-bientot', NOW)).toBe(true)
    expect(matchesSubscriptionTab(soon, 'abonnement-expire', NOW)).toBe(false)
    expect(matchesSubscriptionTab(soon, 'sans-abonnement', NOW)).toBe(false)
  })

  it('« Désactivés » filtre les comptes désactivés dans Firestore', () => {
    expect(MembershipsListService.buildFiltersForTab({ searchQuery: 'x' }, 'desactives')).toEqual({ searchQuery: 'x', isActive: false })
    expect(MembershipsListService.buildFiltersForTab({}, 'sans-abonnement')).toEqual({})
  })

  it('un onglet inconnu ou retiré dans l’URL revient à « Tous »', () => {
    expect(parseMembersTab('expire-bientot')).toBe('expire-bientot')
    expect(parseMembersTab('abonnement-invalide')).toBe('all')
    expect(parseMembersTab(null)).toBe('all')
  })
})

describe('compteurs des nouveaux onglets', () => {
  // Les compteurs lisent l'heure courante : on la fige sur NOW, sinon le test
  // échoue dès que la date réelle dépasse les échéances fabriquées.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
  })
  afterEach(() => vi.useRealTimers())

  it('compte les abonnements qui expirent bientôt et les comptes désactivés', () => {
    const members = [
      member({ isSubscriptionValid: true, isActive: true, lastSubscription: { dateEnd: inDays(200) } as never }),
      member({ isSubscriptionValid: true, isActive: true, lastSubscription: { dateEnd: inDays(10) } as never }),
      member({ isSubscriptionValid: false, isActive: false, lastSubscription: null }),
      // Champ absent : compte actif par défaut, pas dans « Désactivés ».
      member({ isSubscriptionValid: false, lastSubscription: null }),
    ]

    const stats = MembershipStatsService.calculateStatsFromMembers(members)

    expect(stats.expiringSoon).toBe(1)
    expect(stats.deactivated).toBe(1)
    expect(stats.active).toBe(2)
    expect(stats.noSub).toBe(2)
  })
})
