'use client'

import { MEMBERSHIP_REQUEST_CACHE, MEMBERSHIP_REQUEST_COLLECTIONS } from '@/constantes/membership-requests'
import { useCollectionChangeSync } from '@/domains/infrastructure/realtime/useCollectionChangeSync'

const WATCHED = [MEMBERSHIP_REQUEST_COLLECTIONS.REQUESTS, 'duplicate-groups'] as const
const QUERY_KEYS = [
  [MEMBERSHIP_REQUEST_CACHE.QUERY_KEY],
  [MEMBERSHIP_REQUEST_CACHE.STATS_QUERY_KEY],
  [MEMBERSHIP_REQUEST_CACHE.DUPLICATES_ALERT_QUERY_KEY],
  [MEMBERSHIP_REQUEST_CACHE.DUPLICATES_GROUPS_QUERY_KEY],
] as const

/**
 * Suivi multi-admin de la page membership-requests : refléter les actions
 * d'un autre admin (paiement, approbation, rejet, corrections, réouverture,
 * suppression) sans actualiser la page.
 */
export function useMembershipRequestsRealtimeSync(enabled = true) {
  useCollectionChangeSync(WATCHED, QUERY_KEYS, enabled)
}
