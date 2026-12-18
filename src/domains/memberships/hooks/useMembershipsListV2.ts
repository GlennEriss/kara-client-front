'use client'

import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { UserFilters } from '@/types/types'
import type { MemberWithSubscription, PaginatedMembers } from '@/db/member.db'
import { CharityStarsService } from '@/domains/community/charity-stars'
import { MembersRepositoryV2 } from '../repositories/MembersRepositoryV2'
import {
  isMembersSituation,
  isMembersTypeTab,
  isSubscriptionTab,
  matchesSubscriptionTab,
  MembershipsListService,
  type MembersSituation,
  type MembersTab,
  type SubscriptionTab,
} from '../services/MembershipsListService'
import { MembershipStatsService, type MembershipStatsV2 } from '../services/MembershipStatsService'

export interface UseMembershipsListV2Options {
  filters?: UserFilters
  page?: number
  limit?: number
  /** Type de membre (onglet). Une situation passée ici (ancien usage) vaut `situation`. */
  tab?: MembersTab
  /** Situation (pastille) : abonnement, étoiles, comptes désactivés. Se combine avec `tab`. */
  situation?: MembersSituation
  enabled?: boolean
}

export interface UseMembershipsListV2Result {
  data: PaginatedMembers | undefined
  stats: MembershipStatsV2 | null
  isLoading: boolean
  isError: boolean
  error: unknown
  refetch: () => Promise<unknown>
  // Pour compatibilité avec l'ancienne interface
  goToNextPage: () => void
  goToPrevPage: () => void
  canGoNext: boolean
  canGoPrev: boolean
}

const MEMBERS_LIST_CACHE_KEY = 'memberships-list-v2'

/**
 * Plafond du chargement complet. Firestore limite une requête à 10 000
 * documents (getMembers demande `limit + 1`) ; Algolia, utilisé dès qu'il y a
 * une recherche texte, limite une page à 1 000 résultats.
 */
const ALL_MEMBERS_LIMIT = 9999
const ALL_SEARCH_RESULTS_LIMIT = 1000

/**
 * Onglets d'abonnement (valide, expire bientôt, expiré, sans abonnement) : la
 * situation est calculée à partir des abonnements, pas stockée sur le membre.
 * Filtrer seulement la page chargée (10 membres) laissait l'onglet vide dès que
 * ces 10 membres étaient dans un autre cas. On charge donc tous les membres qui
 * passent les autres filtres, on garde ceux de l'onglet, puis on découpe la page.
 */
export async function getMembersPageBySubscription(
  repository: Pick<MembersRepositoryV2, 'getAll'>,
  filters: UserFilters,
  tab: SubscriptionTab,
  page: number,
  limit: number,
  now: Date = new Date(),
): Promise<PaginatedMembers> {
  const hasSearch = Boolean(filters.searchQuery?.trim())
  const all = await repository.getAll(filters, 1, hasSearch ? ALL_SEARCH_RESULTS_LIMIT : ALL_MEMBERS_LIMIT)
  const matching = ((all?.data ?? []) as MemberWithSubscription[]).filter((member) =>
    matchesSubscriptionTab(member, tab, now),
  )

  return pageOf(matching, page, limit)
}

/**
 * Onglet « Avec étoiles » : les étoiles sont lues dans les résumés de charité,
 * pas sur le membre. Même méthode que les onglets d'abonnement : tous les
 * membres qui passent les autres filtres, ceux qui ont une étoile, les plus
 * étoilés d'abord.
 */
export async function getMembersPageWithStars(
  repository: Pick<MembersRepositoryV2, 'getAll'>,
  filters: UserFilters,
  starred: Map<string, number>,
  page: number,
  limit: number,
): Promise<PaginatedMembers> {
  const hasSearch = Boolean(filters.searchQuery?.trim())
  const all = await repository.getAll(filters, 1, hasSearch ? ALL_SEARCH_RESULTS_LIMIT : ALL_MEMBERS_LIMIT)
  const matching = ((all?.data ?? []) as MemberWithSubscription[])
    .filter((member) => starred.has(member.id))
    .sort((a, b) => (starred.get(b.id) ?? 0) - (starred.get(a.id) ?? 0))
  return pageOf(matching, page, limit)
}

function pageOf(matching: MemberWithSubscription[], page: number, limit: number): PaginatedMembers {
  const itemsPerPage = Math.max(1, limit)
  const totalItems = matching.length
  const totalPages = Math.ceil(totalItems / itemsPerPage)
  const currentPage = Math.max(1, page)
  const start = (currentPage - 1) * itemsPerPage

  return {
    data: matching.slice(start, start + itemsPerPage),
    pagination: {
      currentPage,
      totalPages,
      totalItems,
      itemsPerPage,
      hasNextPage: currentPage < totalPages,
      hasPrevPage: currentPage > 1,
      nextCursor: null,
      prevCursor: null,
    },
  }
}

export function useMembershipsListV2(
  options: UseMembershipsListV2Options = {},
): UseMembershipsListV2Result {
  const {
    filters: baseFilters = {},
    page = 1,
    limit = 10,
    tab,
    enabled = true,
  } = options
  const typeTab = isMembersTypeTab(tab) ? tab : 'all'
  const situation: MembersSituation = options.situation ?? (isMembersSituation(tab) ? tab : 'all')

  const repository = MembersRepositoryV2.getInstance()

  // Construire les filtres effectifs en fonction de l'onglet
  const effectiveFilters = useMemo(
    () =>
      MembershipsListService.buildFiltersForTab(
        MembershipsListService.buildFiltersForTab(baseFilters, typeTab),
        situation === 'desactives' ? 'desactives' : undefined,
      ),
    [baseFilters, typeTab, situation],
  )

  // Clé de cache unique pour cette combinaison de paramètres
  const queryKey = useMemo(
    () => [MEMBERS_LIST_CACHE_KEY, effectiveFilters, page, limit, typeTab, situation],
    [effectiveFilters, page, limit, typeTab, situation],
  )

  // Requête principale
  const query = useQuery<PaginatedMembers>({
    queryKey,
    queryFn: async () => {
      if (isSubscriptionTab(situation)) return getMembersPageBySubscription(repository, effectiveFilters, situation, page, limit)
      if (situation === 'avec-etoiles') {
        const starred = await CharityStarsService.getInstance().getStarredMembers()
        return getMembersPageWithStars(repository, effectiveFilters, starred, page, limit)
      }
      return repository.getAll(effectiveFilters, page, limit)
    },
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000,
    enabled,
    refetchOnWindowFocus: false,
  })

  // Calculer les statistiques avec le nouveau service V2
  const stats = useMemo(
    () => MembershipStatsService.calculateStats(query.data ?? null),
    [query.data],
  )

  // Valeurs pour compatibilité (non utilisées, la pagination est gérée par le parent)
  const canGoNext = query.data?.pagination.hasNextPage ?? false
  const canGoPrev = page > 1

  return {
    data: query.data,
    stats,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
    goToNextPage: () => {}, // Non utilisé - géré par MembershipsListPage
    goToPrevPage: () => {}, // Non utilisé - géré par MembershipsListPage
    canGoNext,
    canGoPrev,
  }
}

