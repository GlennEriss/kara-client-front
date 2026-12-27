'use client'

import { useQuery } from '@tanstack/react-query'
import { getUserById, searchUsers } from '@/db/user.db'
import { MemberGlobalSearchService } from '@/domains/dashboard/member-overview/services/MemberGlobalSearchService'
import { useDebounce } from './useDebounce'

/** Membre proposé dans un sélecteur (client, garant…). */
export interface PickableMember {
  id: string
  firstName?: string
  lastName: string
  matricule?: string
  contacts?: string[]
}

const looksLikeMatricule = (query: string) => /\.mk\./i.test(query)

/**
 * Recherche d'un membre pour un sélecteur, sur toute la base :
 * - Algolia (nom, prénom, matricule, téléphone) en priorité ;
 * - un matricule exact est toujours trouvé, même pas encore indexé ;
 * - sans Algolia, la recherche Firestore prend le relais.
 * Remplace le filtrage des 1 000 premiers membres chargés dans la page, qui
 * rendait introuvables les membres au-delà.
 */
export async function searchPickableMembers(query: string, limit = 10): Promise<PickableMember[]> {
  const trimmed = query.trim()
  if (trimmed.length < 2) return []

  const found = new Map<string, PickableMember>()
  try {
    for (const member of await MemberGlobalSearchService.getInstance().searchMembers(trimmed, limit)) {
      found.set(member.id, member)
    }
  } catch {
    // Algolia indisponible : les recherches suivantes prennent le relais.
  }

  if (looksLikeMatricule(trimmed) && ![...found.values()].some((m) => m.matricule?.toUpperCase() === trimmed.toUpperCase())) {
    const exact = await getUserById(trimmed.toUpperCase()).catch(() => null)
    if (exact) found.set(exact.id, exact)
  }

  if (found.size === 0) {
    for (const member of await searchUsers(trimmed, limit).catch(() => [])) found.set(member.id, member)
  }

  return [...found.values()].slice(0, limit)
}

export function useMemberPicker(query: string, limit = 10) {
  const debounced = useDebounce(query.trim(), 300)
  return useQuery({
    queryKey: ['member-picker', debounced, limit],
    queryFn: () => searchPickableMembers(debounced, limit),
    enabled: debounced.length >= 2,
    staleTime: 30 * 1000,
  })
}
