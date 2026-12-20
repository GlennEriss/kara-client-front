/**
 * Récapitulatif d'un placement à remettre au bienfaiteur : conditions du
 * placement et échéancier de tous ses versements (commissions et capital),
 * avec ce qui est déjà versé et ce qui reste à venir.
 *
 * Le calcul (`buildPlacementSchedule`) est séparé du dessin pour être testé.
 * Le PDF suit la charte « LE KARA » des listes et se génère dans le
 * navigateur (site) comme sur le serveur (app mobile) : le logo est fourni.
 */
import type jsPDF from 'jspdf'
import type { BrandLogo, BrandTone } from '@/lib/pdf/brand-pdf'
import type { CommissionPaymentPlacement, EarlyExitPlacement, Placement, User } from '@/types/types'
import { calculateMonthlyCommission, roundFcfa } from '@/utils/placementMoney'
import { placementDayKey, placementDayLabel, plannedPlacementCommissions } from '@/utils/placementRules'

export type PlacementScheduleStatus = 'paid' | 'partial' | 'upcoming' | 'overdue'

export interface PlacementScheduleLine {
  /** Numéro affiché (« 1 », « 2 »…), vide pour le capital. */
  number: string
  label: string
  dueDate: Date | null
  amount: number
  paidAmount: number
  status: PlacementScheduleStatus
  statusLabel: string
}

export interface PlacementSchedule {
  lines: PlacementScheduleLine[]
  /** Brouillon : dates calculées, confirmées au dépôt du contrat signé. */
  forecast: boolean
  totals: { commissions: number; planned: number; paid: number; remaining: number }
}

// Courts : la grille d'informations n'affiche qu'une ligne par case.
const PAYOUT_MODE_LABELS: Record<Placement['payoutMode'], string> = {
  MonthlyCommission_CapitalEnd: 'Mensuel, capital à la fin',
  CapitalPlusCommission_End: 'Tout à la fin',
}

// Alignement des colonnes, en-tête et total compris.
const COLUMN_ALIGN: Record<number, 'left' | 'center' | 'right'> = { 0: 'center', 1: 'center', 3: 'right', 4: 'right' }

const STATUS_LABELS: Record<Placement['status'], string> = {
  Draft: 'En attente du contrat signé',
  Active: 'En cours',
  Closed: 'Clôturé',
  EarlyExit: 'Sortie anticipée',
  Canceled: 'Annulé',
}

const dueStatus = (dueDate: Date | null, todayKey: string): Pick<PlacementScheduleLine, 'status' | 'statusLabel'> =>
  dueDate && placementDayKey(dueDate) < todayKey
    ? { status: 'overdue', statusLabel: 'En retard' }
    : { status: 'upcoming', statusLabel: 'À venir' }

const paidOn = (date: unknown) => {
  const label = placementDayLabel(date)
  return label ? ` le ${label}` : ''
}

/**
 * Échéancier du placement, dans l'ordre des dates :
 * - les commissions enregistrées (annulées exclues : elles ne seront pas
 *   versées), ou celles prévues par le contrat tant qu'il est en brouillon ;
 * - le remboursement du capital : à la date de fin, ou à la sortie anticipée.
 */
export function buildPlacementSchedule(input: {
  placement: Placement
  commissions: CommissionPaymentPlacement[]
  earlyExit?: EarlyExitPlacement | null
  now?: Date
}): PlacementSchedule {
  const { placement, earlyExit } = input
  const todayKey = placementDayKey(input.now ?? new Date())
  const monthly = placement.payoutMode === 'MonthlyCommission_CapitalEnd'
  const recorded = input.commissions
    .filter((commission) => commission.status !== 'Canceled')
    .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())
  const forecast = !recorded.length && placement.status === 'Draft'
  const commissionLabel = (index: number, count: number) =>
    monthly ? `Commission ${index + 1}/${count}` : `Commissions (${placement.periodMonths} mois)`

  const lines: PlacementScheduleLine[] = forecast
    ? plannedPlacementCommissions(placement).map((planned, index, all) => ({
        number: String(index + 1),
        label: commissionLabel(index, all.length),
        dueDate: planned.dueDate,
        amount: roundFcfa(planned.amount),
        paidAmount: 0,
        status: 'upcoming',
        statusLabel: 'Prévue',
      }))
    : recorded.map((commission, index) => {
        const amount = roundFcfa(commission.amount)
        const dueDate = commission.dueDate ? new Date(commission.dueDate) : null
        const base = { number: String(index + 1), label: commissionLabel(index, recorded.length), dueDate, amount }
        if (commission.status === 'Paid') {
          return {
            ...base,
            paidAmount: roundFcfa(commission.paidAmount ?? commission.amount),
            status: 'paid' as const,
            statusLabel: commission.settledByEarlyExit
              ? 'Réglée avec la sortie anticipée'
              : `Versée${paidOn(commission.paidAt)}`,
          }
        }
        if (commission.status === 'Partial') {
          return { ...base, paidAmount: roundFcfa(commission.paidAmount ?? 0), status: 'partial' as const, statusLabel: 'Versée en partie' }
        }
        return { ...base, paidAmount: 0, ...dueStatus(dueDate, todayKey) }
      })

  const capital = roundFcfa(placement.amount)
  if (placement.status === 'EarlyExit') {
    const date = earlyExit?.paymentDate ?? earlyExit?.withdrawalDate ?? earlyExit?.requestedAt
    lines.push({
      number: '',
      label: 'Capital (sortie anticipée)',
      dueDate: date ? new Date(date) : null,
      amount: capital,
      paidAmount: capital,
      status: 'paid',
      statusLabel: `Remboursé${paidOn(date)}`,
    })
  } else if (placement.status === 'Closed') {
    lines.push({
      number: '',
      label: 'Remboursement du capital',
      dueDate: placement.endDate ? new Date(placement.endDate) : null,
      amount: capital,
      paidAmount: roundFcfa(placement.capitalRepaidAmount ?? capital),
      status: 'paid',
      statusLabel: `Remboursé${paidOn(placement.capitalRepaidAt)}`,
    })
  } else if (placement.status !== 'Canceled') {
    const endDate = placement.endDate
      ? new Date(placement.endDate)
      : forecast
        ? lines[lines.length - 1]?.dueDate ?? null
        : null
    lines.push({
      number: '',
      label: 'Remboursement du capital',
      dueDate: endDate,
      amount: capital,
      paidAmount: 0,
      ...(forecast ? { status: 'upcoming' as const, statusLabel: 'Prévu' } : dueStatus(endDate, todayKey)),
    })
  }

  const commissions = lines.filter((line) => line.number).reduce((sum, line) => sum + line.amount, 0)
  const planned = lines.reduce((sum, line) => sum + line.amount, 0)
  const paid = lines.reduce((sum, line) => sum + line.paidAmount, 0)
  return { lines, forecast, totals: { commissions, planned, paid, remaining: Math.max(0, planned - paid) } }
}

const STATUS_TONES: Record<PlacementScheduleStatus, BrandTone> = {
  paid: 'success',
  partial: 'warning',
  upcoming: 'muted',
  overdue: 'danger',
}

export function placementSummaryFileName(placement: Pick<Placement, 'id'>): string {
  return `LE-KARA-recapitulatif-placement-${placement.id}.pdf`
}

/** Construit le PDF du récapitulatif (sans l'enregistrer). */
export async function buildPlacementSummaryPdf(input: {
  placement: Placement
  commissions: CommissionPaymentPlacement[]
  earlyExit?: EarlyExitPlacement | null
  member?: User | null
  /** Côté serveur, le logo est lu sur disque et transmis. */
  logo?: BrandLogo | null
  now?: Date
}): Promise<jsPDF> {
  const { placement, member } = input
  const [{ jsPDF: JsPdf }, autoTableModule, brand] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
    import('@/lib/pdf/brand-pdf'),
  ])
  const autoTable = (autoTableModule.default || autoTableModule) as unknown as (
    doc: jsPDF,
    options: Record<string, unknown>,
  ) => void
  const logo = input.logo !== undefined ? input.logo : await brand.loadBrandLogo()
  const schedule = buildPlacementSchedule(input)
  const title = 'Récapitulatif de placement'
  const doc = new JsPdf({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const name =
    [member?.lastName, member?.firstName].filter(Boolean).join(' ') || placement.benefactorName || placement.benefactorId
  const matricule = member?.matricule || placement.benefactorId
  const monthly = placement.payoutMode === 'MonthlyCommission_CapitalEnd'
  const day = (value: unknown) => placementDayLabel(value) || '-'

  let y =
    brand.drawBrandHeader(doc, {
      title,
      lines: [`${name} · Matricule ${matricule}`, `Placement ${placement.id}`],
      logo,
      generatedAt: brand.pdfGeneratedAt(input.now),
    }) + 8

  y = brand.drawBrandSection(doc, y, 'Le placement')
  y =
    brand.drawBrandInfoGrid(doc, y, [
      { label: 'Bienfaiteur', value: name },
      { label: 'Matricule', value: matricule },
      { label: 'Téléphone', value: member?.contacts?.[0] || placement.benefactorPhone || '-' },
      { label: 'Capital placé', value: brand.pdfAmount(placement.amount) },
      { label: 'Taux mensuel', value: `${placement.rate} %` },
      monthly
        ? { label: 'Commission mensuelle', value: brand.pdfAmount(calculateMonthlyCommission(placement.amount, placement.rate)) }
        : { label: 'Commissions totales', value: brand.pdfAmount(schedule.totals.commissions) },
      { label: 'Durée', value: `${placement.periodMonths} mois` },
      { label: 'Mode de versement', value: PAYOUT_MODE_LABELS[placement.payoutMode] ?? '-' },
      { label: 'Statut', value: STATUS_LABELS[placement.status] ?? placement.status },
      { label: 'Date de début', value: day(placement.startDate) },
      {
        label: monthly ? '1re commission' : 'Versement final',
        value: day(schedule.lines[0]?.dueDate),
      },
      { label: 'Date de fin', value: day(placement.endDate ?? schedule.lines[schedule.lines.length - 1]?.dueDate) },
    ]) + 8

  y =
    brand.drawBrandCards(doc, y, [
      { label: 'Capital placé', value: brand.pdfAmount(placement.amount), tone: 'brand' },
      { label: 'Commissions prévues', value: brand.pdfAmount(schedule.totals.commissions), tone: 'gold' },
      { label: 'Déjà versé', value: brand.pdfAmount(schedule.totals.paid), tone: 'success' },
      { label: 'Reste à verser', value: brand.pdfAmount(schedule.totals.remaining), tone: 'info' },
    ]) + 10

  y = brand.drawBrandSection(doc, y, schedule.forecast ? 'Échéancier prévisionnel des versements' : 'Échéancier des versements')
  if (schedule.forecast) {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(8.5)
    doc.setTextColor(...brand.BRAND_COLORS.muted)
    doc.text('Dates calculées à partir du début du placement, confirmées au dépôt du contrat signé.', 17.5, y + 1)
    y += 5
  }

  autoTable(doc, {
    ...brand.brandTableOptions(doc, title, { startY: y + 1, fontSize: 8.5 }),
    head: [['N°', 'Date', 'Versement', 'Montant', 'Montant versé', 'Statut']],
    body: schedule.lines.map((line) => [
      line.number || '-',
      day(line.dueDate),
      line.label,
      brand.pdfAmount(line.amount),
      line.paidAmount ? brand.pdfAmount(line.paidAmount) : '-',
      line.statusLabel,
    ]),
    foot: [['', '', 'Total', brand.pdfAmount(schedule.totals.planned), brand.pdfAmount(schedule.totals.paid), '']],
    showFoot: 'lastPage',
    columnStyles: {
      0: { cellWidth: 11 },
      1: { cellWidth: 24 },
      3: { cellWidth: 30 },
      4: { cellWidth: 30 },
      5: { cellWidth: 42 },
    },
    didParseCell: (data: { section: string; row: { index: number }; column: { index: number }; cell: { styles: Record<string, unknown> } }) => {
      data.cell.styles.halign = COLUMN_ALIGN[data.column.index] ?? 'left'
      if (data.section !== 'body' || data.column.index !== 5) return
      const line = schedule.lines[data.row.index]
      if (!line) return
      data.cell.styles.textColor = brand.toneColor(STATUS_TONES[line.status])
      data.cell.styles.fontStyle = 'bold'
    },
  })

  brand.drawBrandFooter(doc, title, logo)
  return doc
}

/** Site : génère et télécharge le récapitulatif. */
export async function downloadPlacementSummaryPdf(input: Parameters<typeof buildPlacementSummaryPdf>[0]) {
  const doc = await buildPlacementSummaryPdf(input)
  doc.save(placementSummaryFileName(input.placement))
}
