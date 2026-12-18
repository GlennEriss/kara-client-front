import { collection, doc, getDocs, query, runTransaction, serverTimestamp, Timestamp, where } from 'firebase/firestore'
import { db } from '@/firebase/firestore'
import { firebaseCollectionNames } from '@/constantes/firebase-collection-names'
import {
  ACTIVITY_REPORT_LOCKED_MESSAGE,
  activityReportDeadline,
  activityReportId,
  activityReportTarget,
  activityReportToday,
  isActivityReportEditable,
  mapActivityReport,
  mapLegacyCallReport,
  newActivityReportDocument,
  normalizeActivityReportSections,
  type ActivityReport,
} from './model'

export interface SaveActivityReportInput {
  authorId: string
  authorEmail?: string
  authorName: string
  periodType: unknown
  /** N'importe quel jour de la période visée. */
  date: unknown
  sections: Record<string, unknown>
}

const defaults = { collection, doc, getDocs, query, runTransaction, serverTimestamp, Timestamp, where, db }

export function createActivityReportsService(overrides: Partial<typeof defaults> = {}) {
  const { collection, doc, getDocs, query, runTransaction, serverTimestamp, Timestamp, where, db } = { ...defaults, ...overrides }

  /**
   * Crée le rapport de la période, ou le corrige s'il existe et qu'il a été
   * écrit aujourd'hui.
   */
  async function saveActivityReport(input: SaveActivityReportInput, now = new Date()): Promise<{ report: ActivityReport; created: boolean }> {
    const today = activityReportToday(now)
    const target = activityReportTarget(input.periodType, input.date, today)
    const sections = normalizeActivityReportSections(input.sections)
    const id = activityReportId(input.authorId, target.periodType, target.periodStart)
    const ref = doc(db, firebaseCollectionNames.activityReports, id)

    const { created, existing } = await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(ref)
      if (snapshot.exists()) {
        const current = mapActivityReport(id, snapshot.data())
        if (!isActivityReportEditable(current, now)) throw new Error(ACTIVITY_REPORT_LOCKED_MESSAGE)
        transaction.update(ref, { sections, updatedAt: serverTimestamp() })
        return { created: false, existing: current }
      }
      transaction.set(ref, {
        ...newActivityReportDocument({ ...input, ...target, sections }, today),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        editableUntil: Timestamp.fromDate(activityReportDeadline(today)),
      })
      return { created: true, existing: null }
    })

    return {
      created,
      report: {
        id,
        authorId: input.authorId,
        authorEmail: input.authorEmail,
        authorName: existing?.authorName ?? input.authorName,
        ...target,
        sections,
        writtenOn: existing?.writtenOn ?? today,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        editableUntil: existing?.editableUntil ?? activityReportDeadline(today),
      },
    }
  }

  /**
   * Rapports visibles : tous pour le super administrateur (avec les anciens
   * rapports du jour), sinon ceux du compte connecté.
   */
  async function listActivityReports({ authorId, all }: { authorId: string; all: boolean }): Promise<ActivityReport[]> {
    const reports = collection(db, firebaseCollectionNames.activityReports)
    const snapshot = await getDocs(all ? query(reports) : query(reports, where('authorId', '==', authorId)))
    const items = snapshot.docs.map((item) => mapActivityReport(item.id, item.data()))
    if (!all) return items
    // Les anciens rapports du jour ne sont lisibles en liste que par le super admin.
    const legacy = await getDocs(query(collection(db, firebaseCollectionNames.callReports)))
    return [...items, ...legacy.docs.map((item) => mapLegacyCallReport(item.id, item.data()))]
  }

  return { saveActivityReport, listActivityReports }
}

export const { saveActivityReport, listActivityReports } = createActivityReportsService()
