import type jsPDF from 'jspdf'
import { BRAND_COLORS } from '@/lib/pdf/brand-pdf'

type Cell = string | string[]

/**
 * Tableau de remises réelles, avec en-tête répété et pagination à la hauteur
 * disponible. Même design que l'export de la liste des membres : en-tête bleu,
 * lignes alternées, filets clairs, ligne de total mise en avant.
 */
export function drawPdfHistoryTable(doc: jsPDF, options: {
  startY: number
  columns: number[]
  rows: Cell[][]
  onNewPage: () => void
  totalAmount?: string
  /** Ordonnée de reprise sur une nouvelle page (sous le bandeau rappel). */
  newPageY?: number
}): number {
  const marginX = 14
  const headerHeight = 8
  const rowHeight = 9
  const bottom = doc.internal.pageSize.getHeight() - 20
  const width = options.columns.reduce((sum, column) => sum + column, 0)
  const headers = ['DATE ECHEANCE', 'DATE REMISE', 'MONTANT', 'HEURE', 'MOYEN /TRANS', 'AGENT', 'REMARQUE']
  let y = options.startY

  const cell = (
    value: Cell,
    x: number,
    top: number,
    cellWidth: number,
    style: 'header' | 'body' | 'total',
  ) => {
    doc.setFont('helvetica', style === 'body' ? 'normal' : 'bold')
    doc.setFontSize(style === 'header' ? 7.6 : 8)
    if (style === 'header') doc.setTextColor(255, 255, 255)
    else if (style === 'total') doc.setTextColor(...BRAND_COLORS.brandDark)
    else doc.setTextColor(...BRAND_COLORS.ink)
    const lines = (Array.isArray(value) ? value : [value])
      .flatMap((line) => doc.splitTextToSize(String(line ?? ''), cellWidth - 3) as string[])
    const visible = lines.slice(0, 2)
    if (lines.length > 2) visible[1] = `${visible[1].slice(0, -3)}...`
    doc.text(visible, x + cellWidth / 2, top + (visible.length > 1 ? 3.4 : 5.5), { align: 'center', lineHeightFactor: 1.05 })
  }
  const header = () => {
    doc.setFillColor(...BRAND_COLORS.brandDark)
    doc.rect(marginX, y, width, headerHeight, 'F')
    let x = marginX
    headers.forEach((label, index) => {
      cell(label, x, y, options.columns[index], 'header')
      x += options.columns[index]
    })
    y += headerHeight
  }
  const nextPage = () => {
    doc.addPage()
    options.onNewPage()
    y = options.newPageY ?? 30
    header()
  }
  if (y + headerHeight + rowHeight > bottom) nextPage()
  else header()
  const rows = [...options.rows]
  if (options.totalAmount !== undefined) rows.push(['TOTAL', '-', options.totalAmount, '-', '-', '-', '-'])
  rows.forEach((row, index) => {
    if (y + rowHeight > bottom) nextPage()
    const isTotal = options.totalAmount !== undefined && index === rows.length - 1
    if (isTotal) doc.setFillColor(236, 242, 246)
    else if (index % 2 === 1) doc.setFillColor(...BRAND_COLORS.zebra)
    else doc.setFillColor(255, 255, 255)
    doc.rect(marginX, y, width, rowHeight, 'F')
    doc.setDrawColor(...BRAND_COLORS.line)
    doc.setLineWidth(0.15)
    doc.line(marginX, y + rowHeight, marginX + width, y + rowHeight)
    let x = marginX
    row.forEach((value, column) => {
      cell(value, x, y, options.columns[column], isTotal ? 'total' : 'body')
      x += options.columns[column]
    })
    y += rowHeight
  })
  return y
}
