/**
 * Planning des appels de recouvrement.
 *
 * Un lot est enregistré sous forme d'une tâche par retardataire. Le `batchId`
 * permet de conserver le lien entre les personnes planifiées ensemble.
 * Les reports conservent la tâche, son attribution et son historique.
 */

import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore'
import { db } from '@/firebase/firestore'
import { firebaseCollectionNames } from '@/constantes/firebase-collection-names'
import { callPlanToday, isValidCallPlanDate } from '@/utils/call-plan-dates'

export type CallPlanStatus = 'planned' | 'completed'

export interface CallPlanTarget {
  personKey: string
  memberId?: string
  groupId?: string
  matricule?: string
  name: string
  isGroup: boolean
  product: string
  phone?: string
  whatsappNumber?: string
  totalOverdue: number
  overdueCount: number
  maxDaysOverdue: number
  /**
   * Motif de l'appel : un retard (anciens lots, valeur par défaut) ou une
   * échéance à venir à rappeler avant qu'elle ne passe.
   */
  reason?: CallPlanReason
  /** Échéances à venir : montant prévu, nombre d'échéances et date de la plus proche (AAAA-MM-JJ). */
  upcomingAmount?: number
  upcomingCount?: number
  nextDueDate?: string
}

export type CallPlanReason = 'overdue' | 'upcoming'


export interface CallPlanAssignee {
  adminId: string
  email: string
  name: string
}

export interface CallPlanReschedule {
  from: string
  to: string
  at: Date
  byId: string
  byName: string
  reason?: string
}

export interface CallPlanItem extends CallPlanTarget {
  id: string
  batchId: string
  scheduledDate: string
  assignee?: CallPlanAssignee
  status: CallPlanStatus
  createdById: string
  createdByEmail?: string
  createdByName: string
  createdAt: Date
  updatedAt: Date
  completedAt?: Date
  completedById?: string
  completedByName?: string
  callLogId?: string
  originalScheduledDate?: string
  rescheduleHistory?: CallPlanReschedule[]
  sourceCallLogId?: string
}

export interface CreateCallPlanBatchInput {
  scheduledDate: string
  targets: CallPlanTarget[]
  assignee?: CallPlanAssignee
  createdById: string
  createdByEmail?: string
  createdByName: string
  sourceCallLogId?: string
  /**
   * Lot déjà planifié à compléter. Sa date et son agent priment sur
   * `scheduledDate` et `assignee`.
   */
  batchId?: string
}

/** Résumé d'un lot encore à effectuer, pour le compléter. */
export interface PlannedCallBatch {
  batchId: string
  scheduledDate: string
  assignee?: CallPlanAssignee
  /** Appels encore à effectuer dans le lot. */
  plannedCount: number
  products: string[]
}

/**
 * Champs à écrire pour ajouter `extra` à un appel existant de la même
 * personne : un seul appel porte alors son retard et ses échéances à venir.
 * Le retard prime sur le motif ; les informations « à venir » restent jointes.
 * Renvoie un objet vide si l'appel contient déjà ces informations.
 */
export function mergeCallPlanTargets(base: Partial<CallPlanTarget>, extra: CallPlanTarget): Partial<CallPlanTarget> {
  const fields: Partial<CallPlanTarget> =
    extra.reason === 'upcoming'
      ? {
          upcomingAmount: extra.upcomingAmount,
          upcomingCount: extra.upcomingCount,
          nextDueDate: extra.nextDueDate,
          // Un appel déjà motivé par un retard le reste.
          ...(base.reason === 'overdue' || (base.reason == null && (base.overdueCount ?? 0) > 0) ? {} : { reason: 'upcoming' as const }),
        }
      : {
          totalOverdue: extra.totalOverdue,
          overdueCount: extra.overdueCount,
          maxDaysOverdue: extra.maxDaysOverdue,
          // Sans motif, un ancien appel est déjà un appel de retard.
          ...(base.reason === 'upcoming' ? { reason: 'overdue' as const } : {}),
        }
  if (!base.phone && extra.phone) fields.phone = extra.phone
  if (!base.whatsappNumber && extra.whatsappNumber) fields.whatsappNumber = extra.whatsappNumber
  return Object.fromEntries(
    Object.entries(fields).filter(([key, value]) => value !== undefined && (base as Record<string, unknown>)[key] !== value),
  ) as Partial<CallPlanTarget>
}

export type RescheduleCallPlanRequest = ({ id: string; batchId?: never } | { batchId: string; id?: never }) & {
  scheduledDate: string
  reason?: string
}

export type RescheduleCallPlanInput = RescheduleCallPlanRequest & {
  byId: string
  byName: string
}
const createCallPlansServiceDefaults = {collection,deleteDoc,doc,getDocs,orderBy,query,runTransaction,serverTimestamp,Timestamp,where,writeBatch,db};
export function createCallPlansService(overrides: Partial<typeof createCallPlansServiceDefaults> = {}) {
const {collection,deleteDoc,doc,getDocs,orderBy,query,runTransaction,serverTimestamp,Timestamp,where,writeBatch,db} = {...createCallPlansServiceDefaults,...overrides};


const toDate = (value: unknown): Date => {
  if (value instanceof Date) return value
  if (value && typeof (value as any).toDate === 'function') return (value as any).toDate()
  if (typeof value === 'string' || typeof value === 'number') return new Date(value)
  return new Date(0)
}

const optionalDate = (value: unknown): Date | undefined => {
  if (value == null) return undefined
  const date = toDate(value)
  return Number.isNaN(date.getTime()) || date.getTime() === 0 ? undefined : date
}

const sanitize = <T extends Record<string, unknown>>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T

/**
 * Planifie un lot d'appels, ou complète un lot existant (`input.batchId`).
 * Une personne déjà planifiée ce jour-là pour le même produit garde un seul
 * appel : on y ajoute ce qui lui manque (retard ou échéances à venir) au lieu
 * de créer un doublon. Renvoie le nombre d'appels créés ou complétés.
 */
async function createCallPlanBatch(input: CreateCallPlanBatchInput): Promise<number> {
  let scheduledDate = input.scheduledDate
  let assignee = input.assignee
  let batchId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  if (input.batchId) {
    const lot = await getDocs(query(collection(db, firebaseCollectionNames.callPlans), where('batchId', '==', input.batchId)))
    const planned = lot.docs.map((item) => item.data()).filter((data) => data.status === 'planned')
    if (planned.length === 0) throw new Error('Ce lot n’a plus d’appel à effectuer : créez un nouveau lot.')
    scheduledDate = String(planned[0].scheduledDate)
    assignee = planned[0].assignee?.email ? (planned[0].assignee as CallPlanAssignee) : undefined
    batchId = input.batchId
  }
  if (!isValidCallPlanDate(scheduledDate)) throw new Error('Choisissez une date à partir d’aujourd’hui.')

  // Une personne sélectionnée deux fois (retard et à venir) ne fait qu'un appel.
  const keyOf = (target: { product?: unknown; personKey?: unknown }) => `${target.product}|${target.personKey}`
  const wanted = new Map<string, CallPlanTarget>()
  for (const target of input.targets) {
    const key = keyOf(target)
    const previous = wanted.get(key)
    wanted.set(key, previous ? { ...previous, ...mergeCallPlanTargets(previous, target) } : target)
  }

  // Un report conserve son ID : ne jamais écraser une ancienne tâche ni son historique.
  const existing = await getDocs(query(collection(db, firebaseCollectionNames.callPlans), where('scheduledDate', '==', scheduledDate)))
  const existingByKey = new Map(existing.docs.map((item) => [keyOf(item.data()), item]))
  const toCreate: CallPlanTarget[] = []
  const toUpdate: Array<{ id: string; fields: Partial<CallPlanTarget> }> = []
  for (const [key, target] of wanted) {
    const current = existingByKey.get(key)
    if (!current) {
      toCreate.push(target)
      continue
    }
    // Un appel déjà effectué ne se rouvre pas.
    if (current.data().status !== 'planned') continue
    const fields = mergeCallPlanTargets(current.data() as Partial<CallPlanTarget>, target)
    if (Object.keys(fields).length > 0) toUpdate.push({ id: current.id, fields })
  }

  // Une écriture groupée Firestore accepte au maximum 500 opérations. Des lots
  // de 400 gardent une marge si la transaction évolue plus tard.
  const writes: Array<(batch: ReturnType<typeof writeBatch>) => void> = [
    ...toCreate.map((target) => (batch: ReturnType<typeof writeBatch>) => {
      const ref = doc(collection(db, firebaseCollectionNames.callPlans))
      batch.set(ref, sanitize({
        ...target,
        batchId,
        scheduledDate,
        originalScheduledDate: scheduledDate,
        sourceCallLogId: input.sourceCallLogId,
        assignee,
        status: 'planned' as const,
        createdById: input.createdById,
        createdByEmail: input.createdByEmail,
        createdByName: input.createdByName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }))
    }),
    ...toUpdate.map(({ id, fields }) => (batch: ReturnType<typeof writeBatch>) => {
      batch.update(doc(db, firebaseCollectionNames.callPlans, id), sanitize({ ...fields, updatedAt: serverTimestamp() }))
    }),
  ]
  for (let offset = 0; offset < writes.length; offset += 400) {
    const batch = writeBatch(db)
    for (const write of writes.slice(offset, offset + 400)) write(batch)
    await batch.commit()
  }
  return toCreate.length + toUpdate.length
}

/** Lots qui ont encore des appels à effectuer aujourd'hui ou plus tard. */
async function listPlannedCallBatches(today = callPlanToday()): Promise<PlannedCallBatch[]> {
  const snap = await getDocs(query(collection(db, firebaseCollectionNames.callPlans), where('status', '==', 'planned')))
  const byBatch = new Map<string, PlannedCallBatch>()
  for (const item of snap.docs.map((entry) => mapCallPlan(entry.id, entry.data()))) {
    if (!item.batchId || item.scheduledDate < today) continue
    const batch = byBatch.get(item.batchId) ?? {
      batchId: item.batchId,
      scheduledDate: item.scheduledDate,
      assignee: item.assignee,
      plannedCount: 0,
      products: [],
    }
    batch.plannedCount += 1
    if (item.scheduledDate < batch.scheduledDate) batch.scheduledDate = item.scheduledDate
    if (item.product && !batch.products.includes(item.product)) batch.products.push(item.product)
    byBatch.set(item.batchId, batch)
  }
  return [...byBatch.values()].sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
}

const mapCallPlan = (id: string, data: Record<string, any>): CallPlanItem => ({
  id,
  batchId: String(data.batchId ?? ''),
  scheduledDate: String(data.scheduledDate ?? ''),
  personKey: String(data.personKey ?? ''),
  memberId: data.memberId ? String(data.memberId) : undefined,
  groupId: data.groupId ? String(data.groupId) : undefined,
  matricule: data.matricule ? String(data.matricule) : undefined,
  name: String(data.name ?? '—'),
  isGroup: Boolean(data.isGroup),
  product: String(data.product ?? ''),
  phone: data.phone ? String(data.phone) : undefined,
  whatsappNumber: data.whatsappNumber ? String(data.whatsappNumber) : undefined,
  totalOverdue: Number(data.totalOverdue ?? 0),
  overdueCount: Number(data.overdueCount ?? 0),
  maxDaysOverdue: Number(data.maxDaysOverdue ?? 0),
  reason: data.reason === 'upcoming' ? 'upcoming' : 'overdue',
  upcomingAmount: data.upcomingAmount != null ? Number(data.upcomingAmount) : undefined,
  upcomingCount: data.upcomingCount != null ? Number(data.upcomingCount) : undefined,
  nextDueDate: typeof data.nextDueDate === 'string' ? data.nextDueDate : undefined,
  assignee: data.assignee?.email
    ? {
        adminId: String(data.assignee.adminId ?? ''),
        email: String(data.assignee.email),
        name: String(data.assignee.name ?? data.assignee.email),
      }
    : undefined,
  status: data.status === 'completed' ? 'completed' : 'planned',
  createdById: String(data.createdById ?? ''),
  createdByEmail: data.createdByEmail ? String(data.createdByEmail) : undefined,
  createdByName: String(data.createdByName ?? '—'),
  createdAt: toDate(data.createdAt),
  updatedAt: toDate(data.updatedAt),
  completedAt: optionalDate(data.completedAt),
  completedById: data.completedById ? String(data.completedById) : undefined,
  completedByName: data.completedByName ? String(data.completedByName) : undefined,
  callLogId: data.callLogId ? String(data.callLogId) : undefined,
  originalScheduledDate: data.originalScheduledDate || data.scheduledDate,
  sourceCallLogId: data.sourceCallLogId,
  rescheduleHistory: Array.isArray(data.rescheduleHistory) ? data.rescheduleHistory.map((entry: Record<string, any>) => ({
    from: String(entry.from), to: String(entry.to), at: toDate(entry.at),
    byId: String(entry.byId), byName: String(entry.byName), reason: entry.reason,
  })) : [],
})

/** Une seule égalité : aucun nouvel index composite nécessaire. */
async function listOverdueCallPlans(today = callPlanToday()): Promise<CallPlanItem[]> {
  const snap = await getDocs(query(collection(db, firebaseCollectionNames.callPlans), where('status', '==', 'planned')))
  return snap.docs.map((item) => mapCallPlan(item.id, item.data()))
    .filter((item) => item.scheduledDate < today)
    .sort((left, right) => left.scheduledDate.localeCompare(right.scheduledDate))
}

async function rescheduleCallPlan(input: RescheduleCallPlanInput): Promise<number> {
  if (!isValidCallPlanDate(input.scheduledDate)) throw new Error('Choisissez une date à partir d’aujourd’hui.')
  const refs = input.id
    ? [doc(db, firebaseCollectionNames.callPlans, input.id)]
    : (await getDocs(query(collection(db, firebaseCollectionNames.callPlans), where('batchId', '==', input.batchId)))).docs.map((item) => item.ref)
  let count = 0
  // Lire avant d'écrire dans chaque transaction : un appel réalisé entre-temps reste terminé.
  for (let offset = 0; offset < refs.length; offset += 400) {
    count += await runTransaction(db, async (transaction) => {
      const snapshots = await Promise.all(refs.slice(offset, offset + 400).map((ref) => transaction.get(ref)))
      let updated = 0
      for (const snapshot of snapshots) {
        if (!snapshot.exists()) continue
        const data = snapshot.data()
        if (data.status !== 'planned' || data.scheduledDate === input.scheduledDate) continue
        const entry = sanitize({
          from: data.scheduledDate, to: input.scheduledDate, at: Timestamp.now(),
          byId: input.byId, byName: input.byName, reason: input.reason?.trim() || undefined,
        })
        transaction.update(snapshot.ref, {
          scheduledDate: input.scheduledDate,
          originalScheduledDate: data.originalScheduledDate ?? data.scheduledDate,
          rescheduleHistory: [...(data.rescheduleHistory ?? []), entry],
          updatedAt: serverTimestamp(),
        })
        updated++
      }
      return updated
    })
  }
  return count
}

async function listCallPlans(startDate: string, endDate: string): Promise<CallPlanItem[]> {
  const q = query(
    collection(db, firebaseCollectionNames.callPlans),
    where('scheduledDate', '>=', startDate),
    where('scheduledDate', '<=', endDate),
    orderBy('scheduledDate', 'asc'),
  )
  const snap = await getDocs(q)
  return snap.docs.map((item) => mapCallPlan(item.id, item.data() as Record<string, any>))
}

/**
 * Termine un appel planifié. Lecture et écriture dans la même transaction :
 * un appel déjà terminé par un autre agent garde son auteur et son compte rendu.
 */
async function completeCallPlan(
  id: string,
  input: { completedById: string; completedByName: string; callLogId: string },
): Promise<void> {
  const ref = doc(db, firebaseCollectionNames.callPlans, id)
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref)
    if (!snapshot.exists()) throw new Error('Appel planifié introuvable.')
    if (snapshot.data().status !== 'planned') throw new Error('Cet appel est déjà terminé.')
    transaction.update(ref, {
      status: 'completed',
      completedAt: serverTimestamp(),
      completedById: input.completedById,
      completedByName: input.completedByName,
      callLogId: input.callLogId,
      updatedAt: serverTimestamp(),
    })
  })
}

async function deleteCallPlan(id: string): Promise<void> {
  await deleteDoc(doc(db, firebaseCollectionNames.callPlans, id))
}
return {createCallPlanBatch,listPlannedCallBatches,listOverdueCallPlans,rescheduleCallPlan,listCallPlans,completeCallPlan,deleteCallPlan};
}
export const {createCallPlanBatch,listPlannedCallBatches,listOverdueCallPlans,rescheduleCallPlan,listCallPlans,completeCallPlan,deleteCallPlan} = createCallPlansService();
