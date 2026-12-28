'use client'

import { useCollectionChangeSync } from '@/domains/infrastructure/realtime/useCollectionChangeSync'

const WATCHED = ['placementDemands', 'placements'] as const
const QUERY_KEYS = [['placementDemands'], ['placementDemandsStats'], ['placementDemand'], ['placements']] as const

/** Suivi multi-admin pour la page /placements/demandes (liste, détails, conversion en placement). */
export function usePlacementDemandesRealtimeSync(enabled = true) {
  useCollectionChangeSync(WATCHED, QUERY_KEYS, enabled)
}
