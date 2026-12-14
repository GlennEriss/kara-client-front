'use client'

/**
 * Totaux des listes paginées côté serveur.
 *
 * Ces listes n'ont en mémoire que la page affichée. Pour que les totaux portent
 * sur toute la sélection, on relit l'ensemble des éléments qui répondent aux
 * mêmes filtres — le chemin déjà utilisé par les exports — puis on agrège.
 *
 * Chaque clé commence par celle de la liste : une invalidation de la liste
 * (après un versement, une décision…) recalcule aussi les totaux.
 */

import { useQuery } from '@tanstack/react-query'

import type { ContractCIFilters } from '@/domains/financial/caisse-imprevue/entities/contract-filters.types'
import { getContractsCIForExport } from '@/domains/financial/caisse-imprevue/services/getContractsCIForExport'
import type { ContractListScope } from '@/domains/financial/caisse-imprevue/utils/contract-pagination'
import type { ContractFilters } from '@/domains/financial/caisse-speciale/contrats/entities/contract-filters.types'
import { CaisseContractsService } from '@/domains/financial/caisse-speciale/contrats/services/CaisseContractsService'
import { RepositoryFactory } from '@/factories/RepositoryFactory'
import { ServiceFactory } from '@/factories/ServiceFactory'
import {
  caisseImprevueContractTotals,
  caisseImprevueDemandTotals,
  caisseSpecialeContractTotals,
  caisseSpecialeDemandTotals,
  placementDemandTotals,
  type SelectionTotal,
} from '@/lib/totals/selection-totals'
import type { DemandFilters } from '@/domains/financial/caisse-imprevue/entities/demand-filters.types'
import { CaisseImprevueService } from '@/domains/financial/caisse-imprevue/services/CaisseImprevueService'
import type {
  CaisseSpecialeDemandFilters,
  ContractCI,
  PlacementDemandFilters,
} from '@/types/types'

export type SelectionTotalsResult = { count: number; items: SelectionTotal[] }

const STALE_TIME = 60 * 1000

/** Sans pagination : les totaux portent sur toute la sélection. */
function withoutPagination<T extends { page?: number; limit?: number | null }>(filters: T): T {
  const rest = { ...filters }
  delete rest.page
  delete rest.limit
  return rest
}

export function useCaisseSpecialeContractTotals(filters: ContractFilters) {
  return useQuery<SelectionTotalsResult>({
    queryKey: ['caisse-contracts', 'selection-totals', filters],
    queryFn: async () => {
      const contracts = await CaisseContractsService.getInstance().getContractsForExport(filters)
      return { count: contracts.length, items: caisseSpecialeContractTotals(contracts) }
    },
    staleTime: STALE_TIME,
  })
}

/** Reste à rembourser de l'aide en cours de chaque contrat qui en a une. */
async function loadCurrentSupportRemaining(contracts: ContractCI[]): Promise<Map<string, number>> {
  const repository = RepositoryFactory.getSupportCIRepository()
  const entries = await Promise.all(
    contracts
      .filter((contract) => contract.currentSupportId)
      .map(async (contract) => {
        const support = await repository.getSupportById(contract.id, contract.currentSupportId as string)
        return [contract.id, Number(support?.amountRemaining) || 0] as const
      }),
  )
  return new Map(entries)
}

export function useCaisseImprevueContractTotals(filters: ContractCIFilters, scope: ContractListScope) {
  return useQuery<SelectionTotalsResult>({
    queryKey: ['contractsCI', 'selection-totals', filters, scope],
    queryFn: async () => {
      const contracts = await getContractsCIForExport(filters, scope)
      const supportRemaining = await loadCurrentSupportRemaining(contracts)
      return { count: contracts.length, items: caisseImprevueContractTotals(contracts, supportRemaining) }
    },
    staleTime: STALE_TIME,
  })
}

export function useCaisseSpecialeDemandTotals(filters: CaisseSpecialeDemandFilters) {
  const allFilters = { ...withoutPagination(filters), limit: null }
  return useQuery<SelectionTotalsResult>({
    queryKey: ['caisseSpecialeDemands', 'selection-totals', allFilters],
    queryFn: async () => {
      const result = await ServiceFactory.getCaisseSpecialeService().getDemandsWithFilters(allFilters)
      return { count: result.items.length, items: caisseSpecialeDemandTotals(result.items) }
    },
    staleTime: STALE_TIME,
  })
}

export function useCaisseImprevueDemandTotals(filters: DemandFilters) {
  return useQuery<SelectionTotalsResult>({
    queryKey: ['caisse-imprevue-demands', 'selection-totals', filters],
    queryFn: async () => {
      const result = await CaisseImprevueService.getInstance().getPaginatedDemands(filters, null)
      return { count: result.items.length, items: caisseImprevueDemandTotals(result.items) }
    },
    staleTime: STALE_TIME,
  })
}

export function usePlacementDemandTotals(filters: PlacementDemandFilters) {
  const allFilters = withoutPagination(filters)
  return useQuery<SelectionTotalsResult>({
    queryKey: ['placementDemands', 'selection-totals', allFilters],
    queryFn: async () => {
      const demands = await ServiceFactory.getPlacementService().getDemandsWithFilters(allFilters)
      return { count: demands.length, items: placementDemandTotals(demands) }
    },
    staleTime: STALE_TIME,
  })
}
