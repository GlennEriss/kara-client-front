import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { MemberWithSubscription } from '@/db/member.db'
import { MembershipsListTabs, membersSelectionSentence } from '../MembershipsListTabs'
import {
  membersTabCounts,
  parseMembersSituation,
  parseMembersTypeTab,
} from '../../../services/MembershipsListService'

const NOW = new Date(2026, 11, 18)
const member = (id: string, membershipType: string, extra: Partial<MemberWithSubscription> = {}) =>
  ({ id, membershipType, isActive: true, isSubscriptionValid: false, ...extra }) as unknown as MemberWithSubscription

const members = [
  member('a1', 'adherant', { isSubscriptionValid: true, lastSubscription: { dateEnd: new Date(2027, 5, 1) } as never }),
  member('a2', 'adherant'),
  member('b1', 'bienfaiteur', { isSubscriptionValid: true, lastSubscription: { dateEnd: new Date(2027, 5, 1) } as never }),
  member('s1', 'sympathisant', { isActive: false }),
]

describe('membersTabCounts', () => {
  it('croise le type et la situation', () => {
    const starred = new Map([['a2', 1], ['b1', 3]])

    const all = membersTabCounts(members, { type: 'all', situation: 'all' }, starred, NOW)
    expect(all.types).toMatchObject({ all: 4, adherents: 2, bienfaiteurs: 1, sympathisants: 1 })
    expect(all.situations).toMatchObject({ all: 4, 'abonnement-valide': 2, 'sans-abonnement': 2, 'avec-etoiles': 2, desactives: 1 })

    const adherentsStarred = membersTabCounts(members, { type: 'adherents', situation: 'avec-etoiles' }, starred, NOW)
    // Onglets : membres étoilés de chaque type ; pastilles : adhérents dans chaque situation.
    expect(adherentsStarred.types).toMatchObject({ all: 2, adherents: 1, bienfaiteurs: 1, sympathisants: 0 })
    expect(adherentsStarred.situations).toMatchObject({ all: 2, 'abonnement-valide': 1, 'avec-etoiles': 1, desactives: 0 })
  })

  it('ne compte pas les étoiles tant qu’elles ne sont pas chargées', () => {
    const counts = membersTabCounts(members, { type: 'all', situation: 'all' }, undefined, NOW)
    expect(counts.starsKnown).toBe(false)
  })
})

describe('lecture de l’URL', () => {
  it('garde les anciens liens qui portaient la situation dans « tab »', () => {
    expect(parseMembersTypeTab('abonnement-expire')).toBe('all')
    expect(parseMembersSituation(null, 'abonnement-expire')).toBe('abonnement-expire')
    expect(parseMembersSituation('avec-etoiles', 'adherents')).toBe('avec-etoiles')
    expect(parseMembersTypeTab('bienfaiteurs')).toBe('bienfaiteurs')
    expect(parseMembersSituation(null, 'bienfaiteurs')).toBe('all')
  })
})

describe('MembershipsListTabs', () => {
  it('affiche le type en onglets et la situation en pastilles, avec leurs nombres', () => {
    const onTabChange = vi.fn()
    const onSituationChange = vi.fn()
    const counts = membersTabCounts(members, { type: 'all', situation: 'all' }, new Map([['b1', 2]]), NOW)
    render(
      <MembershipsListTabs
        activeTab="all"
        onTabChange={onTabChange}
        situation="all"
        onSituationChange={onSituationChange}
        counts={counts}
      />,
    )

    expect(screen.getByTestId('memberships-list-tab-bienfaiteurs')).toHaveTextContent('Bienfaiteurs1')
    const stars = screen.getByTestId('memberships-list-situation-avec-etoiles')
    expect(stars).toHaveTextContent('Avec étoiles1')
    fireEvent.click(stars)
    expect(onSituationChange).toHaveBeenCalledWith('avec-etoiles')
    fireEvent.mouseDown(screen.getByTestId('memberships-list-tab-adherents'))
    expect(onTabChange).toHaveBeenCalledWith('adherents')
  })
})

describe('phrase récapitulative et pastilles à bascule', () => {
  it('dit en clair ce que la liste affiche', () => {
    expect(membersSelectionSentence('all', 'all')).toBe('Vous voyez tous les membres')
    expect(membersSelectionSentence('bienfaiteurs', 'abonnement-expire')).toBe('Vous voyez les bienfaiteurs dont l’abonnement est expiré')
  })

  it('un seul choix à la fois : une pastille désélectionne l’onglet, un onglet éteint la pastille', () => {
    const onTabChange = vi.fn()
    const onSituationChange = vi.fn()
    const { rerender } = render(
      <MembershipsListTabs activeTab="adherents" onTabChange={onTabChange} situation="all" onSituationChange={onSituationChange} />,
    )

    fireEvent.click(screen.getByTestId('memberships-list-situation-avec-etoiles'))
    expect(onTabChange).toHaveBeenLastCalledWith('all')
    expect(onSituationChange).toHaveBeenLastCalledWith('avec-etoiles')

    rerender(
      <MembershipsListTabs activeTab="all" onTabChange={onTabChange} situation="avec-etoiles" onSituationChange={onSituationChange} resultCount={1} />,
    )
    // Aucun onglet n'est sélectionné tant que la pastille est active.
    expect(screen.getByTestId('memberships-list-tab-all')).toHaveAttribute('data-state', 'inactive')
    expect(screen.getByTestId('memberships-list-selection')).toHaveTextContent(
      'Vous voyez tous les membres qui ont au moins une étoile : 1 membre.',
    )

    fireEvent.mouseDown(screen.getByTestId('memberships-list-tab-bienfaiteurs'))
    expect(onSituationChange).toHaveBeenLastCalledWith('all')
    expect(onTabChange).toHaveBeenLastCalledWith('bienfaiteurs')

    onSituationChange.mockClear()
    fireEvent.click(screen.getByTestId('memberships-list-situation-avec-etoiles'))
    expect(onSituationChange).toHaveBeenLastCalledWith('all')
  })
})
