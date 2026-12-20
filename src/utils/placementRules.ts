/**
 * Règles métier des placements partagées par le site, la passerelle mobile et
 * le tableau de bord : date de 1re commission, règlement d'une sortie
 * anticipée, terme atteint et retard.
 *
 * Les comparaisons se font au jour près, à l'heure du Gabon, pour ne pas
 * dépendre du fuseau de l'appareil ou du serveur.
 */
import type { CommissionPaymentPlacement, Placement } from '@/types/types'
import { addContractMonths } from './contract-months'
import { calculateMonthlyCommission, calculateTotalCommissions, roundFcfa } from './placementMoney'

export const PLACEMENT_TIME_ZONE = 'Africa/Libreville'

const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: PLACEMENT_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const toDate = (value: unknown): Date | null => {
  if (!value) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (typeof (value as { toDate?: unknown }).toDate === 'function') return (value as { toDate: () => Date }).toDate()
  if (typeof value === 'string' || typeof value === 'number') {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? null : date
  }
  return null
}

/** « 2026-12-20 » : le jour d'une date à l'heure du Gabon. */
export function placementDayKey(value: unknown): string {
  const date = toDate(value)
  return date ? dayFormatter.format(date) : ''
}

/** « 20/12/2026 » à l'heure du Gabon. */
export function placementDayLabel(value: unknown): string {
  const date = toDate(value)
  return date ? date.toLocaleDateString('fr-FR', { timeZone: PLACEMENT_TIME_ZONE }) : ''
}

// ─── Date de 1re commission (versements mensuels) ──────────────────────────

const KEY = /^(\d{4})-(\d{2})-(\d{2})$/

/** Jour + n mois, plafonné au dernier jour du mois (31 janv + 1 mois = 28 févr). */
function addMonthsToDayKey(key: string, months: number): string {
  const match = KEY.exec(key)
  if (!match) return ''
  const total = Number(match[2]) - 1 + months
  const year = Number(match[1]) + Math.floor(total / 12)
  const month = ((total % 12) + 12) % 12
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  const dayOfMonth = Math.min(Number(match[3]), lastDay)
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(dayOfMonth).padStart(2, '0')}`
}

function addDaysToDayKey(key: string, days: number): string {
  const match = KEY.exec(key)
  if (!match) return ''
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days)).toISOString().slice(0, 10)
}

/**
 * Vérifie la date de 1re commission choisie par l'administrateur. Elle doit
 * tomber après le début du placement et au plus tard un mois après : la
 * première commission rémunère au plus un mois de placement. Comparaison au
 * jour, à l'heure du Gabon.
 */
export function validateFirstCommissionDate(startDate: Date, value: unknown): Date {
  const date = toDate(value)
  if (!date) throw new Error('La date de la 1re commission est invalide.')
  const day = placementDayKey(date)
  const startKey = placementDayKey(startDate)
  const latest = addMonthsToDayKey(startKey, 1)
  if (day <= startKey) {
    throw new Error('La 1re commission doit tomber après la date de début du placement.')
  }
  if (day > latest) {
    throw new Error(
      `La 1re commission doit tomber au plus tard un mois après le début (le ${latest.split('-').reverse().join('/')}).`
    )
  }
  return date
}

/**
 * Bornes du champ de saisie (AAAA-MM-JJ) à partir de la date de début
 * (AAAA-MM-JJ) : valeur proposée (un mois après), minimum et maximum.
 */
export function firstCommissionInputBounds(startKey: string): { value: string; min: string; max: string } | null {
  if (!KEY.test(startKey)) return null
  const max = addMonthsToDayKey(startKey, 1)
  return { value: max, min: addDaysToDayKey(startKey, 1), max }
}

// ─── Terme du placement ────────────────────────────────────────────────────

type TermSource = Pick<Placement, 'endDate'>
type CommissionDates = Array<Pick<CommissionPaymentPlacement, 'dueDate' | 'status'>>

/** Date de fin du placement ; à défaut, la dernière échéance générée. */
export function placementTermDate(placement: TermSource, commissions: CommissionDates = []): Date | null {
  const end = toDate(placement.endDate)
  if (end) return end
  const dates = commissions
    .filter((commission) => commission.status !== 'Canceled')
    .map((commission) => toDate(commission.dueDate))
    .filter((date): date is Date => !!date)
    .sort((a, b) => a.getTime() - b.getTime())
  return dates[dates.length - 1] ?? null
}

/** Le terme est-il atteint au jour `now` (heure du Gabon) ? Sans date connue : oui. */
export function isPlacementTermReached(placement: TermSource, commissions: CommissionDates = [], now = new Date()): boolean {
  const term = placementTermDate(placement, commissions)
  return !term || placementDayKey(now) >= placementDayKey(term)
}

// ─── Retard ────────────────────────────────────────────────────────────────

/**
 * Un placement actif est en retard si sa plus ancienne commission due est
 * passée. `nextCommissionDate` est recalculée à chaque paiement ; on ne se fie
 * pas au seul indicateur enregistré, qui n'évolue pas avec le temps.
 */
export function isPlacementOverdue(placement: object, now = new Date()): boolean {
  // Accepte un Placement comme un document Firestore brut.
  const record = placement as { status?: unknown; nextCommissionDate?: unknown; hasOverdueCommission?: unknown }
  if (String(record.status || '').toLowerCase() !== 'active') return false
  if (record.hasOverdueCommission === true) return true
  const next = placementDayKey(record.nextCommissionDate)
  return !!next && next < placementDayKey(now)
}

// ─── Sortie anticipée ──────────────────────────────────────────────────────

export interface EarlyExitSettlement {
  /** Commissions versées avec la sortie. */
  commissionDue: number
  /** Capital + commissions versées avec la sortie. */
  payoutAmount: number
  /** Commissions échues non payées, réglées par la sortie. */
  settledCommissionIds: string[]
}

/** Mois complets écoulés entre le début et la date de sortie. */
export function fullMonthsElapsed(startDate: Date, effectiveDate: Date): number {
  let months =
    (effectiveDate.getFullYear() - startDate.getFullYear()) * 12 + (effectiveDate.getMonth() - startDate.getMonth())
  if (effectiveDate.getDate() < startDate.getDate()) months--
  return Math.max(0, months)
}

/**
 * Ce que l'association verse lors d'une sortie anticipée.
 *
 * - Versements mensuels : le capital et les commissions déjà échues mais non
 *   payées (elles sont dues, la sortie ne les efface pas). Pas de commission
 *   en plus : chaque mois écoulé a déjà sa commission.
 * - Tout à la fin : le capital et une commission mensuelle si au moins un mois
 *   complet s'est écoulé depuis le début.
 */
export function earlyExitSettlement(
  placement: Pick<Placement, 'amount' | 'rate' | 'payoutMode' | 'startDate' | 'createdAt'>,
  commissions: Array<Pick<CommissionPaymentPlacement, 'id' | 'dueDate' | 'status' | 'amount'>>,
  effectiveDate: Date
): EarlyExitSettlement {
  if (Number.isNaN(effectiveDate.getTime())) throw new Error('La date effective du retrait est invalide')
  const startDate = toDate(placement.startDate) ?? toDate(placement.createdAt)
  if (!startDate) throw new Error('La date de début du placement est invalide')
  const capital = roundFcfa(placement.amount)
  const monthly = calculateMonthlyCommission(placement.amount, placement.rate)

  if (placement.payoutMode === 'MonthlyCommission_CapitalEnd' && commissions.length > 0) {
    const exitDay = placementDayKey(effectiveDate)
    const settled = commissions.filter(
      (commission) => commission.status === 'Due' && placementDayKey(commission.dueDate) <= exitDay
    )
    const commissionDue = roundFcfa(settled.reduce((sum, commission) => sum + roundFcfa(commission.amount), 0))
    return {
      commissionDue,
      payoutAmount: roundFcfa(capital + commissionDue),
      settledCommissionIds: settled.map((commission) => commission.id),
    }
  }

  // Tout à la fin, ou échéancier jamais généré : une commission après un mois complet.
  const commissionDue = fullMonthsElapsed(startDate, effectiveDate) >= 1 ? monthly : 0
  return { commissionDue, payoutAmount: roundFcfa(capital + commissionDue), settledCommissionIds: [] }
}

// ─── Échéancier prévu ──────────────────────────────────────────────────────

type ScheduleSource = Pick<
  Placement,
  'amount' | 'rate' | 'periodMonths' | 'payoutMode' | 'commissionConvention' | 'startDate' | 'endDate' | 'firstCommissionDate' | 'createdAt'
>

/**
 * Commissions prévues par le contrat, dans l'ordre : celles que le dépôt du
 * contrat signé crée, et celles d'un brouillon affichées à titre prévisionnel.
 * - versements mensuels : une par mois, la 1re un mois après le début (terme
 *   échu) ou à la date choisie ; le jour du début pour les anciens placements ;
 * - tout à la fin : une seule, du total des commissions, à la date de fin.
 */
export function plannedPlacementCommissions(placement: ScheduleSource): Array<{ dueDate: Date; amount: number }> {
  const startDate = toDate(placement.startDate) ?? toDate(placement.createdAt) ?? new Date()
  const arrears = (placement.commissionConvention ?? 'advance') === 'arrears'
  if (placement.payoutMode === 'MonthlyCommission_CapitalEnd') {
    const amount = calculateMonthlyCommission(placement.amount, placement.rate)
    const anchor = arrears ? toDate(placement.firstCommissionDate) : null
    return Array.from({ length: placement.periodMonths }, (_, i) => ({
      dueDate: anchor ? addContractMonths(anchor, i) : addContractMonths(startDate, i + (arrears ? 1 : 0)),
      amount,
    }))
  }
  if (placement.payoutMode === 'CapitalPlusCommission_End') {
    const endDate =
      toDate(placement.endDate) ??
      addContractMonths(startDate, arrears ? placement.periodMonths : placement.periodMonths - 1)
    return [{ dueDate: endDate, amount: calculateTotalCommissions(placement.amount, placement.rate, placement.periodMonths) }]
  }
  return []
}
