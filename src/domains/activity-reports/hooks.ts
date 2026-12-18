'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/domains/auth/hooks/useAuth'
import { useAuditLogger } from '@/hooks/useAuditLog'
import { useMyAccess } from '@/hooks/useMyAccess'
import { getNotificationService } from '@/services/notifications/getNotificationService'
import { activityReportNotification, activityReportPeriodLabel } from './model'
import { listActivityReports, saveActivityReport, type SaveActivityReportInput } from './service'

const QUERY_KEY = 'activity-reports'

/** Rapports visibles par le compte connecté (tous pour le super administrateur). */
export function useActivityReports() {
  const { user } = useAuth()
  const { isSuperAdmin, isLoading } = useMyAccess()
  return useQuery({
    queryKey: [QUERY_KEY, user?.uid, isSuperAdmin],
    queryFn: () => listActivityReports({ authorId: user!.uid, all: isSuperAdmin }),
    enabled: !!user?.uid && !isLoading,
    staleTime: 20_000,
    refetchOnWindowFocus: true,
  })
}

export function useSaveActivityReport() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const { log } = useAuditLogger()

  return useMutation({
    mutationFn: (input: Pick<SaveActivityReportInput, 'periodType' | 'date' | 'sections'>) => {
      if (!user?.uid) throw new Error('Reconnectez-vous pour envoyer votre rapport.')
      return saveActivityReport({
        ...input,
        authorId: user.uid,
        authorEmail: user.email ?? undefined,
        authorName: user.displayName?.trim() || user.email || 'Administrateur',
      })
    },
    onSuccess: async ({ report, created }) => {
      void queryClient.invalidateQueries({ queryKey: [QUERY_KEY] })
      log({
        action: created ? 'create' : 'update',
        module: 'rapports-activite',
        moduleLabel: 'Rapports d’activité',
        targetType: 'rapport-activite',
        targetId: report.id,
        description: `${created ? 'Envoi' : 'Modification'} du rapport d’activité : ${activityReportPeriodLabel(report.periodType, report.periodStart, report.periodEnd)}`,
        metadata: { periodType: report.periodType, periodStart: report.periodStart },
      })
      // Le super admin est prévenu au premier envoi ; une correction ne relance pas
      // de notification. Un échec ici ne doit pas annuler le rapport enregistré.
      if (created) {
        try {
          await getNotificationService().createNotification(activityReportNotification(report))
        } catch (error) {
          console.error('Notification du rapport d’activité impossible', error)
        }
      }
    },
  })
}
