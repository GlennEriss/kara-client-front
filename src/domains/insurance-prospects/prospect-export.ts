import { assetTypeLabel } from '@/domains/vehicles/asset-types'
import { insurerLabel } from '@/domains/vehicles/insurance-companies'
import {
  daysToExpiry,
  KARA_SPONSOR_ID,
  prospectPhase,
  prospectStatuses,
  type InsuranceProspect,
} from './model'

/**
 * Export PDF / Excel de la prospection assurance.
 *
 * Il reprend exactement la liste affichée (parrain, statut, « À contacter »,
 * recherche) ; `scope` rappelle ces filtres dans l'en-tête du document.
 */

export const PROSPECT_EXPORT_HEADERS = [
  'Contact',
  'Téléphone',
  'WhatsApp',
  'Immatriculation / référence',
  'Bien',
  'Ville',
  'Quartier / emplacement',
  'Assureur actuel',
  'Fin de l’assurance',
  'Jours restants',
  'Suivi',
  'Repère',
  'Prochaine relance',
  'Parrain',
  'Origine',
] as const

type Cell = string | number
type Row = Cell[]

const title = 'Prospection assurance'
const dateLabel = (date: Date) =>
  date.toLocaleDateString('fr-FR', { timeZone: 'Africa/Libreville' })
const civilDateLabel = (value?: string) =>
  value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split('-').reverse().join('/') : ''

export const sponsorLabel = (row: Pick<InsuranceProspect, 'sponsorMemberId' | 'sponsorName'>) =>
  row.sponsorMemberId === KARA_SPONSOR_ID || !row.sponsorMemberId
    ? 'Sans parrain — LE KARA'
    : row.sponsorName || row.sponsorMemberId

export function prospectExportRows(rows: InsuranceProspect[], now = new Date()): Row[] {
  return rows.map((row) => {
    const open = row.status !== 'converted' && row.status !== 'lost'
    return [
      row.ownerName,
      row.phone,
      row.whatsapp || '',
      row.plateNumber,
      assetTypeLabel(row.vehicleType, row.vehicleDescription),
      row.city,
      row.locationType === 'other' ? row.locationDetails || '' : row.quarter || '',
      insurerLabel(row.insuranceCompany),
      civilDateLabel(row.endDate),
      // Un dossier clos n'a plus d'échéance à surveiller.
      open ? daysToExpiry(row.endDate, now) : '',
      prospectStatuses[row.status] ?? row.status,
      open ? prospectPhase(row, now) : '',
      civilDateLabel(row.followUpDate),
      sponsorLabel(row),
      row.source === 'member' ? 'Membre' : 'Administration',
    ]
  })
}

const summary = (rows: InsuranceProspect[], now: Date) => {
  const open = rows.filter((r) => r.status !== 'converted' && r.status !== 'lost')
  return [
    { label: 'Prospects', value: rows.length },
    { label: 'À contacter (≤ 30 jours)', value: open.filter((r) => daysToExpiry(r.endDate, now) <= 30).length },
    { label: 'Assurés chez LE KARA', value: rows.filter((r) => r.status === 'converted').length },
  ]
}

export async function prospectsPdf(rows: InsuranceProspect[], generated: Date, scope?: string) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const margin = 12
  const contentWidth = pageWidth - 2 * margin
  const metrics = summary(rows, generated)
  autoTable(doc, {
    head: [[...PROSPECT_EXPORT_HEADERS]],
    body: prospectExportRows(rows, generated).map((row) => row.map(String)),
    tableWidth: contentWidth,
    theme: 'plain',
    styles: {
      font: 'helvetica', fontSize: 6.5, cellPadding: 1.5, lineColor: [226, 232, 240],
      lineWidth: { bottom: 0.15 }, textColor: [30, 41, 59], valign: 'middle', overflow: 'linebreak',
    },
    headStyles: { fillColor: [230, 239, 243], textColor: [35, 77, 101], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: { 9: { halign: 'right' } },
    margin: { top: 61, right: margin, bottom: 14, left: margin },
    rowPageBreak: 'avoid',
    willDrawPage: () => {
      doc.setFillColor(35, 77, 101).roundedRect(margin, 9, contentWidth, 22, 2, 2, 'F')
      doc.setFont('helvetica', 'bold').setTextColor(255, 255, 255).setFontSize(15)
      doc.text(title, margin + 5, 19)
      doc.setFont('helvetica', 'normal').setFontSize(8)
      doc.text(`LE KARA | ${scope || 'Tous les prospects'}`, margin + 5, 25, { maxWidth: contentWidth - 70 })
      doc.text(`Édité le ${dateLabel(generated)}`, pageWidth - margin - 5, 19, { align: 'right' })
      const gap = 3
      const cardWidth = (contentWidth - 2 * gap) / 3
      for (const [i, metric] of metrics.entries()) {
        const x = margin + i * (cardWidth + gap)
        doc.setFillColor(244, 247, 250).roundedRect(x, 36, cardWidth, 18, 2, 2, 'F')
        doc.setFont('helvetica', 'normal').setTextColor(61, 83, 100).setFontSize(8)
        doc.text(metric.label, x + 4, 42)
        doc.setFont('helvetica', 'bold').setTextColor(35, 77, 101).setFontSize(12)
        doc.text(String(metric.value), x + 4, 49)
      }
    },
  })
  const totalPages = doc.getNumberOfPages()
  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page).setFont('helvetica', 'normal').setFontSize(9).setTextColor(75, 85, 99)
    doc.text(`Page ${page}/${totalPages}`, pageWidth - margin, doc.internal.pageSize.getHeight() - 6, { align: 'right' })
  }
  return doc
}

export async function prospectsExcel(rows: InsuranceProspect[], generated: Date, scope?: string) {
  const { Workbook } = await import('exceljs')
  const workbook = new Workbook()
  workbook.creator = 'LE KARA'
  const headers = [...PROSPECT_EXPORT_HEADERS]
  const sheet = workbook.addWorksheet('Prospects', { views: [{ state: 'frozen', ySplit: 5 }] })
  sheet.columns = headers.map((header) => ({ width: Math.max(16, header.length + 4) }))
  const lines = [
    title.toUpperCase(),
    `LE KARA | ${scope || 'Tous les prospects'} | ${rows.length} prospect(s)`,
    `Généré le ${dateLabel(generated)} — ${summary(rows, generated).map((m) => `${m.label} : ${m.value}`).join(' · ')}`,
  ]
  for (const [index, text] of lines.entries()) {
    const row = index + 1
    sheet.mergeCells(row, 1, row, headers.length)
    sheet.getCell(row, 1).value = text
    sheet.getCell(row, 1).font = { color: { argb: 'FF234D65' }, bold: index === 0, size: index === 0 ? 15 : 11 }
  }
  const headings = sheet.getRow(5)
  headings.values = headers
  headings.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF234D65' } }
    cell.font = { color: { argb: 'FFFFFFFF' }, bold: true }
  })
  for (const [i, values] of prospectExportRows(rows, generated).entries()) {
    const row = sheet.addRow(values)
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.alignment = { vertical: 'middle', wrapText: true }
      if (i % 2) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } }
    })
  }
  sheet.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5 + rows.length, column: headers.length } }
  return workbook
}
