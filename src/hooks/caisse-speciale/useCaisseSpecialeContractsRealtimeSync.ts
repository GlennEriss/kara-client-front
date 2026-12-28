'use client'

import { useCollectionChangeSync } from '@/domains/infrastructure/realtime/useCollectionChangeSync'

const WATCHED = ['caisseContracts', 'caisseSpecialeDemands'] as const
const QUERY_KEYS = [['caisse-contracts'], ['caisse-contracts-stats'], ['caisse-contract'], ['caisse-contract-payments'], ['caisseSpecialeDemands'], ['caisseSpecialeDemandsStats']] as const

/** Suivi multi-admin pour la page /caisse-speciale (contrats). */
export function useCaisseSpecialeContractsRealtimeSync(enabled = true) {
  useCollectionChangeSync(WATCHED, QUERY_KEYS, enabled)
}
