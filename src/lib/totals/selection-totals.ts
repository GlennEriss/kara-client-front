/**
 * Totaux des listes de l'admin, calculés sur la sélection filtrée.
 *
 * Fonctions pures : elles reçoivent les éléments déjà filtrés (toutes pages
 * confondues) et renvoient les tags à afficher. Les règles reprennent celles des
 * écrans de détail, pour qu'un total de liste et la somme des fiches concordent.
 */

import type {
  CaisseImprevueDemand,
  CaisseSpecialeDemand,
  ContractCI,
  CreditContract,
  CreditDemand,
  Placement,
  PlacementDemand,
} from '@/types/types'
import { isCreditContractOverdue } from '@/utils/credit-contract-overdue'
import { isCreditContractEnded } from '@/utils/credit-write-off'
import { isPlacementOverdue } from '@/utils/placementRules'

export type SelectionTotal = {
  label: string
  value: number
  /** `fcfa` par défaut. */
  unit?: 'fcfa' | 'count' | 'percent'
  tone?: 'default' | 'accent' | 'success' | 'warning' | 'danger'
  /** Explication du calcul : au survol, et sous les totaux quand les explications sont affichées. */
  hint?: string
}

export function formatTotalValue(total: Pick<SelectionTotal, 'value' | 'unit'>): string {
  const value = Number.isFinite(total.value) ? total.value : 0
  if (total.unit === 'count') return Math.round(value).toLocaleString('fr-FR')
  if (total.unit === 'percent') return `${Math.round(value)} %`
  return `${Math.round(value).toLocaleString('fr-FR')} FCFA`
}

const num = (value: unknown): number => {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

const sum = <T>(items: T[], pick: (item: T) => number): number =>
  items.reduce((total, item) => total + num(pick(item)), 0)

const percent = (part: number, whole: number): number => (whole > 0 ? (part / whole) * 100 : 0)

const DAY_MS = 24 * 60 * 60 * 1000

const isWithinNextDays = (value: unknown, days: number, now: Date): boolean => {
  if (!value) return false
  const date = value instanceof Date ? value : new Date(value as string)
  const time = date.getTime()
  if (!Number.isFinite(time)) return false
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  return time >= start.getTime() && time < start.getTime() + (days + 1) * DAY_MS
}

/* ------------------------------------------------------------------ */
/* Crédit spécial / fixe / aide                                         */
/* ------------------------------------------------------------------ */

/** Ligne « Pénalités » des crédits, si les pénalités de tous les contrats sont connues. */
function penaltiesTotal(
  contracts: CreditContract[],
  penaltiesOf?: (contract: CreditContract) => number | undefined,
): SelectionTotal[] {
  if (!penaltiesOf) return []
  const amounts = contracts.map(penaltiesOf)
  if (amounts.some((amount) => amount === undefined)) return []
  return [
    {
      label: 'Pénalités',
      value: amounts.reduce<number>((total, amount) => total + num(amount), 0),
      tone: 'danger',
      hint: 'Pénalités générées sur ces contrats, payées ou non : retards et pénalités après terme des crédits fixe et aide.',
    },
  ]
}

export function creditContractTotals(
  contracts: CreditContract[],
  now = new Date(),
  /** Règle de retard à appliquer ; par défaut celle de la liste web. */
  isOverdue: (contract: CreditContract) => boolean = (contract) => isCreditContractOverdue(contract, now),
  /**
   * Pénalités générées d'un contrat (enregistrées + après terme). Elles ne sont
   * pas portées par le contrat : sans cette fonction, ou tant qu'elle renvoie
   * `undefined` pour un contrat (calcul en cours), la ligne n'est pas affichée.
   */
  penaltiesOf?: (contract: CreditContract) => number | undefined,
): SelectionTotal[] {
  const running = contracts.filter((contract) => !isCreditContractEnded(contract.status))
  const overdue = contracts.filter(isOverdue)
  const writtenOff = contracts.filter((contract) => contract.writeOff)

  const capital = sum(contracts, (c) => c.amount)
  const totalDue = sum(contracts, (c) => c.totalAmount)
  const paid = sum(contracts, (c) => c.amountPaid)
  const remaining = sum(running, (c) => c.amountRemaining)
  const lost = sum(writtenOff, (c) => c.writeOff?.amountRemaining ?? 0)
  const recovered = sum(writtenOff, (c) => sum(c.writeOffRecoveries ?? [], (r) => r.amount))

  const totals: SelectionTotal[] = [
    { label: 'Capital prêté', value: capital, tone: 'accent', hint: 'Somme des montants empruntés.' },
    {
      label: 'Intérêts prévus',
      value: Math.max(0, totalDue - capital),
      hint: 'Montant total à rembourser moins le capital prêté.',
    },
    { label: 'Total à rembourser', value: totalDue, hint: 'Capital + intérêts de tous les contrats.' },
    { label: 'Déjà remboursé', value: paid, tone: 'success', hint: 'Somme des remboursements reçus sur ces contrats.' },
    {
      label: 'Reste à recouvrer',
      value: remaining,
      tone: 'warning',
      hint: 'Reste dû des contrats non clôturés.',
    },
    ...penaltiesTotal(contracts, penaltiesOf),
    {
      label: 'Taux de recouvrement',
      value: percent(paid, totalDue),
      unit: 'percent',
      hint: 'Déjà remboursé ÷ total à rembourser.',
    },
    {
      label: 'Mensualités attendues',
      value: sum(running, (c) => c.monthlyPaymentAmount),
      hint: 'Somme des mensualités des contrats non clôturés : ce qui doit rentrer chaque mois.',
    },
  ]

  if (overdue.length > 0) {
    totals.push({
      label: `Reste dû en retard (${overdue.length})`,
      value: sum(overdue, (c) => c.amountRemaining),
      tone: 'danger',
      hint: 'Reste dû des contrats dont l’échéance est dépassée.',
    })
  }
  if (writtenOff.length > 0) {
    totals.push(
      {
        label: `Pertes (${writtenOff.length})`,
        value: lost,
        tone: 'danger',
        hint: 'Reste dû enregistré à la clôture en perte.',
      },
      {
        label: 'Récupéré sur pertes',
        value: recovered,
        tone: 'success',
        hint: 'Sommes récupérées après la clôture en perte.',
      },
    )
  }
  return totals
}

export function creditDemandTotals(demands: CreditDemand[]): SelectionTotal[] {
  const pending = demands.filter((d) => d.status === 'PENDING')
  const approved = demands.filter((d) => d.status === 'APPROVED')
  return [
    {
      label: 'Montant demandé',
      value: sum(demands, (d) => d.amount ?? 0),
      tone: 'accent',
      hint: 'Somme des montants demandés.',
    },
    {
      label: `En attente (${pending.length})`,
      value: sum(pending, (d) => d.amount ?? 0),
      tone: 'warning',
      hint: 'Montant des demandes qui attendent une décision.',
    },
    {
      label: `Approuvé (${approved.length})`,
      value: sum(approved, (d) => d.amount ?? 0),
      tone: 'success',
      hint: 'Montant des demandes approuvées, pas encore transformées en contrat.',
    },
    {
      label: 'Mensualités demandées',
      value: sum(demands, (d) => d.monthlyPaymentAmount ?? 0),
      hint: 'Somme des mensualités prévues par ces demandes.',
    },
  ]
}

/* ------------------------------------------------------------------ */
/* Caisse spéciale                                                      */
/* ------------------------------------------------------------------ */

type CaisseSpecialeContractLike = {
  status: string
  monthlyAmount?: number
  monthsPlanned?: number
  nominalPaid?: number
  bonusAccrued?: number
  penaltiesTotal?: number
}

const CS_LATE_STATUSES = ['LATE_NO_PENALTY', 'LATE_WITH_PENALTY', 'DEFAULTED_AFTER_J12']
const CS_ENDED_STATUSES = ['CLOSED', 'RESCINDED']

export function caisseSpecialeContractTotals(contracts: CaisseSpecialeContractLike[]): SelectionTotal[] {
  const target = (c: CaisseSpecialeContractLike) => num(c.monthlyAmount) * num(c.monthsPlanned)
  const running = contracts.filter((c) => c.status !== 'DRAFT' && !CS_ENDED_STATUSES.includes(c.status))
  const late = contracts.filter((c) => CS_LATE_STATUSES.includes(c.status))

  const collected = sum(contracts, (c) => num(c.nominalPaid))
  const objective = sum(contracts, target)

  const totals: SelectionTotal[] = [
    {
      label: 'Épargne encaissée',
      value: collected,
      tone: 'accent',
      hint: 'Somme des versements nominaux reçus.',
    },
    { label: 'Objectif', value: objective, hint: 'Mensualité × durée de chaque contrat.' },
    {
      label: 'Reste à verser',
      value: sum(running, (c) => Math.max(0, target(c) - num(c.nominalPaid))),
      tone: 'warning',
      hint: 'Pour les contrats en cours : objectif moins épargne encaissée.',
    },
    {
      label: 'Taux d’atteinte',
      value: percent(collected, objective),
      unit: 'percent',
      hint: 'Épargne encaissée ÷ objectif.',
    },
    {
      label: 'Versements mensuels attendus',
      value: sum(running, (c) => num(c.monthlyAmount)),
      hint: 'Somme des mensualités des contrats en cours.',
    },
    {
      label: 'Bonus acquis',
      value: sum(contracts, (c) => num(c.bonusAccrued)),
      tone: 'success',
      hint: 'Bonus déjà gagnés selon le barème, avant retrait des pénalités.',
    },
    {
      label: 'Pénalités',
      value: sum(contracts, (c) => num(c.penaltiesTotal)),
      tone: 'danger',
      hint: 'Pénalités de retard, retirées du bonus et jamais de l’épargne.',
    },
  ]

  if (late.length > 0) {
    totals.push({
      label: `Épargne des contrats en retard (${late.length})`,
      value: sum(late, (c) => num(c.nominalPaid)),
      tone: 'danger',
      hint: 'Épargne déjà versée sur les contrats en retard de paiement.',
    })
  }
  return totals
}

export function caisseSpecialeDemandTotals(demands: CaisseSpecialeDemand[]): SelectionTotal[] {
  const target = (d: CaisseSpecialeDemand) => num(d.monthlyAmount) * num(d.monthsPlanned)
  const pending = demands.filter((d) => d.status === 'PENDING')
  const approved = demands.filter((d) => d.status === 'APPROVED')
  return [
    {
      label: 'Épargne visée',
      value: sum(demands, target),
      tone: 'accent',
      hint: 'Mensualité × durée de chaque demande.',
    },
    {
      label: `En attente (${pending.length})`,
      value: sum(pending, target),
      tone: 'warning',
      hint: 'Épargne visée par les demandes qui attendent une décision.',
    },
    {
      label: `Approuvé (${approved.length})`,
      value: sum(approved, target),
      tone: 'success',
      hint: 'Épargne visée par les demandes acceptées, pas encore converties.',
    },
    {
      label: 'Mensualités demandées',
      value: sum(demands, (d) => num(d.monthlyAmount)),
      hint: 'Somme des mensualités prévues par ces demandes.',
    },
  ]
}

/* ------------------------------------------------------------------ */
/* Caisse imprévue                                                      */
/* ------------------------------------------------------------------ */

export function caisseImprevueContractTotals(
  contracts: ContractCI[],
  /** Reste à rembourser de l'aide en cours, par identifiant de contrat. */
  supportRemainingByContract?: Map<string, number>,
): SelectionTotal[] {
  const collectedOf = (c: ContractCI) => num(c.totalMonthsPaid) * num(c.subscriptionCIAmountPerMonth)
  const active = contracts.filter((c) => c.status === 'ACTIVE')
  const withSupport = contracts.filter((c) => Boolean(c.currentSupportId))
  const withOverdue = contracts.filter((c) => c.overdueSummary)

  const collected = sum(contracts, collectedOf)
  const nominal = sum(contracts, (c) => c.subscriptionCINominal)

  const totals: SelectionTotal[] = [
    {
      label: 'Cotisations encaissées',
      value: collected,
      tone: 'accent',
      hint: 'Mois payés × cotisation mensuelle.',
    },
    { label: 'Nominal des forfaits', value: nominal, hint: 'Somme des montants nominaux souscrits.' },
    {
      label: 'Reste à cotiser',
      value: sum(active, (c) => Math.max(0, num(c.subscriptionCINominal) - collectedOf(c))),
      tone: 'warning',
      hint: 'Pour les contrats en cours : nominal moins cotisations encaissées.',
    },
    {
      label: 'Cotisations mensuelles attendues',
      value: sum(active, (c) => c.subscriptionCIAmountPerMonth),
      hint: 'Somme des cotisations mensuelles des contrats en cours.',
    },
    {
      label: 'Contrats avec aide en cours',
      value: withSupport.length,
      unit: 'count',
      hint: 'Contrats dont un support (avance) n’est pas encore remboursé.',
    },
  ]

  if (supportRemainingByContract && withSupport.length > 0) {
    totals.push({
      label: 'Aides à rembourser',
      value: sum(withSupport, (c) => supportRemainingByContract.get(c.id) ?? 0),
      tone: 'danger',
      hint: 'Reste à rembourser des aides en cours.',
    })
  }
  if (withOverdue.length > 0) {
    totals.push(
      {
        label: `Montant en retard (${withOverdue.length})`,
        value: sum(withOverdue, (c) => c.overdueSummary?.totalDue ?? 0),
        tone: 'danger',
        hint: 'Cotisations échues non versées.',
      },
      {
        label: 'Retard maximal (jours)',
        value: Math.max(0, ...withOverdue.map((c) => num(c.overdueSummary?.maxDaysLate))),
        unit: 'count',
        tone: 'danger',
        hint: 'Plus ancien retard de la sélection, en jours.',
      },
    )
  }
  return totals
}

export function caisseImprevueDemandTotals(
  demands: Array<{
    status: CaisseImprevueDemand['status'] | string
    subscriptionCIAmountPerMonth?: number
    subscriptionCINominal?: number
  }>,
): SelectionTotal[] {
  const pending = demands.filter((d) => d.status === 'PENDING' || d.status === 'REOPENED')
  return [
    {
      label: 'Cotisation mensuelle demandée',
      value: sum(demands, (d) => d.subscriptionCIAmountPerMonth ?? 0),
      tone: 'accent',
      hint: 'Somme des cotisations mensuelles des forfaits demandés.',
    },
    {
      label: `En attente (${pending.length})`,
      value: sum(pending, (d) => d.subscriptionCIAmountPerMonth ?? 0),
      tone: 'warning',
      hint: 'Cotisation mensuelle des demandes en attente ou réouvertes.',
    },
    {
      label: 'Nominal demandé',
      value: sum(demands, (d) => d.subscriptionCINominal ?? 0),
      hint: 'Somme des montants nominaux des forfaits demandés.',
    },
  ]
}

/* ------------------------------------------------------------------ */
/* Placements                                                           */
/* ------------------------------------------------------------------ */

const monthlyCommissionOf = (p: Pick<Placement, 'amount' | 'rate'>) =>
  Math.round((num(p.amount) * num(p.rate)) / 100)

export function placementTotals(placements: Placement[], now = new Date()): SelectionTotal[] {
  const active = placements.filter((p) => p.status === 'Active')
  const capitalDueSoon = active.filter((p) => isWithinNextDays(p.endDate, 30, now))
  const commissionsDueSoon = active.filter(
    (p) => p.payoutMode === 'MonthlyCommission_CapitalEnd' && isWithinNextDays(p.nextCommissionDate, 30, now),
  )

  const plannedCommissions = sum(placements, (p) => monthlyCommissionOf(p) * num(p.periodMonths))

  const totals: SelectionTotal[] = [
    {
      label: 'Capital placé',
      value: sum(placements, (p) => p.amount),
      tone: 'accent',
      hint: 'Somme des capitaux confiés par les bienfaiteurs.',
    },
    {
      label: 'Commissions prévues',
      value: plannedCommissions,
      hint: 'Commission mensuelle × durée de chaque placement.',
    },
    {
      label: 'Total contractuel',
      value: sum(placements, (p) => p.amount) + plannedCommissions,
      hint: 'Capital + commissions prévues.',
    },
    {
      label: 'Capital à restituer',
      value: sum(active, (p) => Math.max(0, num(p.amount) - num(p.capitalRepaidAmount))),
      tone: 'warning',
      hint: 'Capital des placements actifs, moins ce qui a déjà été restitué.',
    },
    {
      label: 'Commissions mensuelles',
      value: sum(
        active.filter((p) => p.payoutMode === 'MonthlyCommission_CapitalEnd'),
        monthlyCommissionOf,
      ),
      hint: 'Commission versée chaque mois par les placements actifs en mode mensuel.',
    },
    {
      label: 'Capital restitué',
      value: sum(placements, (p) => p.capitalRepaidAmount ?? 0),
      tone: 'success',
      hint: 'Capital déjà rendu aux bienfaiteurs.',
    },
  ]

  if (capitalDueSoon.length > 0) {
    totals.push({
      label: `Capital à rendre sous 30 j (${capitalDueSoon.length})`,
      value: sum(capitalDueSoon, (p) => Math.max(0, num(p.amount) - num(p.capitalRepaidAmount))),
      tone: 'danger',
      hint: 'Placements actifs dont l’échéance tombe dans les 30 prochains jours.',
    })
  }
  if (commissionsDueSoon.length > 0) {
    totals.push({
      label: `Commissions sous 30 j (${commissionsDueSoon.length})`,
      value: sum(commissionsDueSoon, monthlyCommissionOf),
      tone: 'warning',
      hint: 'Prochaine commission des placements mensuels, à verser dans les 30 jours.',
    })
  }
  if (placements.some((p) => isPlacementOverdue(p, now))) {
    totals.push({
      label: 'Placements avec commission en retard',
      value: placements.filter((p) => isPlacementOverdue(p, now)).length,
      unit: 'count',
      tone: 'danger',
      hint: 'Placements dont une commission due n’a pas été versée à temps.',
    })
  }
  return totals
}

export function placementDemandTotals(demands: PlacementDemand[]): SelectionTotal[] {
  const pending = demands.filter((d) => d.status === 'PENDING')
  const approved = demands.filter((d) => d.status === 'APPROVED')
  return [
    {
      label: 'Capital demandé',
      value: sum(demands, (d) => d.amount),
      tone: 'accent',
      hint: 'Somme des capitaux proposés dans les demandes.',
    },
    {
      label: `En attente (${pending.length})`,
      value: sum(pending, (d) => d.amount),
      tone: 'warning',
      hint: 'Capital des demandes qui attendent une décision.',
    },
    {
      label: `Approuvé (${approved.length})`,
      value: sum(approved, (d) => d.amount),
      tone: 'success',
      hint: 'Capital des demandes acceptées, pas encore converties en placement.',
    },
    {
      label: 'Commissions demandées',
      value: sum(demands, (d) => monthlyCommissionOf(d) * num(d.periodMonths)),
      hint: 'Commission mensuelle demandée × durée.',
    },
  ]
}
