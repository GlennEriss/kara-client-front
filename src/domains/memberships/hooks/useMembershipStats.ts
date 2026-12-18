/**
 * Hook React Query pour les statistiques des membres (V2)
 * 
 * Calcule les statistiques à partir des membres fournis ou récupère les stats globales.
 * Utilise MembershipStatsService pour le calcul.
 */

'use client'

import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { MemberWithSubscription, PaginatedMembers } from '@/db/member.db'
import { MembershipStatsService, type MembershipStatsV2 } from '../services/MembershipStatsService'
import { MembersRepositoryV2 } from '../repositories/MembersRepositoryV2'

export interface UseMembershipStatsOptions {
  /**
   * Option A : Calculer depuis les membres fournis (comme actuellement dans MembershipList)
   * Si fourni, les stats seront calculées localement depuis cette liste
   */
  members?: MemberWithSubscription[] | PaginatedMembers | null

  /**
   * Option B : Récupérer les stats globales depuis Firestore
   * Si members n'est pas fourni, récupère tous les membres pour calculer les stats
   */
  fetchGlobal?: boolean

  /**
   * Activer/désactiver la requête
   */
  enabled?: boolean
}

export interface UseMembershipStatsResult {
  stats: MembershipStatsV2 | null
  /** Membres chargés pour les stats globales (`fetchGlobal`), réutilisés pour les nombres des onglets. */
  members?: MemberWithSubscription[]
  isLoading: boolean
  isError: boolean
  error: unknown
  refetch: () => Promise<unknown>
}

/**
 * Hook pour récupérer les statistiques des membres
 * 
 * @param options - Options de configuration
 * @returns Statistiques et état de chargement
 */
export function useMembershipStats(
  options: UseMembershipStatsOptions = {},
): UseMembershipStatsResult {
  const { members, fetchGlobal = false, enabled = true } = options

  // Option A : Calculer depuis les membres fournis
  const localStats = useMemo(() => {
    if (!members) return null

    if ('data' in members && 'pagination' in members) {
      // PaginatedMembers
      return MembershipStatsService.calculateStats(members as PaginatedMembers)
    } else if (Array.isArray(members)) {
      // Array<MemberWithSubscription>
      return MembershipStatsService.calculateStatsFromMembers(members)
    }

    return null
  }, [members])

  // Option B : Récupérer les stats globales depuis Firestore
  // La requête garde les membres bruts : les stats en sont dérivées, et la liste
  // s'en sert pour les nombres croisés des onglets sans tout relire.
  const globalStatsQuery = useQuery<PaginatedMembers>({
    queryKey: ['memberships', 'stats', 'global', 'members'],
    queryFn: async () => {
      const repository = MembersRepositoryV2.getInstance()
      
      // Récupérer tous les membres (sans pagination pour les stats globales)
      // Note : getMembers ajoute +1 à la limite (limit + 1), et Firestore plafonne à 10000.
      // On passe donc 9999 pour rester dans la limite (limit(10000) max autorisé).
      return repository.getAll({}, 1, 9999)
    },
    enabled: enabled && fetchGlobal && !members,
    staleTime: 10 * 60 * 1000, // 10 minutes (stats globales changent moins souvent)
    gcTime: 15 * 60 * 1000, // 15 minutes
    refetchOnWindowFocus: false,
  })

  const globalStats = useMemo(
    () => (globalStatsQuery.data ? MembershipStatsService.calculateStats(globalStatsQuery.data) : null),
    [globalStatsQuery.data],
  )

  // Si on a des membres fournis, utiliser le calcul local
  if (members !== undefined) {
    return {
      stats: localStats,
      isLoading: false,
      isError: false,
      error: null,
      refetch: async () => {
        // Pour le calcul local, refetch ne fait rien
        return Promise.resolve(null)
      },
    }
  }

  // Sinon, utiliser les stats globales
  return {
    stats: globalStats,
    members: globalStatsQuery.data?.data as MemberWithSubscription[] | undefined,
    isLoading: globalStatsQuery.isLoading,
    isError: globalStatsQuery.isError,
    error: globalStatsQuery.error,
    refetch: globalStatsQuery.refetch,
  }
}
