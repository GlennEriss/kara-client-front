'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { BellRing, CheckCircle2, MessageCircle, PhoneOff, Search } from 'lucide-react'
import { Dialog } from '@/components/ui/dialog'
import { ModalBody, ModalContent, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import routes from '@/constantes/routes'
import type { MemberWithSubscription } from '@/db/member.db'
import {
  buildReminderRows,
  echeanceLabel,
  filterReminderRows,
  matchesReminderSearch,
  memberReminderName,
  reminderSummary,
  type ReminderFollowUpFilter,
  type ReminderRow,
  type SubscriptionReminderKind,
} from '../model'
import { useSendSubscriptionReminder, useSubscriptionReminders } from '../hooks'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Tous les membres (déjà chargés par la page pour les statistiques). */
  members: MemberWithSubscription[] | undefined
  initialKind?: SubscriptionReminderKind
}

const KIND_LABELS: Record<SubscriptionReminderKind, string> = {
  expiring: 'Expire bientôt',
  expired: 'Abonnement expiré',
}

const FILTER_LABELS: Record<ReminderFollowUpFilter, string> = {
  todo: 'À relancer',
  done: 'Déjà relancés',
  all: 'Tous',
}

/**
 * Suivi des relances d'abonnement : membres dont l'abonnement expire bientôt
 * (ou a expiré), qui a été relancé, quand et par qui. « Relancer le suivant »
 * ouvre WhatsApp pour le prochain membre pas encore relancé.
 */
export function SubscriptionRemindersDialog({ open, onOpenChange, members, initialKind = 'expiring' }: Props) {
  const [kind, setKind] = useState<SubscriptionReminderKind>(initialKind)
  const [filter, setFilter] = useState<ReminderFollowUpFilter>('todo')
  const [search, setSearch] = useState('')
  const { data: reminders, isLoading: remindersLoading, isError } = useSubscriptionReminders(open)
  const { remind } = useSendSubscriptionReminder()

  const rowsByKind = useMemo(() => {
    const list = members ?? []
    return {
      expiring: buildReminderRows(list, 'expiring', reminders),
      expired: buildReminderRows(list, 'expired', reminders),
    }
  }, [members, reminders])

  const rows = rowsByKind[kind]
  const todoCount = rows.filter((row) => row.reminders.length === 0).length
  const visible = useMemo(() => {
    return filterReminderRows(rows, filter).filter((row) => matchesReminderSearch(row, search))
  }, [rows, filter, search])

  // Le suivant : premier membre pas encore relancé et joignable, dans l'ordre affiché.
  const nextRow = rows.find((row) => row.reminders.length === 0 && row.phone)
  const loading = !members || remindersLoading

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <ModalContent size="2xl" data-testid="subscription-reminders-dialog">
        <ModalHeader
          icon={BellRing}
          title="Relances des abonnements"
          description="Envoyez un rappel WhatsApp aux membres concernés. Chaque relance est notée avec sa date et son auteur."
        />
        <ModalBody>
          {/* Type de relance */}
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Type de relance">
            {(Object.keys(KIND_LABELS) as SubscriptionReminderKind[]).map((value) => {
              const active = kind === value
              const count = rowsByKind[value].length
              return (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`subscription-reminders-kind-${value}`}
                  onClick={() => setKind(value)}
                  className={cn(
                    'inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors',
                    active ? 'border-[#234D65] bg-[#234D65] text-white' : 'border-gray-200 bg-white text-gray-600 hover:border-[#234D65] hover:text-[#234D65]',
                  )}
                >
                  {KIND_LABELS[value]}
                  <span className={cn('rounded-full px-1.5 text-[11px] tabular-nums', active ? 'bg-white/20' : 'bg-gray-100')}>
                    {loading ? '…' : count}
                  </span>
                </button>
              )
            })}
          </div>

          <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-600" data-testid="subscription-reminders-summary">
            {loading
              ? 'Chargement des membres et des relances…'
              : rows.length === 0
                ? kind === 'expiring'
                  ? 'Aucun abonnement n’expire dans les 30 prochains jours.'
                  : 'Aucun membre actif avec un abonnement expiré.'
                : `${rows.length} membre${rows.length > 1 ? 's' : ''} concerné${rows.length > 1 ? 's' : ''} : ${todoCount} à relancer, ${rows.length - todoCount} déjà relancé${rows.length - todoCount > 1 ? 's' : ''} pour cette échéance.`}
          </p>
          {isError && (
            <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
              Le suivi des relances n’a pas pu être lu. Vous pouvez relancer, mais l’état « déjà relancé » peut être incomplet.
            </p>
          )}

          {/* Filtres */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(FILTER_LABELS) as ReminderFollowUpFilter[]).map((value) => (
                <Button
                  key={value}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setFilter(value)}
                  data-testid={`subscription-reminders-filter-${value}`}
                  className={cn(
                    'h-8 rounded-full border-gray-200 text-xs',
                    filter === value && 'border-[#234D65] bg-[#234D65]/5 text-[#234D65]',
                  )}
                >
                  {FILTER_LABELS[value]}
                </Button>
              ))}
            </div>
            <div className="relative sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Nom, matricule ou téléphone"
                className="h-9 pl-8 text-sm"
                aria-label="Rechercher un membre"
              />
            </div>
          </div>

          {/* Liste */}
          <ul className="space-y-2" data-testid="subscription-reminders-list">
            {!loading && visible.length === 0 && rows.length > 0 && (
              <li className="rounded-xl border border-dashed border-gray-200 p-6 text-center text-sm text-gray-500">
                {filter === 'todo' ? 'Tout le monde a été relancé pour cette échéance.' : 'Aucun membre ne correspond.'}
              </li>
            )}
            {visible.map((row) => {
              const done = row.reminders.length > 0
              const name = memberReminderName(row.member) || row.member.matricule
              return (
                <li
                  key={row.member.id}
                  data-testid={`subscription-reminder-row-${row.member.id}`}
                  className="flex flex-col gap-3 rounded-xl border border-gray-100 bg-white p-3 shadow-sm sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={routes.admin.membershipDetails(row.member.id)}
                        className="truncate text-sm font-semibold text-gray-900 hover:text-[#234D65] hover:underline"
                      >
                        {name}
                      </Link>
                      {row.member.matricule && <span className="text-[11px] text-gray-400">{row.member.matricule}</span>}
                    </div>
                    <p className={cn('text-xs', row.daysLeft < 0 ? 'text-red-600' : row.daysLeft <= 7 ? 'text-amber-700' : 'text-gray-600')}>
                      {echeanceLabel(row)}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {row.phone ? (
                        <Badge variant="outline" className="bg-gray-50 text-[11px] font-normal text-gray-600">{row.phone}</Badge>
                      ) : (
                        <Badge variant="outline" className="border-red-200 bg-red-50 text-[11px] font-normal text-red-700">
                          <PhoneOff className="mr-1 h-3 w-3" /> Aucun numéro
                        </Badge>
                      )}
                      {done ? (
                        <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-[11px] font-normal text-emerald-700">
                          <CheckCircle2 className="mr-1 h-3 w-3" /> {reminderSummary(row.reminders)}
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="border-amber-200 bg-amber-50 text-[11px] font-normal text-amber-800">
                          Pas encore relancé
                        </Badge>
                      )}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!row.phone}
                    onClick={() => remind(row.member)}
                    data-testid={`subscription-reminder-send-${row.member.id}`}
                    className="h-9 shrink-0 border-green-200 text-xs text-green-700 hover:bg-green-50"
                  >
                    <MessageCircle className="mr-1 h-3.5 w-3.5" />
                    {done ? 'Relancer à nouveau' : 'Relancer'}
                  </Button>
                </li>
              )
            })}
          </ul>
        </ModalBody>
        <ModalFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Fermer</Button>
          <Button
            type="button"
            disabled={!nextRow}
            onClick={() => nextRow && remind(nextRow.member)}
            data-testid="subscription-reminders-next"
            className="bg-[#234D65] text-white hover:bg-[#1b3b4d]"
            title={nextRow ? `Ouvrir WhatsApp pour ${memberReminderName(nextRow.member) || nextRow.member.matricule}` : undefined}
          >
            <MessageCircle className="mr-1.5 h-4 w-4" />
            {nextRow ? `Relancer le suivant (${memberReminderName(nextRow.member) || nextRow.member.matricule})` : 'Tout le monde est relancé'}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Dialog>
  )
}
