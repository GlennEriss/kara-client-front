import type { FinancePdfDelivery } from '@/services/finance-pdf-delivery'
import { getCIRecordedVersements, getMemberQuarterForPdf } from '@/utils/versement-history'
import { drawPdfHistoryTable } from '@/utils/pdf-history-table'
/**
 * Génère le PDF "single versement" (format historique versement CI) : pages 1 et 2 + bloc VERSEMENT.
 * Utilisé par la page versements (bouton PDF) et par le modal facture (Télécharger en PDF).
 */
import { addMonths, format, parseISO } from 'date-fns'
import { formatForfaitCI, getMonthPeriod } from '@/utils/caisse-imprevue-utils'
import type { ContractCI, PaymentCI, VersementCI, User } from '@/types/types'
import { CONTRACT_CI_STATUS_LABELS } from '@/types/types'
import {
  drawBrandBlockTitle,
  drawBrandContinuation,
  drawBrandFooter,
  drawBrandFormRows,
  drawBrandHeader,
  drawBrandSection,
  type BrandFormRow,
} from '@/lib/pdf/brand-pdf'

/** Titre commun des historiques de versements Caisse Imprévue. */
export const CI_HISTORY_TITLE = 'Historique des versements · Caisse Imprévue'

const formatAmountForPDF = (n: number): string =>
  Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ')

export type GenerateSingleVersementCIPDFOptions = {
  contractId: string
  member?: User | null
  getAdminDisplayName: (adminId: string | undefined) => string
}

async function loadLogoDataUrl(): Promise<{ dataUrl: string; width: number; height: number } | null> {
  try {
    const response = await fetch('/assets/caisse-imprevue/image1.png')
    if (!response.ok) return null
    const blob = await response.blob()
    const dataUrl = await new Promise<string | null>((resolve, reject) => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
    if (!dataUrl) return null
    const dimensions = await new Promise<{ width: number; height: number } | null>((resolve) => {
      const img = new window.Image()
      img.onload = () =>
        img.naturalWidth && img.naturalHeight ? resolve({ width: img.naturalWidth, height: img.naturalHeight }) : resolve(null)
      img.onerror = () => resolve(null)
      img.src = dataUrl
    })
    if (!dimensions) return null
    return { dataUrl, width: dimensions.width, height: dimensions.height }
  } catch {
    return null
  }
}

export async function generateSingleVersementCIPDF(
  contract: ContractCI,
  payment: PaymentCI,
  options: GenerateSingleVersementCIPDFOptions,
  delivery?: FinancePdfDelivery
): Promise<void> {
  const { contractId, member, getAdminDisplayName } = options
  if (!getCIRecordedVersements(payment).length) throw new Error('Aucun versement enregistré pour cette échéance')
  const logoDataUrl = delivery ? delivery.logo : await loadLogoDataUrl()
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF('l', 'mm', 'a4')
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const pageTopY = 18

  const toDateSafe = (value: unknown): Date | null => {
    if (!value) return null
    if (value instanceof Date) return value
    if (typeof (value as any)?.toDate === 'function') return (value as any).toDate()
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
    return date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  }

  /**
   * Moyen de paiement sur 1 ou 2 lignes : le qualificatif passe en dessous pour
   * ne plus déborder de la colonne MOYEN /TRANS.
   */
  const formatMode = (mode?: string, versement?: VersementCI): string | string[] => {
    if (mode === 'other' && versement?.paymentMethodOther?.trim()) {
      return ['AUTRE', `(${versement.paymentMethodOther.trim().toUpperCase()})`]
    }

    const modeMap: Record<string, string> = {
      airtel_money: 'AIRTEL-MONEY',
      mobicash: 'MOBICASH',
      cash: 'CASH',
      bank_transfer: 'VIREMENT',
      other: 'AUTRE',
    }
    const base = mode ? modeMap[mode] || String(mode).toUpperCase() : '-'

    if ((mode === 'airtel_money' || mode === 'mobicash') && versement?.withFees !== undefined) {
      return [base, versement.withFees ? '(AVEC FRAIS)' : '(SANS FRAIS)']
    }

    return base
  }



  const getAge = (birthDate?: string): string => {
    if (!birthDate) return '-'
    const birth = toDateSafe(birthDate)
    if (!birth) return '-'
    const today = new Date()
    let age = today.getFullYear() - birth.getFullYear()
    const monthDiff = today.getMonth() - birth.getMonth()
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) age -= 1
    return age > 0 ? `${age} ANS` : '-'
  }

  const getPaymentDueAt = (p: PaymentCI): Date | null => {
    const first = toDateSafe(contract.firstPaymentDate)
    return first ? addMonths(first, p.monthIndex) : null
  }

  const getAdminNameForExport = (adminId?: string) => {
    const label = getAdminDisplayName(adminId)
    if (!label || label === 'Chargement...') return adminId || '-'
    return label
  }

  const formatShortDate = (value: unknown): string => {
    const date = toDateSafe(value)
    if (!date) return '-'
    return date.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' })
  }

  const isQuotidien = contract.paymentFrequency !== 'MONTHLY'

  /**
   * Bornes d'une échéance quotidienne, déléguées à `getMonthPeriod` — la même
   * référence que le calendrier du contrat et que l'export PDF global. Une
   * période vaut 30 jours pleins, pas un mois calendaire.
   */
  const getQuotidienPeriodBounds = (p: PaymentCI): { start: Date; end: Date } | null => {
    if (!contract.firstPaymentDate) return null
    const { startDate, endDate } = getMonthPeriod(p.monthIndex, contract.firstPaymentDate)
    return { start: startDate, end: endDate }
  }

  const memberLastName = member?.lastName || contract.memberLastName || 'INCONNU'
  const memberFirstName = member?.firstName || contract.memberFirstName || 'INCONNU'
  const memberMatricule = member?.matricule || contract.memberId || contract.id || '-'
  const memberBirthPlace = member?.birthPlace || (contract as any).memberBirthPlace || '-'
  const memberBirthDate = formatLongDate(member?.birthDate || contract.memberBirthDate)
  const memberNationality = member?.nationality || contract.memberNationality || '-'
  const memberIdDocument = member?.identityDocumentNumber || (contract as any).memberIdentityDocumentNumber || '-'
  const memberPhone1 = member?.contacts?.[0] || contract.memberContacts?.[0] || '-'
  const memberPhone2 = member?.contacts?.[1] || contract.memberContacts?.[1] || '-'
  const memberGender = (member?.gender || contract.memberGender) ? String(member?.gender || contract.memberGender).toUpperCase() : '-'
  const memberAge = getAge(member?.birthDate || contract.memberBirthDate)
  const memberQuarter = getMemberQuarterForPdf(member)
  const memberProfession = member?.profession || contract.memberProfession || '-'

  const emergencyContactName = contract.emergencyContact
    ? `${contract.emergencyContact.lastName || ''} ${contract.emergencyContact.firstName || ''}`.trim() || 'INCONNU'
    : 'INCONNU'
  const emergencyRelation = contract.emergencyContact?.relationship || '-'
  const emergencyPhone1 = contract.emergencyContact?.phone1 || '-'
  const emergencyPhone2 = contract.emergencyContact?.phone2 || '-'
  const emergencyId = contract.emergencyContact?.idNumber || '-'

  const firstPaidDateForPayment =
    payment.versements?.length && payment.versements[0]?.date
      ? toDateSafe(payment.versements[0].date)
      : null






  const endDate = (() => {
    const duration = contract.subscriptionCIDuration || 0
    // Quotidien : fin de la dernière période de 30 jours.
    if (isQuotidien) {
      return duration > 0 && contract.firstPaymentDate
        ? getMonthPeriod(duration - 1, contract.firstPaymentDate).endDate
        : null
    }
    const start = toDateSafe(contract.firstPaymentDate)
    if (!start) return null
    return addMonths(start, duration)
  })()

  // Même design que l'export de la liste des membres.
  const contractLabel = contract.id || contractId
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
    drawBrandContinuation(doc, `${CI_HISTORY_TITLE} · Contrat ${contractLabel}`)
  }

  const drawSectionTitle = (title: string, y: number) => {
    drawBrandSection(doc, y, title)
  }

  const drawGridRows = (rows: BrandFormRow[], startY: number) => drawBrandFormRows(doc, rows, startY)

  // Page 1
  drawPageBackground()
  drawMainTitle(true)
  drawSectionTitle('Informations personnelles du membre', 37)
  let yCursorPage1 = 45.2
  yCursorPage1 = drawGridRows(
    [
      { leftLabel: 'MATRICULE', leftValue: memberMatricule, rightLabel: 'ANNEE', rightValue: String(new Date().getFullYear()) },
      { leftLabel: 'MEMBRE', leftValue: 'INDIVIDUEL', rightLabel: 'CODE', rightValue: (contract.id || contractId).slice(0, 16) },
      { leftLabel: 'NOM', leftValue: memberLastName, rightLabel: 'PRENOM', rightValue: memberFirstName },
      { leftLabel: 'LIEU / NAISSANCE', leftValue: memberBirthPlace, rightLabel: 'D.NAISS', rightValue: memberBirthDate },
      { leftLabel: 'NATIONALITE', leftValue: memberNationality, rightLabel: 'N°CNI/PASS/CS', rightValue: memberIdDocument },
      { leftLabel: 'TELEPHONE 1', leftValue: memberPhone1, rightLabel: 'TELEPHONE 2', rightValue: memberPhone2 },
      { leftLabel: 'SEXE', leftValue: memberGender, rightLabel: 'AGE', rightValue: memberAge },
      { leftLabel: 'QUARTIER', leftValue: memberQuarter, rightLabel: 'PROFESSION', rightValue: memberProfession },
    ],
    yCursorPage1
  )
  drawSectionTitle('Contact urgent', yCursorPage1 + 7)
  drawGridRows(
    [
      { leftLabel: 'NOM', leftValue: emergencyContactName, rightLabel: 'LIEN', rightValue: emergencyRelation },
      { leftLabel: 'TELEPHONE 1', leftValue: emergencyPhone1, rightLabel: 'TELEPHONE 2', rightValue: emergencyPhone2 },
      { leftLabel: 'N°CNI/PASS/CS', leftValue: emergencyId, rightLabel: '', rightValue: '' },
    ],
    yCursorPage1 + 15.2
  )

  // Page 2
  doc.addPage()
  drawPageBackground()
  drawMainTitle()
  drawSectionTitle('Informations concernant la Caisse Imprévue', pageTopY)
  const contractRows = [
    { leftLabel: 'PRENOM', leftValue: memberFirstName, rightLabel: 'LIENS', rightValue: emergencyRelation },
    { leftLabel: 'DEBUT CAISSE.I', leftValue: formatLongDate(contract.firstPaymentDate), rightLabel: 'FIN CAISSE.I', rightValue: formatLongDate(endDate) },
    { leftLabel: 'STATUT', leftValue: CONTRACT_CI_STATUS_LABELS[contract.status] || contract.status, rightLabel: 'CONTRAT', rightValue: contract.id || contractId },
    { leftLabel: 'FORFAIT', leftValue: formatForfaitCI(contract.subscriptionCICode, contract.subscriptionCILabel), rightLabel: 'MONTANT', rightValue: `${formatAmountForPDF(contract.subscriptionCIAmountPerMonth || 0)} FCFA` },
    { leftLabel: 'ANNEE INSCRIT', leftValue: String(toDateSafe(contract.createdAt)?.getFullYear() || new Date().getFullYear()), rightLabel: 'DUREE', rightValue: `${contract.subscriptionCIDuration || 0} MOIS` },
    { leftLabel: 'DATE REMISE', leftValue: formatLongDate(firstPaidDateForPayment), rightLabel: 'OBSERVATION', rightValue: 'TABLEAU RECAPITULATIF' },
  ]
  const contractGridEnd = drawGridRows(contractRows, pageTopY + 8.2)

  // Section "GESTION DES VERSEMENTS... TABLEAU RECAPITULATIF" réservée à l’export global (Exporter PDF), pas au PDF single (bouton PDF / Télécharger en PDF)
  const versements = getCIRecordedVersements(payment)
  const bounds = isQuotidien ? getQuotidienPeriodBounds(payment) : null
  const deadline = bounds?.end ?? getPaymentDueAt(payment)
  const blockY = contractGridEnd + 8
  drawBrandBlockTitle(doc, blockY, bounds
    ? `VERSEMENT ${payment.monthIndex + 1} DU ${formatShortDate(bounds.start)} AU ${formatShortDate(bounds.end)}`
    : `VERSEMENT ${payment.monthIndex + 1} DU ${formatLongDate(deadline)}`)
  drawPdfHistoryTable(doc, {
    startY: blockY + 8, columns: [43, 41, 33, 18, 34, 36, 64],
    rows: versements.map((v) => [
      formatLongDate(deadline), formatLongDate(v.date), `${formatAmountForPDF(v.amount)} FCFA`,
      v.time || '-', v.mode ? formatMode(v.mode, v as VersementCI) : '-',
      getAdminNameForExport(v.createdBy),
      (v.penalty || 0) > 0 || (v.daysLate || 0) > 0 ? `RETARD ${v.daysLate || 0}J` : 'CONFORME',
    ]),
    totalAmount: versements.length > 1 ? `${formatAmountForPDF(versements.reduce((sum, v) => sum + v.amount, 0))} FCFA` : undefined,
    onNewPage: () => { drawPageBackground(); drawMainTitle() },
    newPageY: pageTopY,
  })

  drawBrandFooter(doc, `${CI_HISTORY_TITLE} · Contrat ${contractLabel}`, logoDataUrl)

  const dateStr = format(new Date(), 'ddMMyyyy')
  const fileName = `Paiement_CI_M${payment.monthIndex + 1}_${contract.memberLastName}_${dateStr}.pdf`
  if (delivery) await delivery.deliver(doc, fileName)
  else doc.save(fileName)
}
