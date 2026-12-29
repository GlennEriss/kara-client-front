'use client'

import { useCallback } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import type { MemberWithSubscription } from '@/db/member.db'
import { useAuth } from '@/domains/auth/hooks/useAuth'
import { useAuditLogger } from '@/hooks/useAuditLog'
import { useRenderMessageTemplate } from '@/domains/messaging/hooks/useMessageTemplates'
import { generateWhatsAppUrl } from '@/domains/memberships/utils/whatsappUrl'
import { subscriptionReminderTarget, subscriptionReminderTemplate } from './model'
import { useSubscriptionRenewalQuote } from '../subscription-pricing/hooks'
import { listRecentSubscriptionReminders, recordSubscriptionReminder } from './service'

export const SUBSCRIPTION_REMINDERS_QUERY_KEY = ['subscription-reminders'] as const

/** Relances d'abonnement récentes (suivi partagé par tous les administrateurs). */
export function useSubscriptionReminders(enabled = true) {
  return useQuery({
    queryKey: SUBSCRIPTION_REMINDERS_QUERY_KEY,
    queryFn: () => listRecentSubscriptionReminders(),
    enabled,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  })
}

/**
 * Renvoie `remind(member)` : ouvre WhatsApp avec le message de relance, puis
 * enregistre la relance (qui, quand, quelle échéance) et l'inscrit au journal.
 * WhatsApp est ouvert tout de suite, dans le geste de l'administrateur, pour
 * que le navigateur ne bloque pas le nouvel onglet.
 */
export function useSendSubscriptionReminder() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const renderMessage = useRenderMessageTemplate()
  const { log } = useAuditLogger()
  const { quoteFor } = useSubscriptionRenewalQuote()

  const record = useMutation({
    mutationFn: recordSubscriptionReminder,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: SUBSCRIPTION_REMINDERS_QUERY_KEY })
    },
  })

  const remind = useCallback(
    (member: MemberWithSubscription): boolean => {
      const now = new Date()
      // Montant du renouvellement (tarif réduit si don à une œuvre de charité).
      const quote = quoteFor(member)
      if (!quote) {
        toast.error('Le montant du renouvellement est en cours de calcul. Réessayez dans un instant.')
        return false
      }
      const template = subscriptionReminderTemplate(member, quote, now)
      const target = subscriptionReminderTarget(member, now)
      if (!template || !target) {
        toast.error('Ce membre n’a pas d’abonnement à relancer')
        return false
      }
      if (!target.phone) {
        toast.error('Aucun numéro de téléphone pour ce membre')
        return false
      }
      let url: string
      try {
        url = generateWhatsAppUrl(target.phone, renderMessage(template.key, template.variables))
      } catch {
        toast.error('Numéro de téléphone invalide')
        return false
      }
      window.open(url, '_blank', 'noopener,noreferrer')

      const sentByName = user?.displayName?.trim() || user?.email || 'Administrateur'
      record.mutate(
        { ...target, sentBy: user?.uid ?? '', sentByName },
        {
          onError: () => toast.error('WhatsApp est ouvert, mais la relance n’a pas pu être enregistrée dans le suivi.'),
        },
      )
      log({
        action: 'other',
        module: 'members',
        moduleLabel: 'Membres',
        targetType: 'membre',
        targetId: member.id,
        description: `Relance WhatsApp de l’abonnement de ${target.memberName || member.matricule || member.id} (${target.kind === 'expired' ? 'expiré' : 'expire bientôt'})`,
        metadata: { subscriptionEnd: target.subscriptionEnd, kind: target.kind, amount: quote.amount, charityParticipation: quote.participated },
      })
      return true
    },
    [log, quoteFor, record, renderMessage, user?.displayName, user?.email, user?.uid],
  )

  return { remind, isRecording: record.isPending }
}
