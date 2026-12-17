/**
 * Service de domaine pour l'export des membres
 * 
 * Centralise la logique d'export CSV, Excel et PDF
 */

import { MEMBERSHIP_TYPE_LABELS, type UserFilters } from '@/types/types'
import type { MemberWithSubscription } from '@/db/member.db'
import { MembersRepositoryV2 } from '../repositories/MembersRepositoryV2'
import { getMembershipRequestById } from '@/db/membership.db'
import { getUserById } from '@/db/user.db'
import { getNationalityName } from '@/constantes/nationality'
import { CharityStarsService } from '@/domains/community/charity-stars/services/CharityStarsService'
import { differenceInMonths, format } from 'date-fns'
import { fr } from 'date-fns/locale'

export type SortOrder = 'A-Z' | 'Z-A'
export type QuantityMode = 'custom' | 'all'
export type VehicleFilter = 'all' | 'with' | 'without'
export type ExportFormat = 'csv' | 'excel' | 'pdf'

export interface ExportMembersOptions {
  filters: UserFilters
  format: ExportFormat
  sortOrder: SortOrder
  quantityMode: QuantityMode
  quantity?: number
  dateStart: Date
  dateEnd: Date
  vehicleFilter: VehicleFilter
}

export interface ExportRow {
  [key: string]: string | number
}

/** Œuvre de charité soutenue par un membre (la plus récente en premier). */
export interface SupportedCharity {
  title: string
  participatedAt: Date
}

/** Membre et sa ligne d'export, dans l'ordre de l'export. */
interface ExportEntry {
  member: MemberWithSubscription
  row: ExportRow
}

export class MembershipExportService {
  private static instance: MembershipExportService
  private membersRepository: MembersRepositoryV2

  private constructor() {
    this.membersRepository = MembersRepositoryV2.getInstance()
  }

  static getInstance(): MembershipExportService {
    if (!MembershipExportService.instance) {
      MembershipExportService.instance = new MembershipExportService()
    }
    return MembershipExportService.instance
  }

  /**
   * Vérifie si une date est dans une plage
   */
  private isWithinRange(date: Date, start: Date, end: Date): boolean {
    const time = date.getTime()
    const startTime = new Date(start).setHours(0, 0, 0, 0)
    const endTime = new Date(end).setHours(23, 59, 59, 999)
    return time >= startTime && time <= endTime
  }

  /**
   * Normalise une valeur de date (Date, Timestamp Firestore, string)
   */
  private normalizeDate(value: unknown): Date | null {
    if (!value) return null
    if (value instanceof Date) return value
    if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as any).toDate === 'function') {
      const resolved = (value as any).toDate()
      return resolved instanceof Date && !isNaN(resolved.getTime()) ? resolved : null
    }
    const parsed = new Date(value as any)
    return isNaN(parsed.getTime()) ? null : parsed
  }

  /**
   * Formate une date en français
   */
  private formatDate(value: unknown, pattern: string = 'dd/MM/yyyy'): string {
    const date = this.normalizeDate(value)
    if (!date) return '-'
    return format(date, pattern, { locale: fr })
  }

  /**
   * Label du filtre véhicule
   */
  private getVehicleFilterLabel(vehicleFilter: VehicleFilter): string {
    if (vehicleFilter === 'with') return 'Membres avec véhicule'
    if (vehicleFilter === 'without') return 'Membres sans véhicule'
    return 'Tous les membres'
  }

  /**
   * Déduit la civilité à partir du sexe (le fichier d'import n'a pas de colonne
   * civilité). MASCULIN/Homme/M → Monsieur ; FEMININ/Femme/F → Madame.
   */
  private deriveCivility(gender?: string | null): string {
    const g = (gender || '').trim().toLowerCase()
    if (!g) return ''
    if (g.startsWith('m') || g.includes('homme') || g === 'h') return 'Monsieur'
    if (g.startsWith('f') || g.includes('femme')) return 'Madame'
    return ''
  }

  /** Sexe en clair : male/MASCULIN/M → Homme ; female/FEMININ/F → Femme. */
  private formatGender(gender?: string | null): string {
    const g = (gender || '').trim().toLowerCase()
    if (!g) return ''
    if (g === 'm' || g === 'h' || g.startsWith('mas') || g === 'male' || g.includes('homme')) return 'Homme'
    if (g === 'f' || g.startsWith('fem') || g.startsWith('fém') || g === 'female' || g.includes('femme')) return 'Femme'
    return gender as string
  }

  /**
   * Date au format jj/mm/aaaa, vide si absente ou invalide. Une date seule
   * (« 1990-01-31 ») est lue telle quelle, sans décalage de fuseau ; une date
   * déjà au format jj/mm/aaaa est gardée.
   */
  private formatDay(value: unknown): string {
    if (typeof value === 'string') {
      const trimmed = value.trim()
      if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) return trimmed
      const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
      if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`
    }
    const date = this.normalizeDate(value)
    return date ? format(date, 'dd/MM/yyyy', { locale: fr }) : ''
  }

  /** Date et heure au format jj/mm/aaaa hh:mm, vide si absente ou invalide. */
  private formatDateTime(value: unknown): string {
    const date = this.normalizeDate(value)
    return date ? format(date, 'dd/MM/yyyy HH:mm', { locale: fr }) : ''
  }

  /** Ancienneté entre le début d'adhésion et `asOf` : « 2 ans 3 mois ». */
  private formatSeniority(start: unknown, asOf: Date): string {
    const date = this.normalizeDate(start)
    if (!date || date.getTime() > asOf.getTime()) return ''
    const months = differenceInMonths(asOf, date)
    if (months < 1) return 'Moins d’un mois'
    const years = Math.floor(months / 12)
    const rest = months % 12
    const parts: string[] = []
    if (years > 0) parts.push(`${years} an${years > 1 ? 's' : ''}`)
    if (rest > 0) parts.push(`${rest} mois`)
    return parts.join(' ')
  }

  /** « Titre (jj/mm/aaaa) » d'une œuvre soutenue, vide s'il n'y en a pas. */
  private formatCharity(charity?: SupportedCharity): string {
    if (!charity) return ''
    return `${charity.title} (${format(charity.participatedAt, 'dd/MM/yyyy', { locale: fr })})`
  }

  /**
   * Œuvres soutenues par membre. Une lecture qui échoue ne doit pas bloquer
   * l'export : les colonnes Charité restent alors vides.
   */
  private async fetchSupportedCharities(
    members: MemberWithSubscription[],
  ): Promise<Map<string, SupportedCharity[]>> {
    try {
      return await CharityStarsService.getInstance().getSupportedEventsMany(
        members.map((member) => member.id).filter(Boolean) as string[],
      )
    } catch {
      return new Map()
    }
  }

  /**
   * Récupère les membres à exporter avec pagination et filtres
   */
  async fetchMembersForExport(options: ExportMembersOptions): Promise<MemberWithSubscription[]> {
    const { filters, dateStart, dateEnd, quantityMode, quantity, vehicleFilter } = options

    // Construire les filtres de base avec filtre véhicule
    const baseFilters: UserFilters = {
      ...filters,
      ...(vehicleFilter === 'all' ? {} : { hasCar: vehicleFilter === 'with' }),
    }

    const targetCount = quantityMode === 'all' ? Infinity : Math.max(0, quantity || 0)
    const pageSize = 100
    let page = 1
    const collected: MemberWithSubscription[] = []

    // Boucle de pagination
    for (;;) {
      const result = await this.membersRepository.getAll(
        baseFilters,
        page,
        pageSize,
      )

      const batch = (result?.data || []) as MemberWithSubscription[]
      if (batch.length === 0) break

      // Filtrer par plage de dates côté client
      const filtered = batch.filter((m) => {
        const created = m.createdAt instanceof Date 
          ? m.createdAt 
          : new Date(m.createdAt as any)
        return this.isWithinRange(created, dateStart, dateEnd)
      })

      collected.push(...filtered)

      if (collected.length >= targetCount) break
      if (!result?.pagination?.hasNextPage) break
      page += 1
    }

    // Appliquer la limite si mode custom
    let toExport = collected
    if (quantityMode === 'custom' && Number.isFinite(targetCount)) {
      toExport = collected.slice(0, targetCount)
    }

    // Trier par ordre alphabétique
    toExport.sort((a, b) => {
      const an = `${a.lastName || ''} ${a.firstName || ''}`.trim().toLowerCase()
      const bn = `${b.lastName || ''} ${b.firstName || ''}`.trim().toLowerCase()
      if (an < bn) return options.sortOrder === 'A-Z' ? -1 : 1
      if (an > bn) return options.sortOrder === 'A-Z' ? 1 : -1
      return 0
    })

    return toExport
  }

  /**
   * Construit une ligne d'export à partir d'un membre et de son dossier
   */
  buildRow(
    member: MemberWithSubscription,
    dossier: any,
    acceptedByName = '',
    charities: SupportedCharity[] = [],
    asOf: Date = new Date(),
  ): ExportRow {
    const identity = dossier?.identity || {}
    const address = dossier?.address || {}
    const company = dossier?.company || {}
    const documents = dossier?.documents || {}

    // Numéro WhatsApp : champ dédié, sinon 1er contact (règle de l'app).
    const whatsapp =
      identity.whatsappNumber ??
      member?.whatsappNumber ??
      (Array.isArray(member?.contacts) ? member.contacts[0] : '') ??
      ''

    const contacts = Array.isArray(identity.contacts)
      ? identity.contacts.join(' | ')
      : Array.isArray(member?.contacts)
      ? member.contacts.join(' | ')
      : ''

    // Paiements : on lit d'abord ceux du dossier ; à défaut (cas des importés),
    // l'adhésion = 1 paiement dont le montant est celui de l'abonnement.
    const payments = Array.isArray(dossier?.payments) ? dossier.payments : []
    const hasSubscription = !!member?.lastSubscription
    const subscriptionAmount = Number(member?.lastSubscription?.montant) || 0
    const paymentsCount = payments.length > 0 ? payments.length : hasSubscription ? 1 : 0
    const paymentsTotal =
      payments.length > 0
        ? payments.reduce((sum: number, p: any) => sum + (Number(p?.amount) || 0), 0)
        : hasSubscription
          ? subscriptionAmount
          : 0

    // Premier des candidats qui est non-vide (corrige le masquage par '' du `??`,
    // ex. dossier.company.seniority === '' qui cachait member.seniority).
    const pick = (...vals: unknown[]): string => {
      for (const v of vals) {
        if (v !== null && v !== undefined && String(v).trim() !== '') return String(v)
      }
      return ''
    }

    // « Adhéré le » : pour un membre IMPORTÉ, createdAt = date de l'import (≈ aujourd'hui).
    // On prend la DATE INSCRIPTION (début d'abonnement) = vraie date d'adhésion ;
    // s'il n'y a PAS d'abonnement (pas d'adhésion), on laisse VIDE.
    const isMigrated = Boolean((member as { migrationSource?: string })?.migrationSource)
    const adheredAt = isMigrated
      ? (member?.lastSubscription?.dateStart ?? null)
      : member?.createdAt

    const hasCar = identity.hasCar ?? member?.hasCar
    const membershipType = member?.membershipType

    return {
      // Colonnes de la liste de référence, dans son ordre.
      'Nom': identity.lastName ?? member?.lastName ?? '',
      'Prénom': identity.firstName ?? member?.firstName ?? '',
      'Téléphones': contacts,
      'Sexe': this.formatGender(identity.gender ?? member?.gender),
      'Type de membre': membershipType ? MEMBERSHIP_TYPE_LABELS[membershipType] || membershipType : '',
      'Début adhésion': this.formatDay(adheredAt),
      'Durée': this.formatSeniority(adheredAt, asOf),
      'Date de naissance': this.formatDay(identity.birthDate ?? member?.birthDate),
      'Charité 1': this.formatCharity(charities[0]),
      'Charité 2': this.formatCharity(charities[1]),
      'Voiture': hasCar === undefined || hasCar === null || hasCar === '' ? '' : hasCar ? 'Oui' : 'Non',

      // Métadonnées (fr)
      Matricule: member?.matricule || member?.id || '',
      'Accepté par': acceptedByName || dossier?.processedBy || dossier?.reviewedBy || '',
      'Modifié le': this.formatDateTime(member?.updatedAt),
      'Demande soumise le': this.formatDateTime(dossier?.createdAt),
      'Demande modifiée le': this.formatDateTime(dossier?.updatedAt),

      // Identité (fr) — repli systématique sur le document membre (cas des imports
      // sans dossier complet : les données sont sur la fiche membre).
      'Civilité': identity.civility || this.deriveCivility(identity.gender ?? member?.gender),
      'Lieu de naissance': identity.birthPlace ?? member?.birthPlace ?? '',
      "Numéro d'acte de naissance": identity.birthCertificateNumber ?? member?.birthCertificateNumber ?? '',
      'Lieu de prière': identity.prayerPlace ?? member?.prayerPlace ?? '',
      'Numéro WhatsApp': whatsapp,
      'Email': identity.email ?? member?.email ?? '',
      'Nationalité': getNationalityName(identity.nationality ?? member?.nationality),
      'État civil': identity.maritalStatus ?? member?.maritalStatus ?? '',
      'Nom partenaire': pick(identity.spouseLastName, member?.partnerName),
      'Téléphone partenaire': pick(identity.spousePhone, member?.partnerPhone),
      'Code entremetteur': identity.intermediaryCode ?? member?.intermediaryCode ?? '',

      // Adresse (fr)
      'Province': address.province ?? member?.address?.province ?? '',
      'Ville': address.city ?? member?.address?.city ?? '',
      'Quartier': address.district ?? member?.address?.district ?? '',
      'Arrondissement': address.arrondissement ?? member?.address?.arrondissement ?? '',
      'Info additionnelle sur le lieu de résidence': address.additionalInfo ?? member?.address?.additionalInfo ?? '',

      // Entreprise (fr)
      'Entreprise': company.companyName ?? member?.companyName ?? '',
      'Adresse entreprise': company.companyAddress
        ? [company.companyAddress.province, company.companyAddress.city, company.companyAddress.district]
            .filter(Boolean)
            .join(', ')
        : member?.companyAddress ?? '',
      'Province entreprise': company.companyAddress?.province ?? '',
      'Ville entreprise': company.companyAddress?.city ?? '',
      'Quartier entreprise': company.companyAddress?.district ?? '',
      'Profession': pick(company.profession, member?.profession),
      'Ancienneté': pick(company.seniority, member?.seniority),

      // Pièce d'identité (fr)
      "Type de pièce d'identité": documents.identityDocument ?? member?.identityDocument ?? '',
      "Numéro de la pièce d'identité": documents.identityDocumentNumber ?? member?.identityDocumentNumber ?? '',
      "Date d'expiration de la pièce d'identité": this.formatDay(documents.expirationDate ?? member?.identityDocumentExpiration),
      'Lieu de livraison de la pièce': documents.issuingPlace ?? member?.identityDocumentIssuingPlace ?? '',
      "Date de délivraison de la pièce": this.formatDay(documents.issuingDate),

      // Paiements
      'Nombre de paiements': paymentsCount,
      'Total des paiements': paymentsTotal,
    }
  }

  /**
   * Récupère les membres et construit les lignes d'export
   */
  async buildExportRows(options: ExportMembersOptions): Promise<ExportRow[]> {
    const entries = await this.buildExportEntries(options)
    return entries.map((entry) => entry.row)
  }

  /** Membres à exporter et leurs lignes, dans le même ordre. */
  private async buildExportEntries(options: ExportMembersOptions): Promise<ExportEntry[]> {
    const members = await this.fetchMembersForExport(options)
    const entries: ExportEntry[] = []
    const asOf = new Date()
    const charitiesByMember = await this.fetchSupportedCharities(members)

    // « Accepté par » : résolution de l'ID admin → « Prénom Nom » (avec cache).
    const adminNameCache = new Map<string, string>()
    const resolveAdminName = async (id?: string | null): Promise<string> => {
      if (!id) return ''
      if (adminNameCache.has(id)) return adminNameCache.get(id) as string
      let name = id
      try {
        const u = await getUserById(id)
        const fromUser = u ? `${u.firstName || ''} ${u.lastName || ''}`.trim() : ''
        if (fromUser) {
          name = fromUser
        } else {
          // Repli : l'admin peut n'être que dans la collection `admins`.
          const { db, doc, getDoc } = await import('@/firebase/firestore')
          const snap = await getDoc(doc(db, 'admins', id))
          if (snap.exists()) {
            const d = snap.data() as { firstName?: string; lastName?: string; displayName?: string; name?: string }
            const fromAdmin = `${d.firstName || ''} ${d.lastName || ''}`.trim() || d.displayName || d.name
            if (fromAdmin) name = fromAdmin
          }
        }
      } catch {
        // on garde l'ID en repli
      }
      adminNameCache.set(id, name)
      return name
    }

    for (const member of members) {
      const charities = charitiesByMember.get(member.id) ?? []
      try {
        const dossierId = (member as any).dossier
        const dossier = dossierId ? await getMembershipRequestById(dossierId) : null
        const acceptedByName = await resolveAdminName(
          dossier?.processedBy || dossier?.approvedBy,
        )
        entries.push({ member, row: this.buildRow(member, dossier, acceptedByName, charities, asOf) })
      } catch {
        // En cas d'erreur, exporter quand même avec les données du membre
        entries.push({ member, row: this.buildRow(member, null, '', charities, asOf) })
      }
    }

    return entries
  }

  /**
   * Convertit des lignes en CSV
   */
  toCSV(rows: ExportRow[]): string {
    if (!rows.length) return ''
    const headers = Object.keys(rows[0])
    
    // Ajouter le BOM UTF-8 pour Excel
    const BOM = '\uFEFF'
    
    const escape = (val: any): string => {
      if (val == null) return ''
      const s = String(val).replace(/"/g, '""')
      return s.includes(';') || s.includes('\n') || s.includes('"') ? `"${s}"` : s
    }
    
    const lines = [headers.join(';')]
    for (const row of rows) {
      lines.push(headers.map((h) => escape(row[h])).join(';'))
    }
    
    return BOM + lines.join('\r\n')
  }

  /**
   * Exporte les membres en CSV
   */
  async exportMembersToCsv(options: ExportMembersOptions): Promise<Blob> {
    const rows = await this.buildExportRows(options)
    const csv = this.toCSV(rows)
    return new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  }

  /**
   * Exporte les membres en Excel
   */
  async exportMembersToExcel(options: ExportMembersOptions): Promise<void> {
    const XLSXModule = await import('xlsx')
    const XLSX = XLSXModule.default || XLSXModule
    const rows = await this.buildExportRows(options)
    
    const worksheet = XLSX.utils.json_to_sheet(rows)
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Membres')
    
    const filename = `export_membres_${new Date().toISOString().slice(0, 10)}.xlsx`
    XLSX.writeFile(workbook, filename)
  }

  /**
   * Exporte les membres en PDF
   */
  async exportMembersToPdf(options: ExportMembersOptions): Promise<void> {
    const { createBrandedListPdf, loadBrandLogo } = await import('@/lib/pdf/brand-pdf')
    const [entries, logo] = await Promise.all([this.buildExportEntries(options), loadBrandLogo()])
    const members = entries.map((entry) => entry.member)
    const withVehicleCount = members.filter((member) => Boolean(member.hasCar)).length
    const validSubscriptionCount = members.filter((member) => Boolean(member.isSubscriptionValid)).length

    // Mêmes colonnes et mêmes valeurs que la liste de référence du CSV/Excel.
    const headers = [
      'Nom',
      'Prénom',
      'Téléphones',
      'Sexe',
      'Type de membre',
      'Début adhésion',
      'Durée',
      'Date de naissance',
      'Charité 1',
      'Charité 2',
      'Voiture',
    ]

    const doc = await createBrandedListPdf({
      title: 'Liste des Membres',
      lines: [
        `Période: ${this.formatDate(options.dateStart)} au ${this.formatDate(options.dateEnd)}`,
        `Filtre: ${this.getVehicleFilterLabel(options.vehicleFilter)} • Tri: ${options.sortOrder}`,
      ],
      logo,
      fontSize: 7,
      cards: [
        { label: 'Total membres', value: `${members.length}`, tone: 'info' },
        { label: 'Abonnements valides', value: `${validSubscriptionCount}`, tone: 'success' },
        { label: 'Avec véhicule', value: `${withVehicleCount}`, tone: 'warning' },
        { label: 'Sans véhicule', value: `${members.length - withVehicleCount}`, tone: 'danger' },
      ],
      emptyMessage: 'Aucun membre à exporter avec les critères actuels.',
      headers,
      rows: entries.map(({ row }) =>
        headers.map((header) => {
          const value = String(row[header] ?? '').trim()
          if (header === 'Téléphones') return value.split(' | ').join('\n') || '-'
          return value || '-'
        }),
      ),
      columnStyles: {
        0: { cellWidth: 30 },
        1: { cellWidth: 30 },
        2: { cellWidth: 30 },
        3: { cellWidth: 14, halign: 'center' },
        4: { cellWidth: 22 },
        5: { cellWidth: 20, halign: 'center' },
        6: { cellWidth: 20, halign: 'center' },
        7: { cellWidth: 20, halign: 'center' },
        8: { cellWidth: 35 },
        9: { cellWidth: 35 },
        10: { cellWidth: 13, halign: 'center' },
      },
      cellTone: (rowIndex, columnIndex) => {
        const member = members[rowIndex]
        if (!member) return undefined
        if (columnIndex === 4) {
          if (member.membershipType === 'adherant') return 'info'
          if (member.membershipType === 'bienfaiteur') return 'warning'
          return 'success'
        }
        if (columnIndex === 10) return member.hasCar ? 'success' : 'danger'
        return undefined
      },
    })

    doc.save(`export_membres_${format(new Date(), 'yyyy-MM-dd', { locale: fr })}.pdf`)
  }

  /**
   * Exporte les membres selon le format choisi
   */
  async exportMembers(options: ExportMembersOptions): Promise<Blob | void> {
    switch (options.format) {
      case 'csv':
        return this.exportMembersToCsv(options)
      case 'excel':
        return this.exportMembersToExcel(options)
      case 'pdf':
        return this.exportMembersToPdf(options)
      default:
        throw new Error(`Format d'export non supporté: ${options.format}`)
    }
  }
}
