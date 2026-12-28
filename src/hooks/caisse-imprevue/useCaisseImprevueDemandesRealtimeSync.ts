'use client'

import { useCollectionChangeSync } from '@/domains/infrastructure/realtime/useCollectionChangeSync'

const WATCHED = ['caisseImprevueDemands', 'contractsCI'] as const
const QUERY_KEYS = [['caisse-imprevue-demands'], ['caisse-imprevue-demands-stats'], ['demand-detail'], ['contractsCI'], ['contractsCIStats']] as const

/** Suivi multi-admin pour les demandes de caisse imprévue. */
export function useCaisseImprevueDemandesRealtimeSync(enabled = true) {
  useCollectionChangeSync(WATCHED, QUERY_KEYS, enabled)
}
