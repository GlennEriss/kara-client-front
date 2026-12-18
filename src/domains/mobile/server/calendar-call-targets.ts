/**
 * Appels à planifier depuis le calendrier mobile : retards et versements à
 * venir d'une même personne deviennent un seul appel, identifié comme sur le
 * site (clé de personne et nom de produit identiques) pour que les lots
 * créés depuis le web et depuis l'app se complètent sans doublon.
 */
import type { Firestore } from 'firebase-admin/firestore'
import { adminFirestore } from '@/firebase/adminFirestore'
import { firebaseCollectionNames as names } from '@/constantes/firebase-collection-names'
// eslint-disable-next-line no-restricted-imports -- même forme d'appel que les lots du site.
import type { CallPlanTarget } from '@/services/call-logs/callPlan'
import { mobileDateKey, type MobileCalendarEvent, type MobileModule } from '../contracts'
import { getMobileCalendar } from './calendar-service'

/** Même libellé de produit que les listes du calendrier du site. */
export const MOBILE_CALL_PRODUCTS: Record<MobileModule, string> = {
  'caisse-speciale': 'Caisse Spéciale',
  'caisse-imprevue': 'Caisse Imprévue',
  'credit-speciale': 'Crédit Spéciale',
  'credit-fixe': 'Crédit Fixe',
  'caisse-aide': 'Crédit Aide',
  placement: 'Placement',
}

export interface CalendarCallSelection {
  id: string
  /** AAAA-MM-JJ : indique le mois du calendrier à relire. */
  date: string
}

/** Personne titulaire du contrat, avec ses coordonnées. */
export interface CallOwner {
  memberId?: string
  groupId?: string
  matricule?: string
  name?: string
  isGroup: boolean
  phone?: string
  whatsappNumber?: string
}

export type CalendarCallReason = 'overdue' | 'upcoming'

/** Une échéance non réglée est en retard avant aujourd'hui, à venir ensuite. */
export function calendarCallReason(event: MobileCalendarEvent, today: string): CalendarCallReason | null {
  if (event.status === 'paid' || event.status === 'cancelled') return null
  if (event.remainingAmount !== null && event.remainingAmount <= 0) return null
  return event.date < today ? 'overdue' : 'upcoming'
}

/** Même clé que le journal des appels et les lots du site. */
export function callPersonKey(owner: CallOwner, fallbackName: string): string {
  if (owner.groupId) return `gid:${owner.groupId}`
  if (owner.memberId) return `uid:${owner.memberId}`
  const matricule = owner.matricule?.trim()
  if (matricule) return `mat:${matricule}`
  return `${owner.isGroup ? 'g' : 'm'}:${(owner.name || fallbackName).trim().toLowerCase()}`
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

/**
 * Un appel par personne. Le retard donne le motif ; les échéances à venir
 * restent jointes à l'appel.
 */
export function buildCalendarCallTargets(
  module: MobileModule,
  entries: Array<{ event: MobileCalendarEvent; owner: CallOwner }>,
  today: string,
): CallPlanTarget[] {
  const byPerson = new Map<string, CallPlanTarget>()
  for (const { event, owner } of [...entries].sort((a, b) => a.event.date.localeCompare(b.event.date))) {
    const reason = calendarCallReason(event, today)
    if (!reason) continue
    const personKey = callPersonKey(owner, event.memberName)
    const amount = event.remainingAmount ?? 0
    const target = byPerson.get(personKey) ?? {
      personKey,
      memberId: owner.memberId,
      groupId: owner.groupId,
      matricule: owner.matricule,
      name: owner.name || event.memberName,
      isGroup: owner.isGroup,
      product: MOBILE_CALL_PRODUCTS[module],
      phone: owner.phone,
      whatsappNumber: owner.whatsappNumber,
      totalOverdue: 0,
      overdueCount: 0,
      maxDaysOverdue: 0,
      reason: 'upcoming' as const,
    }
    if (reason === 'overdue') {
      target.reason = 'overdue'
      target.totalOverdue += amount
      target.overdueCount += 1
      target.maxDaysOverdue = Math.max(target.maxDaysOverdue, daysBetween(event.date, today))
    } else {
      target.upcomingAmount = (target.upcomingAmount ?? 0) + amount
      target.upcomingCount = (target.upcomingCount ?? 0) + 1
      // Entrées triées par date : la première échéance à venir est la plus proche.
      target.nextDueDate ??= event.date
    }
    byPerson.set(personKey, target)
  }
  return [...byPerson.values()]
}

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)
const firstContact = (value: unknown) => (Array.isArray(value) ? text(value.find(Boolean)) : text(value))

/** Lit le titulaire du contrat, comme les listes du site. */
export async function readCallOwner(db: Firestore, module: MobileModule, contractId: string): Promise<CallOwner> {
  const collection =
    module === 'caisse-speciale'
      ? names.caisseContracts
      : module === 'caisse-imprevue'
        ? names.contractsCI
        : module === 'placement'
          ? names.placements
          : names.creditContracts
  const contract = (await db.collection(collection).doc(contractId).get()).data() ?? {}
  const member = async (id: string | undefined) => (id ? (await db.collection(names.users).doc(id).get()).data() : undefined)

  if (module === 'caisse-speciale' && contract.contractType === 'GROUP' && text(contract.groupeId)) {
    const groupId = text(contract.groupeId)!
    const group = (await db.collection(names.groups).doc(groupId).get()).data()
    return { groupId, isGroup: true, name: text(group?.name) }
  }
  const memberId = text(
    module === 'placement' ? contract.benefactorId : module.startsWith('credit') || module === 'caisse-aide' ? contract.clientId : contract.memberId,
  )
  const user = await member(memberId)
  const fullName = text(`${user?.firstName ?? ''} ${user?.lastName ?? ''}`)
  if (module === 'placement')
    return {
      memberId,
      isGroup: false,
      matricule: text(user?.matricule),
      name: text(contract.benefactorName) ?? fullName,
      phone: text(contract.benefactorPhone) ?? firstContact(user?.contacts),
      whatsappNumber: text(user?.whatsappNumber),
    }
  if (module.startsWith('credit') || module === 'caisse-aide')
    return {
      memberId,
      isGroup: false,
      matricule: text(user?.matricule) ?? memberId,
      name: text(`${contract.clientFirstName ?? ''} ${contract.clientLastName ?? ''}`) ?? fullName,
      phone: firstContact(contract.clientContacts) ?? firstContact(user?.contacts),
      whatsappNumber: text(user?.whatsappNumber),
    }
  return {
    memberId,
    isGroup: false,
    matricule: text(user?.matricule),
    name: fullName ?? text(`${contract.memberFirstName ?? ''} ${contract.memberLastName ?? ''}`),
    phone: firstContact(user?.contacts),
    whatsappNumber: text(user?.whatsappNumber),
  }
}

/**
 * Relit les échéances choisies sur le serveur (jamais les montants envoyés
 * par l'app) et en déduit les appels à planifier.
 */
export async function calendarCallTargets(
  module: MobileModule,
  selection: CalendarCallSelection[],
  now = new Date(),
  deps: {
    loadCalendar?: typeof getMobileCalendar
    readOwner?: (module: MobileModule, contractId: string) => Promise<CallOwner>
  } = {},
): Promise<CallPlanTarget[]> {
  const loadCalendar = deps.loadCalendar ?? getMobileCalendar
  const readOwner =
    deps.readOwner ??
    ((mod: MobileModule, contractId: string) => {
      if (!adminFirestore) throw new Error('Firestore indisponible')
      return readCallOwner(adminFirestore, mod, contractId)
    })
  const today = mobileDateKey(now)
  const months = [...new Set(selection.map((item) => item.date.slice(0, 7)))]
  const events = new Map(
    (await Promise.all(months.map((month) => loadCalendar(month, module, now)))).flat().map((event) => [event.id, event]),
  )
  const chosen = [...new Set(selection.map((item) => item.id))].map((id) => events.get(id))
  if (chosen.some((event) => !event))
    throw new Error('Une échéance sélectionnée a changé. Actualisez le calendrier puis réessayez.')
  const due = (chosen as MobileCalendarEvent[]).filter((event) => calendarCallReason(event, today))
  if (due.length === 0) throw new Error('Les échéances sélectionnées sont déjà réglées.')

  const owners = new Map<string, Promise<CallOwner>>()
  const ownerOf = (contractId: string) => {
    if (!owners.has(contractId)) owners.set(contractId, readOwner(module, contractId))
    return owners.get(contractId)!
  }
  const entries = await Promise.all(due.map(async (event) => ({ event, owner: await ownerOf(event.contractId) })))
  return buildCalendarCallTargets(module, entries, today)
}
