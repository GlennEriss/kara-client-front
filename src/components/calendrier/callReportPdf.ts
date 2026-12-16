import { format } from 'date-fns'
import { fr } from 'date-fns/locale'
import type { jsPDF } from 'jspdf'
import type { CallReport } from '@/services/call-logs/callReport'
import type { BrandLogo } from '@/lib/pdf/brand-pdf'

const MARGIN_X = 14
const LINE_HEIGHT = 5
const BOTTOM_LIMIT = 22

const longDate = (date: string) => format(new Date(`${date}T12:00:00`), 'EEEE dd MMMM yyyy', { locale: fr })
const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)
const time = (date: Date) => format(date, 'HH:mm', { locale: fr })

/** Ligne « envoyé à … », complétée de l'heure de correction si elle diffère. */
export function callReportSentLabel(report: Pick<CallReport, 'createdAt' | 'updatedAt'>): string {
  const sent = `Envoyé le ${format(report.createdAt, 'dd/MM/yyyy à HH:mm', { locale: fr })}`
  return report.updatedAt.getTime() - report.createdAt.getTime() > 60_000 ? `${sent} · modifié à ${time(report.updatedAt)}` : sent
}

/**
 * Rapports de relance au format PDF de la charte Kara : un bloc par rapport
 * (date, chargé de relance, heure d'envoi, texte), avec saut de page.
 */
export async function buildCallReportsPdf(reports: CallReport[], options: { period: string; logo?: BrandLogo | null }): Promise<jsPDF> {
  const [{ jsPDF }, brand] = await Promise.all([import('jspdf'), import('@/lib/pdf/brand-pdf')])
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  // Côté serveur (app mobile), le logo est lu sur disque et transmis.
  const logo = options.logo !== undefined ? options.logo : await brand.loadBrandLogo()
  const title = reports.length === 1 ? 'Rapport de relance' : 'Rapports de relance'
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const textWidth = pageWidth - MARGIN_X * 2 - 8

  let y = brand.drawBrandHeader(doc, {
    title,
    lines: [options.period, reports.length === 1 ? reports[0].authorName : `${reports.length} rapports`],
    logo,
  }) + 8

  const ensureSpace = (height: number) => {
    if (y + height <= pageHeight - BOTTOM_LIMIT) return
    doc.addPage()
    brand.drawBrandContinuation(doc, title)
    y = 18
  }

  if (!reports.length) {
    brand.drawBrandEmpty(doc, y, 'Aucun rapport sur cette période.')
  }

  for (const report of reports) {
    ensureSpace(26)
    y = brand.drawBrandSection(doc, y, `${capitalize(longDate(report.date))} · ${report.authorName}`)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    doc.setTextColor(...brand.BRAND_COLORS.muted)
    doc.text(callReportSentLabel(report), MARGIN_X + 3.5, y + 1)
    y += 5

    doc.setFontSize(10)
    doc.setTextColor(...brand.BRAND_COLORS.ink)
    const lines = report.text.split('\n').flatMap((paragraph) => (paragraph.trim() ? (doc.splitTextToSize(paragraph, textWidth) as string[]) : ['']))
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
      if (index < lines.length) {
        doc.addPage()
        brand.drawBrandContinuation(doc, title)
        y = 18
      }
    }
    y += 8
  }

  brand.drawBrandFooter(doc, title, logo)
  return doc
}

export async function downloadCallReportsPdf(reports: CallReport[], options: { period: string; fileName: string }) {
  const doc = await buildCallReportsPdf(reports, options)
  doc.save(options.fileName)
}
