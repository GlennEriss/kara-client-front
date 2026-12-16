'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { useCreditDemandsStats } from '@/hooks/useCreditSpeciale'
import { StatsBreakdownBar } from '@/components/ui/stats-breakdown-bar'
import type { CreditDemandFilters } from '@/repositories/credit-speciale/ICreditDemandRepository'
import { CreditDemandStatus, CreditType } from '@/types/types'
import {
    CheckCircle,
    Clock,
    FileText,
    XCircle
} from 'lucide-react'
import React from 'react'
import { StatsCard } from '@/components/ui/stats-card'
import { CREDIT_DEMAND_TERMS as TERMS } from '@/lib/explanations/finance-terms'

/** Liste que compte une carte : un onglet de statut, ou un type de crédit (onglet Toutes). */
export type CreditDemandStatsSelection = 'all' | 'pending' | 'approved' | 'rejected' | CreditType

interface StatisticsCreditDemandesProps {
  status?: CreditDemandStatus | 'all'
  creditType?: CreditType | 'all'
  /** Sélection affichée : sa carte est encadrée. */
  selected?: CreditDemandStatsSelection | null
  /** Comme les demandes d'adhésion : une carte affiche la liste qu'elle compte. */
  onSelect?: (selection: CreditDemandStatsSelection) => void
}

export default function StatisticsCreditDemandes({ status, creditType, selected = null, onSelect }: StatisticsCreditDemandesProps = {}) {
  const filters: CreditDemandFilters = {}

  if (status && status !== 'all') {
    filters.status = status
  }

  if (creditType && creditType !== 'all') {
    filters.creditType = creditType
  }

  const hasFilters = Object.keys(filters).length > 0

  const { data: stats, isLoading } = useCreditDemandsStats(hasFilters ? filters : undefined)

  // Préparer les données de stats
  // Sur une page dédiée à un type, les cartes des autres types ne filtrent rien.
  const typeSelectable = !creditType || creditType === 'all'
  const statsData: (React.ComponentProps<typeof StatsCard> & { selection?: CreditDemandStatsSelection })[] = stats ? [
    {
      selection: 'all',
      description: TERMS.all,
      title: 'Total',
      value: stats.total,
      color: '#234D65',
      icon: FileText
    },
    {
      selection: 'pending',
      description: TERMS.pending,
      title: 'En attente',
      value: stats.pending,
      color: '#f59e0b',
      icon: Clock
    },
    {
      selection: 'approved',
      description: TERMS.approved,
      title: 'Approuvées',
      value: stats.approved,
      color: '#10b981',
      icon: CheckCircle
    },
    {
      selection: 'rejected',
      description: TERMS.rejected,
      title: 'Rejetées',
      value: stats.rejected,
      color: '#ef4444',
      icon: XCircle
    },
    {
      selection: typeSelectable ? 'SPECIALE' : undefined,
      description: TERMS.SPECIALE,
      title: 'Spéciale',
      value: stats.byType.speciale,
      color: '#3b82f6',
      icon: FileText
    },
    {
      selection: typeSelectable ? 'FIXE' : undefined,
      description: TERMS.FIXE,
      title: 'Fixe',
      value: stats.byType.fixe,
      color: '#8b5cf6',
      icon: FileText
    },
    {
      selection: typeSelectable ? 'AIDE' : undefined,
      description: TERMS.AIDE,
      title: 'Aide',
      value: stats.byType.aide,
      color: '#ec4899',
      icon: FileText
    },
  ] : []

  if (isLoading) {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-4 gap-2">
        {[...Array(7)].map((_, i) => (
          <div key={i} className="flex items-center gap-2 rounded-xl border border-gray-100 bg-white px-2.5 py-2 shadow-sm animate-pulse">
            <Skeleton className="h-7 w-7 rounded-lg shrink-0" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-2.5 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          </div>
        ))}
      </div>
    )
  }

  if (!stats) return null

  // Répartition par suite donnée : les trois états couvrent le total, et les
  // couleurs reprennent celles des cartes ci-dessus pour qu'on lise la même
  // chose au même endroit.
  const breakdown = [
    { label: 'En attente', value: stats.pending, color: '#f59e0b' },
    { label: 'Approuvées', value: stats.approved, color: '#10b981' },
    { label: 'Rejetées', value: stats.rejected, color: '#ef4444' },
  ]

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-4 gap-2">
        {statsData.map(({ selection, ...stat }, index) => (
          <StatsCard
            key={index}
            {...stat}
            onClick={selection && onSelect ? () => onSelect(selection) : undefined}
            selected={!!selection && selection === selected}
          />
        ))}
      </div>

      <div className="rounded-xl border border-gray-100 bg-white px-3 py-2.5 shadow-sm">
        <StatsBreakdownBar title="Répartition des demandes" segments={breakdown} />
      </div>
    </div>
  )
}
