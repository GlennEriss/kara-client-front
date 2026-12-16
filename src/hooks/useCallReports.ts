'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/domains/auth/hooks/useAuth'
import { useAuditLogger } from '@/hooks/useAuditLog'
import { callReportNotification, getCallReport, listCallReports, saveCallReport } from '@/services/call-logs/callReport'
import { getNotificationService } from '@/services/notifications/getNotificationService'

const QUERY_KEY = 'call-reports'

/** Rapport du compte connecté pour un jour donné (null s'il n'existe pas). */
export function useMyCallReport(date: string, enabled = true) {
  const { user } = useAuth()
  return useQuery({
    queryKey: [QUERY_KEY, 'mine', user?.uid, date],
    queryFn: () => getCallReport(user!.uid, date),
    enabled: enabled && !!user?.uid && !!date,
    staleTime: 30_000,
  })
}

/** Rapports de tous les comptes sur la période (super administrateur). */
export function useCallReports(startDate: string, endDate: string, enabled = true) {
  return useQuery({
    queryKey: [QUERY_KEY, 'all', startDate, endDate],
    queryFn: () => listCallReports(startDate, endDate),
    enabled,
    staleTime: 20_000,
    refetchOnWindowFocus: true,
  })
}

export function useSaveCallReport() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const { log } = useAuditLogger()

  return useMutation({
    mutationFn: (text: string) => {
      if (!user?.uid) throw new Error('Reconnectez-vous pour envoyer votre rapport.')
      return saveCallReport({
        authorId: user.uid,
        authorEmail: user.email ?? undefined,
        authorName: user.displayName?.trim() || user.email || 'Chargé de relance',
        text,
      })
    },
    onSuccess: async ({ report, created }) => {
      void queryClient.invalidateQueries({ queryKey: [QUERY_KEY] })
      log({
        action: created ? 'create' : 'update',
        module: 'recouvrement',
        moduleLabel: 'Recouvrement',
        targetType: 'rapport-relance',
        targetId: report.id,
        description: `${created ? 'Envoi' : 'Modification'} du rapport de relance du ${report.date}`,
        metadata: { date: report.date },
      })
      // Le super admin est prévenu au premier envoi ; une correction ne relance pas
      // de notification. Un échec ici ne doit pas annuler le rapport enregistré.
      if (created) {
        try {
          await getNotificationService().createNotification(callReportNotification(report))
        } catch (error) {
          console.error('Notification du rapport de relance impossible', error)
        }
      }
    },
  })
}
