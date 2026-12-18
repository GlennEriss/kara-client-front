'use client'

import { MessageCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { MemberWithSubscription } from '@/db/member.db'
import {
  memberReminderPhone,
  reminderSummary,
  remindersForCurrentEnd,
  subscriptionReminderKind,
  type SubscriptionReminder,
} from '../model'

interface Props {
  member: MemberWithSubscription
  /** Relances connues pour ce membre (toutes échéances confondues). */
  reminders?: readonly SubscriptionReminder[]
  /** Ouvre WhatsApp et enregistre la relance (`useSendSubscriptionReminder`, porté par la page). */
  onRemind: (member: MemberWithSubscription) => void
  /** Bouton icône (lignes du tableau) ou bouton avec libellé et suivi (cartes). */
  iconOnly?: boolean
  className?: string
}

/**
 * « Relancer » par WhatsApp un membre dont l'abonnement expire bientôt ou a
 * expiré. Rien n'est affiché pour les autres membres.
 */
export function SubscriptionReminderButton({ member, reminders, onRemind, iconOnly = false, className }: Props) {
  const kind = subscriptionReminderKind(member)
  if (!kind || member.isActive === false) return null

  const phone = memberReminderPhone(member)
  const current = remindersForCurrentEnd(member, reminders)
  const done = current.length > 0
  const summary = done ? reminderSummary(current) : 'Pas encore relancé'
  const label = kind === 'expired' ? 'Relancer (abonnement expiré)' : 'Relancer (expire bientôt)'

  if (iconOnly) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        disabled={!phone}
        onClick={() => onRemind(member)}
        title={phone ? `${label} — ${summary}` : 'Aucun numéro disponible'}
        aria-label={label}
        data-testid={`subscription-reminder-icon-${member.id}`}
        className={className}
      >
        <MessageCircle className={cn('h-4 w-4', !phone ? 'text-gray-300' : done ? 'text-emerald-600' : 'text-green-600')} />
      </Button>
    )
  }

  return (
    <div className={cn('space-y-1', className)} data-testid={`subscription-reminder-${member.id}`}>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!phone}
        onClick={() => onRemind(member)}
        title={phone ? undefined : 'Aucun numéro disponible'}
        className="h-9 w-full border-green-200 text-xs text-green-700 hover:bg-green-50"
      >
        <MessageCircle className="mr-1.5 h-3.5 w-3.5" />
        {done ? 'Relancer à nouveau' : kind === 'expired' ? 'Relancer : abonnement expiré' : 'Relancer : expire bientôt'}
      </Button>
      <p className={cn('text-center text-[11px]', done ? 'text-emerald-700' : 'text-gray-400')}>
        {phone ? summary : 'Aucun numéro de téléphone'}
      </p>
    </div>
  )
}
