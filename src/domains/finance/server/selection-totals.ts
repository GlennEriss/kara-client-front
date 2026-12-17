/**
 * Totaux de la sélection pour l'application mobile.
 *
 * Mêmes règles que les tags du site (`@/lib/totals/selection-totals`) : un
 * administrateur lit les mêmes montants sur le web et sur son téléphone. Les
 * lignes reçues ici sont déjà filtrées (recherche, statut, filtres avancés),
 * toutes pages confondues.
 */

import type { CreditContract } from '@/types/types'
import {
  caisseImprevueContractTotals,
  caisseImprevueDemandTotals,
  caisseSpecialeContractTotals,
  caisseSpecialeDemandTotals,
  creditContractTotals,
  creditDemandTotals,
  type SelectionTotal,
} from '@/lib/totals/selection-totals'
import type { FinanceModule } from '../actions'
import { isCreditModule } from '../credit-module'

type Row = Record<string, any>

/** Timestamp Firestore, chaîne ISO ou Date → Date (ou undefined). */
function toDate(value: unknown): Date | undefined {
  if (!value) return undefined
  if (value instanceof Date) return value
  if (typeof (value as { toDate?: unknown }).toDate === 'function') return (value as { toDate: () => Date }).toDate()
  const date = new Date(value as string)
  return Number.isNaN(date.getTime()) ? undefined : date
}

/** Lignes de contrats projetées par `presentedContracts` (avec `financeView`). */
export function financeContractTotals(rows: Row[], module: FinanceModule, now = new Date()): SelectionTotal[] {
  if (isCreditModule(module)) {
    const contracts = rows.map((row) => ({ ...row, nextDueAt: toDate(row.nextDueAt) }) as unknown as CreditContract)
    // Le retard affiché sur les cartes mobiles tient compte des échéances impayées :
    // on reprend ce calcul plutôt que la seule date de prochaine échéance.
    const overdueIds = new Set(rows.filter((row) => row.financeView?.overdue).map((row) => row.id))
    const penaltiesById = new Map(rows.map((row) => [row.id, Number(row.financeView?.penalties) || 0]))
    return creditContractTotals(
      contracts,
      now,
      (contract) => overdueIds.has(contract.id),
      (contract) => penaltiesById.get(contract.id) ?? 0,
    )
  }
  if (module === 'caisse-speciale') return caisseSpecialeContractTotals(rows as never)
  return caisseImprevueContractTotals(
    rows.map((row) => ({ ...row, overdueSummary: row.contractCard?.overdueSummary ?? undefined })) as never,
  )
}

/** Demandes brutes, déjà filtrées comme la liste. */
export function financeDemandTotals(rows: Row[], module: FinanceModule): SelectionTotal[] {
  if (isCreditModule(module)) return creditDemandTotals(rows as never)
  if (module === 'caisse-speciale') return caisseSpecialeDemandTotals(rows as never)
  return caisseImprevueDemandTotals(rows as never)
}
