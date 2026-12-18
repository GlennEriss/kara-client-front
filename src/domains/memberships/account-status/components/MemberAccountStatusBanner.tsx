'use client'

import { UserX } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { accountStatusOf, deactivationSummary } from '../model'

interface Props {
  member: Record<string, unknown>
  /** Bouton « Réactiver » (super administrateur seulement). */
  onReactivate?: () => void
}

/** Bandeau en tête de fiche quand le compte du membre est désactivé. */
export function MemberAccountStatusBanner({ member, onReactivate }: Props) {
  const status = accountStatusOf(member)
  if (status.active) return null
  return (
    <div
      data-testid="member-account-disabled-banner"
      className="flex flex-col gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-3">
        <div className="shrink-0 rounded-lg bg-red-600 p-2">
          <UserX className="h-4 w-4 text-white" />
        </div>
        <div className="space-y-0.5">
          <p className="text-sm font-semibold text-red-900">{deactivationSummary(status)}</p>
          {status.reason && <p className="whitespace-pre-line text-sm text-red-800">Motif : {status.reason}</p>}
          <p className="text-xs text-red-700">Le membre ne peut plus se connecter à son espace ni à l&apos;app membre.</p>
        </div>
      </div>
      {onReactivate && (
        <Button onClick={onReactivate} className="h-9 shrink-0 bg-[#234D65] text-white hover:bg-[#1b3b4d]">
          Réactiver le compte
        </Button>
      )}
    </div>
  )
}
