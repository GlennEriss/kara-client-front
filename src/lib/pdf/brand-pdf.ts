/**
 * Mise en page PDF « LE KARA » des listes et historiques.
 *
 * Reprend le design de l'export de la liste des membres : bandeau bleu avec
 * filet doré, logo dans une pastille blanche, encart « Généré le », cartes de
 * synthèse colorées, tableau à en-tête bleu et lignes alternées, bandeau rappel
 * sur les pages suivantes et pied de page avec pagination et logo.
 *
 * Utilisable dans le navigateur comme sur le serveur : le logo est fourni déjà
 * chargé (`loadBrandLogo` côté navigateur, `brandLogoFromFile` côté serveur).
 */

import type jsPDF from 'jspdf'

export type Rgb = [number, number, number]

export const BRAND_COLORS = {
  brandDark: [35, 77, 101] as Rgb,
  accent: [203, 177, 113] as Rgb,
  ink: [15, 23, 42] as Rgb,
  muted: [100, 116, 139] as Rgb,
  line: [226, 232, 240] as Rgb,
  zebra: [248, 250, 252] as Rgb,
  success: [22, 163, 74] as Rgb,
  danger: [220, 38, 38] as Rgb,
  warning: [217, 119, 6] as Rgb,
  info: [37, 99, 235] as Rgb,
}

export type BrandTone = 'info' | 'success' | 'warning' | 'danger' | 'brand' | 'gold' | 'muted'

/** Fond et couleur de texte des cartes, comme sur la liste des membres. */
const TONES: Record<BrandTone, { bg: Rgb; fg: Rgb }> = {
  info: { bg: [239, 246, 255], fg: BRAND_COLORS.info },
  success: { bg: [236, 253, 245], fg: BRAND_COLORS.success },
  warning: { bg: [255, 247, 237], fg: BRAND_COLORS.warning },
  danger: { bg: [254, 242, 242], fg: BRAND_COLORS.danger },
  brand: { bg: [236, 242, 246], fg: BRAND_COLORS.brandDark },
  gold: { bg: [250, 246, 235], fg: [146, 112, 36] },
  muted: { bg: [241, 245, 249], fg: BRAND_COLORS.muted },
}

export const toneColor = (tone: BrandTone): Rgb => TONES[tone].fg

export interface BrandLogo {
  dataUrl: string
  width: number
  height: number
}

export interface BrandCard {
  label: string
  value: string
  tone?: BrandTone
}

const MARGIN_X = 14
const HEADER_HEIGHT = 30
const FOOTER_SPACE = 16

/** Montant lisible dans un PDF (espaces simples, les espaces fines s'affichent mal). */
export const pdfAmount = (value: number | null | undefined, suffix = ' FCFA'): string =>
  `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })
    .format(Math.round(Number(value) || 0))
    .replace(/[  ]/g, ' ')}${suffix}`

export const pdfGeneratedAt = (date = new Date()): string => {
  const day = date.toLocaleDateString('fr-FR', { timeZone: 'Africa/Libreville' })
  const time = date.toLocaleTimeString('fr-FR', { timeZone: 'Africa/Libreville', hour: '2-digit', minute: '2-digit' })
  return `${day} à ${time}`
}

/** Logo du site (navigateur) : le WebP est converti en PNG, lisible par jsPDF. */
export async function loadBrandLogo(path = '/Logo-Kara.webp'): Promise<BrandLogo | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null
  try {
    const response = await fetch(path)
    if (!response.ok) return null
    const objectUrl = URL.createObjectURL(await response.blob())
    const image = await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => resolve(null)
      img.src = objectUrl
    })
    URL.revokeObjectURL(objectUrl)
    if (!image) return null
    const width = image.naturalWidth || image.width
    const height = image.naturalHeight || image.height
    if (!width || !height) return null
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) return null
    context.drawImage(image, 0, 0)
    const dataUrl = canvas.toDataURL('image/png')
    return dataUrl?.startsWith('data:image') ? { dataUrl, width, height } : null
  } catch {
    return null
  }
}

const imageFormat = (dataUrl: string) => (dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg') ? 'JPEG' : 'PNG')

/** Logo centré dans une pastille blanche. */
function drawLogoCircle(doc: jsPDF, logo: BrandLogo, x: number, y: number, size: number, padding: number) {
  const radius = size / 2
  doc.setFillColor(255, 255, 255)
  doc.circle(x + radius, y + radius, radius, 'F')
  const max = size - padding * 2
  const ratio = logo.width / logo.height
  const drawW = ratio >= 1 ? max : max * ratio
  const drawH = ratio >= 1 ? max / ratio : max
  doc.addImage(logo.dataUrl, imageFormat(logo.dataUrl), x + (size - drawW) / 2, y + (size - drawH) / 2, drawW, drawH)
}

/**
 * Bandeau de la première page. `lines` : deux lignes au plus sous le titre
 * (période, filtres, membre…). Renvoie l'ordonnée sous le bandeau.
 */
export function drawBrandHeader(
  doc: jsPDF,
  options: { title: string; lines?: string[]; logo?: BrandLogo | null; generatedAt?: string },
): number {
  const pageWidth = doc.internal.pageSize.getWidth()
  const { brandDark, accent } = BRAND_COLORS
  const logoSize = 16
  const titleX = options.logo ? MARGIN_X + logoSize + 4 : MARGIN_X
  // Même encart que la liste des membres en paysage ; plus étroit en portrait.
  const badgeWidth = pageWidth > 250 ? 92 : 62
  const textWidth = pageWidth - titleX - badgeWidth - MARGIN_X - 6

  doc.setFillColor(...brandDark)
  doc.rect(0, 0, pageWidth, HEADER_HEIGHT, 'F')
  doc.setDrawColor(...accent)
  doc.setLineWidth(1)
  doc.line(0, HEADER_HEIGHT, pageWidth, HEADER_HEIGHT)
  if (options.logo) drawLogoCircle(doc, options.logo, MARGIN_X, 6.5, logoSize, 2)

  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.text(options.title, titleX, 16, { maxWidth: textWidth })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  const lines = (options.lines ?? []).filter(Boolean).slice(0, 2)
  lines.forEach((line, index) => {
    const [first] = doc.splitTextToSize(line, textWidth) as string[]
    doc.text(first ?? '', titleX, 22 + index * 5)
  })

  const badgeX = pageWidth - MARGIN_X - badgeWidth
  doc.setFillColor(255, 255, 255)
  doc.roundedRect(badgeX, 6, badgeWidth, 13, 2, 2, 'F')
  doc.setTextColor(...brandDark)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.5)
  doc.text('Généré le', badgeX + 4, 11)
  doc.setFont('helvetica', 'normal')
  doc.text(options.generatedAt ?? pdfGeneratedAt(), badgeX + 4, 16)
  return HEADER_HEIGHT
}

/** Cartes de synthèse sur une ligne. Renvoie l'ordonnée sous les cartes. */
export function drawBrandCards(doc: jsPDF, y: number, cards: BrandCard[]): number {
  if (!cards.length) return y
  const pageWidth = doc.internal.pageSize.getWidth()
  const cardH = 17
  const gap = 4
  const cardW = (pageWidth - MARGIN_X * 2 - gap * (cards.length - 1)) / cards.length
  cards.forEach((card, index) => {
    const tone = TONES[card.tone ?? 'info']
    const x = MARGIN_X + index * (cardW + gap)
    doc.setFillColor(...tone.bg)
    doc.roundedRect(x, y, cardW, cardH, 2, 2, 'F')
    doc.setTextColor(...BRAND_COLORS.muted)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.text(card.label, x + 3, y + 6, { maxWidth: cardW - 6 })
    doc.setTextColor(...tone.fg)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.text(card.value, x + 3, y + 13, { maxWidth: cardW - 6 })
  })
  return y + cardH
}

/** Bandeau mince des pages suivantes (rappel du titre). */
export function drawBrandContinuation(doc: jsPDF, title: string) {
  const pageWidth = doc.internal.pageSize.getWidth()
  doc.setFillColor(...BRAND_COLORS.brandDark)
  doc.rect(0, 0, pageWidth, 10, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.text(title, MARGIN_X, 6.4)
}

/** Pied de page de toutes les pages : filet, libellé, « Page x / y », logo. */
export function drawBrandFooter(doc: jsPDF, label: string, logo?: BrandLogo | null) {
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const pageCount = doc.getNumberOfPages()
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i)
    doc.setDrawColor(...BRAND_COLORS.line)
    doc.setLineWidth(0.2)
    doc.line(MARGIN_X, pageHeight - 14, pageWidth - MARGIN_X, pageHeight - 14)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(...BRAND_COLORS.muted)
    doc.text(label, MARGIN_X, pageHeight - 8, { maxWidth: pageWidth / 2 - MARGIN_X - 20 })
    doc.text(`Page ${i} / ${pageCount}`, pageWidth / 2, pageHeight - 8, { align: 'center' })
    if (logo) drawLogoCircle(doc, logo, pageWidth - MARGIN_X - 5.8, pageHeight - 12.2, 5.8, 0.8)
    else doc.text('LE KARA', pageWidth - MARGIN_X, pageHeight - 8, { align: 'right' })
  }
}

/** Encadré « rien à afficher », à la place du tableau. */
export function drawBrandEmpty(doc: jsPDF, y: number, message: string): number {
  const pageWidth = doc.internal.pageSize.getWidth()
  doc.setDrawColor(...BRAND_COLORS.line)
  doc.setFillColor(...BRAND_COLORS.zebra)
  doc.roundedRect(MARGIN_X, y, pageWidth - MARGIN_X * 2, 25, 2, 2, 'FD')
  doc.setTextColor(...BRAND_COLORS.muted)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.text(message, MARGIN_X + 4, y + 15)
  return y + 25
}

/** Titre de section (historiques) : barre fine dorée et libellé bleu. */
export function drawBrandSection(doc: jsPDF, y: number, title: string): number {
  doc.setFillColor(...BRAND_COLORS.accent)
  doc.rect(MARGIN_X, y, 1.2, 6, 'F')
  doc.setTextColor(...BRAND_COLORS.brandDark)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.text(title, MARGIN_X + 3.5, y + 4.6)
  return y + 8
}

/**
 * Grille d'informations « libellé : valeur » sur deux ou trois colonnes,
 * dans un cadre clair (fiche membre, contrat…). Renvoie l'ordonnée finale.
 */
export function drawBrandInfoGrid(
  doc: jsPDF,
  y: number,
  items: Array<{ label: string; value: string }>,
  columns = 3,
): number {
  const pageWidth = doc.internal.pageSize.getWidth()
  const width = pageWidth - MARGIN_X * 2
  const cellW = width / columns
  const rowH = 10.5
  const rows = Math.ceil(items.length / columns)
  doc.setDrawColor(...BRAND_COLORS.line)
  doc.setFillColor(255, 255, 255)
  doc.setLineWidth(0.2)
  doc.roundedRect(MARGIN_X, y, width, rows * rowH + 2, 2, 2, 'FD')
  items.forEach((item, index) => {
    const x = MARGIN_X + (index % columns) * cellW + 4
    const top = y + 1 + Math.floor(index / columns) * rowH
    doc.setTextColor(...BRAND_COLORS.muted)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.2)
    doc.text(item.label.toUpperCase(), x, top + 4)
    doc.setTextColor(...BRAND_COLORS.ink)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.8)
    const [value] = doc.splitTextToSize(item.value || '-', cellW - 8) as string[]
    doc.text(value ?? '-', x, top + 8.6)
  })
  return y + rows * rowH + 2
}

export type BrandFormRow = { leftLabel: string; leftValue: string; rightLabel: string; rightValue: string }

/**
 * Fiche « libellé / valeur » sur deux colonnes (historiques de versements) :
 * cadre clair arrondi, libellés gris, valeurs en gras. Renvoie l'ordonnée finale.
 */
export function drawBrandFormRows(
  doc: jsPDF,
  rows: BrandFormRow[],
  startY: number,
  options?: { leftLabelWidth?: number; rightLabelWidth?: number; labelFontSize?: number; valueFontSize?: number },
): number {
  const pageWidth = doc.internal.pageSize.getWidth()
  const contentWidth = pageWidth - MARGIN_X * 2
  const rowHeight = 8
  const halfWidth = contentWidth / 2
  const leftLabelWidth = options?.leftLabelWidth ?? 36
  const rightLabelWidth = options?.rightLabelWidth ?? 36
  const labelFontSize = options?.labelFontSize ?? 7.4
  const valueFontSize = options?.valueFontSize ?? 8.8
  const totalHeight = rows.length * rowHeight
  doc.setDrawColor(...BRAND_COLORS.line)
  doc.setFillColor(255, 255, 255)
  doc.setLineWidth(0.2)
  doc.roundedRect(MARGIN_X, startY, contentWidth, totalHeight, 2, 2, 'FD')
  doc.line(MARGIN_X + halfWidth, startY, MARGIN_X + halfWidth, startY + totalHeight)
  rows.forEach((row, index) => {
    const y = startY + index * rowHeight
    if (index > 0) doc.line(MARGIN_X + 2, y, MARGIN_X + contentWidth - 2, y)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(labelFontSize)
    doc.setTextColor(...BRAND_COLORS.muted)
    doc.text(row.leftLabel, MARGIN_X + 4, y + 5.2)
    doc.text(row.rightLabel, MARGIN_X + halfWidth + 4, y + 5.2)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(valueFontSize)
    doc.setTextColor(...BRAND_COLORS.ink)
    const [left] = doc.splitTextToSize(row.leftValue || '', halfWidth - leftLabelWidth - 6) as string[]
    const [right] = doc.splitTextToSize(row.rightValue || '', halfWidth - rightLabelWidth - 6) as string[]
    doc.text(left ?? '', MARGIN_X + leftLabelWidth + 2, y + 5.3)
    doc.text(right ?? '', MARGIN_X + halfWidth + rightLabelWidth + 2, y + 5.3)
  })
  return startY + totalHeight
}

/** Barre de titre d'un bloc (« VERSEMENT 3 DU … ») : fond bleu clair, filet doré. Hauteur 8. */
export function drawBrandBlockTitle(doc: jsPDF, y: number, title: string) {
  const contentWidth = doc.internal.pageSize.getWidth() - MARGIN_X * 2
  doc.setFillColor(...TONES.brand.bg)
  doc.roundedRect(MARGIN_X, y, contentWidth, 8, 1.5, 1.5, 'F')
  doc.setFillColor(...BRAND_COLORS.accent)
  doc.rect(MARGIN_X, y, 1.2, 8, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9.5)
  doc.setTextColor(...BRAND_COLORS.brandDark)
  doc.text(title, MARGIN_X + 4, y + 5.4)
}

/**
 * Options `jspdf-autotable` du tableau de marque : en-tête bleu, lignes
 * alternées, bandeau rappel à partir de la page 2.
 */
export function brandTableOptions(
  doc: jsPDF,
  title: string,
  options: { startY: number; fontSize?: number },
) {
  return {
    startY: options.startY,
    margin: { left: MARGIN_X, right: MARGIN_X, top: 16, bottom: FOOTER_SPACE },
    styles: {
      font: 'helvetica',
      fontSize: options.fontSize ?? 8,
      cellPadding: 2.4,
      textColor: BRAND_COLORS.ink,
      lineColor: BRAND_COLORS.line,
      lineWidth: 0.1,
      valign: 'middle' as const,
      overflow: 'linebreak' as const,
    },
    headStyles: {
      fillColor: BRAND_COLORS.brandDark,
      textColor: 255,
      fontStyle: 'bold' as const,
      fontSize: (options.fontSize ?? 8) + 0.5,
    },
    footStyles: {
      fillColor: [236, 242, 246] as Rgb,
      textColor: BRAND_COLORS.brandDark,
      fontStyle: 'bold' as const,
    },
    alternateRowStyles: { fillColor: BRAND_COLORS.zebra },
    didDrawPage: (data: { pageNumber: number }) => {
      if (data.pageNumber > 1) drawBrandContinuation(doc, title)
    },
  }
}

export type BrandCell = string | number

export interface BrandedListOptions {
  title: string
  /** Deux lignes au plus sous le titre : filtres, période… */
  lines?: string[]
  cards?: BrandCard[]
  headers: string[]
  rows: BrandCell[][]
  /** Ligne de total, en pied du tableau. */
  foot?: BrandCell[]
  logo?: BrandLogo | null
  orientation?: 'landscape' | 'portrait'
  fontSize?: number
  emptyMessage?: string
  /** Alignement ou largeur par colonne (index → styles autoTable). */
  columnStyles?: Record<number, Record<string, unknown>>
  /** Couleur d'une cellule (statut, montant en retard…). */
  cellTone?: (rowIndex: number, columnIndex: number) => BrandTone | undefined
  generatedAt?: Date
  /**
   * Tableau très large (export générique de l'app mobile) : les colonnes
   * débordantes passent sur les pages suivantes au lieu d'être écrasées.
   */
  wide?: { cellWidth: number; repeatColumn?: number }
}

/** Document complet d'une liste exportée. */
export async function createBrandedListPdf(options: BrandedListOptions): Promise<jsPDF> {
  const [{ jsPDF: JsPdf }, autoTableModule] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const autoTable = (autoTableModule.default || autoTableModule) as unknown as (doc: jsPDF, options: Record<string, unknown>) => void
  const doc = new JsPdf(options.orientation ?? 'landscape', 'mm', 'a4')
  drawBrandHeader(doc, {
    title: options.title,
    lines: options.lines,
    logo: options.logo,
    generatedAt: pdfGeneratedAt(options.generatedAt),
  })
  let y = HEADER_HEIGHT + 8
  if (options.cards?.length) y = drawBrandCards(doc, y, options.cards) + 10
  else y += 2
  if (!options.rows.length) {
    drawBrandEmpty(doc, y - 2, options.emptyMessage ?? 'Aucune donnée à exporter avec les critères actuels.')
  } else {
    const base = brandTableOptions(doc, options.title, { startY: y, fontSize: options.fontSize })
    autoTable(doc, {
      ...base,
      ...(options.wide
        ? {
            styles: { ...base.styles, cellWidth: options.wide.cellWidth },
            horizontalPageBreak: true,
            horizontalPageBreakRepeat: options.wide.repeatColumn,
          }
        : {}),
      head: [options.headers],
      body: options.rows.map((row) => row.map((cell) => String(cell ?? ''))),
      ...(options.foot ? { foot: [options.foot.map((cell) => String(cell ?? ''))], showFoot: 'lastPage' } : {}),
      columnStyles: options.columnStyles ?? {},
      didParseCell: (data: { section: string; row: { index: number }; column: { index: number }; cell: { styles: Record<string, unknown> } }) => {
        if (data.section !== 'body' || !options.cellTone) return
        const tone = options.cellTone(data.row.index, data.column.index)
        if (!tone) return
        data.cell.styles.textColor = toneColor(tone)
        data.cell.styles.fontStyle = 'bold'
      },
    })
  }
  drawBrandFooter(doc, options.title, options.logo)
  return doc
}
