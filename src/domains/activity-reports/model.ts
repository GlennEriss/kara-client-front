import { gabonDateISO } from '@/utils/gabon-date'
/**
 * Rapports d'activité : chaque administrateur résume sa journée, sa semaine
 * ou son mois de travail, rubrique par rubrique.
 *
 * Un rapport par compte, type de période et début de période : l'ID du
 * document est `${authorId}_${periodType}_${periodStart}`. Il se corrige
 * seulement le jour où il a été écrit (heure du Gabon), puis il est figé.
 * Le super administrateur lit tous les rapports ; les autres, les leurs.
 *
 * Module pur, partagé par le site, la passerelle mobile et les tests.
 */

export const ACTIVITY_REPORT_PERIODS = ['day', 'week', 'month'] as const
export type ActivityReportPeriod = (typeof ACTIVITY_REPORT_PERIODS)[number]

export const ACTIVITY_REPORT_PERIOD_LABELS: Record<ActivityReportPeriod, string> = {
  day: 'Jour',
  week: 'Semaine',
  month: 'Mois',
}

export const ACTIVITY_REPORT_SECTIONS = [
  {
    key: 'done',
    label: 'Travail réalisé',
    hint: 'Tâches accomplies, dossiers traités, appels, visites, réunions…',
    required: true,
  },
  {
    key: 'results',
    label: 'Résultats obtenus',
    hint: 'Encaissements, adhésions, dossiers aboutis, objectifs atteints…',
    required: false,
  },
  {
    key: 'difficulties',
    label: 'Difficultés rencontrées',
    hint: 'Blocages, retards, membres injoignables, besoins non couverts…',
    required: false,
  },
  {
    key: 'recommendations',
    label: 'Recommandations',
    hint: 'Propositions d’amélioration, décisions à prendre, alertes…',
    required: false,
  },
  {
    key: 'nextSteps',
    label: 'Priorités à venir',
    hint: 'Ce qui est prévu pour la prochaine période.',
    required: false,
  },
] as const

export type ActivityReportSectionKey = (typeof ACTIVITY_REPORT_SECTIONS)[number]['key']
export type ActivityReportSections = Partial<Record<ActivityReportSectionKey, string>> & { done: string }

export const ACTIVITY_REPORT_SECTION_MAX_LENGTH = 3000

export interface ActivityReport {
  id: string
  authorId: string
  authorEmail?: string
  authorName: string
  periodType: ActivityReportPeriod
  /** AAAA-MM-JJ, premier jour de la période. */
  periodStart: string
  /** AAAA-MM-JJ, dernier jour de la période. */
  periodEnd: string
  sections: ActivityReportSections
  /** Jour (Gabon) où le rapport a été écrit : seul jour où il se corrige. */
  writtenOn: string
  createdAt: Date
  updatedAt: Date
  editableUntil: Date
  /** Ancien « rapport du jour » du planning des appels, en lecture seule. */
  legacy?: boolean
}

export interface ActivityReportFilters {
  search?: string
  periodType?: ActivityReportPeriod | ''
  authorId?: string
  /** Rapports dont la période touche l'intervalle [from, to]. */
  from?: string
  to?: string
  /** Seulement les rapports où cette rubrique est remplie. */
  section?: ActivityReportSectionKey | ''
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

export function isActivityReportPeriod(value: unknown): value is ActivityReportPeriod {
  return typeof value === 'string' && (ACTIVITY_REPORT_PERIODS as readonly string[]).includes(value)
}

export function isActivityReportSection(value: unknown): value is ActivityReportSectionKey {
  return typeof value === 'string' && ACTIVITY_REPORT_SECTIONS.some((section) => section.key === value)
}

/** Jour métier au Gabon, indépendant du fuseau de l'appareil. */
export function activityReportToday(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Africa/Libreville',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const part = (type: string) => parts.find((value) => value.type === type)!.value
  return `${part('year')}-${part('month')}-${part('day')}`
}

export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE.test(value)) return false
  const date = new Date(`${value}T12:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

const utc = (value: string) => new Date(`${value}T12:00:00Z`)
const key = (date: Date) => gabonDateISO(date)

/** Début et fin de la période qui contient `date` (semaine du lundi au dimanche). */
export function activityReportPeriod(type: ActivityReportPeriod, date: string): { start: string; end: string } {
  if (!isValidDateKey(date)) throw new Error('Choisissez une date valide.')
  const day = utc(date)
  if (type === 'day') return { start: date, end: date }
  if (type === 'week') {
    const start = new Date(day)
    start.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7))
    const end = new Date(start)
    end.setUTCDate(start.getUTCDate() + 6)
    return { start: key(start), end: key(end) }
  }
  const start = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1, 12))
  const end = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0, 12))
  return { start: key(start), end: key(end) }
}

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const french = (value: string) => {
  const [year, month, day] = value.split('-')
  return `${day}/${month}/${year}`
}

/** « Jeudi 18/12/2026 », « Semaine du 14/12 au 20/12/2026 », « Décembre 2026 ». */
export function activityReportPeriodLabel(type: ActivityReportPeriod, start: string, end = activityReportPeriod(type, start).end): string {
  if (type === 'day') {
    const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', timeZone: 'UTC' }).format(utc(start))
    return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${french(start)}`
  }
  if (type === 'week') return `Semaine du ${french(start).slice(0, 5)} au ${french(end)}`
  const [year, month] = start.split('-')
  const name = MONTHS[Number(month) - 1] ?? month
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${year}`
}

export const activityReportId = (authorId: string, type: ActivityReportPeriod, periodStart: string) =>
  `${authorId}_${type}_${periodStart}`

/** Minuit, heure du Gabon (UTC+1, sans heure d'été), à la fin du jour d'écriture. */
export const activityReportDeadline = (writtenOn: string) => new Date(`${writtenOn}T23:59:59.999+01:00`)

export const isActivityReportEditable = (report: Pick<ActivityReport, 'editableUntil' | 'legacy'>, now = new Date()) =>
  !report.legacy && now.getTime() < report.editableUntil.getTime()

/** Rubriques nettoyées ; « Travail réalisé » est obligatoire. */
export function normalizeActivityReportSections(input: Record<string, unknown>): ActivityReportSections {
  const output: Partial<Record<ActivityReportSectionKey, string>> = {}
  for (const section of ACTIVITY_REPORT_SECTIONS) {
    const raw = input[section.key]
    if (raw != null && typeof raw !== 'string') throw new Error(`La rubrique « ${section.label} » est invalide.`)
    const value = (raw ?? '').replace(/\r\n/g, '\n').trim()
    if (value.length > ACTIVITY_REPORT_SECTION_MAX_LENGTH)
      throw new Error(`La rubrique « ${section.label} » dépasse ${ACTIVITY_REPORT_SECTION_MAX_LENGTH} caractères.`)
    if (value) output[section.key] = value
  }
  if (!output.done) throw new Error('Décrivez le travail réalisé avant d’envoyer le rapport.')
  return output as ActivityReportSections
}

/**
 * Vérifie la période demandée : jamais une période qui commence après
 * aujourd'hui.
 */
export function activityReportTarget(type: unknown, date: unknown, today: string) {
  if (!isActivityReportPeriod(type)) throw new Error('Choisissez un jour, une semaine ou un mois.')
  if (!isValidDateKey(date)) throw new Error('Choisissez une date valide.')
  const { start, end } = activityReportPeriod(type, date)
  if (start > today) throw new Error('Cette période n’a pas encore commencé.')
  return { periodType: type, periodStart: start, periodEnd: end }
}

const normalized = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

export function filledActivityReportSections(report: Pick<ActivityReport, 'sections'>) {
  return ACTIVITY_REPORT_SECTIONS.filter((section) => !!report.sections[section.key]?.trim())
}

/** Recherche et filtres, identiques sur le site et dans l'app. */
export function filterActivityReports(reports: ActivityReport[], filters: ActivityReportFilters = {}): ActivityReport[] {
  const words = normalized(filters.search ?? '')
    .split(/\s+/)
    .filter(Boolean)
  return reports
    .filter((report) => {
      if (filters.periodType && report.periodType !== filters.periodType) return false
      if (filters.authorId && report.authorId !== filters.authorId) return false
      if (filters.from && report.periodEnd < filters.from) return false
      if (filters.to && report.periodStart > filters.to) return false
      if (filters.section && !report.sections[filters.section]?.trim()) return false
      if (!words.length) return true
      const haystack = normalized(
        [
          report.authorName,
          report.authorEmail ?? '',
          activityReportPeriodLabel(report.periodType, report.periodStart, report.periodEnd),
          ...Object.values(report.sections),
        ].join(' '),
      )
      return words.every((word) => haystack.includes(word))
    })
    .sort(
      (a, b) =>
        b.periodStart.localeCompare(a.periodStart) ||
        b.updatedAt.getTime() - a.updatedAt.getTime() ||
        a.authorName.localeCompare(b.authorName, 'fr'),
    )
}

/** Auteurs présents, pour le filtre du super administrateur. */
export function activityReportAuthors(reports: ActivityReport[]) {
  const authors = new Map<string, string>()
  for (const report of reports) if (!authors.has(report.authorId)) authors.set(report.authorId, report.authorName)
  return [...authors].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'fr'))
}

const toDate = (value: unknown): Date => {
  if (value instanceof Date) return value
  if (value && typeof (value as { toDate?: unknown }).toDate === 'function') return (value as { toDate: () => Date }).toDate()
  if (typeof value === 'string' || typeof value === 'number') return new Date(value)
  return new Date(0)
}

export function mapActivityReport(id: string, data: Record<string, unknown>): ActivityReport {
  const periodType = isActivityReportPeriod(data.periodType) ? data.periodType : 'day'
  const periodStart = String(data.periodStart ?? '')
  const raw = (data.sections && typeof data.sections === 'object' ? data.sections : {}) as Record<string, unknown>
  const sections = Object.fromEntries(
    ACTIVITY_REPORT_SECTIONS.flatMap((section) =>
      typeof raw[section.key] === 'string' && raw[section.key] ? [[section.key, raw[section.key]]] : [],
    ),
  ) as ActivityReportSections
  return {
    id,
    authorId: String(data.authorId ?? ''),
    authorEmail: data.authorEmail ? String(data.authorEmail) : undefined,
    authorName: String(data.authorName ?? data.authorEmail ?? '—'),
    periodType,
    periodStart,
    periodEnd: String(data.periodEnd ?? periodStart),
    sections: { ...sections, done: sections.done ?? '' },
    writtenOn: String(data.writtenOn ?? ''),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt ?? data.createdAt),
    editableUntil: toDate(data.editableUntil),
  }
}

/** Ancien « rapport du jour » (collection callReports) vu comme un rapport « Jour ». */
export function mapLegacyCallReport(id: string, data: Record<string, unknown>): ActivityReport {
  const date = String(data.date ?? '')
  return {
    id: `legacy_${id}`,
    authorId: String(data.authorId ?? ''),
    authorEmail: data.authorEmail ? String(data.authorEmail) : undefined,
    authorName: String(data.authorName ?? data.authorEmail ?? '—'),
    periodType: 'day',
    periodStart: date,
    periodEnd: date,
    sections: { done: String(data.text ?? '') },
    writtenOn: date,
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt ?? data.createdAt),
    editableUntil: toDate(data.editableUntil),
    legacy: true,
  }
}

/** Document Firestore d'un nouveau rapport (horodatages fournis par l'appelant). */
export function newActivityReportDocument(
  input: { authorId: string; authorEmail?: string; authorName: string; periodType: ActivityReportPeriod; periodStart: string; periodEnd: string; sections: ActivityReportSections },
  writtenOn: string,
) {
  return {
    authorId: input.authorId,
    ...(input.authorEmail ? { authorEmail: input.authorEmail } : {}),
    authorName: input.authorName,
    periodType: input.periodType,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    sections: input.sections,
    writtenOn,
  }
}

export const ACTIVITY_REPORT_LOCKED_MESSAGE =
  'Ce rapport ne peut plus être modifié : un rapport se corrige seulement le jour où il a été écrit.'

/** Notification envoyée au super administrateur au premier envoi d'un rapport. */
export function activityReportNotification(report: Pick<ActivityReport, 'id' | 'authorId' | 'authorName' | 'periodType' | 'periodStart' | 'periodEnd'>) {
  const period = activityReportPeriodLabel(report.periodType, report.periodStart, report.periodEnd)
  return {
    module: 'rapports_activite' as const,
    entityId: report.id,
    type: 'activity_report_submitted' as const,
    title: 'Rapport d’activité',
    message: `${report.authorName} a envoyé son rapport (${period.charAt(0).toLowerCase()}${period.slice(1)}).`,
    metadata: { reportId: report.id, authorId: report.authorId, authorName: report.authorName, periodType: report.periodType, periodStart: report.periodStart },
  }
}
