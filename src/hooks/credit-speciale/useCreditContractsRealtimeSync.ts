'use client'

import { useCollectionChangeSync } from '@/domains/infrastructure/realtime/useCollectionChangeSync'

const WATCHED = ['creditContracts'] as const
const QUERY_KEYS = [['creditContracts'], ['creditContractsStats'], ['creditContract']] as const

/** Suivi multi-admin pour les contrats de crédit. */
export function useCreditContractsRealtimeSync(enabled = true) {
  useCollectionChangeSync(WATCHED, QUERY_KEYS, enabled)
}
