/**
 * Rapports d'activité côté serveur (app mobile) : mêmes règles que le site,
 * appliquées ici puisque le SDK admin ne passe pas par les règles Firestore.
 */
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore'
import { firebaseCollectionNames as names } from '@/constantes/firebase-collection-names'
import {
  ACTIVITY_REPORT_LOCKED_MESSAGE,
  ACTIVITY_REPORT_PERIOD_LABELS,
  ACTIVITY_REPORT_PERIODS,
  ACTIVITY_REPORT_SECTION_MAX_LENGTH,
  ACTIVITY_REPORT_SECTIONS,
  activityReportAuthors,
  activityReportDeadline,
  activityReportId,
  activityReportPeriodLabel,
  activityReportTarget,
  activityReportToday,
  filledActivityReportSections,
  filterActivityReports,
  isActivityReportEditable,
  isActivityReportPeriod,
  isActivityReportSection,
  isValidDateKey,
  mapActivityReport,
  mapLegacyCallReport,
  newActivityReportDocument,
  normalizeActivityReportSections,
  type ActivityReport,
  type ActivityReportFilters,
} from './model'
import { activityReportSentLabel } from './pdf'

export interface ActivityReportReader {
  uid: string
  isSuperAdmin: boolean
}

/** Tous les rapports pour le super administrateur, sinon ceux du compte. */
export async function readActivityReports(db: Firestore, reader: ActivityReportReader): Promise<ActivityReport[]> {
  const reports = db.collection(names.activityReports)
  const legacy = db.collection(names.callReports)
  const [current, old] = await Promise.all([
    (reader.isSuperAdmin ? reports : reports.where('authorId', '==', reader.uid)).get(),
    (reader.isSuperAdmin ? legacy : legacy.where('authorId', '==', reader.uid)).get(),
  ])
  return [
    ...current.docs.map((item) => mapActivityReport(item.id, item.data())),
    ...old.docs.map((item) => mapLegacyCallReport(item.id, item.data())),
  ]
}

export async function writeActivityReport(
  db: Firestore,
  input: { authorId: string; authorEmail?: string; authorName: string; periodType: unknown; date: unknown; sections: Record<string, unknown> },
  now = new Date(),
): Promise<{ report: ActivityReport; created: boolean }> {
  const today = activityReportToday(now)
  const target = activityReportTarget(input.periodType, input.date, today)
  const sections = normalizeActivityReportSections(input.sections)
  const id = activityReportId(input.authorId, target.periodType, target.periodStart)
  const ref = db.collection(names.activityReports).doc(id)
  const existing = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref)
    if (snapshot.exists) {
      const current = mapActivityReport(id, snapshot.data() ?? {})
      if (!isActivityReportEditable(current, now)) throw new Error(ACTIVITY_REPORT_LOCKED_MESSAGE)
      transaction.update(ref, { sections, updatedAt: FieldValue.serverTimestamp() })
      return current
    }
    transaction.set(ref, {
      ...newActivityReportDocument({ ...input, ...target, sections }, today),
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      editableUntil: Timestamp.fromDate(activityReportDeadline(today)),
    })
    return null
  })
  return {
    created: !existing,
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

/** Filtres reçus de l'app, validés (le filtre auteur est réservé au super admin). */
export function activityReportFiltersFrom(params: URLSearchParams, reader: ActivityReportReader): ActivityReportFilters {
  const text = (key: string, max = 200) => (params.get(key) ?? '').trim().slice(0, max)
  const date = (key: string) => (isValidDateKey(text(key)) ? text(key) : undefined)
  const periodType = text('periodType')
  const section = text('section')
  return {
    search: text('search'),
    periodType: isActivityReportPeriod(periodType) ? periodType : undefined,
    section: isActivityReportSection(section) ? section : undefined,
    authorId: reader.isSuperAdmin ? text('authorId', 240) || undefined : undefined,
    from: date('from'),
    to: date('to'),
  }
}

/** Rapport tel que l'app l'affiche : libellés et rubriques déjà prêts. */
export function publicActivityReport(report: ActivityReport, reader: ActivityReportReader, now = new Date()) {
  const mine = report.authorId === reader.uid
  return {
    id: report.id,
    authorId: report.authorId,
    authorName: report.authorName,
    periodType: report.periodType,
    periodTypeLabel: ACTIVITY_REPORT_PERIOD_LABELS[report.periodType],
    periodLabel: activityReportPeriodLabel(report.periodType, report.periodStart, report.periodEnd),
    periodStart: report.periodStart,
    periodEnd: report.periodEnd,
    writtenOn: report.writtenOn,
    sentLabel: activityReportSentLabel(report),
    sections: filledActivityReportSections(report).map((section) => ({
      key: section.key,
      label: section.label,
      text: report.sections[section.key] ?? '',
    })),
    mine,
    editable: mine && isActivityReportEditable(report, now),
    legacy: !!report.legacy,
  }
}

/** Réponse de la liste : rapports filtrés, paginés, et de quoi construire les filtres. */
export function activityReportsPage(
  reports: ActivityReport[],
  filters: ActivityReportFilters,
  reader: ActivityReportReader,
  page: number,
  pageSize = 20,
  now = new Date(),
) {
  const filtered = filterActivityReports(reports, filters)
  const start = (Math.max(1, page) - 1) * pageSize
  return {
    items: filtered.slice(start, start + pageSize).map((report) => publicActivityReport(report, reader, now)),
    total: filtered.length,
    more: start + pageSize < filtered.length,
    withRecommendations: filtered.filter((report) => !!report.sections.recommendations).length,
    withDifficulties: filtered.filter((report) => !!report.sections.difficulties).length,
    canSeeAll: reader.isSuperAdmin,
    authors: reader.isSuperAdmin ? activityReportAuthors(reports).map((author) => ({ value: author.id, label: author.name })) : [],
    periods: ACTIVITY_REPORT_PERIODS.map((value) => ({ value, label: ACTIVITY_REPORT_PERIOD_LABELS[value] })),
    sections: ACTIVITY_REPORT_SECTIONS.map((section) => ({ ...section })),
    maxLength: ACTIVITY_REPORT_SECTION_MAX_LENGTH,
    today: activityReportToday(now),
  }
}
