'use client'

import { useCollectionChangeSync } from '@/domains/infrastructure/realtime/useCollectionChangeSync'

const WATCHED = ['caisseSpecialeDemands'] as const
const QUERY_KEYS = [['caisseSpecialeDemands'], ['caisseSpecialeDemandsStats'], ['caisseSpecialeDemand'], ['caisse-contracts'], ['caisse-contracts-stats']] as const

/** Suivi multi-admin pour les demandes de caisse spéciale. */
export function useCaisseSpecialeDemandesRealtimeSync(enabled = true) {
  useCollectionChangeSync(WATCHED, QUERY_KEYS, enabled)
}
