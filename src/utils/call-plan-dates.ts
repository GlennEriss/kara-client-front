import { addDays, addWeeks, format, startOfWeek } from 'date-fns'

/** Jour métier au Gabon, indépendant du fuseau de l'appareil. */
export function callPlanToday(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'Africa/Libreville', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  const part = (type: string) => parts.find((value) => value.type === type)!.value
  return `${part('year')}-${part('month')}-${part('day')}`
}

export function isValidCallPlanDate(value: string, today = callPlanToday()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T12:00:00`)
  return !Number.isNaN(date.getTime()) && format(date, 'yyyy-MM-dd') === value && value >= today
}

export function callPlanDateShortcuts(today = callPlanToday()) {
  const date = new Date(`${today}T12:00:00`)
  return [
    { label: 'Aujourd’hui', value: today },
    { label: 'Demain', value: format(addDays(date, 1), 'yyyy-MM-dd') },
    { label: 'Semaine prochaine', value: format(addWeeks(startOfWeek(date, { weekStartsOn: 1 }), 1), 'yyyy-MM-dd') },
  ]
}

/** « 2 échéances à venir • 1re le 24/12/2026 » pour un appel de rappel avant échéance. */
export function upcomingCallSituation(count: number, nextDueDate?: string): string {
  const label = `${count} échéance${count > 1 ? 's' : ''} à venir`
  if (!nextDueDate || !/^\d{4}-\d{2}-\d{2}$/.test(nextDueDate)) return label
  const [year, month, day] = nextDueDate.split('-')
  return `${label} • ${count > 1 ? '1re le' : 'le'} ${day}/${month}/${year}`
}

/** Libellé d'un lot à compléter, identique sur le site et dans l'app. */
export function plannedCallBatchLabel(batch: { scheduledDate: string; plannedCount: number; assignee?: { name?: string } }): string {
  const [year, month, day] = batch.scheduledDate.split('-')
  const date = day && month && year ? `${day}/${month}/${year}` : batch.scheduledDate
  const calls = `${batch.plannedCount} appel${batch.plannedCount > 1 ? 's' : ''}`
  return `Lot du ${date} — ${batch.assignee?.name || 'Non attribué'} — ${calls}`
}
