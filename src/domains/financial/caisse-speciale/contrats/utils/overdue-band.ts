import type { OverdueBandFilter } from '../entities/contract-filters.types'

const DAY_MS = 24 * 60 * 60 * 1000
const OVERDUE_CANDIDATE_STATUSES = ['ACTIVE', 'LATE_NO_PENALTY', 'LATE_WITH_PENALTY']

/**
 * Tranche de retard d'un contrat, ou `null` s'il n'est pas en retard.
 *
 * Le statut enregistré n'est recalculé qu'au fil des opérations : une échéance
 * dépassée prime donc sur lui, avec les fenêtres du moteur (J+0..3, puis J+4).
 */
export function caisseContractOverdueBand(
  contract: { status?: string | null; nextDueAt?: Date | string | number | null },
  now = new Date(),
): Exclude<OverdueBandFilter, 'all'> | null {
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  const raw = contract.nextDueAt ? new Date(contract.nextDueAt as Date) : null
  if (raw && !Number.isNaN(raw.getTime()) && OVERDUE_CANDIDATE_STATUSES.includes(String(contract.status))) {
    raw.setHours(0, 0, 0, 0)
    if (raw < today) return Math.round((today.getTime() - raw.getTime()) / DAY_MS) <= 3 ? 'J0_3' : 'J4_PLUS'
  }
  if (contract.status === 'LATE_NO_PENALTY') return 'J0_3'
  if (contract.status === 'LATE_WITH_PENALTY') return 'J4_PLUS'
  return null
}
