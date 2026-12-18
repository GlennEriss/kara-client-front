import { describe, expect, it } from 'vitest'
import {
  activityReportNotification,
  activityReportPeriod,
  activityReportPeriodLabel,
  activityReportTarget,
  activityReportToday,
  filterActivityReports,
  isActivityReportEditable,
  mapLegacyCallReport,
  normalizeActivityReportSections,
  type ActivityReport,
} from '../model'

const report = (overrides: Partial<ActivityReport> = {}): ActivityReport => ({
  id: 'u1_day_2026-12-18',
  authorId: 'u1',
  authorName: 'Awa Ndong',
  periodType: 'day',
  periodStart: '2026-12-18',
  periodEnd: '2026-12-18',
  sections: { done: 'Relances des retards de crédit.' },
  writtenOn: '2026-12-18',
  createdAt: new Date('2026-12-18T17:00:00+01:00'),
  updatedAt: new Date('2026-12-18T17:00:00+01:00'),
  editableUntil: new Date('2026-12-18T23:59:59.999+01:00'),
  ...overrides,
})

describe('périodes des rapports d’activité', () => {
  it('calcule le jour, la semaine (lundi–dimanche) et le mois', () => {
    expect(activityReportPeriod('day', '2026-12-18')).toEqual({ start: '2026-12-18', end: '2026-12-18' })
    expect(activityReportPeriod('week', '2026-12-18')).toEqual({ start: '2026-12-14', end: '2026-12-20' })
    expect(activityReportPeriod('week', '2026-12-20')).toEqual({ start: '2026-12-14', end: '2026-12-20' })
    expect(activityReportPeriod('month', '2026-02-10')).toEqual({ start: '2026-02-01', end: '2026-02-28' })
    expect(() => activityReportPeriod('day', '2026-02-30')).toThrow('date valide')
  })

  it('donne des libellés lisibles', () => {
    expect(activityReportPeriodLabel('day', '2026-12-18')).toBe('Vendredi 18/12/2026')
    expect(activityReportPeriodLabel('week', '2026-12-14')).toBe('Semaine du 14/12 au 20/12/2026')
    expect(activityReportPeriodLabel('month', '2026-12-01')).toBe('Décembre 2026')
  })

  it('refuse une période future et accepte la période en cours', () => {
    expect(activityReportTarget('month', '2026-12-25', '2026-12-18')).toEqual({ periodType: 'month', periodStart: '2026-12-01', periodEnd: '2026-12-31' })
    expect(() => activityReportTarget('day', '2026-12-19', '2026-12-18')).toThrow('pas encore commencé')
    expect(() => activityReportTarget('year', '2026-12-18', '2026-12-18')).toThrow('jour, une semaine ou un mois')
  })

  it('utilise le jour du Gabon', () => {
    expect(activityReportToday(new Date('2026-12-18T23:30:00Z'))).toBe('2026-12-19')
  })
})

describe('rubriques et correction', () => {
  it('nettoie les rubriques et exige le travail réalisé', () => {
    expect(normalizeActivityReportSections({ done: '  Visites \r\n terrain ', results: '', recommendations: ' Former ' })).toEqual({
      done: 'Visites \n terrain',
      recommendations: 'Former',
    })
    expect(() => normalizeActivityReportSections({ done: '  ', results: 'x' })).toThrow('travail réalisé')
    expect(() => normalizeActivityReportSections({ done: 'x'.repeat(3001) })).toThrow('3000')
    expect(() => normalizeActivityReportSections({ done: 'ok', results: 5 })).toThrow('invalide')
  })

  it('se corrige seulement le jour d’écriture ; un ancien rapport du jour est figé', () => {
    expect(isActivityReportEditable(report(), new Date('2026-12-18T22:00:00+01:00'))).toBe(true)
    expect(isActivityReportEditable(report(), new Date('2026-12-19T00:00:01+01:00'))).toBe(false)
    const legacy = mapLegacyCallReport('u1_2026-12-18', { date: '2026-12-18', authorId: 'u1', authorName: 'Awa', text: '8 appels', editableUntil: new Date('2099-01-01') })
    expect(legacy).toMatchObject({ id: 'legacy_u1_2026-12-18', periodType: 'day', sections: { done: '8 appels' }, legacy: true })
    expect(isActivityReportEditable(legacy)).toBe(false)
  })

  it('prévient le super administrateur avec la période', () => {
    expect(activityReportNotification(report({ periodType: 'week', periodStart: '2026-12-14', periodEnd: '2026-12-20' }))).toMatchObject({
      module: 'rapports_activite',
      type: 'activity_report_submitted',
      message: 'Awa Ndong a envoyé son rapport (semaine du 14/12 au 20/12/2026).',
    })
  })
})

describe('recherche et filtres', () => {
  const reports = [
    report(),
    report({ id: 'u2_week_2026-12-07', authorId: 'u2', authorName: 'Jean Obiang', periodType: 'week', periodStart: '2026-12-07', periodEnd: '2026-12-13', sections: { done: 'Adhésions', recommendations: 'Ouvrir un guichet à Owendo' } }),
    report({ id: 'u1_month_2026-11-01', periodType: 'month', periodStart: '2026-11-01', periodEnd: '2026-11-30', sections: { done: 'Bilan', difficulties: 'Réseau instable' } }),
  ]

  it('cherche sans tenir compte des accents ni de la casse, dans l’auteur et les rubriques', () => {
    expect(filterActivityReports(reports, { search: 'owendo' }).map((r) => r.id)).toEqual(['u2_week_2026-12-07'])
    expect(filterActivityReports(reports, { search: 'reseau' }).map((r) => r.id)).toEqual(['u1_month_2026-11-01'])
    expect(filterActivityReports(reports, { search: 'awa relances' }).map((r) => r.id)).toEqual(['u1_day_2026-12-18'])
    expect(filterActivityReports(reports, { search: 'décembre' })).toHaveLength(0)
    expect(filterActivityReports(reports, { search: 'novembre' }).map((r) => r.id)).toEqual(['u1_month_2026-11-01'])
  })

  it('filtre par période, auteur, rubrique remplie et dates, du plus récent au plus ancien', () => {
    expect(filterActivityReports(reports).map((r) => r.periodStart)).toEqual(['2026-12-18', '2026-12-07', '2026-11-01'])
    expect(filterActivityReports(reports, { periodType: 'week' })).toHaveLength(1)
    expect(filterActivityReports(reports, { authorId: 'u1' })).toHaveLength(2)
    expect(filterActivityReports(reports, { section: 'recommendations' }).map((r) => r.authorId)).toEqual(['u2'])
    // Une période qui touche l'intervalle est retenue.
    expect(filterActivityReports(reports, { from: '2026-11-30', to: '2026-12-08' }).map((r) => r.id)).toEqual([
      'u2_week_2026-12-07',
      'u1_month_2026-11-01',
    ])
  })
})
