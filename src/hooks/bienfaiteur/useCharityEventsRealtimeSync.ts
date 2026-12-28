'use client'

import { useCollectionChangeSync } from '@/domains/infrastructure/realtime/useCollectionChangeSync'

const WATCHED = ['charity-events'] as const
const QUERY_KEYS = [['charity-events']] as const

/** Suivi multi-admin pour la liste des évènements bienfaiteur. */
export function useCharityEventsRealtimeSync(enabled = true) {
  useCollectionChangeSync(WATCHED, QUERY_KEYS, enabled)
}
