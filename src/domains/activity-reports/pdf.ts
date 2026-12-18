import type { jsPDF } from 'jspdf'
import type { BrandLogo } from '@/lib/pdf/brand-pdf'
import {
  ACTIVITY_REPORT_PERIOD_LABELS,
  activityReportPeriodLabel,
  filledActivityReportSections,
  type ActivityReport,
} from './model'

const MARGIN_X = 14
const LINE_HEIGHT = 5
const BOTTOM_LIMIT = 22

const gabonDateTime = (date: Date) =>
  new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Africa/Libreville',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
    .format(date)
    .replace(' ', ' à ')

/** « Envoyé le … », complété de l'heure de correction si elle diffère. */
export function activityReportSentLabel(report: Pick<ActivityReport, 'createdAt' | 'updatedAt'>): string {
  const sent = `Envoyé le ${gabonDateTime(report.createdAt)}`
  return report.updatedAt.getTime() - report.createdAt.getTime() > 60_000 ? `${sent} · corrigé le ${gabonDateTime(report.updatedAt)}` : sent
}

/**
 * Rapports d'activité au format PDF de la charte Kara : un bloc par rapport
 * (période, auteur, envoi), puis chaque rubrique remplie, avec saut de page.
 */
export async function buildActivityReportsPdf(
  reports: ActivityReport[],
  options: { subtitle: string; logo?: BrandLogo | null },
): Promise<jsPDF> {
  const [{ jsPDF }, brand] = await Promise.all([import('jspdf'), import('@/lib/pdf/brand-pdf')])
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  // Côté serveur (app mobile), le logo est lu sur disque et transmis.
  const logo = options.logo !== undefined ? options.logo : await brand.loadBrandLogo()
  const title = reports.length === 1 ? 'Rapport d\'activité' : 'Rapports d\'activité'
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const textWidth = pageWidth - MARGIN_X * 2 - 8

  let y =
    brand.drawBrandHeader(doc, {
      title,
      lines: [options.subtitle, reports.length === 1 ? reports[0].authorName : `${reports.length} rapports`],
      logo,
    }) + 8

  const newPage = () => {
    doc.addPage()
    brand.drawBrandContinuation(doc, title)
    y = 18
  }
  const ensureSpace = (height: number) => {
    if (y + height > pageHeight - BOTTOM_LIMIT) newPage()
  }

  if (!reports.length) brand.drawBrandEmpty(doc, y, 'Aucun rapport pour ces critères.')

  for (const report of reports) {
    ensureSpace(30)
    const period = activityReportPeriodLabel(report.periodType, report.periodStart, report.periodEnd)
    y = brand.drawBrandSection(doc, y, `${ACTIVITY_REPORT_PERIOD_LABELS[report.periodType]} · ${period} · ${report.authorName}`)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    doc.setTextColor(...brand.BRAND_COLORS.muted)
    doc.text(activityReportSentLabel(report), MARGIN_X + 3.5, y + 1)
    y += 6

    for (const section of filledActivityReportSections(report)) {
      ensureSpace(LINE_HEIGHT * 2 + 8)
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(9.5)
      doc.setTextColor(...brand.BRAND_COLORS.ink)
      doc.text(section.label, MARGIN_X + 1, y + 3)
      y += 5
      const lines = (report.sections[section.key] ?? '')
        .split('\n')
        .flatMap((paragraph) => (paragraph.trim() ? (doc.splitTextToSize(paragraph, textWidth) as string[]) : ['']))
      // Le cadre est dessiné par morceaux, un par page traversée.
      let index = 0
      while (index < lines.length) {
        ensureSpace(LINE_HEIGHT + 6)
        const room = Math.max(1, Math.floor((pageHeight - BOTTOM_LIMIT - y - 6) / LINE_HEIGHT))
        const chunk = lines.slice(index, index + room)
        const boxHeight = chunk.length * LINE_HEIGHT + 6
        doc.setDrawColor(...brand.BRAND_COLORS.line)
        doc.setFillColor(...brand.BRAND_COLORS.zebra)
        doc.roundedRect(MARGIN_X, y, pageWidth - MARGIN_X * 2, boxHeight, 2, 2, 'FD')
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(10)
        doc.setTextColor(...brand.BRAND_COLORS.ink)
        chunk.forEach((line, offset) => doc.text(line, MARGIN_X + 4, y + 7 + offset * LINE_HEIGHT))
        y += boxHeight
        index += chunk.length
        if (index < lines.length) newPage()
      }
      y += 4
    }
    y += 6
  }

  brand.drawBrandFooter(doc, title, logo)
  return doc
}

export async function downloadActivityReportsPdf(reports: ActivityReport[], options: { subtitle: string; fileName: string }) {
  const doc = await buildActivityReportsPdf(reports, { subtitle: options.subtitle })
  doc.save(options.fileName)
}
