import type { CaisseContract } from '@/types/types'
import type { EarlyWithdrawalFilter } from '@/domains/financial/refunds/earlyWithdrawalFilter'

export type ContractStatusFilter = CaisseContract['status'] | 'all'
export type ContractTypeFilter = 'INDIVIDUAL' | 'GROUP' | 'all'
export type CaisseTypeFilter =
  | 'STANDARD'
  | 'JOURNALIERE'
  | 'LIBRE'
  | 'STANDARD_CHARITABLE'
  | 'JOURNALIERE_CHARITABLE'
  | 'LIBRE_CHARITABLE'
  | 'all'

export type SpecificCaisseTypeFilter = Exclude<CaisseTypeFilter, 'all'>

/**
 * Tranche de retard, onglet Retard : J+0 à 3 (sans pénalité) ou J+4 et plus
 * (pénalités, puis défaillance après J+12).
 */
export type OverdueBandFilter = 'all' | 'J0_3' | 'J4_PLUS'

export interface ContractFilters {
  status?: ContractStatusFilter
  contractType?: ContractTypeFilter
  caisseType?: CaisseTypeFilter
  caisseTypes?: SpecificCaisseTypeFilter[]
  memberId?: string
  groupeId?: string
  createdAtFrom?: Date
  createdAtTo?: Date
  nextDueAtFrom?: Date
  nextDueAtTo?: Date
  overdueOnly?: boolean
  /** Ne s'applique qu'avec `overdueOnly`. */
  overdueBand?: OverdueBandFilter
  earlyWithdrawal?: EarlyWithdrawalFilter
  search?: string
  monthlyAmountMin?: number
  monthlyAmountMax?: number
  contractAmountMin?: number
  contractAmountMax?: number
  bonusAmountMin?: number
  bonusAmountMax?: number
  penaltiesAmountMin?: number
  penaltiesAmountMax?: number
  paidAmountMin?: number
  paidAmountMax?: number
  durationMonthsMin?: number
  durationMonthsMax?: number
  paymentCountMin?: number
  paymentCountMax?: number
}

export interface PaginationParams {
  limit: number
  cursor?: string | null
}

export interface PaginatedContracts {
  items: CaisseContract[]
  total: number
  nextCursor: string | null
}

export interface ContractStats {
  total: number
  draft: number
  active: number
  late: number
  closed: number
  /**
   * Contrats clos : terminés au terme (`CLOSED`) comme par anticipation
   * (`RESCINDED`). Une sortie avant terme se solde par un `CLOSED`, les deux
   * statuts sont donc comptés ensemble.
   */
  closedTotal: number
  /**
   * Contrats clos, par famille de caisse. Chaque famille réunit le type et sa
   * variante charitable : « Standard » = STANDARD + STANDARD_CHARITABLE.
   */
  closedByCaisseType: { STANDARD: number; JOURNALIERE: number; LIBRE: number }
  group: number
  individual: number
  byCaisseType: Record<string, number>
  /** Somme des nominalPaid de tous les contrats, tous statuts (pour la carte "Montant Total"). */
  totalPaidSum: number
}
