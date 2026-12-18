'use client'

import { useMemo } from 'react'
import { BellRing } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { MemberWithSubscription } from '@/db/member.db'
import { buildReminderRows, type SubscriptionReminder, type SubscriptionReminderKind } from '../model'

interface Props {
  members: MemberWithSubscription[] | undefined
  reminders: SubscriptionReminder[] | undefined
  /** Liste affichée : sur « Abonnement expiré », le bandeau parle des expirés. */
  kind: SubscriptionReminderKind
  onOpen: (kind: SubscriptionReminderKind) => void
}

/** Phrase du bandeau, ou `null` s'il n'y a personne à relancer. */
export function remindersBannerText(total: number, todo: number, kind: SubscriptionReminderKind): string | null {
  if (total === 0) return null
  const plural = total > 1
  const head =
    kind === 'expiring'
      ? `${total} abonnement${plural ? 's' : ''} expire${plural ? 'nt' : ''} dans les 30 prochains jours`
      : `${total} membre${plural ? 's ont' : ' a'} un abonnement expiré`
  const tail = todo === 0 ? 'tous ont été relancés.' : `${todo} pas encore relancé${todo > 1 ? 's' : ''}.`
  return `${head} : ${tail}`
}

/** Rappel en tête de liste, avec l'accès au suivi des relances. */
export function SubscriptionRemindersBanner({ members, reminders, kind, onOpen }: Props) {
  const rows = useMemo(() => buildReminderRows(members ?? [], kind, reminders), [members, reminders, kind])
  const todo = rows.filter((row) => row.reminders.length === 0).length
  const text = remindersBannerText(rows.length, todo, kind)
  if (!members || !text) return null

  return (
    <div
      data-testid="subscription-reminders-banner"
      className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-3">
        <div className="shrink-0 rounded-lg bg-amber-500 p-2">
          <BellRing className="h-4 w-4 text-white" />
        </div>
        <div>
          <p className="text-sm font-semibold text-amber-900">Relances des abonnements</p>
          <p className="text-sm text-amber-800">{text}</p>
        </div>
      </div>
      <Button
        type="button"
        onClick={() => onOpen(kind)}
        data-testid="subscription-reminders-open"
        className="h-9 shrink-0 bg-[#234D65] text-sm text-white hover:bg-[#1b3b4d]"
      >
        Suivi des relances
      </Button>
    </div>
  )
}
