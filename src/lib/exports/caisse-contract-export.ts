/**
 * Colonnes des exports PDF / Excel des contrats de caisse.
 *
 * Un seul module pour le site et pour l'application mobile : les deux
 * produisent exactement le même tableau. Les montants restent des nombres
 * (utilisables dans Excel) ; `formatExportCell` les met en forme pour le PDF.
 */

import { actualContractNominalPaid } from '@/services/caisse/bonus'
import { resolveContractEndAt } from '@/services/caisse/contractDates'
import { sumCINominalPaid } from '@/services/refunds/final-refund-policy'
import { formatForfaitCI, getContractEndDate } from '@/utils/caisse-imprevue-utils'

export const CAISSE_SPECIALE_EXPORT_COLUMNS = [
  'ID contrat',
  'Nom',
  'Prénom',
  'Date début',
  'Date fin',
  'Type de caisse',
  'Mensualité (FCFA)',
  'Nombre de versements',
  'Montant total versé (FCFA)',
  'Restant (FCFA)',
  'Durée (mois)',
] as const

export const CAISSE_IMPREVUE_EXPORT_COLUMNS = [
  'ID contrat',
  'Nom',
  'Prénom',
  'Date début',
  'Date fin',
  'Catégorie',
  'Mensualité (FCFA)',
  'Nombre de versements',
  'Montant total versé (FCFA)',
  'Restant (FCFA)',
  'Durée (mois)',
] as const

/** Colonnes alignées à droite dans le PDF. */
export const EXPORT_AMOUNT_COLUMNS = new Set<string>([
  'Mensualité (FCFA)',
  'Montant total versé (FCFA)',
  'Restant (FCFA)',
])

export type ExportCell = string | number
export type CaisseSpecialeExportRow = Record<(typeof CAISSE_SPECIALE_EXPORT_COLUMNS)[number], ExportCell>
export type CaisseImprevueExportRow = Record<(typeof CAISSE_IMPREVUE_EXPORT_COLUMNS)[number], ExportCell>

const CAISSE_TYPE_LABELS: Record<string, string> = {
  STANDARD: 'Standard',
  JOURNALIERE: 'Journalière',
  LIBRE: 'Libre',
  STANDARD_CHARITABLE: 'Standard charitable',
  JOURNALIERE_CHARITABLE: 'Journalière charitable',
  LIBRE_CHARITABLE: 'Libre charitable',
}

type Payment = { status?: string; accumulatedAmount?: number; targetAmount?: number; amount?: number; versements?: { amount?: number }[] }

/** Timestamp Firestore, chaîne ou Date → Date valide (ou null). */
function toDate(value: unknown): Date | null {
  if (!value) return null
  const raw =
    typeof (value as { toDate?: unknown }).toDate === 'function'
      ? (value as { toDate: () => Date }).toDate()
      : value instanceof Date
        ? value
        : new Date(value as string | number)
  return Number.isNaN(raw.getTime()) ? null : raw
}

/** Date au format jj/mm/aaaa, à l'heure de Libreville (même résultat sur le serveur). */
export function formatExportDate(value: unknown): string {
  const date = toDate(value)
  return date
    ? date.toLocaleDateString('fr-FR', { timeZone: 'Africa/Libreville', day: '2-digit', month: '2-digit', year: 'numeric' })
    : ''
}

/** Mise en forme d'une cellule pour le PDF : montants avec séparateur de milliers. */
export function formatExportCell(column: string, value: ExportCell): string {
  if (typeof value !== 'number') return value
  return EXPORT_AMOUNT_COLUMNS.has(column)
    ? new Intl.NumberFormat('fr-FR').format(Math.round(value)).replace(/ | /g, ' ')
    : String(value)
}

const paidCount = (payments: Payment[]) => payments.filter((payment) => payment.status === 'PAID').length
const amount = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0)

export function caisseSpecialeExportRow(
  contract: Record<string, any>,
  identity: { lastName?: string; firstName?: string; groupName?: string },
  payments: Payment[],
): CaisseSpecialeExportRow {
  const monthly = amount(contract.monthlyAmount)
  const months = amount(contract.monthsPlanned)
  const paid = actualContractNominalPaid(contract as never, payments as never)
  const isFree = contract.caisseType === 'LIBRE' || contract.caisseType === 'LIBRE_CHARITABLE'
  const end = resolveContractEndAt({
    contractEndAt: toDate(contract.contractEndAt),
    contractStartAt: toDate(contract.contractStartAt),
    firstPaymentDate: toDate(contract.firstPaymentDate),
    monthsPlanned: months,
    caisseType: contract.caisseType,
  })
  return {
    'ID contrat': String(contract.id ?? ''),
    Nom: identity.groupName || identity.lastName || '',
    Prénom: identity.groupName ? '' : identity.firstName || '',
    'Date début': formatExportDate(contract.contractStartAt ?? contract.firstPaymentDate),
    'Date fin': formatExportDate(end),
    'Type de caisse': CAISSE_TYPE_LABELS[contract.caisseType] ?? contract.caisseType ?? '',
    'Mensualité (FCFA)': monthly,
    'Nombre de versements': paidCount(payments),
    'Montant total versé (FCFA)': paid,
    // Une caisse libre n'a pas d'objectif fixe : rien ne reste « dû ».
    'Restant (FCFA)': isFree ? 0 : Math.max(0, monthly * months - paid),
    'Durée (mois)': months,
  }
}

export function caisseImprevueExportRow(contract: Record<string, any>, payments: Payment[]): CaisseImprevueExportRow {
  const paid = sumCINominalPaid(payments as never)
  const nominal = amount(contract.subscriptionCINominal) || amount(contract.subscriptionCIAmountPerMonth) * amount(contract.subscriptionCIDuration)
  const code = String(contract.subscriptionCICode ?? '').trim()
  const label = String(contract.subscriptionCILabel ?? '').trim()
  return {
    'ID contrat': String(contract.id ?? ''),
    Nom: contract.memberLastName ?? '',
    Prénom: contract.memberFirstName ?? '',
    'Date début': formatExportDate(contract.firstPaymentDate),
    'Date fin': formatExportDate(getContractEndDate(contract)),
    Catégorie: formatForfaitCI(code, label),
    'Mensualité (FCFA)': amount(contract.subscriptionCIAmountPerMonth),
    'Nombre de versements': paidCount(payments),
    'Montant total versé (FCFA)': paid,
    'Restant (FCFA)': Math.max(0, nominal - paid),
    'Durée (mois)': amount(contract.subscriptionCIDuration),
  }
}

/**
 * Contenu du PDF de marque (site et application mobile) : titre, filtres,
 * cartes de synthèse, tableau et ligne de total.
 */
export function caisseContractListPdfContent(
  kind: 'caisse-speciale' | 'caisse-imprevue',
  rows: Array<Record<string, ExportCell>>,
  scope?: string,
) {
  const columns: readonly string[] = kind === 'caisse-speciale' ? CAISSE_SPECIALE_EXPORT_COLUMNS : CAISSE_IMPREVUE_EXPORT_COLUMNS
  const sum = (column: string) => rows.reduce((total, row) => total + amount(row[column]), 0)
  const money = (value: number) => `${formatExportCell('Restant (FCFA)', value)} FCFA`
  const paid = sum('Montant total versé (FCFA)')
  const remaining = sum('Restant (FCFA)')
  const versements = sum('Nombre de versements')
  const title = kind === 'caisse-speciale' ? 'Contrats Caisse Spéciale' : 'Contrats Caisse Imprévue'
  return {
    title,
    lines: [scope ? `Filtres : ${scope}` : 'Tous les contrats', `${rows.length} contrat(s)`],
    cards: [
      { label: 'Contrats', value: String(rows.length), tone: 'info' as const },
      { label: 'Montant total versé', value: money(paid), tone: 'success' as const },
      { label: 'Restant à verser', value: money(remaining), tone: 'warning' as const },
      { label: 'Versements enregistrés', value: String(versements), tone: 'brand' as const },
    ],
    headers: [...columns],
    rows: rows.map((row) => columns.map((column) => formatExportCell(column, row[column] ?? ''))),
    foot: columns.map((column, index) =>
      index === 0
        ? 'TOTAL'
        : EXPORT_AMOUNT_COLUMNS.has(column) && column !== 'Mensualité (FCFA)'
          ? formatExportCell(column, sum(column))
          : column === 'Nombre de versements'
            ? String(versements)
            : '',
    ),
    columnStyles: Object.fromEntries(
      columns.flatMap((column, index) =>
        EXPORT_AMOUNT_COLUMNS.has(column)
          ? [[index, { halign: 'right' }]]
          : ['Date début', 'Date fin', 'Nombre de versements', 'Durée (mois)'].includes(column)
            ? [[index, { halign: 'center' }]]
            : [],
      ),
    ),
    emptyMessage: 'Aucun contrat à exporter avec les critères actuels.',
    fontSize: 7.5,
  }
}
