'use client'

import { useCollectionChangeSync } from '@/domains/infrastructure/realtime/useCollectionChangeSync'

const WATCHED = ['contractsCI'] as const
const QUERY_KEYS = [['contractsCI'], ['contractsCIStats']] as const

/** Suivi multi-admin pour les contrats de caisse imprévue. */
export function useCaisseImprevueContractsRealtimeSync(enabled = true) {
  useCollectionChangeSync(WATCHED, QUERY_KEYS, enabled)
}
