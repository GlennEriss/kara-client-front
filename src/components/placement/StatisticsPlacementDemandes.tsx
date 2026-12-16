'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { usePlacementDemandsStats } from '@/hooks/placement/usePlacementDemands'
import {
    CheckCircle,
    Clock,
    DollarSign,
    FileText,
    XCircle
} from 'lucide-react'
import React from 'react'
import { StatsCard } from '@/components/ui/stats-card'
import { PLACEMENT_DEMAND_TERMS as TERMS } from '@/lib/explanations/finance-terms'

export type PlacementDemandStatsTab = 'all' | 'pending' | 'approved' | 'rejected' | 'converted'

interface StatisticsPlacementDemandesProps {
  // Les statistiques affichent toujours les totaux globaux, pas de filtrage.
  /** Onglet affiché : sa carte est encadrée. */
  selected?: PlacementDemandStatsTab
  /** Comme les demandes d'adhésion : une carte affiche la liste qu'elle compte. */
  onSelect?: (tab: PlacementDemandStatsTab) => void
}

export default function StatisticsPlacementDemandes({ selected, onSelect }: StatisticsPlacementDemandesProps = {}) {
  const { data: stats, isLoading } = usePlacementDemandsStats(undefined)

  const statsData: { tab?: PlacementDemandStatsTab; description: string; title: string; value: number | string; color: string; icon: typeof FileText }[] = stats ? [
    { tab: 'all', description: TERMS.all, title: 'Total', value: stats.total, color: '#234D65', icon: FileText },
    { tab: 'pending', description: TERMS.pending, title: 'En attente', value: stats.pending, color: '#f59e0b', icon: Clock },
    { tab: 'approved', description: TERMS.approved, title: 'Acceptées', value: stats.approved, color: '#10b981', icon: CheckCircle },
    { tab: 'rejected', description: TERMS.rejected, title: 'Refusées', value: stats.rejected, color: '#ef4444', icon: XCircle },
    { tab: 'converted', description: TERMS.converted, title: 'Converties', value: stats.converted, color: '#8b5cf6', icon: CheckCircle },
    { description: TERMS.amount, title: 'Montant total', value: stats.totalAmount.toLocaleString('fr-FR'), color: '#CBB171', icon: DollarSign },
  ] : []

  if (isLoading) {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-6 gap-2">
        {[...Array(6)].map((_, i) => (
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

  if (statsData.length === 0) {
    return null
  }

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-6 gap-2">
      {statsData.map(({ tab, ...stat }, index) => (
        <StatsCard
          key={index}
          {...stat}
          onClick={tab && onSelect ? () => onSelect(tab) : undefined}
          selected={!!tab && tab === selected}
        />
      ))}
    </div>
  )
}
