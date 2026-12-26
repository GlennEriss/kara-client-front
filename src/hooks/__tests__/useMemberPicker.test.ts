/**
 * Recherche d'un membre pour un sélecteur : Algolia d'abord, matricule exact
 * toujours trouvé, recherche Firestore si Algolia ne rend rien.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  algolia: vi.fn(),
  getUserById: vi.fn(),
  searchUsers: vi.fn(),
}))

vi.mock('@/domains/dashboard/member-overview/services/MemberGlobalSearchService', () => ({
  MemberGlobalSearchService: { getInstance: () => ({ searchMembers: state.algolia }) },
}))
vi.mock('@/db/user.db', () => ({ getUserById: state.getUserById, searchUsers: state.searchUsers }))

import { searchPickableMembers } from '../useMemberPicker'

const member = (id: string, lastName = 'TEST-AUTO') => ({ id, matricule: id, firstName: 'Client', lastName })

describe('searchPickableMembers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.algolia.mockResolvedValue([])
    state.getUserById.mockResolvedValue(null)
    state.searchUsers.mockResolvedValue([])
  })

  it('rend les résultats Algolia, sans repli', async () => {
    state.algolia.mockResolvedValue([member('1234.MK.010101', 'Mbadinga')])
    expect((await searchPickableMembers('Mbadinga')).map((m) => m.id)).toEqual(['1234.MK.010101'])
    expect(state.searchUsers).not.toHaveBeenCalled()
  })

  it('trouve un matricule exact absent d’Algolia', async () => {
    state.getUserById.mockResolvedValue(member('9997.MK.010100'))
    expect((await searchPickableMembers(' 9997.mk.010100 ')).map((m) => m.id)).toEqual(['9997.MK.010100'])
    expect(state.getUserById).toHaveBeenCalledWith('9997.MK.010100')
  })

  it('passe à la recherche Firestore si Algolia échoue', async () => {
    state.algolia.mockRejectedValue(new Error('Algolia indisponible'))
    state.searchUsers.mockResolvedValue([member('5555.MK.010101', 'Nzé')])
    expect((await searchPickableMembers('Nzé')).map((m) => m.id)).toEqual(['5555.MK.010101'])
  })

  it('ne cherche rien sous deux caractères', async () => {
    expect(await searchPickableMembers('a')).toEqual([])
    expect(state.algolia).not.toHaveBeenCalled()
  })
})
