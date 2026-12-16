import { mapWithConcurrency } from '@/utils/mapWithConcurrency'
import { caisseImprevueExportRow, caisseSpecialeExportRow } from '@/lib/exports/caisse-contract-export'
import type { FinanceServices } from './services'

/**
 * Lignes de l'export des contrats de caisse pour l'application : mêmes
 * colonnes que sur le site (`@/lib/exports/caisse-contract-export`).
 */
export function caisseContractExportRows(
  services: FinanceServices,
  module: 'caisse-speciale' | 'caisse-imprevue',
  rows: Record<string, any>[],
) {
  return mapWithConcurrency(rows, 8, async (row) => {
    if (module === 'caisse-imprevue')
      return caisseImprevueExportRow(row, await services.ciPayments.getPaymentsByContractId(row.id))
    const isGroup = row.contractType === 'GROUP' || !row.memberId
    return caisseSpecialeExportRow(
      row,
      isGroup
        ? { groupName: row.memberName }
        : { lastName: row.memberLastName || row.memberName, firstName: row.memberFirstName },
      await services.csPayments.listPayments(row.id),
    )
  })
}
