'use client'

import { useCollectionChangeSync } from '@/domains/infrastructure/realtime/useCollectionChangeSync'

const WATCHED = ['vehicle-insurances'] as const
const QUERY_KEYS = [['vehicle-insurances']] as const

/** Suivi multi-admin pour le module Véhicules (liste, détail, édition). */
export function useVehicleInsurancesRealtimeSync(enabled = true) {
  useCollectionChangeSync(WATCHED, QUERY_KEYS, enabled)
}
