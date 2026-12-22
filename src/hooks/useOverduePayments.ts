"use client"

import { mapWithConcurrency } from '@/utils/mapWithConcurrency'

/**
 * Hook : liste de TOUS les versements en retard (statut dû avec échéance passée),
 * toutes périodes confondues, pour la Caisse Spéciale ET la Caisse Imprévue.
 *
 * Sert au suivi des retards / envoi de rappels.
 */

import { useQuery } from '@tanstack/react-query'
import { differenceInCalendarDays, startOfDay } from 'date-fns'
import { getPaymentDueDate } from '@/utils/caisse-imprevue-utils'
import { getAllContracts } from '@/db/caisse/contracts.db'
import { listPayments } from '@/db/caisse/payments.db'
import { getUserById } from '@/db/user.db'
import { getGroupById } from '@/db/group.db'
import { ServiceFactory } from '@/factories/ServiceFactory'
import type { CaisseContract, CaissePayment, CaisseType } from '@/services/caisse/types'
import type { ContractCI, CreditContract, CreditInstallment, CreditType, PaymentCI, Placement } from '@/types/types'
import { computeCreditInstallments } from '@/utils/credit-installments'
import { calendarFocusKey, calendarPaymentHref } from '@/utils/calendar-payment-link'

export type OverdueProduct =
  | 'Caisse Spéciale'
  | 'Caisse Imprévue'
  | 'Crédit Spéciale'
  | 'Crédit Fixe'
  | 'Crédit Aide'
  | 'Placement'

export interface OverduePayment {
  key: string
  product: OverdueProduct
  contractId: string
  /**
   * Identifiant stable du membre (ou du groupe). Sert à rattacher les comptes
   * rendus d'appel : le matricule peut manquer et le nom n'est pas fiable
   * (homonymes, renommage).
   */
  memberId?: string
  groupId?: string
  matricule?: string
  name: string
  gender?: string
  isGroup: boolean
  phone?: string
  /** Numéro WhatsApp saisi (facultatif). Si absent, on retombe sur `phone`. */
  whatsappNumber?: string
  typeLabel: string
  amount: number
  dueAt: Date
  daysOverdue: number
  /** Lien profond qui ouvre cette échéance dans le calendrier. */
  paymentHref: string
}

const CAISSE_TYPE_LABELS: Record<CaisseType, string> = {
  JOURNALIERE: 'Journalière',
  STANDARD: 'Standard',
  LIBRE: 'Libre',
  STANDARD_CHARITABLE: 'Standard Charitable',
  JOURNALIERE_CHARITABLE: 'Journalière Charitable',
  LIBRE_CHARITABLE: 'Libre Charitable',
}

function extractPhone(contacts: unknown): string | undefined {
  if (Array.isArray(contacts)) {
    const first = contacts.find(Boolean)
    return first ? String(first) : undefined
  }
  return contacts ? String(contacts) : undefined
}

/**
 * Fabrique un lecteur de membre mémoïsé : le même membre n'est lu qu'une fois
 * par exécution (dédup des appels concurrents via mise en cache de la promesse).
 */
function makeUserCache() {
  const cache = new Map<string, Promise<any>>()
  return (id: string | undefined | null): Promise<any> => {
    if (!id) return Promise.resolve(null)
    let p = cache.get(id)
    if (!p) {
      p = getUserById(id).catch(() => null)
      cache.set(id, p)
    }
    return p
  }
}

/* ---------- Caisse Spéciale ---------- */
const OVERDUE_CS_STATUSES = ['ACTIVE', 'LATE_NO_PENALTY', 'LATE_WITH_PENALTY']

async function fetchOverdueCaisseSpeciale(today: Date): Promise<OverduePayment[]> {
  // Filtre serveur : on ne charge que les contrats actifs/en retard (au lieu de toute la collection).
  const contracts = (await getAllContracts({ statuses: OVERDUE_CS_STATUSES })) as CaisseContract[]

  const getUser = makeUserCache()

  const perContract = await mapWithConcurrency(contracts, 6, async (contract): Promise<OverduePayment[]> => {
      try {
        const payments = await listPayments(contract.id || '')
        const overdue = payments.filter((p: CaissePayment) => {
          if (p.status !== 'DUE' || !p.dueAt) return false
          const due = p.dueAt instanceof Date ? p.dueAt : new Date(p.dueAt)
          return startOfDay(due) < today
        })
        if (overdue.length === 0) return []

        let name = '—'
        let phone: string | undefined
        let gender: string | undefined
        let whatsappNumber: string | undefined
        let matricule: string | undefined
        let isGroup = false
        let memberId: string | undefined
        let groupId: string | undefined

        if (contract.contractType === 'GROUP' && contract.groupeId) {
          isGroup = true
          groupId = contract.groupeId
          try {
            const group = await getGroupById(contract.groupeId, true)
            if (group) name = group.name
          } catch { /* ignore */ }
        } else if (contract.memberId) {
          memberId = contract.memberId
          try {
            const member = await getUser(contract.memberId)
            if (member) {
              name = `${member.firstName || ''} ${member.lastName || ''}`.trim() || '—'
              phone = extractPhone(member.contacts)
              gender = member.gender
              whatsappNumber = member.whatsappNumber || undefined
              matricule = member.matricule
            }
          } catch { /* ignore */ }
        }

        return overdue.map((p: CaissePayment) => {
          const due = p.dueAt instanceof Date ? p.dueAt : new Date(p.dueAt)
          const focusKey = calendarFocusKey.caisseSpeciale(contract.id || '', p.id)
          return {
            key: `cs-${contract.id}-${p.id}`,
            contractId: contract.id,
            product: 'Caisse Spéciale' as const,
            memberId,
            groupId,
            matricule,
            name,
            isGroup,
            phone,
            gender,
            whatsappNumber,
            typeLabel: CAISSE_TYPE_LABELS[contract.caisseType] || contract.caisseType,
            amount: p.amount,
            dueAt: due,
            daysOverdue: differenceInCalendarDays(today, startOfDay(due)),
            paymentHref: calendarPaymentHref('Caisse Spéciale', due, focusKey),
          }
        })
      } catch (error) {
        console.error(`[overdue][CS] contrat ${contract.id}:`, error)
        return []
      }
    })

  return perContract.flat()
}

/* ---------- Caisse Imprévue ---------- */
// Une période journalière couvre 30 jours : la date limite est la fin de
// période, pas `monthIndex` jours après le début du contrat.
function ciDueDate(contract: ContractCI, payment: PaymentCI): Date | null {
  return getPaymentDueDate(contract, payment.monthIndex)
}

async function fetchOverdueCaisseImprevue(today: Date): Promise<OverduePayment[]> {
  const service = ServiceFactory.getCaisseImprevueService()
  const contracts: ContractCI[] = await service.getContractsCIPaginated({ status: 'ACTIVE' })

  const getUser = makeUserCache()

  const perContract = await mapWithConcurrency(contracts, 6, async (contract): Promise<OverduePayment[]> => {
      try {
        const duration = contract.subscriptionCIDuration || 0
        const amountPerMonth = contract.subscriptionCIAmountPerMonth || 0
        if (duration <= 0 || !contract.firstPaymentDate) return []

        // Les contrats CI ne pré-créent PAS les échéances : un mois sans document
        // = mois « DUE ». On reconstitue donc l'échéancier 0..durée (comme la fiche
        // contrat) au lieu de n'itérer que les documents existants — sinon un
        // contrat jamais payé (0 document) n'apparaissait jamais en retard.
        const payments: PaymentCI[] = await service.getPaymentsByContractId(contract.id)
        const byIndex = new Map<number, PaymentCI>()
        for (const p of payments) byIndex.set(p.monthIndex, p)

        const overdueMonths: { monthIndex: number; due: Date; remaining: number }[] = []
        for (let mi = 0; mi < duration; mi++) {
          const p = byIndex.get(mi)
          const target = p?.targetAmount ?? amountPerMonth
          const accumulated = p?.accumulatedAmount ?? 0
          const isPaid = p?.status === 'PAID' || (p?.status === 'PARTIAL' && accumulated >= target)
          if (isPaid) continue
          const due = ciDueDate(contract, { monthIndex: mi } as PaymentCI)
          if (!due || startOfDay(due) >= today) continue // échéance inconnue ou encore à venir
          overdueMonths.push({ monthIndex: mi, due, remaining: Math.max(0, target - accumulated) })
        }
        if (overdueMonths.length === 0) return []

        // Matricule : pas présent sur le contrat CI → récupéré via le membre
        let matricule: string | undefined
        let gender: string | undefined
        let whatsappNumber: string | undefined
        try {
          const member = await getUser(contract.memberId)
          matricule = member?.matricule
          gender = member?.gender
          whatsappNumber = member?.whatsappNumber || undefined
        } catch { /* ignore */ }

        const name = `${contract.memberFirstName || ''} ${contract.memberLastName || ''}`.trim() || '—'
        const phone = extractPhone(contract.memberContacts)
        const typeLabel = contract.paymentFrequency === 'DAILY' ? 'Journalier' : 'Mensuel'

        return overdueMonths.map(({ monthIndex, due, remaining }) => ({
          key: `ci-${contract.id}-${monthIndex}`,
          contractId: contract.id,
          product: 'Caisse Imprévue' as const,
          memberId: contract.memberId || undefined,
          matricule,
          name,
          isGroup: false,
          phone,
          gender,
          whatsappNumber,
          typeLabel,
          amount: remaining,
          dueAt: due,
          daysOverdue: differenceInCalendarDays(today, startOfDay(due)),
          paymentHref: calendarPaymentHref(
            'Caisse Imprévue',
            due,
            calendarFocusKey.caisseImprevue(contract.id, monthIndex),
          ),
        }))
      } catch (error) {
        console.error(`[overdue][CI] contrat ${contract.id}:`, error)
        return []
      }
    })

  return perContract.flat()
}

/* ---------- Crédit (Spéciale / Fixe / Aide) ---------- */
const CREDIT_PRODUCT_TO_TYPE: Record<string, CreditType> = {
  'Crédit Spéciale': 'SPECIALE',
  'Crédit Fixe': 'FIXE',
  'Crédit Aide': 'AIDE',
}

async function fetchOverdueCredit(product: OverdueProduct, today: Date): Promise<OverduePayment[]> {
  const creditType = CREDIT_PRODUCT_TO_TYPE[product]
  if (!creditType) return []

  const service = ServiceFactory.getCreditSpecialeService()
  // Filtre serveur sur le type de crédit (index (creditType, createdAt) présent) ;
  // le statut multi-valeurs reste filtré côté client.
  const typeContracts: CreditContract[] = await service.getContractsWithFilters({ creditType })
  const contracts = typeContracts.filter(
    (c) =>
      c.status === 'ACTIVE' ||
      c.status === 'OVERDUE' ||
      c.status === 'PARTIAL' ||
      c.status === 'BLOCKED',
  )

  const getUser = makeUserCache()

  const perContract = await mapWithConcurrency(contracts, 6, async (contract): Promise<OverduePayment[]> => {
      try {
        // Échéances calculées comme sur la fiche du contrat (aucune n'est enregistrée en base).
        const payments = await service.getPaymentsByCreditId(contract.id)
        const installments: CreditInstallment[] = computeCreditInstallments(contract, payments, today)
        const overdue = installments.filter((inst) => {
          if (inst.status === 'PAID' || inst.status === 'PENDING') return false
          const due = inst.dueDate instanceof Date ? inst.dueDate : new Date(inst.dueDate)
          return startOfDay(due) < today
        })
        if (overdue.length === 0) return []

        // Matricule : member?.matricule sinon clientId (même logique que les factures crédit)
        let matricule: string | undefined = contract.clientId
        let gender: string | undefined
        let whatsappNumber: string | undefined
        try {
          const member = await getUser(contract.clientId)
          matricule = member?.matricule || contract.clientId
          gender = member?.gender
          whatsappNumber = member?.whatsappNumber || undefined
        } catch { /* ignore */ }

        const name = `${contract.clientFirstName || ''} ${contract.clientLastName || ''}`.trim() || '—'
        const phone = extractPhone(contract.clientContacts)

        return overdue.map((inst) => {
          const due = inst.dueDate instanceof Date ? inst.dueDate : new Date(inst.dueDate)
          const remaining = Math.max(
            inst.remainingAmount ?? (inst.totalAmount - (inst.paidAmount || 0)),
            0,
          )
          return {
            key: `credit-${contract.id}-${inst.dueDate}`,
            contractId: contract.id,
            product,
            memberId: contract.clientId || undefined,
            matricule,
            name,
            isGroup: false,
            phone,
            gender,
            whatsappNumber,
            typeLabel: 'Mensualité',
            amount: remaining,
            dueAt: due,
            daysOverdue: differenceInCalendarDays(today, startOfDay(due)),
            paymentHref: calendarPaymentHref(
              product,
              due,
              calendarFocusKey.credit(contract.id, inst.installmentNumber),
            ),
          }
        })
      } catch (error) {
        console.error(`[overdue][${product}] contrat ${contract.id}:`, error)
        return []
      }
    })

  return perContract.flat()
}

/* ---------- Placement (commissions dues aux bienfaiteurs) ---------- */

/** Exporté pour être testable : c'est ici que se décide ce qui est réclamé. */
export async function fetchOverduePlacement(today: Date): Promise<OverduePayment[]> {
  const service = ServiceFactory.getPlacementService()
  const placements: Placement[] = await service.listPlacements({ statuses: ['Active'] })

  const getUser = makeUserCache()

  const perPlacement = await mapWithConcurrency(placements, 6, async (pl): Promise<OverduePayment[]> => {
      try {
        const commissions = await service.listCommissions(pl.id)
        const overdue = commissions.filter((c) => {
          if (c.status !== 'Due' && c.status !== 'Partial') return false
          const due = c.dueDate instanceof Date ? c.dueDate : new Date(c.dueDate)
          return startOfDay(due) < today
        })

        // Restitution du capital : due à la fin du placement. Le placement étant
        // filtré sur « Active », le capital n'a pas encore été restitué — la
        // clôture le solde et bascule le statut en « Closed ».
        const capitalDueRaw = pl.endDate ?? null
        const capitalDue = capitalDueRaw
          ? (capitalDueRaw instanceof Date ? capitalDueRaw : new Date(capitalDueRaw))
          : null
        const isCapitalOverdue = Boolean(
          capitalDue && !Number.isNaN(capitalDue.getTime()) && startOfDay(capitalDue) < today
        )

        if (overdue.length === 0 && !isCapitalOverdue) return []

        let matricule: string | undefined
        let gender: string | undefined
        let whatsappNumber: string | undefined
        let name = pl.benefactorName || '—'
        let phone: string | undefined = pl.benefactorPhone || undefined
        try {
          const member = await getUser(pl.benefactorId)
          if (member) {
            matricule = member.matricule
            gender = member.gender
            whatsappNumber = member.whatsappNumber || undefined
            if (!pl.benefactorName) name = `${member.firstName || ''} ${member.lastName || ''}`.trim() || name
            phone = phone ?? extractPhone(member.contacts)
          }
        } catch { /* ignore */ }

        const identity = { memberId: pl.benefactorId || undefined, matricule, name, gender, phone, whatsappNumber }

        const overdueItems: OverduePayment[] = overdue.map((c) => {
          const due = c.dueDate instanceof Date ? c.dueDate : new Date(c.dueDate)
          // Reste à verser, pas montant dû : sur une commission partiellement
          // réglée, le calendrier affiche le reliquat — les deux écrans doivent
          // annoncer le même chiffre.
          const dueAmount = Math.round(c.amount || 0)
          const alreadyPaid = c.status === 'Partial' ? Math.round(c.paidAmount || 0) : 0
          return {
            key: `pl-${pl.id}-${c.id}`,
            contractId: pl.id,
            product: 'Placement' as const,
            ...identity,
            isGroup: false,
            typeLabel: 'Commission',
            amount: Math.max(0, dueAmount - alreadyPaid),
            dueAt: due,
            daysOverdue: differenceInCalendarDays(today, startOfDay(due)),
            paymentHref: calendarPaymentHref(
              'Placement',
              due,
              calendarFocusKey.placement(pl.id, c.id),
            ),
          }
        })

        if (isCapitalOverdue && capitalDue) {
          overdueItems.push({
            key: `pl-${pl.id}-capital`,
            contractId: pl.id,
            product: 'Placement' as const,
            ...identity,
            isGroup: false,
            typeLabel: 'Restitution du capital',
            amount: pl.amount || 0,
            dueAt: capitalDue,
            daysOverdue: differenceInCalendarDays(today, startOfDay(capitalDue)),
            paymentHref: calendarPaymentHref(
              'Placement',
              capitalDue,
              calendarFocusKey.placement(pl.id, `capital-restitution-${pl.id}`),
            ),
          })
        }

        return overdueItems
      } catch (error) {
        console.error(`[overdue][Placement] ${pl.id}:`, error)
        return []
      }
    })

  return perPlacement.flat()
}

const ALL_PRODUCTS: OverdueProduct[] = [
  'Caisse Spéciale',
  'Caisse Imprévue',
  'Crédit Spéciale',
  'Crédit Fixe',
  'Crédit Aide',
  'Placement',
]

/**
 * Versements en retard, filtrés par produit.
 * @param products produits à inclure (par défaut : tous)
 */
export function useOverduePayments(products: OverdueProduct[] = ALL_PRODUCTS) {
  const key = [...products].sort().join(',')
  return useQuery<OverduePayment[]>({
    queryKey: ['overdue-payments', key],
    queryFn: async () => {
      const today = startOfDay(new Date())
      const tasks: Promise<OverduePayment[]>[] = []
      if (products.includes('Caisse Spéciale')) tasks.push(fetchOverdueCaisseSpeciale(today))
      if (products.includes('Caisse Imprévue')) tasks.push(fetchOverdueCaisseImprevue(today))
      for (const credit of ['Crédit Spéciale', 'Crédit Fixe', 'Crédit Aide'] as OverdueProduct[]) {
        if (products.includes(credit)) tasks.push(fetchOverdueCredit(credit, today))
      }
      if (products.includes('Placement')) tasks.push(fetchOverduePlacement(today))
      const results = await Promise.all(tasks)
      // Plus en retard d'abord
      return results.flat().sort((a, b) => b.daysOverdue - a.daysOverdue)
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  })
}
