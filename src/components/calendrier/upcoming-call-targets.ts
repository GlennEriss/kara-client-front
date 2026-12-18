/**
 * Lots d'appels de rappel avant échéance, construits depuis les versements à
 * venir du calendrier. Module sans dépendance Firebase, testable seul.
 */

import { format } from 'date-fns'
import type { UpcomingPayment } from '@/hooks/useUpcomingPayments'
import type { CallPlanTarget } from '@/services/call-logs/callPlan'

/** Même clé de personne que les retards et le journal des appels. */
export function personKeyOf(item: UpcomingPayment): string {
  if (item.groupId) return `gid:${item.groupId}`
  if (item.memberId) return `uid:${item.memberId}`
  if (item.matricule?.trim()) return `mat:${item.matricule.trim()}`
  return `${item.isGroup ? 'g' : 'm'}:${item.name.trim().toLowerCase()}`
}

/**
 * Une tâche d'appel par personne : ses échéances à venir sont regroupées
 * (montant total, nombre, date de la plus proche).
 */
export function upcomingCallTargets(items: UpcomingPayment[], personKeys: Set<string>): CallPlanTarget[] {
  const byPerson = new Map<string, UpcomingPayment[]>()
  for (const item of items) {
    const key = personKeyOf(item)
    if (!personKeys.has(key)) continue
    byPerson.set(key, [...(byPerson.get(key) ?? []), item])
  }
  return Array.from(byPerson, ([personKey, payments]) => {
    const sorted = [...payments].sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())
    const first = sorted[0]
    return {
      personKey,
      memberId: first.memberId,
      groupId: first.groupId,
      matricule: first.matricule,
      name: first.name,
      isGroup: first.isGroup,
      product: first.product,
      phone: first.phone ?? sorted.find((p) => p.phone)?.phone,
      whatsappNumber: first.whatsappNumber ?? sorted.find((p) => p.whatsappNumber)?.whatsappNumber,
      // Pas de retard : l'appel prévient avant l'échéance.
      totalOverdue: 0,
      overdueCount: 0,
      maxDaysOverdue: 0,
      reason: 'upcoming' as const,
      upcomingAmount: sorted.reduce((sum, p) => sum + (p.amount || 0), 0),
      upcomingCount: sorted.length,
      nextDueDate: format(first.dueAt, 'yyyy-MM-dd'),
    }
  })
}
