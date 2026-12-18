/**
 * Désactivation du compte d'un membre (réservée au super administrateur).
 *
 * Un compte désactivé (`isActive: false`) ne peut plus se connecter à l'espace
 * membre ni à l'app membre, sort des relances et apparaît dans l'onglet
 * « Désactivés ». La trace (qui, quand, pourquoi) reste sur la fiche du membre ;
 * l'historique complet est dans le journal d'administration.
 */

export const ACCOUNT_REASON_MIN_LENGTH = 3
export const ACCOUNT_REASON_MAX_LENGTH = 500

/** Champs de trace que seul le super administrateur peut modifier (voir firestore.rules). */
export const ACCOUNT_STATUS_FIELDS = [
  'isActive',
  'deactivatedAt',
  'deactivatedBy',
  'deactivatedByName',
  'deactivationReason',
  'reactivatedAt',
  'reactivatedBy',
  'reactivatedByName',
] as const

export interface AccountStatusActor {
  adminId: string
  adminName: string
}

/** Motif nettoyé, ou une erreur lisible par l'administrateur. */
export function normalizeAccountReason(value: unknown): string {
  const reason = typeof value === 'string' ? value.trim().replace(/\s+\n/g, '\n') : ''
  if (reason.length < ACCOUNT_REASON_MIN_LENGTH)
    throw new Error(`Précisez le motif (${ACCOUNT_REASON_MIN_LENGTH} caractères minimum).`)
  if (reason.length > ACCOUNT_REASON_MAX_LENGTH)
    throw new Error(`Le motif ne doit pas dépasser ${ACCOUNT_REASON_MAX_LENGTH} caractères.`)
  return reason
}

/**
 * Champs à écrire sur `users/{id}`. `timestamp` est l'horodatage serveur du SDK
 * utilisé (client ou admin), pour que la date ne dépende pas de l'appareil.
 */
export function deactivationUpdate<T>(actor: AccountStatusActor, reason: unknown, timestamp: T) {
  return {
    isActive: false,
    deactivatedAt: timestamp,
    deactivatedBy: actor.adminId,
    deactivatedByName: actor.adminName,
    deactivationReason: normalizeAccountReason(reason),
    updatedAt: timestamp,
  }
}

export function reactivationUpdate<T>(actor: AccountStatusActor, timestamp: T) {
  return {
    isActive: true,
    reactivatedAt: timestamp,
    reactivatedBy: actor.adminId,
    reactivatedByName: actor.adminName,
    updatedAt: timestamp,
  }
}

function toDate(value: unknown): Date | null {
  if (!value) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (typeof (value as { toDate?: unknown }).toDate === 'function') return (value as { toDate: () => Date }).toDate()
  const date = new Date(value as string)
  return Number.isNaN(date.getTime()) ? null : date
}

export interface AccountStatus {
  active: boolean
  deactivatedAt: Date | null
  deactivatedByName: string
  reason: string
  reactivatedAt: Date | null
  reactivatedByName: string
}

/** État du compte. Sans champ `isActive`, le membre est actif (même règle que la liste). */
export function accountStatusOf(member: Record<string, unknown> | null | undefined): AccountStatus {
  return {
    active: member?.isActive !== false,
    deactivatedAt: toDate(member?.deactivatedAt),
    deactivatedByName: typeof member?.deactivatedByName === 'string' ? member.deactivatedByName : '',
    reason: typeof member?.deactivationReason === 'string' ? member.deactivationReason : '',
    reactivatedAt: toDate(member?.reactivatedAt),
    reactivatedByName: typeof member?.reactivatedByName === 'string' ? member.reactivatedByName : '',
  }
}

/** « Désactivé le 18/12/2026 par Marie » (date de Libreville). */
export function deactivationSummary(status: AccountStatus): string {
  if (status.active) return 'Compte actif'
  const when = status.deactivatedAt
    ? ` le ${status.deactivatedAt.toLocaleDateString('fr-FR', { timeZone: 'Africa/Libreville' })}`
    : ''
  const who = status.deactivatedByName ? ` par ${status.deactivatedByName}` : ''
  return `Compte désactivé${when}${who}`
}
