'use client'

/**
 * Tags de totaux d'une liste : montants calculés sur la sélection en cours.
 *
 * Contrairement aux cartes de statistiques, qui portent sur toute la base, ces
 * totaux suivent les filtres, l'onglet et la recherche : ils répondent à « que
 * représente ce que je regarde ? ». Ils portent sur toute la sélection, pas
 * seulement sur la page affichée.
 */

import { Sigma } from 'lucide-react'
import * as React from 'react'

import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { useTermExplanations } from '@/hooks/useTermExplanations'
import type { SelectionTotal } from '@/lib/totals/selection-totals'
import { formatTotalValue } from '@/lib/totals/selection-totals'

const TONES: Record<NonNullable<SelectionTotal['tone']>, string> = {
  default: 'border-gray-200 bg-white text-gray-900',
  accent: 'border-[#234D65]/20 bg-[#234D65]/5 text-[#234D65]',
  success: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  warning: 'border-amber-200 bg-amber-50 text-amber-800',
  danger: 'border-red-200 bg-red-50 text-red-700',
}

export function TotalsTags({
  items,
  count,
  unitLabel,
  isLoading = false,
  error = false,
  className,
}: {
  items: SelectionTotal[]
  /** Nombre d'éléments de la sélection (toutes pages confondues). */
  count?: number
  /** Nom des éléments, au pluriel : « contrats », « demandes »… */
  unitLabel: string
  isLoading?: boolean
  error?: boolean
  className?: string
}) {
  const [showExplanations] = useTermExplanations()
  return (
    <section
      aria-label="Totaux de la sélection"
      className={cn('rounded-xl border border-gray-100 bg-gray-50/70 px-3 py-2.5', className)}
    >
      <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
        <Sigma className="h-3.5 w-3.5 text-[#234D65]" aria-hidden="true" />
        <span>Totaux de la sélection</span>
        {typeof count === 'number' && !isLoading && !error && (
          <span className="font-medium normal-case tracking-normal text-gray-400">
            · {count.toLocaleString('fr-FR')} {unitLabel}, selon les filtres
          </span>
        )}
      </div>

      {error ? (
        <p className="text-xs text-red-600">Les totaux n&apos;ont pas pu être calculés.</p>
      ) : isLoading ? (
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={index} className="h-7 w-36 rounded-full" />
          ))}
        </div>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {items.map((item) => (
            <li
              key={item.label}
              title={item.hint}
              className={cn(
                'inline-flex max-w-full items-baseline gap-1.5 rounded-full border px-3 py-1 text-xs shadow-sm',
                TONES[item.tone ?? 'default'],
              )}
            >
              <span className="text-gray-500">{item.label}</span>
              <span className="font-bold tabular-nums">{formatTotalValue(item)}</span>
            </li>
          ))}
        </ul>
      )}
      {showExplanations && !error && !isLoading && items.some((item) => item.hint) && (
        <dl className="mt-2 grid gap-x-4 gap-y-1 border-t border-gray-200/70 pt-2 text-xs leading-snug sm:grid-cols-2">
          {items
            .filter((item) => item.hint)
            .map((item) => (
              <div key={item.label}>
                <dt className="inline font-semibold text-gray-600">{item.label}</dt>
                <dd className="inline text-gray-500"> : {item.hint}</dd>
              </div>
            ))}
        </dl>
      )}
    </section>
  )
}
