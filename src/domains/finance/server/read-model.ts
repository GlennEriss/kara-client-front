import { computePostTermPenaltyBalance } from '@/utils/credit-losses'
import {
  creditPaymentTimingMap,
  creditPunctuality,
} from '@/utils/credit-payment-timing'
import { getInstallmentPunctuality } from '@/utils/credit-payment-punctuality'
import { civilDayToTimestamp } from '@/domains/mobile/server/calendar-dates'
/* eslint-disable no-restricted-imports -- Reprend le calcul officiel de bonus des fiches CS existantes. */
import { buildCreditTimeline } from '@/utils/credit-timeline'
import { presentCreditInstallments } from './credit-schedule-presentation'
import { getCreditSpecialeInterestCollected } from '@/utils/credit-speciale-history'
import { isFlatCredit } from '@/utils/credit-weekly'
import {
  settingsRow,
  selectSettings,
  settingsOverview,
} from './settings-presentation'
import { normalizeFinanceDates } from './serialization'
import { findCreditPenaltyHistoryRow } from '@/utils/credit-penalty-history'
import { getCreditPaymentCycleNumber } from '@/utils/credit-speciale-history'
import { creditDetailExtras } from './detail-extras'
import { isCreditModule, creditTypeForModule } from '../credit-module'
import { financeDemandTotals } from './selection-totals'
import { firebaseCollectionNames as names } from '@/constantes/firebase-collection-names'
import { fromFirestore } from '@/domains/mobile/server/calendar-service'
import { creditContractSummary } from '@/utils/credit-contract-summary'
import {
  getCreditContractCycles,
  getCreditPaymentMonthNumber,
} from '@/utils/credit-speciale-history'
import { formatForfaitCI, getMonthPeriod } from '@/utils/caisse-imprevue-utils'
import { contractBonusSummary } from '@/services/caisse/contractLabels'
import { summarizeCIPayments } from '@/services/caisse-imprevue/paymentStats'
import { computeCreditInstallments } from '@/utils/credit-installments'
import {
  withBusinessDates,
  businessWallTime,
} from '@/domains/mobile/server/calendar-dates'
import { mapWithConcurrency } from '@/utils/mapWithConcurrency'
import type { CreditContract, CreditPayment } from '@/types/types'
import type { FinanceModule, FinanceScope } from '../actions'
import type { FinanceServices } from './services'

export function financeCollection(module: FinanceModule, scope: FinanceScope) {
  if (scope === 'settings')
    return module === 'caisse-imprevue'
      ? names.subscriptionsCI
      : names.caisseSettings
  return {
    'caisse-speciale':
      scope === 'demand' ? names.caisseSpecialeDemands : names.caisseContracts,
    'caisse-imprevue':
      scope === 'demand' ? names.caisseImprevueDemands : names.contractsCI,
    'credit-speciale':
      scope === 'demand' ? names.creditDemands : names.creditContracts,
    'credit-fixe':
      scope === 'demand' ? names.creditDemands : names.creditContracts,
    'caisse-aide':
      scope === 'demand' ? names.creditDemands : names.creditContracts,
  }[module]
}
export async function readFinanceTarget(
  services: FinanceServices,
  module: FinanceModule,
  scope: FinanceScope,
  id: string,
): Promise<Record<string, any>> {
  const snapshot = await services.db
    .collection(financeCollection(module, scope))
    .doc(id)
    .get()
  if (!snapshot.exists) throw new Error('Le dossier demandé est introuvable.')
  const row: Record<string, any> = {
    ...(fromFirestore(snapshot.data()) as Record<string, any>),
    id: snapshot.id,
  }
  if (isCreditModule(module) && row.creditType !== creditTypeForModule(module))
    throw new Error('Ce dossier ne relève pas de cette section de crédit.')
  return row
}
const fullName = (row: any) =>
  `${row?.firstName || ''} ${row?.lastName || ''}`.trim()
export async function enrichFinanceRows(
  services: FinanceServices,
  module: FinanceModule,
  rows: Record<string, any>[],
): Promise<Record<string, any>[]> {
  const members = new Map<string, Promise<any>>()
  return mapWithConcurrency(rows, 6, async (row) => {
    const isCaisseSpeciale = module === 'caisse-speciale'
    const groupId = isCaisseSpeciale && (row.contractType === 'GROUP' || !row.memberId)
      ? row.groupeId
      : undefined
    const id = groupId ? '' : String(row.memberId || row.clientId || '').trim()
    let name =
      `${row.memberFirstName || row.clientFirstName || ''} ${row.memberLastName || row.clientLastName || ''}`.trim()
    let member: any = null
    if (id) {
      if (!members.has(id)) {
        members.set(id, (async () => {
          const member = await services.members.getMemberById(id)
          if (member || !isCaisseSpeciale) return member
          const matches = await services.db.collection(names.users)
            .where('matricule', '==', id.replace(/\s/g, '')).limit(1).get()
          return matches.docs[0]?.data() ?? null
        })())
      }
      member = await members.get(id)
      if (!name) name = fullName(member)
    }
    if ((groupId || !name) && row.groupeId) {
      const group = await services.db
        .collection(names.groups)
        .doc(row.groupeId)
        .get()
      const identity = !group.exists && groupId
        ? await services.db.collection('deletedGroupIdentities').doc(groupId).get()
        : null
      name = String(group.data()?.name || identity?.data()?.name || name || 'Groupe KARA')
    }
    return {
      ...row,
      memberName: name || row.label || row.code || 'Dossier KARA',
      // Nom et prénom séparés (exports) : la caisse spéciale ne les copie pas sur le contrat.
      memberFirstName: row.memberFirstName || member?.firstName || undefined,
      memberLastName: row.memberLastName || member?.lastName || undefined,
      memberContacts:
        row.memberContacts || row.clientContacts || member?.contacts || [],
      memberEmail: row.memberEmail || row.clientEmail || member?.email || null,
      memberWhatsapp: row.memberWhatsapp || member?.whatsappNumber || null,
      memberPhotoUrl: row.memberPhotoUrl || member?.photoURL || null,
      // Affichage uniforme « Forfait A » ; le code reste intact pour les calculs.
      ...(module === 'caisse-imprevue' && (row.subscriptionCICode || row.subscriptionCILabel)
        ? { subscriptionCILabel: formatForfaitCI(row.subscriptionCICode, row.subscriptionCILabel) }
        : {}),
      module,
    }
  })
}
export interface FinanceListInput {
  kind: 'contracts' | 'demands' | 'settings'
  search: string
  status?: string
  cursor?: string
  limit: number
  page: number
  type?: string
  settingsSort?: 'recent' | 'effective' | 'nameAsc'
}
/** Les totaux décrivent toute la sélection : on les envoie avec la première page seulement. */
function firstPage(input: FinanceListInput) {
  return !input.cursor && (input.page ?? 1) <= 1
}

export async function listFinanceRows(
  services: FinanceServices,
  module: FinanceModule,
  input: FinanceListInput,
  all = false,
) {
  const scope =
    input.kind === 'demands'
      ? 'demand'
      : input.kind === 'settings'
        ? 'settings'
        : 'contract'
  if (isCreditModule(module) && scope === 'settings')
    throw new Error(
      'Cette section de crédit ne dispose pas de forfaits de caisse.',
    )
  if (module === 'caisse-speciale' && scope === 'contract') {
    const result = await services.csContractService.getContractsWithFilters(
      {
        search: input.search,
        status: input.status as any,
        caisseType: input.type as any,
      },
      all ? null : { limit: input.limit, cursor: input.cursor },
    )
    return {
      ...result,
      items: await enrichFinanceRows(services, module, result.items),
    }
  }
  if (module === 'caisse-speciale' && scope === 'demand') {
    const result = await services.caisseSpeciale.getDemandsWithFilters({
      search: input.search,
      status: input.status as any,
      page: input.page,
      limit: all ? null : input.limit,
      caisseType: input.type as any,
    })
    const totalsRows = all
      ? result.items
      : firstPage(input)
        ? (await services.caisseSpeciale.getDemandsWithFilters({
            search: input.search,
            status: input.status as any,
            limit: null,
            caisseType: input.type as any,
          })).items
        : null
    return {
      items: await enrichFinanceRows(services, module, result.items),
      total: result.total,
      ...(totalsRows ? { totals: financeDemandTotals(totalsRows, module) } : {}),
      nextCursor:
        !all && input.page * input.limit < result.total
          ? String(result.items.at(-1)?.id)
          : null,
    }
  }
  if (module === 'caisse-imprevue' && scope === 'demand') {
    const result = await services.ciDemandService.getPaginatedDemands(
      {
        searchQuery: input.search,
        status: input.status as any,
        paymentFrequency: input.type as any,
      },
      all ? null : { limit: input.limit, page: input.page, cursor: input.cursor },
      { sortBy: 'date', sortOrder: 'desc' },
    )
    const totalsRows = all
      ? result.items
      : firstPage(input)
        ? (await services.ciDemandService.getPaginatedDemands(
            {
              searchQuery: input.search,
              status: input.status as any,
              paymentFrequency: input.type as any,
            },
            null,
            { sortBy: 'date', sortOrder: 'desc' },
          )).items
        : null
    return {
      items: await enrichFinanceRows(services, module, result.items),
      ...(totalsRows ? { totals: financeDemandTotals(totalsRows, module) } : {}),
      total: result.pagination.total,
      nextCursor: result.pagination.hasNextPage ? result.pagination.nextCursor || null : null,
    }
  }
  // Existing repositories perform the same search and business filters as the site.
  // Cursor slicing happens after those filters for repositories without cursor APIs.
  let rows: Record<string, any>[]
  if (isCreditModule(module) && scope === 'demand')
    rows = await services.creditSpeciale.getDemandsWithFilters({
      search: input.search,
      status: input.status as any,
      creditType: creditTypeForModule(module),
    })
  else if (isCreditModule(module))
    rows = await services.creditSpeciale.getContractsWithFilters({
      search: input.search,
      status: input.status as any,
      creditType: creditTypeForModule(module),
    })
  else if (scope === 'settings')
    rows =
      module === 'caisse-imprevue'
        ? await services.caisseImprevue.getAllSubscriptions()
        : await services.csSettings.listSettings()
  else
    rows = await services.ciContracts.getContractsWithFilters(
      {
        search: input.search,
        status: input.status as any,
        paymentFrequency: input.type as any,
      },
      { throwOnError: true },
    )
  const settings =
    scope === 'settings'
      ? settingsOverview(
          module,
          rows.map((row) => settingsRow(module, row)),
        )
      : undefined
  if (scope === 'settings')
    rows = selectSettings(
      rows.map((row) => settingsRow(module, row)),
      input,
    )
  const total = rows.length
  const start = input.cursor
    ? rows.findIndex((row) => row.id === input.cursor) + 1
    : 0
  if (input.cursor && start === 0)
    throw new Error('La liste a changé. Actualisez les dossiers.')
  const page = all ? rows : rows.slice(start, start + input.limit)
  return {
    items: await enrichFinanceRows(services, module, page),
    total,
    ...(settings ? { settings } : {}),
    ...(scope === 'demand' && (all || firstPage(input)) ? { totals: financeDemandTotals(rows, module) } : {}),
    nextCursor: !all && start + input.limit < total ? String(page.at(-1)?.id) : null,
  }
}
export async function financeContractDetail(
  services: FinanceServices,
  module: FinanceModule,
  id: string,
) {
  const record = await readFinanceTarget(services, module, 'contract', id)
  if (module === 'caisse-speciale') {
    const [payments, refunds, documents, member, group, declarations, settings, [enriched]] = await Promise.all([
      services.csPayments.listPayments(id).then(normalizeFinanceDates),
      services.csRefunds.listRefunds(id).then(normalizeFinanceDates),
      services.documents.getDocumentsByContractId(id),
      record.memberId ? services.members.getMemberById(record.memberId) : null,
      record.groupeId
        ? services.db
            .collection(names.groups)
            .doc(record.groupeId)
            .get()
            .then((s) => s.data())
        : null,
      services.csRefunds.listDeclaredVersementsCS(id),
      services.csSettings.getActiveSettings(record.caisseType),
      enrichFinanceRows(services, module, [record]),
    ])
    return {
      record: enriched,
      payments,
      refunds,
      documents,
      member,
      group,
      declarations,
      bonusSummary: contractBonusSummary(
        withBusinessDates(record) as any,
        settings,
        withBusinessDates(payments) as any,
      ),
      contributions: payments.flatMap((payment: any) =>
        (payment.contribs?.length
          ? payment.contribs
          : payment.groupContributions?.length
            ? payment.groupContributions
            : Number(payment.accumulatedAmount ?? payment.amount) > 0 &&
                payment.paidAt
              ? [
                  {
                    ...payment,
                    id: '__single__',
                    amount: payment.amount ?? payment.accumulatedAmount,
                  },
                ]
              : []
        ).map((item: any) => ({
          ...item,
          paymentId: payment.id,
          month: payment.dueMonthIndex + 1,
        })),
      ),
    }
  }
  if (module === 'caisse-imprevue') {
    const [payments, refunds, supports, documents, declarations, [enriched]] = await Promise.all([
      services.caisseImprevue.getPaymentsByContractId(id),
      services.ciRefunds.getEarlyRefundsByContractId(id),
      services.caisseImprevue.getSupportHistory(id),
      services.documents.getDocumentsByContractId(id),
      services.csRefunds.listDeclaredVersementsCI(id),
      enrichFinanceRows(services, module, [record]),
    ])
    return {
      record: enriched,
      payments,
      refunds,
      supports,
      documents,
      stats: summarizeCIPayments(payments, supports.length),
      declarations,
      periods:
        record.paymentFrequency !== 'DAILY'
          ? []
          : Array.from(
              {
                length: Math.min(
                  1200,
                  Number(record.subscriptionCIDuration) || 0,
                ),
              },
              (_, index) => ({
                month: index + 1,
                ...getMonthPeriod(index, record.firstPaymentDate),
              }),
            ),
      versements: payments.flatMap((payment) =>
        payment.versements.map((item) => ({
          ...item,
          month: payment.monthIndex + 1,
          paymentId: payment.id,
        })),
      ),
    }
  }
  const [
    payments,
    penalties,
    remunerations,
    guarantorPayments,
    documents,
    extensionEligibility,
  ] = await Promise.all([
    services.creditSpeciale.getPaymentsByCreditId(id),
    services.creditSpeciale.getPenaltiesByCreditId(id),
    module === 'credit-speciale'
      ? services.creditSpeciale.getRemunerationsByCreditId(id)
      : Promise.resolve([]),
    module === 'credit-speciale'
      ? services.creditSpeciale.getGuarantorPaymentsByCreditId(id)
      : Promise.resolve([]),
    services.documents.getDocumentsByContractId(id),
    module === 'credit-speciale'
      ? services.creditSpeciale.checkExtensionEligibility(id)
      : Promise.resolve(undefined),
  ])
  const credit = withBusinessDates(record) as CreditContract
  const paidRows = withBusinessDates(payments) as CreditPayment[]
  const totals = creditContractSummary(credit, paidRows)
  const installments = computeCreditInstallments(
    withBusinessDates(record) as CreditContract,
    withBusinessDates(payments) as CreditPayment[],
    businessWallTime(new Date()),
  )
  const history = buildCreditTimeline(credit, paidRows)
  const paymentTimings = creditPaymentTimingMap(credit, paidRows, history)
  return {
    record: (await enrichFinanceRows(services, module, [record]))[0],
    payments: payments.map((p) => {
      const timing = paymentTimings.get(p.id)
      return {
        ...p,
        dueDate: timing?.dueDate ? civilDayToTimestamp(timing.dueDate) : null,
        punctuality: timing?.punctuality || null,
      }
    }),
    penalties,
    ...(module === 'credit-speciale'
      ? {
          remunerations,
          guarantorPayments,
          extensionEligibility: extensionEligibility
            ? {
                eligible: extensionEligibility.eligible,
                reason: extensionEligibility.reason || null,
                paymentsCount: extensionEligibility.paymentsCount,
                unpaidPenaltiesCount: extensionEligibility.unpaidPenaltiesCount,
              }
            : null,
        }
      : {}),
    documents,
    installments: presentCreditInstallments(
      credit,
      paidRows,
      installments,
      payments as CreditPayment[],
    ),
    creditSummary: {
      interestAmount:
        credit.creditType === 'SPECIALE'
          ? getCreditSpecialeInterestCollected(history, isFlatCredit(credit))
          : Math.max(0, Math.round(credit.totalAmount - credit.amount)),
      interestGenerated: history.reduce((sum, row) => sum + row.interest, 0),
      unpaidPenalties: penalties
        .filter((p) => !p.paid)
        .reduce((sum, p) => sum + p.amount, computePostTermPenaltyBalance(credit, paidRows).net),
      unpaidPenaltiesCount: penalties.filter((p) => !p.paid).length,
      paidPeriods: installments.filter(
        (p) => p.status === 'PAID' && p.paidAmount > 0,
      ).length,
      scheduledPeriods: installments.length,
    },
    ...creditDetailExtras(record, payments, remunerations, guarantorPayments),
    history: history.map((row) => ({
      ...row,
      date: civilDayToTimestamp(row.date),
      dueDate: civilDayToTimestamp(row.date),
      paymentDate: row.paymentDate
        ? payments.find(
            (p, i) =>
              new Date(paidRows[i]?.paymentDate ?? '').getTime() ===
                row.paymentDate!.getTime() &&
              getCreditPaymentCycleNumber(credit, paidRows[i]) ===
                row.cycleNumber,
          )?.paymentDate || row.paymentDate
        : null,
      punctuality: creditPunctuality(
        getInstallmentPunctuality(row, businessWallTime(new Date())),
      ),
      penaltyAmount: penalties
        .filter(
          (p) =>
            findCreditPenaltyHistoryRow(withBusinessDates(p) as any, history)
              ?.key === row.key,
        )
        .reduce((sum, p) => sum + p.amount, 0),
      paymentIds: paidRows
        .filter(
          (p) =>
            getCreditPaymentCycleNumber(credit, p) === row.cycleNumber &&
            getCreditPaymentMonthNumber(credit, p) === row.month &&
            (p.amount > 0 ||
              !p.comment?.includes('Paiement de pénalités uniquement')),
        )
        .map((p) => p.id),
    })),
    cycles: getCreditContractCycles(credit),
    restMonths: totals.history.filter((row) => row.isRest),
  }
}
