import { isCreditContractOverdue } from '@/utils/credit-contract-overdue'
import { caisseSpecialeFinalRefundEligibility, caisseImprevueFinalRefundEligibility } from '@/services/refunds/final-refund-policy'
import { projectContractCard } from './contract-card'
import { computeMissedEarningsBalance, computePostTermPenaltyBalance, transformedAideShortfall } from '@/utils/credit-losses'
import {
  isCreditContractEnded,
  computeWriteOffLoss,
} from '@/utils/credit-write-off'
import { isCreditModule, creditTypeForModule } from '../credit-module'
/* eslint-disable no-restricted-imports -- Réutilise les calculs métier purs du site pour préserver les échéances et les soldes. */
import { fromFirestore } from '@/domains/mobile/server/calendar-service'
import {
  businessWallTime,
  withBusinessDates,
  getMobileCIDueDate,
  civilDayToTimestamp,
} from '@/domains/mobile/server/calendar-dates'
import { mapWithConcurrency } from '@/utils/mapWithConcurrency'
import {
  computeDueAt,
  addContractMonths,
  resolveContractEndAt,
} from '@/services/caisse/contractDates'
import {
  formatForfaitCI,
  getPaymentDueDate,
  getContractEndDate,
  getMonthPeriod,
} from '@/utils/caisse-imprevue-utils'
import {
  findOverdueMonths,
  summarizeOverdue,
} from '@/services/caisse-imprevue/overdueDetection'
import {
  getCreditContractEndDate,
  getCreditContractStartDates,
  getCreditContractRemainingMonths,
} from '@/services/credit-speciale/creditContractDates'
import {
  getCreditContractFixedPhase,
  canCreditContractBeInFixedPhase,
} from '@/utils/credit-speciale-history'
import { creditContractSummary } from '@/utils/credit-contract-summary'
import {
  computeWeeklyCreditTotals,
  isFlatCredit,
  isWeeklyCredit,
} from '@/utils/credit-weekly'
import { getWeeklyInterestEndDate } from '@/utils/credit-periods'
import { computeCreditInstallments } from '@/utils/credit-installments'
import type { CreditContract, CreditPayment } from '@/types/types'
import type { FinanceModule } from '../actions'
import type { FinanceServices } from './services'
import { enrichFinanceRows, financeCollection } from './read-model'
import { financeContractTotals } from './selection-totals'
import { caisseContractOverdueBand } from '@/domains/financial/caisse-speciale/contrats/utils/overdue-band'

type Row = Record<string, any>
export interface PresentationFilters {
  memberId?: string
  search?: string
  status?: string
  type?: string
  profile?: string
  category?: string
  tab?: string
  /** Tranche de retard (onglet Retard, Caisse spéciale). */
  overdueBand?: 'J0_3' | 'J4_PLUS'
  earlyWithdrawal?: string
  monthlyMin?: number
  monthlyMax?: number
  amountMin?: number
  amountMax?: number
  paidMin?: number
  paidMax?: number
  remainingMin?: number
  remainingMax?: number
  durationMin?: number
  durationMax?: number
  createdFrom?: string
  createdTo?: string
  dueFrom?: string
  dueTo?: string
}
const number = (value: unknown) =>
  Number.isFinite(Number(value)) ? Number(value) : 0
const date = (value: any): string | null => {
  const d = value?.toDate?.() || (value ? new Date(value) : null)
  return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null
}
const ended = new Set([
  'CLOSED',
  'RESCINDED',
  'FINISHED',
  'CANCELED',
  'DISCHARGED',
  'WRITTEN_OFF',
])
const day = (value: any) => date(value)?.slice(0, 10) || ''
const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
const range = (value: number, min?: number, max?: number) =>
  (min == null || value >= min) && (max == null || value <= max)
const dateRange = (value: any, from?: string, to?: string) =>
  (!from && !to) ||
  (!!day(value) && (!from || day(value) >= from) && (!to || day(value) <= to))
const matchesMember = (row: Row, memberId?: string) =>
  !memberId || row.memberId === memberId || row.clientId === memberId

/** Filters run before pagination; summary always describes the complete matching set. */
export function filterPresentedRows(
  rows: Row[],
  input: PresentationFilters,
  now = new Date(),
) {
  const month = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Libreville',
    year: 'numeric',
    month: '2-digit',
  }).format(now)
  return rows.filter((row) => {
    const v = row.financeView
    if (!v) return false
    if (!matchesMember(row, input.memberId)) return false
    if (
      input.search &&
      !normalize(
        [
          row.id,
          row.memberName,
          row.memberId,
          row.clientId,
          row.memberContacts?.join(' '),
          row.subscriptionCICode,
        ].join(' '),
      ).includes(normalize(input.search))
    )
      return false
    if (input.status && row.status !== input.status) return false
    if (
      input.type &&
      v.type !== input.type &&
      !(
        input.type.endsWith('_FAMILY') &&
        v.type.replace('_CHARITABLE', '') === input.type.replace('_FAMILY', '')
      )
    )
      return false
    if (input.profile && row.contractType !== input.profile) return false
    if (input.category && row.subscriptionCIID !== input.category) return false
    if (
      input.earlyWithdrawal &&
      !v.earlyWithdrawals.includes(input.earlyWithdrawal)
    )
      return false
    // Caisses, comme l'admin web : « Actifs » = en cours sans les brouillons
    // (même chiffre que la carte Actifs) ; « open » (onglets de type) = non clos.
    if (input.tab === 'open' && ended.has(row.status)) return false
    if (
      input.tab === 'active' &&
      (v.isCaisse
        ? ended.has(row.status) || row.status === 'DRAFT'
        : ![
            'ACTIVE',
            'PARTIAL',
            'OVERDUE',
            'LATE_NO_PENALTY',
            'LATE_WITH_PENALTY',
          ].includes(row.status))
    )
      return false
    if (input.tab === 'closed' && !ended.has(row.status)) return false
    if (input.tab === 'overdue' && !v.overdue) return false
    if (input.tab === 'overdue' && input.overdueBand && v.overdueBand !== input.overdueBand)
      return false
    if (input.tab === 'fixed' && !v.fixedPhase) return false
    // Crédit spécial : non clos et intérêts qui courent encore (carte « Non clos hors partie fixe »).
    if (input.tab === 'nonFixed' && (ended.has(row.status) || v.fixedPhase)) return false
    // Caisse imprévue : aide (support) pas encore remboursée ni refusée.
    if (input.tab === 'support' && !row.currentSupportId) return false
    if (
      input.tab === 'writtenOff' &&
      row.status !== 'WRITTEN_OFF' &&
      !(
        row.contractCard?.credit?.losses?.unpaidPenalties > 0 ||
        row.contractCard?.credit?.losses?.missedEarnings > 0
      )
    )
      return false
    if (input.tab === 'currentMonth' && day(v.nextDueAt).slice(0, 7) !== month)
      return false
    return (
      range(v.monthly, input.monthlyMin, input.monthlyMax) &&
      range(v.total, input.amountMin, input.amountMax) &&
      range(v.paid, input.paidMin, input.paidMax) &&
      range(v.remaining, input.remainingMin, input.remainingMax) &&
      range(v.duration, input.durationMin, input.durationMax) &&
      dateRange(row.createdAt, input.createdFrom, input.createdTo) &&
      dateRange(v.nextDueAt, input.dueFrom, input.dueTo)
    )
  })
}

export function summarizePresentedRows(rows: Row[], module: FinanceModule) {
  const count = (...states: string[]) =>
    rows.filter((r) => states.includes(r.status)).length
  const sum = (key: string) =>
    rows.reduce((total, r) => total + number(r.financeView[key]), 0)
  const byType = new Map<string, number>()
  for (const row of rows) {
    if (module === 'credit-speciale' && ['TRANSFORMED', 'DISCHARGED'].includes(row.status)) continue
    const key = isCreditModule(module)
      ? (module === 'credit-speciale' && row.financeView.overdue ? 'OVERDUE' : row.status)
      : row.financeView.type
    byType.set(key, (byType.get(key) || 0) + 1)
  }
  return {
    total: rows.length,
    // Crédits : même liste que l'onglet Actifs (remboursement commencé ou non).
    active: isCreditModule(module)
      ? count('ACTIVE', 'PARTIAL', 'OVERDUE', 'LATE_NO_PENALTY', 'LATE_WITH_PENALTY')
      : count('ACTIVE'),
    closed: rows.filter((r) => ended.has(r.status)).length,
    partial: count('PARTIAL'),
    overdue: isCreditModule(module) && module !== 'credit-speciale'
      ? count('OVERDUE')
      : rows.filter((r) => r.financeView.overdue).length,
    finished: count('FINISHED'),
    canceled: count('CANCELED', 'RESCINDED'),
    transformed: count('TRANSFORMED'),
    discharged: count('DISCHARGED'),
    writtenOff: count('WRITTEN_OFF'),
    group: rows.filter((r) => r.contractType === 'GROUP').length,
    individual: rows.filter((r) => r.contractType !== 'GROUP').length,
    paid: sum('paid'),
    remaining: sum('remaining'),
    penalties: sum('penalties'),
    fixed: rows.filter((r) => r.financeView.fixedPhase).length,
    ...(module === 'credit-speciale' ? {nonFixed:rows.filter(r=>!ended.has(r.status)&&!r.financeView.fixedPhase).length}:{}),
    distribution: Array.from(byType, ([key, value]) => ({ key, value })),
  }
}

export function financeTimeline(
  module: FinanceModule,
  row: Row,
  payments: Row[],
  now = new Date(),
) {
  if (isCreditModule(module)) return []
  const cs = module === 'caisse-speciale'
  const duration = number(cs ? row.monthsPlanned : row.subscriptionCIDuration)
  if (duration > 1200) throw new Error('Durée du contrat invalide.')
  return Array.from({ length: duration }, (_, index) => {
    const payment = payments.find(
      (p) => (cs ? p.dueMonthIndex : p.monthIndex) === index,
    )
    const target = number(
      payment?.targetAmount ??
        (cs ? row.monthlyAmount : row.subscriptionCIAmountPerMonth),
    )
    const paid = number(
      cs
        ? (payment?.accumulatedAmount ??
            (payment?.status === 'PAID' ? payment?.amount : 0))
        : payment?.accumulatedAmount,
    )
    const due = cs
      ? computeDueAt(row.contractStartAt, index, row.caisseType)
      : getMobileCIDueDate(row, index)
    const isPaid = payment?.status === 'PAID' || (target > 0 && paid >= target)
    // Same monthly bounds as StandardContract; daily savings use 30-day periods.
    const start = row.contractStartAt || row.firstPaymentDate
    const monthlyStart = start ? addContractMonths(start, index) : null
    const monthlyEnd = start ? addContractMonths(start, index + 1) : null
    if (monthlyEnd) monthlyEnd.setDate(monthlyEnd.getDate() - 1)
    const daily =
      (cs && String(row.caisseType).startsWith('JOURNALIERE')) ||
      (!cs && row.paymentFrequency === 'DAILY')
    const period =
      daily && start
        ? getMonthPeriod(index, String(start))
        : cs && monthlyStart && monthlyEnd
          ? { startDate: monthlyStart, endDate: monthlyEnd }
          : null
    const recorded = cs
      ? payment?.contribs?.length
        ? payment.contribs
        : payment?.groupContributions?.length
          ? payment.groupContributions
          : payment?.paidAt
            ? [payment]
            : []
      : payment?.versements || []
    return {
      id: payment?.id || `month-${index}`,
      paymentId: payment?.id,
      installmentNumber: index + 1,
      dueDate: date(due),
      totalAmount: target,
      paidAmount: paid,
      remainingAmount: Math.max(0, target - paid),
      period: period
        ? { startDate: date(period.startDate), endDate: date(period.endDate) }
        : null,
      recordedPayments: recorded.map((entry: Row) => ({
        id: entry.id || payment?.id,
        amount: entry.amount ?? entry.accumulatedAmount,
        date: date(entry.paidAt || entry.date || entry.paymentDate),
        time: entry.time || entry.paymentTime || null,
        mode: entry.mode || entry.paymentMode || null,
        withFees: entry.withFees ?? null,
      })),
      status: isPaid
        ? 'PAID'
        : !ended.has(row.status) && due && day(due) < day(now)
          ? 'OVERDUE'
          : paid > 0
            ? 'PARTIAL'
            : 'DUE',
    }
  })
}

export async function presentedContracts(
  services: FinanceServices,
  module: FinanceModule,
  input: PresentationFilters & { cursor?: string; limit: number },
  all = false,
) {
  // La liste interactive vérifie son plafond avant de présenter un total.
  const collection = services.db.collection(financeCollection(module, 'contract'))
  const source = isCreditModule(module)
    ? collection.where('creditType', '==', creditTypeForModule(module))
    : collection
  const snapshot = await (all ? source : source.limit(5001)).get()
  if (!all && snapshot.size > 5000)
    throw new Error(
      'Le volume nécessite une agrégation serveur. Les statistiques ne sont pas disponibles.',
    )
  const raw: Row[] = snapshot.docs.map((d) => ({
    ...(fromFirestore(d.data()) as Row),
    id: d.id,
  }))
  raw.sort(
    (a: Row, b: Row) =>
      String(date(b.createdAt)).localeCompare(String(date(a.createdAt))) ||
      a.id.localeCompare(b.id),
  )
  const matching = raw.filter((row) => matchesMember(row, input.memberId))
  const creditModule = isCreditModule(module)
  const [named, penalties] = await Promise.all([
    enrichFinanceRows(services, module, matching),
    creditModule && !input.memberId && matching.length
      ? services.creditPenalties.getAllPenalties()
      : Promise.resolve([]),
  ])
  const penaltiesByCreditId = new Map<string, typeof penalties>()
  for (const penalty of penalties) {
    const items = penaltiesByCreditId.get(penalty.creditId)
    if (items) items.push(penalty)
    else penaltiesByCreditId.set(penalty.creditId, [penalty])
  }
  const now = new Date()
  const rows: Row[] = await mapWithConcurrency(named, 6, (row) =>
    projectFinanceContract(
      services,
      module,
      row,
      now,
      creditModule && !input.memberId
        ? { penalties: penaltiesByCreditId.get(row.id) ?? [] }
        : {},
    ),
  )
  const statusCandidates = module === 'credit-speciale'
    ? filterPresentedRows(rows, { ...input, status: undefined }, now)
    : null
  const filtered = statusCandidates
    ? statusCandidates.filter(row => !input.status || row.status === input.status)
    : filterPresentedRows(rows, input, now)
  const start = input.cursor
    ? filtered.findIndex((r) => r.id === input.cursor) + 1
    : 0
  if (input.cursor && start === 0)
    throw new Error('La liste a changé. Actualisez les dossiers.')
  return {
    items: all ? filtered : filtered.slice(start, start + input.limit),
    total: filtered.length,
    nextCursor:
      !all && start + input.limit < filtered.length
        ? filtered[start + input.limit - 1].id
        : null,
    summary: summarizePresentedRows(filtered, module),
    totals: financeContractTotals(filtered, module, now),
    ...(statusCandidates ? { availableStatuses: [...new Set<string>(
      statusCandidates.map(row => row.status).filter(status => status && !['DRAFT', 'SIMULATED'].includes(status)),
    )] } : {}),
    categories: [
      ...new Map(
        raw
          .filter((r) => r.subscriptionCIID)
          .map((r) => [
            r.subscriptionCIID,
            {
              value: r.subscriptionCIID,
              label:
                r.subscriptionCICode || r.subscriptionCILabel
                  ? formatForfaitCI(r.subscriptionCICode, r.subscriptionCILabel)
                  : r.subscriptionCIID,
            },
          ]),
      ).values(),
    ],
  }
}

export async function projectFinanceContract(
  services: FinanceServices,
  module: FinanceModule,
  row: Row,
  now = new Date(),
  loaded: Row = {},
): Promise<Row> {
  const wallNow = businessWallTime(now)
  const contract = withBusinessDates(row) as any
  let monthly = 0,
    paid = 0,
    total = 0,
    duration = 0,
    paidPeriods = 0
  let nextDueAt: any = null,
    endAt: any = null,
    overdue = false,
    overdueBand: 'J0_3' | 'J4_PLUS' | null = null,
    fixedPhase = false,
    penalties = number(row.penaltiesTotal)
  let cardCredit: Row | null = null
  let overdueSummary = null
  let creditRemaining: number | undefined
  let refunds: Row[] = []
  let finalRefundEligibility: ReturnType<typeof caisseSpecialeFinalRefundEligibility> | undefined
  if (module === 'caisse-speciale') {
    const [payments, contractRefunds]: [Row[], Row[]] = await Promise.all([
      loaded.payments ?? services.csPayments.listPayments(row.id),
      loaded.refunds ?? services.csRefunds.listRefunds(row.id),
    ])
    refunds = contractRefunds
    finalRefundEligibility = caisseSpecialeFinalRefundEligibility(contract, payments, now)
    monthly = number(row.monthlyAmount)
    duration = number(row.monthsPlanned)
    paid = number(finalRefundEligibility.totalPaid)
    total = monthly * duration
    paidPeriods = payments.filter(
      (p: any) =>
        p.status === 'PAID' ||
        (p.status === 'DUE' &&
          number(p.accumulatedAmount) >= monthly &&
          monthly > 0),
    ).length
    nextDueAt =
      row.nextDueAt ||
      computeDueAt(
        contract.contractStartAt,
        number(row.currentMonthIndex),
        row.caisseType,
      )
    endAt = resolveContractEndAt(contract)
    // Même règle que l'onglet Retard de l'admin web (échéance dépassée ou
    // statut de retard), pour que les deux listes donnent le même résultat.
    // Calcul en heure de Libreville, comme le navigateur de l'admin.
    const dueAt = date(nextDueAt)
    overdueBand = caisseContractOverdueBand(
      { status: row.status, nextDueAt: dueAt ? businessWallTime(new Date(dueAt)) : null },
      wallNow,
    )
    overdue = overdueBand !== null
  } else if (module === 'caisse-imprevue') {
    const [payments, contractRefunds]: [Row[], Row[]] = await Promise.all([
      loaded.payments ?? services.caisseImprevue.getPaymentsByContractId(row.id),
      loaded.refunds ?? services.ciRefunds.getEarlyRefundsByContractId(row.id),
    ])
    refunds = contractRefunds
    finalRefundEligibility = caisseImprevueFinalRefundEligibility(contract, payments, now)
    monthly = number(row.subscriptionCIAmountPerMonth)
    duration = number(row.subscriptionCIDuration)
    paid = payments.reduce((s, p) => s + number(p.accumulatedAmount), 0)
    total =
      row.subscriptionCINominal != null
        ? number(row.subscriptionCINominal)
        : monthly * duration
    paidPeriods = payments.filter(
      (p) =>
        p.status === 'PAID' ||
        (p.targetAmount > 0 && p.accumulatedAmount >= p.targetAmount),
    ).length
    const firstUnpaid = Array.from({ length: duration }, (_, i) => i).find(
      (i) =>
        !payments.some(
          (p) =>
            p.monthIndex === i &&
            (p.status === 'PAID' ||
              (p.targetAmount > 0 && p.accumulatedAmount >= p.targetAmount)),
        ),
    )
    nextDueAt =
      firstUnpaid == null ? null : getPaymentDueDate(contract, firstUnpaid)
    endAt = getContractEndDate(contract)
    overdueSummary =
      row.status === 'ACTIVE'
        ? summarizeOverdue(
            findOverdueMonths(contract, payments, { today: wallNow }),
          )
        : null
    overdue = !!overdueSummary
  } else {
    const [payments, penaltyRows]: [CreditPayment[], Row[]] = await Promise.all([
      loaded.payments ?? services.creditSpeciale.getPaymentsByCreditId(row.id),
      loaded.penalties ?? services.creditSpeciale.getPenaltiesByCreditId(row.id),
    ])
    const normalized = withBusinessDates(payments) as CreditPayment[]
    const installments = computeCreditInstallments(
      contract as CreditContract,
      normalized,
      wallNow,
    )
    monthly = number(row.monthlyPaymentAmount)
    duration = number(row.duration)
    const totals = creditContractSummary(contract as CreditContract, normalized)
    creditRemaining = totals.remaining
    paid = totals.paid
    total = totals.total
    paidPeriods = installments.filter((p) => p.status === 'PAID').length
    nextDueAt =
      installments.find((p) => p.status !== 'PAID')?.dueDate || row.nextDueAt
    endAt = getCreditContractEndDate(contract)
    overdue =
      ['ACTIVE', 'PARTIAL', 'OVERDUE', 'BLOCKED'].includes(row.status) &&
      installments.some((p) => p.status === 'OVERDUE')
    if (module === 'credit-speciale') {
      overdue = isCreditContractOverdue(contract as CreditContract, wallNow) ||
        (['ACTIVE', 'PARTIAL'].includes(row.status) && installments.some(p => p.status === 'OVERDUE'))
    }
    const fixed =
      canCreditContractBeInFixedPhase(contract) &&
      getCreditContractFixedPhase(contract, normalized)
    fixedPhase = !!fixed
    // Pénalités générées (payées ou non), comme sur le web : celles enregistrées
    // plus, pour un crédit fixe ou aide, les pénalités après terme.
    penalties = penaltyRows.reduce(
      (s, p) => s + number(p.amount),
      ['FIXE', 'AIDE'].includes(row.creditType)
        ? computePostTermPenaltyBalance(contract, normalized, wallNow).gross
        : 0,
    )
    const starts = getCreditContractStartDates(contract)
    const weekly = isWeeklyCredit(contract)
    const initialWeeklyTotals = weekly
      ? computeWeeklyCreditTotals(contract.amount, contract.interestRate)
      : null
    const civilDate = (value: Date | null | undefined) =>
      value && !Number.isNaN(value.getTime())
        ? date(civilDayToTimestamp(value))
        : null
    const unpaid = penaltyRows.filter((p) => !p.paid)
    const shortfall = transformedAideShortfall(contract, normalized, wallNow)
    cardCredit = {
      startAt: weekly ? civilDate(starts.startDate) : date(starts.startDate),
      initialStartAt: starts.hasExtension
        ? date(starts.initialStartDate)
        : null,
      hasExtension: starts.hasExtension,
      remainingMonths: getCreditContractRemainingMonths(contract, wallNow),
      ...(weekly && initialWeeklyTotals
        ? {
            weekly: {
              weeks: contract.duration,
              firstDueAt: civilDate(contract.firstPaymentDate),
              interestEndAt: isFlatCredit(contract)
                ? null
                : civilDate(getWeeklyInterestEndDate(contract)),
              initialInterestAmount: initialWeeklyTotals.interest,
              initialDueAmount: initialWeeklyTotals.totalAmount,
              recurring: !isFlatCredit(contract),
              periodDays: isFlatCredit(contract) ? null : 7,
            },
          }
        : {}),
      fixedPhase: fixed || null,
      losses: isCreditContractEnded(row.status) || shortfall
        ? {
            unpaidPenalties: unpaid.reduce(
              (sum, p) => sum + number(p.amount),
              computePostTermPenaltyBalance(contract, normalized, wallNow).net,
            ),
            unpaidPenaltiesCount: unpaid.length,
            // Crédit aide transformé : manque à gagner = reste + pénalités impayées.
            missedEarnings: shortfall
              ? shortfall.total
              : computeMissedEarningsBalance(contract, normalized, wallNow).net,
            ...(shortfall ? { shortfall } : {}),
            ...(row.writeOff
              ? { writeOff: computeWriteOffLoss(contract) }
              : {}),
          }
        : null,
    }
  }
  return {
    ...row,
    ...(finalRefundEligibility ? { finalRefundEligibility: { ...finalRefundEligibility, eligible: finalRefundEligibility.eligible && !refunds.some(refund => ['PENDING','APPROVED','PAID'].includes(refund.status)) } } : {}),
    contractCard: projectContractCard(module, row, {
      refunds,
      overdueSummary,
      credit: cardCredit,
      paidPeriods,
      duration,
      progress: total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0,
    }),
    financeView: {
      monthly,
      paid,
      total,
      penalties,
      remaining: creditRemaining ?? Math.max(0, total - paid),
      duration,
      durationUnit: row.durationUnit || 'MONTHS',
      paidPeriods,
      progress: total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0,
      nextDueAt: ended.has(row.status) ? null : date(nextDueAt),
      endAt: date(endAt),
      overdue,
      overdueBand,
      isCaisse: module === 'caisse-speciale' || module === 'caisse-imprevue',
      fixedPhase,
      type: row.caisseType || row.paymentFrequency || row.creditType,
      documentStatus:
        row.memberSignedStatus === 'PENDING_ADMIN'
          ? 'PENDING_ADMIN'
          : row.contractPdf || row.contractStartId || row.signedContractUrl
            ? 'SIGNED'
            : 'MISSING',
      earlyWithdrawals: [
        ...new Set(
          refunds
            .filter((r) => !r.type || r.type === 'EARLY')
            .flatMap((r) =>
              ['PENDING', 'APPROVED'].includes(r.status)
                ? ['IN_PROGRESS']
                : r.status === 'PAID'
                  ? ['FINALIZED']
                  : [],
            ),
        ),
      ],
    },
  }
}
