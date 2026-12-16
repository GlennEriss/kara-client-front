/**
 * Composant StatisticsV2 pour afficher les statistiques des demandes
 *
 * Layout horizontal compact, grille responsive
 * Stats globales (indépendantes des filtres de statut)
 */

'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { StatsCard } from '@/components/ui/stats-card'
import { CAISSE_IMPREVUE_DEMAND_TERMS as TERMS } from '@/lib/explanations/finance-terms'
import { BarChart3, Calendar, CalendarDays, CheckCircle2, Clock, RotateCcw, XCircle } from 'lucide-react'
import { useCaisseImprevueDemandsStats } from '../../hooks/useCaisseImprevueDemandsStats'

/** Carte de demande : un onglet de statut, ou une fréquence (onglet Tous). */
export type DemandStatsSelection = 'all' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'REOPENED' | 'DAILY' | 'MONTHLY'

interface StatisticsV2Props {
  filters?: import('../../entities/demand-filters.types').DemandFilters
  className?: string
  /** Sélection affichée : sa carte est encadrée. */
  selected?: DemandStatsSelection | null
  /** Comme les demandes d'adhésion : une carte affiche la liste qu'elle compte. */
  onSelect?: (selection: DemandStatsSelection) => void
}

export function StatisticsV2({ filters, className, selected = null, onSelect }: StatisticsV2Props) {
  // ⚠️ Les stats sont globales, le filtre de statut est exclu automatiquement dans le hook
  const { data: stats, isLoading } = useCaisseImprevueDemandsStats(filters)

  const statsData = stats
    ? [
        { selection: 'all' as const, title: 'Total', value: stats.total, color: '#234D65', icon: BarChart3 },
        { selection: 'PENDING' as const, title: 'En attente', value: stats.pending, color: '#f59e0b', icon: Clock },
        { selection: 'APPROVED' as const, title: 'Acceptées', value: stats.approved, color: '#10b981', icon: CheckCircle2 },
        { selection: 'REJECTED' as const, title: 'Refusées', value: stats.rejected, color: '#ef4444', icon: XCircle },
        { selection: 'REOPENED' as const, title: 'Réouvertes', value: stats.reopened, color: '#3b82f6', icon: RotateCcw },
        { selection: 'DAILY' as const, title: 'Quotidiennes', value: stats.daily, color: '#8b5cf6', icon: CalendarDays },
        { selection: 'MONTHLY' as const, title: 'Mensuelles', value: stats.monthly, color: '#ec4899', icon: Calendar },
      ]
    : []

  if (isLoading) {
    return <StatisticsSkeleton />
  }

  if (!stats || statsData.length === 0) {
    return null
  }

  return (
    <div className={cn('grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-4 gap-2', className)}>
      {statsData.map(({ selection, value, ...stat }) => (
        <StatsCard
          key={selection}
          description={TERMS[selection]}
          {...stat}
          value={(value || 0).toLocaleString('fr-FR')}
          onClick={onSelect ? () => onSelect(selection) : undefined}
          selected={selected === selection}
        />
      ))}
    </div>
  )
}

function StatisticsSkeleton() {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-4 gap-2">
      {Array.from({ length: 7 }).map((_, i) => (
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
