/* eslint-disable no-restricted-imports -- Adaptateur du générateur membre vers la livraison serveur authentifiée. */
// Source : kara-members-front/features/caisse-imprevue/services/versementCIPdfExport.ts.
// Historique complet conservé ; seul le chargement du logo et la livraison changent.
import { gabonDateISO } from '@/utils/gabon-date'
import jsPDF from 'jspdf'
import type { MemberData as PaymentCI } from '../server/access'
import { addMonths, parseISO } from 'date-fns'
import { CONTRACT_CI_STATUS_LABELS } from '@/types/types'
import { formatForfaitCI, getContractEndDate as getCIContractEndDate } from '@/utils/caisse-imprevue-utils'
import type { FinancePdfDelivery } from '@/services/finance-pdf-delivery'
import {
  drawBrandBlockTitle,
  drawBrandCards,
  drawBrandContinuation,
  drawBrandFooter,
  drawBrandFormRows,
  drawBrandHeader,
  drawBrandSection,
  pdfAmount,
  type BrandFormRow,
} from '@/lib/pdf/brand-pdf'
import { drawPdfHistoryTable } from '@/utils/pdf-history-table'

const CI_HISTORY_TITLE = 'Historique des versements · Caisse Imprévue'
const formatAmountForPDF = (n: number): string =>
  Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
export type GenerateFullVersementCIPdfParams = {
  contract: any
  contractId: string
  member: any
  payments: any[]
  getAdminDisplayName: (adminId: string | undefined) => string
}

/**
 * Historique complet des versements d'un contrat Caisse Imprévue.
 *
 * Port fidèle du bouton « Exporter PDF » de la page admin
 * `/caisse-imprevue/contrats/[id]/versements`.
 */
export async function generateFullVersementCIPDF(
  params: GenerateFullVersementCIPdfParams,
  delivery: FinancePdfDelivery,
): Promise<void> {
  const { contract, contractId, member, payments, getAdminDisplayName } = params
  if (!payments.length || !contract) return

  const logoDataUrl = delivery.logo
  const sortedPayments = [...payments].sort(
    (a, b) => a.monthIndex - b.monthIndex,
  )
  const doc = new jsPDF('l', 'mm', 'a4')
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const pageTopY = 18

  const toDateSafe = (value: unknown): Date | null => {
    if (!value) return null
    if (value instanceof Date) return value
    if (typeof (value as any)?.toDate === 'function')
      return (value as any).toDate()
    if (typeof value === 'string') {
      const parsedIso = parseISO(value)
      if (!Number.isNaN(parsedIso.getTime())) return parsedIso
    }
    const parsed = new Date(value as any)
    return Number.isNaN(parsed.getTime()) ? null : parsed
  }

  const formatLongDate = (value: unknown): string => {
    const date = toDateSafe(value)
    if (!date) return '-'
    return date.toLocaleDateString('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
  }

  const formatShortDate = (value: unknown): string => {
    const date = toDateSafe(value)
    if (!date) return '-'
    return date.toLocaleDateString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
  }

  /**
   * Moyen de paiement sur 1 ou 2 lignes : le qualificatif passe en dessous pour
   * ne plus déborder de la colonne MOYEN /TRANS.
   */
  const formatMode = (
    mode?: string,
    source?: { withFees?: boolean; paymentMethodOther?: string },
  ): string | string[] => {
    const modeMap: Record<string, string> = {
      airtel_money: 'AIRTEL-MONEY',
      mobicash: 'MOBICASH',
      cash: 'CASH',
      bank_transfer: 'VIREMENT',
      other: 'AUTRE',
    }
    if (!mode) return '-'
    const base = modeMap[mode] || String(mode).toUpperCase()

    if (mode === 'other' && source?.paymentMethodOther?.trim()) {
      return [base, `(${source.paymentMethodOther.trim().toUpperCase()})`]
    }
    if (
      (mode === 'airtel_money' || mode === 'mobicash') &&
      source?.withFees !== undefined
    ) {
      return [base, source.withFees ? '(AVEC FRAIS)' : '(SANS FRAIS)']
    }
    return base
  }

  /**
   * Dessine la valeur d'une cellule, sur une ou deux lignes. La seconde ligne
   * est en corps réduit et rognée à la largeur de colonne : deux lignes tiennent
   * dans la hauteur de ligne existante, une troisième déborderait.
   */
  const getAge = (birthDate?: string): string => {
    if (!birthDate) return '-'
    const birth = toDateSafe(birthDate)
    if (!birth) return '-'
    const today = new Date()
    let age = today.getFullYear() - birth.getFullYear()
    const monthDiff = today.getMonth() - birth.getMonth()
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate()))
      age -= 1
    return age > 0 ? `${age} ANS` : '-'
  }

  const getPaymentDueAt = (payment: PaymentCI): Date | null => {
    const first = toDateSafe(contract.firstPaymentDate)
    if (!first) return null
    return addMonths(first, payment.monthIndex)
  }

  const getPaymentPaidAt = (payment: PaymentCI): Date | null => {
    const lastVersement = payment.versements?.length
      ? payment.versements[payment.versements.length - 1]
      : null
    return lastVersement?.date ? toDateSafe(lastVersement.date) : null
  }

  const getPaymentTime = (payment: PaymentCI): string => {
    const lastVersement = payment.versements?.length
      ? payment.versements[payment.versements.length - 1]
      : null
    return lastVersement?.time || '-'
  }

  const getPaymentMode = (payment: PaymentCI): string | string[] => {
    const lastVersement = payment.versements?.length
      ? payment.versements[payment.versements.length - 1]
      : null
    return lastVersement?.mode
      ? formatMode(lastVersement.mode, lastVersement)
      : '-'
  }

  const getPaymentPenaltyAmount = (payment: PaymentCI): number => {
    return (payment.versements || []).reduce(
      (sum: number, v: any) => sum + (v.penalty || 0),
      0,
    )
  }

  const getPaymentPenaltyDays = (payment: PaymentCI): number => {
    return Math.max(
      0,
      ...(payment.versements || []).map((v: any) => v.daysLate || 0),
    )
  }

  const getPaymentRemark = (payment: PaymentCI): string => {
    if (payment.status === 'PAID') {
      const penaltyDays = getPaymentPenaltyDays(payment)
      const penaltyAmount = getPaymentPenaltyAmount(payment)
      if (penaltyAmount > 0 || penaltyDays > 0) return `RETARD ${penaltyDays}J`
      return 'CONFORME'
    }
    if (payment.status === 'PARTIAL') return 'PARTIEL'
    const dueAt = getPaymentDueAt(payment)
    if (dueAt && new Date() > dueAt) return 'IMPAYE'
    return 'EN ATTENTE'
  }

  const getAdminNameForExport = (payment: PaymentCI): string => {
    const label = getAdminDisplayName(payment.updatedBy)
    if (!label || label === 'Chargement...') return payment.updatedBy || '-'
    return label
  }

  const isQuotidien = contract.paymentFrequency !== 'MONTHLY'
  const PERIOD_DAYS = 30
  const getQuotidienPeriodBounds = (
    p: PaymentCI,
  ): { start: Date; end: Date } | null => {
    const first = toDateSafe(contract.firstPaymentDate)
    if (!first) return null
    const start = addMonths(first, p.monthIndex)
    const end = new Date(start)
    end.setDate(end.getDate() + PERIOD_DAYS - 1)
    return { start, end }
  }

  const memberLastName =
    member?.lastName || contract.memberLastName || 'INCONNU'
  const memberFirstName =
    member?.firstName || contract.memberFirstName || 'INCONNU'
  const memberMatricule =
    member?.matricule || contract.memberId || contract.id || '-'
  const memberBirthPlace = member?.birthPlace || '-'
  const memberBirthDate = formatLongDate(
    member?.birthDate || contract.memberBirthDate,
  )
  const memberNationality =
    member?.nationality || contract.memberNationality || '-'
  const memberIdDocument = member?.identityDocumentNumber || '-'
  const memberPhone1 =
    member?.contacts?.[0] || contract.memberContacts?.[0] || '-'
  const memberPhone2 =
    member?.contacts?.[1] || contract.memberContacts?.[1] || '-'
  const memberGender =
    member?.gender || contract.memberGender
      ? String(member?.gender || contract.memberGender).toUpperCase()
      : '-'
  const memberAge = getAge(member?.birthDate || contract.memberBirthDate)
  const memberQuarter =
    member?.address?.district ||
    member?.address?.arrondissement ||
    member?.address?.city ||
    contract.memberAddress ||
    '-'
  const memberProfession =
    member?.profession || contract.memberProfession || '-'

  const emergencyContactName = contract.emergencyContact
    ? `${contract.emergencyContact.lastName || ''} ${contract.emergencyContact.firstName || ''}`.trim() ||
      'INCONNU'
    : 'INCONNU'
  const emergencyRelation = contract.emergencyContact?.relationship || '-'
  const emergencyPhone1 = contract.emergencyContact?.phone1 || '-'
  const emergencyPhone2 = contract.emergencyContact?.phone2 || '-'
  const emergencyId = contract.emergencyContact?.idNumber || '-'

  const unpaidCount = sortedPayments.filter(
    (payment) => payment.status !== 'PAID',
  ).length
  const paidCount = sortedPayments.filter(
    (payment) => payment.status === 'PAID',
  ).length
  const totalCotisation = sortedPayments.reduce(
    (sum, payment) => sum + (payment.targetAmount || 0),
    0,
  )
  const totalPaid = sortedPayments.reduce(
    (sum, payment) => sum + (payment.accumulatedAmount || 0),
    0,
  )
  const totalUnpaid = Math.max(totalCotisation - totalPaid, 0)
  const totalPenalties = sortedPayments.reduce(
    (sum, payment) => sum + getPaymentPenaltyAmount(payment),
    0,
  )
  const firstPaidDate = sortedPayments
    .flatMap((p) => p.versements || [])
    .map((v) => toDateSafe(v.date))
    .filter((d): d is Date => Boolean(d))
    .sort((a, b) => a.getTime() - b.getTime())[0]

  // Même design que l'export de la liste des membres (site d'administration).
  const contractLabel = contract.id || contractId
  const footerLabel = `${CI_HISTORY_TITLE} · Contrat ${contractLabel}`
  const drawPageBackground = () => {
    doc.setFillColor(255, 255, 255)
    doc.rect(0, 0, pageWidth, pageHeight, 'F')
  }

  const drawMainTitle = (showLogo = false) => {
    if (showLogo) {
      drawBrandHeader(doc, {
        title: CI_HISTORY_TITLE,
        lines: [
          `${[memberLastName, memberFirstName].filter(Boolean).join(' ')} · Matricule ${memberMatricule}`,
          `Contrat ${contractLabel} · ${formatForfaitCI(contract.subscriptionCICode, contract.subscriptionCILabel)}`,
        ],
        logo: logoDataUrl,
      })
      return
    }
    drawBrandContinuation(doc, footerLabel)
  }

  const drawSectionTitle = (title: string, y: number) => {
    drawBrandSection(doc, y, title)
  }

  const drawGridRows = (rows: BrandFormRow[], startY: number) =>
    drawBrandFormRows(doc, rows, startY)

  /** Une ligne par échéance (cumul de l'échéance), comme l'historique membre d'origine. */
  const drawPaymentBlock = (payment: PaymentCI, startY: number) => {
    const nextPage = () => {
      drawPageBackground()
      drawMainTitle()
    }
    if (startY + 25 > pageHeight - 20) {
      doc.addPage()
      nextPage()
      startY = pageTopY
    }
    const bounds = isQuotidien ? getQuotidienPeriodBounds(payment) : null
    drawBrandBlockTitle(
      doc,
      startY,
      bounds
        ? `VERSEMENT ${payment.monthIndex + 1} DU ${formatShortDate(bounds.start)} AU ${formatShortDate(bounds.end)}`
        : `VERSEMENT ${payment.monthIndex + 1} DU ${formatLongDate(getPaymentDueAt(payment))}`,
    )
    return drawPdfHistoryTable(doc, {
      startY: startY + 8,
      columns: [43, 41, 33, 18, 34, 36, 64],
      rows: [
        [
          bounds ? formatLongDate(bounds.end) : formatLongDate(getPaymentDueAt(payment)),
          formatLongDate(getPaymentPaidAt(payment)),
          `${formatAmountForPDF(payment.accumulatedAmount ?? 0)} FCFA`,
          getPaymentTime(payment),
          getPaymentMode(payment),
          getAdminNameForExport(payment),
          getPaymentRemark(payment),
        ],
      ],
      onNewPage: nextPage,
      newPageY: pageTopY,
    })
  }

  drawPageBackground()
  drawMainTitle(true)
  drawSectionTitle('Informations personnelles du membre', 37)
  let yCursor = 45.2
  yCursor = drawGridRows(
    [
      {
        leftLabel: 'MATRICULE',
        leftValue: memberMatricule,
        rightLabel: 'ANNEE',
        rightValue: String(new Date().getFullYear()),
      },
      {
        leftLabel: 'MEMBRE',
        leftValue: 'INDIVIDUEL',
        rightLabel: 'CODE',
        rightValue: (contract.id || contractId).slice(0, 16),
      },
      {
        leftLabel: 'NOM',
        leftValue: memberLastName,
        rightLabel: 'PRENOM',
        rightValue: memberFirstName,
      },
      {
        leftLabel: 'LIEU / NAISSANCE',
        leftValue: memberBirthPlace,
        rightLabel: 'D.NAISS',
        rightValue: memberBirthDate,
      },
      {
        leftLabel: 'NATIONALITE',
        leftValue: memberNationality,
        rightLabel: 'N°CNI/PASS/CS',
        rightValue: memberIdDocument,
      },
      {
        leftLabel: 'TELEPHONE 1',
        leftValue: memberPhone1,
        rightLabel: 'TELEPHONE 2',
        rightValue: memberPhone2,
      },
      {
        leftLabel: 'SEXE',
        leftValue: memberGender,
        rightLabel: 'AGE',
        rightValue: memberAge,
      },
      {
        leftLabel: 'QUARTIER',
        leftValue: memberQuarter,
        rightLabel: 'PROFESSION',
        rightValue: memberProfession,
      },
    ],
    yCursor,
  )

  drawSectionTitle('Contact urgent', yCursor + 7)
  drawGridRows(
    [
      {
        leftLabel: 'NOM',
        leftValue: emergencyContactName,
        rightLabel: 'LIEN',
        rightValue: emergencyRelation,
      },
      {
        leftLabel: 'TELEPHONE 1',
        leftValue: emergencyPhone1,
        rightLabel: 'TELEPHONE 2',
        rightValue: emergencyPhone2,
      },
      {
        leftLabel: 'N°CNI/PASS/CS',
        leftValue: emergencyId,
        rightLabel: '',
        rightValue: '',
      },
    ],
    yCursor + 15.2,
  )

  doc.addPage()
  drawPageBackground()
  drawMainTitle()
  drawBrandCards(doc, pageTopY, [
    { label: 'Versements enregistrés', value: String(paidCount), tone: 'brand' },
    { label: 'Montant payé', value: pdfAmount(totalPaid), tone: 'success' },
    { label: 'Montant impayé', value: pdfAmount(totalUnpaid), tone: 'warning' },
    { label: 'Échéances impayées', value: String(unpaidCount), tone: unpaidCount > 0 ? 'danger' : 'muted' },
    { label: 'Pénalités', value: pdfAmount(totalPenalties), tone: totalPenalties > 0 ? 'danger' : 'muted' },
  ])
  drawSectionTitle('Informations concernant la Caisse Imprévue', pageTopY + 23)
  const endDate = getCIContractEndDate(contract)
  const contractRows = [
    {
      leftLabel: 'PRENOM',
      leftValue: memberFirstName,
      rightLabel: 'LIENS',
      rightValue: emergencyRelation,
    },
    {
      leftLabel: 'DEBUT CAISSE.I',
      leftValue: formatLongDate(contract.firstPaymentDate),
      rightLabel: 'FIN CAISSE.I',
      rightValue: formatLongDate(endDate),
    },
    {
      leftLabel: 'STATUT',
      leftValue:
        CONTRACT_CI_STATUS_LABELS[
          contract.status as keyof typeof CONTRACT_CI_STATUS_LABELS
        ] || contract.status,
      rightLabel: 'CONTRAT',
      rightValue: contract.id || contractId,
    },
    {
      leftLabel: 'FORFAIT',
      leftValue: formatForfaitCI(contract.subscriptionCICode, contract.subscriptionCILabel),
      rightLabel: 'MONTANT',
      rightValue: `${formatAmountForPDF(contract.subscriptionCIAmountPerMonth || 0)} FCFA`,
    },
    {
      leftLabel: 'ANNEE INSCRIT',
      leftValue: String(
        toDateSafe(contract.createdAt)?.getFullYear() ||
          new Date().getFullYear(),
      ),
      rightLabel: 'DUREE',
      rightValue: `${contract.subscriptionCIDuration || 0} MOIS`,
    },
    {
      leftLabel: 'DATE REMISE',
      leftValue: formatLongDate(firstPaidDate),
      rightLabel: 'OBSERVATION',
      rightValue: 'TABLEAU RECAPITULATIF',
    },
  ]
  const contractGridEnd = drawGridRows(
    [...contractRows, { leftLabel: 'TAXI', leftValue: '', rightLabel: '', rightValue: '' }],
    pageTopY + 31.2,
  )
  drawSectionTitle('Détail des versements', contractGridEnd + 7)

  let blockY = contractGridEnd + 16
  sortedPayments.forEach((payment) => {
    blockY = drawPaymentBlock(payment, blockY) + 6
  })

  drawBrandFooter(doc, footerLabel, logoDataUrl)

  const dateStr = gabonDateISO()
  await delivery.deliver(
    doc,
    `historique_versement_caisse_imprevue_${contractId}_${dateStr}.pdf`,
  )
}
