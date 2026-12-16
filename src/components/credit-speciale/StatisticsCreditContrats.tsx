'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { useCreditContractsStats } from '@/hooks/useCreditSpeciale'
import { StatsBreakdownBar } from '@/components/ui/stats-breakdown-bar'
import type { CreditContractFilters } from '@/repositories/credit-speciale/ICreditContractRepository'
import { CreditContractStatus, CreditType } from '@/types/types'
import {
    AlertCircle,
    Ban,
    CheckCircle,
    DollarSign,
    FileText,
    Lock
} from 'lucide-react'
import React from 'react'
import { StatsCard } from '@/components/ui/stats-card'
import { CREDIT_CONTRACT_CARDS as TERMS } from '@/lib/explanations/finance-terms'

/**
 * Liste que compte une carte : chaque carte cliquable ouvre l'onglet du même
 * contenu (Actifs → onglet Actif, Non clos hors partie fixe → Hors partie fixe).
 */
export type CreditContractStatsSelection = 'all' | 'active' | 'overdue' | 'fixedPhase' | 'nonFixedPhase'

interface StatisticsCreditContratsProps {
  status?: CreditContractStatus | 'all'
  overdueOnly?: boolean
  creditType?: CreditType | 'all'
  /** Sélection affichée : sa carte est encadrée. */
  selected?: CreditContractStatsSelection | null
  onSelect?: (selection: CreditContractStatsSelection) => void
}

export default function StatisticsCreditContrats({ status, overdueOnly, creditType, selected = null, onSelect }: StatisticsCreditContratsProps = {}) {
  const filters: CreditContractFilters = {}

  if (status && status !== 'all') {
    filters.status = status
  }
  if (overdueOnly) {
    filters.overdueOnly = true
  }
  if (creditType && creditType !== 'all') {
    filters.creditType = creditType
  }

  const hasFilters = Object.keys(filters).length > 0

  const { data: stats, isLoading } = useCreditContractsStats(hasFilters ? filters : undefined)
  // La partie fixe n'existe que pour le crédit spéciale.
  const showFixedPhase = !creditType || creditType === 'all' || creditType === 'SPECIALE'
  const gridClassName = showFixedPhase
    ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-2'
    : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2'

  // Préparer les données de stats
  const statsData: (React.ComponentProps<typeof StatsCard> & { selection?: CreditContractStatsSelection })[] = stats ? [
    {
      selection: 'all',
      description: TERMS.total,
      title: 'Total',
      value: stats.total,
      color: '#234D65',
      icon: FileText
    },
    {
      selection: 'active',
      description: TERMS.active,
      title: 'Actifs',
      // Même liste que l'onglet Actif : tous les contrats non terminés.
      value: stats.inProgress ?? stats.active,
      color: '#10b981',
      icon: CheckCircle
    },
    {
      selection: 'overdue',
      description: TERMS.overdue,
      title: 'En retard',
      value: stats.overdue,
      color: '#f59e0b',
      icon: AlertCircle
    },
    {
      description: TERMS.remaining,
      title: 'Montant restant',
      value: Math.round(stats.totalRemaining).toLocaleString('fr-FR'),
      color: '#ef4444',
      icon: DollarSign
    },
    {
      description: TERMS.penalties,
      title: 'Pénalités',
      value: stats.totalPenalties.toLocaleString('fr-FR'),
      color: '#dc2626',
      icon: Ban
    },
    ...(showFixedPhase ? [{
      selection: 'fixedPhase' as const,
      description: TERMS.fixedPhase,
      title: 'Partie fixe',
      value: stats.nonFixedPhase===null?'—':stats.fixedPhase,
      // Ardoise : neutre, distincte des autres teintes (intérêts « figés »).
      color: '#475569',
      icon: Lock
    },{
      selection: 'nonFixedPhase' as const,
      description: TERMS.nonFixedPhase,
      title: 'Non clos hors partie fixe',
      value: stats.nonFixedPhase ?? '—',
      color: '#234D65',
      icon: FileText,
    }] : []),
  ] : []

  if (isLoading) {
    return (
      <div className={gridClassName}>
        {[...Array(showFixedPhase ? 7 : 5)].map((_, i) => (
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

  // Répartition des contrats en cours : à jour ou en retard. Les montants
  // (restant, pénalités) sont exclus : ils ne sont pas des parts d'un même tout.
  const inProgress = stats.inProgress ?? stats.active + stats.partial
  const breakdown = [
    { label: 'À jour', value: Math.max(0, inProgress - stats.overdue), color: '#10b981' },
    { label: 'En retard', value: stats.overdue, color: '#f59e0b' },
  ]

  return (
    <div className="space-y-3">
      <div className={gridClassName}>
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
        <StatsBreakdownBar title="Répartition des contrats suivis" segments={breakdown} />
      </div>
    </div>
  )
}
