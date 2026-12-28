'use client'

import { useCollectionChangeSync } from '@/domains/infrastructure/realtime/useCollectionChangeSync'

const WATCHED = ['creditDemands', 'creditContracts'] as const
const QUERY_KEYS = [['creditDemands'], ['creditDemandsStats'], ['creditDemand'], ['creditContracts'], ['creditContractsStats']] as const

/** Suivi multi-admin pour les demandes de crédit. */
export function useCreditDemandesRealtimeSync(enabled = true) {
  useCollectionChangeSync(WATCHED, QUERY_KEYS, enabled)
}
