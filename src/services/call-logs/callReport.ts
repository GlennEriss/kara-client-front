/**
 * Rapport du jour d'un chargé de relance : un texte libre qui résume sa
 * journée d'appels.
 *
 * Un seul rapport par compte et par jour métier (heure du Gabon) : l'ID du
 * document est `${authorId}_${date}`. L'auteur peut le corriger jusqu'à minuit,
 * ensuite il est figé. Seul le super administrateur lit les rapports des autres.
 */

import { collection, doc, getDoc, getDocs, orderBy, query, runTransaction, serverTimestamp, Timestamp, where } from 'firebase/firestore'
import { db } from '@/firebase/firestore'
import { firebaseCollectionNames } from '@/constantes/firebase-collection-names'
import { callPlanToday } from '@/utils/call-plan-dates'

export const CALL_REPORT_MAX_LENGTH = 5000

export interface CallReport {
  id: string
  date: string
  authorId: string
  authorEmail?: string
  authorName: string
  text: string
  createdAt: Date
  updatedAt: Date
  editableUntil: Date
}

export interface SaveCallReportInput {
  authorId: string
  authorEmail?: string
  authorName: string
  text: string
}

export const callReportId = (authorId: string, date: string) => `${authorId}_${date}`

/** Minuit, heure du Gabon (UTC+1, sans heure d'été), à la fin du jour donné. */
export const callReportDeadline = (date: string) => new Date(`${date}T23:59:59.999+01:00`)

export const isCallReportEditable = (report: Pick<CallReport, 'editableUntil'>, now = new Date()) =>
  now.getTime() < report.editableUntil.getTime()

export function normalizeCallReportText(text: string): string {
  const value = text.replace(/\r\n/g, '\n').trim()
  if (!value) throw new Error('Écrivez votre rapport avant de l’envoyer.')
  if (value.length > CALL_REPORT_MAX_LENGTH) throw new Error(`Le rapport dépasse ${CALL_REPORT_MAX_LENGTH} caractères.`)
  return value
}

/** Notification envoyée au super administrateur au premier envoi d'un rapport. */
export function callReportNotification(report: Pick<CallReport, 'id' | 'date' | 'authorId' | 'authorName'>) {
  const [year, month, day] = report.date.split('-')
  return {
    module: 'recouvrement' as const,
    entityId: report.id,
    type: 'call_report_submitted' as const,
    title: 'Rapport de relance',
    message: `${report.authorName} a envoyé son rapport du ${day}/${month}/${year}.`,
    metadata: { date: report.date, authorId: report.authorId, authorName: report.authorName },
  }
}

const toDate = (value: unknown): Date => {
  if (value instanceof Date) return value
  if (value && typeof (value as { toDate?: unknown }).toDate === 'function') return (value as { toDate: () => Date }).toDate()
  if (typeof value === 'string' || typeof value === 'number') return new Date(value)
  return new Date()
}

const mapCallReport = (id: string, data: Record<string, any>): CallReport => ({
  id,
  date: String(data.date ?? ''),
  authorId: String(data.authorId ?? ''),
  authorEmail: data.authorEmail ? String(data.authorEmail) : undefined,
  authorName: String(data.authorName ?? data.authorEmail ?? '—'),
  text: String(data.text ?? ''),
  createdAt: toDate(data.createdAt),
  updatedAt: toDate(data.updatedAt ?? data.createdAt),
  editableUntil: toDate(data.editableUntil),
})

const defaults = { collection, doc, getDoc, getDocs, orderBy, query, runTransaction, serverTimestamp, Timestamp, where, db }

export function createCallReportsService(overrides: Partial<typeof defaults> = {}) {
  const { collection, doc, getDoc, getDocs, orderBy, query, runTransaction, serverTimestamp, Timestamp, where, db } = { ...defaults, ...overrides }

  async function getCallReport(authorId: string, date: string): Promise<CallReport | null> {
    const snapshot = await getDoc(doc(db, firebaseCollectionNames.callReports, callReportId(authorId, date)))
    return snapshot.exists() ? mapCallReport(snapshot.id, snapshot.data()) : null
  }

  /** Crée le rapport du jour, ou le corrige s'il existe et que minuit n'est pas passé. */
  async function saveCallReport(input: SaveCallReportInput, now = new Date()): Promise<{ report: CallReport; created: boolean }> {
    const text = normalizeCallReportText(input.text)
    const date = callPlanToday(now)
    const id = callReportId(input.authorId, date)
    const ref = doc(db, firebaseCollectionNames.callReports, id)
    const editableUntil = callReportDeadline(date)

    const created = await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(ref)
      if (snapshot.exists()) {
        if (!isCallReportEditable(mapCallReport(id, snapshot.data()), now)) throw new Error('Ce rapport ne peut plus être modifié.')
        transaction.update(ref, { text, updatedAt: serverTimestamp() })
        return false
      }
      transaction.set(ref, {
        date,
        authorId: input.authorId,
        ...(input.authorEmail ? { authorEmail: input.authorEmail } : {}),
        authorName: input.authorName,
        text,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        editableUntil: Timestamp.fromDate(editableUntil),
      })
      return true
    })

    return {
      created,
      report: { id, date, authorId: input.authorId, authorEmail: input.authorEmail, authorName: input.authorName, text, createdAt: now, updatedAt: now, editableUntil },
    }
  }

  /** Rapports de tous les comptes sur une période (super administrateur). */
  async function listCallReports(startDate: string, endDate: string): Promise<CallReport[]> {
    const snapshot = await getDocs(query(
      collection(db, firebaseCollectionNames.callReports),
      where('date', '>=', startDate),
      where('date', '<=', endDate),
      orderBy('date', 'desc'),
    ))
    return snapshot.docs
      .map((item) => mapCallReport(item.id, item.data()))
      .sort((left, right) => right.date.localeCompare(left.date) || left.authorName.localeCompare(right.authorName, 'fr'))
  }

  return { getCallReport, saveCallReport, listCallReports }
}

export const { getCallReport, saveCallReport, listCallReports } = createCallReportsService()
