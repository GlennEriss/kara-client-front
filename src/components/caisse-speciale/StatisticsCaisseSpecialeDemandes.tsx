'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { useCaisseSpecialeDemandsStats } from '@/hooks/caisse-speciale/useCaisseSpecialeDemands'
import {
    CheckCircle,
    Clock,
    FileText,
    XCircle
} from 'lucide-react'
import React from 'react'
import { StatsCard } from '@/components/ui/stats-card'
import { DEMAND_TERMS } from '@/lib/explanations/finance-terms'

export type CaisseSpecialeDemandStatsTab = 'all' | 'pending' | 'approved' | 'rejected' | 'converted'

interface StatisticsCaisseSpecialeDemandesProps {
  // Les statistiques affichent toujours les totaux globaux, pas de filtrage.
  /** Onglet affiché : sa carte est encadrée. */
  selected?: CaisseSpecialeDemandStatsTab
  /** Comme les demandes d'adhésion : une carte affiche la liste qu'elle compte. */
  onSelect?: (tab: CaisseSpecialeDemandStatsTab) => void
}

export default function StatisticsCaisseSpecialeDemandes({ selected, onSelect }: StatisticsCaisseSpecialeDemandesProps = {}) {
  // Toujours récupérer les stats globales sans filtre
  const { data: stats, isLoading } = useCaisseSpecialeDemandsStats(undefined)

  // Préparer les données de stats
  const statsData: { tab: CaisseSpecialeDemandStatsTab; description: string; title: string; value: number; color: string; icon: typeof FileText }[] = stats ? [
    { tab: 'all', description: DEMAND_TERMS.all, title: 'Total', value: stats.total, color: '#234D65', icon: FileText },
    { tab: 'pending', description: DEMAND_TERMS.pending, title: 'En attente', value: stats.pending, color: '#f59e0b', icon: Clock },
    { tab: 'approved', description: DEMAND_TERMS.approved, title: 'Acceptées', value: stats.approved, color: '#10b981', icon: CheckCircle },
    { tab: 'rejected', description: DEMAND_TERMS.rejected, title: 'Refusées', value: stats.rejected, color: '#ef4444', icon: XCircle },
    { tab: 'converted', description: DEMAND_TERMS.converted, title: 'Converties', value: stats.converted, color: '#8b5cf6', icon: CheckCircle },
  ] : []

  if (isLoading) {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
        {[...Array(5)].map((_, i) => (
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

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
      {statsData.map(({ tab, ...stat }) => (
        <StatsCard
          key={tab}
          {...stat}
          onClick={onSelect ? () => onSelect(tab) : undefined}
          selected={selected === tab}
        />
      ))}
    </div>
  )
}
