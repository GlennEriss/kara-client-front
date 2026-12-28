/**
 * Service de domaine pour l'export des membres
 * 
 * Centralise la logique d'export CSV, Excel et PDF
 */

import { gabonDateISO } from '@/utils/gabon-date'
import { MEMBERSHIP_TYPE_LABELS, type UserFilters } from '@/types/types'
import type { BrandLogo, BrandTone } from '@/lib/pdf/brand-pdf'
import type { MemberWithSubscription } from '@/db/member.db'
import { MembersRepositoryV2 } from '../repositories/MembersRepositoryV2'
import { getMembershipRequestById } from '@/db/membership.db'
import { getUserById } from '@/db/user.db'
import { getNationalityName } from '@/constantes/nationality'
import { CharityStarsService } from '@/domains/community/charity-stars/services/CharityStarsService'
import {
  isSubscriptionExpiringSoon,
  matchesMembersSituation,
  MEMBERS_SITUATION_LABELS,
  subscriptionSituation,
  type MembersSituation,
} from './MembershipsListService'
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
  /**
   * Période d'adhésion (date affichée dans la colonne « Début adhésion »).
   * Absente : toutes les dates, y compris les membres sans date d'adhésion.
   */
  dateStart?: Date | null
  dateEnd?: Date | null
  vehicleFilter: VehicleFilter
  /**
   * Liste choisie dans « Autres listes » (abonnement, étoiles, désactivés).
   * Ces critères ne sont pas des champs Firestore : ils s'appliquent ici, sur
   * chaque membre chargé, avant la limite de quantité.
   */
  situation?: MembersSituation
}

export interface ExportRow {
  [key: string]: string | number
}

/** Œuvre de charité soutenue par un membre (la plus récente en premier). */
export interface SupportedCharity {
  eventId?: string
  title: string
  participatedAt: Date
}

/** Dossiers lus en parallèle pendant l'export (au lieu d'un aller-retour Firestore après l'autre). */
const DOSSIER_READ_CONCURRENCY = 20

/** Applique `fn` à chaque élément, `concurrency` à la fois, en gardant l'ordre. */
async function mapWithConcurrency<T, R>(items: T[], concurrency: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await fn(items[index])
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker))
  return results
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
   * Date d'adhésion d'un membre, celle de la colonne « Début adhésion ».
   * Pour un membre IMPORTÉ, createdAt = date de l'import (≈ aujourd'hui) : on
   * prend la DATE INSCRIPTION (début d'abonnement), vide s'il n'a pas d'abonnement.
   */
  private adhesionDate(member: MemberWithSubscription | null | undefined): unknown {
    const isMigrated = Boolean((member as { migrationSource?: string } | null | undefined)?.migrationSource)
    return isMigrated ? (member?.lastSubscription?.dateStart ?? null) : member?.createdAt
  }

  /**
   * Première adhésion : le début du plus ancien abonnement. Pour un membre
   * inscrit dans l'app sans abonnement daté, la création de son compte. Jamais
   * après « Début adhésion ». Vide si aucune date n'est connue.
   */
  private firstAdhesionDate(member: MemberWithSubscription | null | undefined): Date | null {
    const candidates = [
      this.normalizeDate(member?.firstSubscriptionStart),
      this.normalizeDate(this.adhesionDate(member)),
    ].filter((date): date is Date => !!date)
    if (candidates.length === 0) return null
    return candidates.reduce((earliest, date) => (date.getTime() < earliest.getTime() ? date : earliest))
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

  /**
   * « Oui » si le membre a soutenu l'œuvre donnée, « Non » sinon. Vide si
   * l'œuvre n'existe pas (moins de deux œuvres organisées) ou si une lecture a échoué.
   */
  private formatCharity(charities: SupportedCharity[] | null, eventId: string | undefined): string {
    if (charities === null || !eventId) return ''
    return charities.some((charity) => charity.eventId === eventId) ? 'Oui' : 'Non'
  }

  /**
   * État de l'abonnement à la date de l'export, avec la même règle que les
   * listes de la page des membres : Valide, Expire bientôt (30 jours), Expiré, Aucun.
   */
  private formatSubscriptionStatus(member: MemberWithSubscription | null | undefined, asOf: Date): string {
    if (!member) return ''
    if (isSubscriptionExpiringSoon(member, asOf)) return 'Expire bientôt'
    const situation = subscriptionSituation(member)
    return situation === 'valid' ? 'Valide' : situation === 'expired' ? 'Expiré' : 'Aucun'
  }

  /** Les deux dernières œuvres organisées ; `null` si la lecture échoue. */
  private async fetchLatestCharityEventIds(): Promise<string[] | null> {
    try {
      return await CharityStarsService.getInstance().getLatestOrganizedEventIds(2)
    } catch {
      return null
    }
  }

  /**
   * Œuvres soutenues par membre. Une lecture qui échoue ne doit pas bloquer
   * l'export : les colonnes Charité restent alors vides (`null`), plutôt que « Non ».
   */
  private async fetchSupportedCharities(
    members: MemberWithSubscription[],
  ): Promise<Map<string, SupportedCharity[]> | null> {
    try {
      return await CharityStarsService.getInstance().getSupportedEventsMany(
        members.map((member) => member.id).filter(Boolean) as string[],
      )
    } catch {
      return null
    }
  }

  /**
   * Récupère les membres à exporter avec pagination et filtres
   */
  async fetchMembersForExport(options: ExportMembersOptions): Promise<MemberWithSubscription[]> {
    const { filters, dateStart, dateEnd, quantityMode, quantity, vehicleFilter } = options
    const situation = options.situation ?? 'all'
    const starred = situation === 'avec-etoiles' ? await CharityStarsService.getInstance().getStarredMembers() : undefined
    const now = new Date()

    // Construire les filtres de base avec filtre véhicule
    const baseFilters: UserFilters = {
      ...filters,
      ...(vehicleFilter === 'all' ? {} : { hasCar: vehicleFilter === 'with' }),
    }

    const targetCount = quantityMode === 'all' ? Infinity : Math.max(0, quantity || 0)
    // Gros paquets : la pagination par page relit les paquets précédents et
    // recompte le total à chaque appel. 500 membres tiennent en une lecture.
    const pageSize = 500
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

      // Filtrer par liste choisie puis par période d'adhésion côté client.
      // La période porte sur la date de la colonne « Début adhésion » (pas sur
      // createdAt, qui vaut la date d'import pour les membres importés).
      const filtered = batch.filter((m) => {
        if (!matchesMembersSituation(m, situation, starred, now)) return false
        if (!dateStart || !dateEnd) return true
        const adheredAt = this.normalizeDate(this.adhesionDate(m))
        return !!adheredAt && this.isWithinRange(adheredAt, dateStart, dateEnd)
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
    charities: SupportedCharity[] | null = [],
    asOf: Date = new Date(),
    /** « Charité 1 » = dernière œuvre organisée, « Charité 2 » = l'avant-dernière. */
    latestCharityEventIds: string[] | null = [],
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
    const adheredAt = this.adhesionDate(member)

    const hasCar = identity.hasCar ?? member?.hasCar
    const membershipType = member?.membershipType

    return {
      // Colonnes de la liste de référence, dans son ordre.
      'Nom': identity.lastName ?? member?.lastName ?? '',
      'Prénom': identity.firstName ?? member?.firstName ?? '',
      'Téléphones': contacts,
      'Sexe': this.formatGender(identity.gender ?? member?.gender),
      'Type de membre': membershipType ? MEMBERSHIP_TYPE_LABELS[membershipType] || membershipType : '',
      'Première adhésion': this.formatDay(this.firstAdhesionDate(member)),
      'Début adhésion': this.formatDay(adheredAt),
      'Durée': this.formatSeniority(adheredAt, asOf),
      'Abonnement': this.formatSubscriptionStatus(member, asOf),
      "Fin d'abonnement": this.formatDay(member?.lastSubscription?.dateEnd),
      'Date de naissance': this.formatDay(identity.birthDate ?? member?.birthDate),
      'Charité 1': this.formatCharity(latestCharityEventIds ? charities : null, latestCharityEventIds?.[0]),
      'Charité 2': this.formatCharity(latestCharityEventIds ? charities : null, latestCharityEventIds?.[1]),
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
    const [charitiesByMember, latestCharityEventIds] = await Promise.all([
      this.fetchSupportedCharities(members),
      this.fetchLatestCharityEventIds(),
    ])

    // « Accepté par » : résolution de l'ID admin → « Prénom Nom ». Le cache garde
    // la promesse : les lectures parallèles d'un même admin ne partent qu'une fois.
    const adminNameCache = new Map<string, Promise<string>>()
    const resolveAdminName = (id?: string | null): Promise<string> => {
      if (!id) return Promise.resolve('')
      const cached = adminNameCache.get(id)
      if (cached) return cached
      const pending = readAdminName(id)
      adminNameCache.set(id, pending)
      return pending
    }
    const readAdminName = async (id: string): Promise<string> => {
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
      return name
    }

    // Un dossier par membre : lus DOSSIER_READ_CONCURRENCY à la fois, dans l'ordre.
    const rows = await mapWithConcurrency(members, DOSSIER_READ_CONCURRENCY, async (member) => {
      const charities = charitiesByMember ? charitiesByMember.get(member.id) ?? [] : null
      try {
        const dossierId = (member as any).dossier
        const dossier = dossierId ? await getMembershipRequestById(dossierId) : null
        const acceptedByName = await resolveAdminName(
          dossier?.processedBy || dossier?.approvedBy,
        )
        return this.buildRow(member, dossier, acceptedByName, charities, asOf, latestCharityEventIds)
      } catch {
        // En cas d'erreur, exporter quand même avec les données du membre
        return this.buildRow(member, null, '', charities, asOf, latestCharityEventIds)
      }
    })
    members.forEach((member, index) => entries.push({ member, row: rows[index] }))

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
    
    const filename = `export_membres_${gabonDateISO()}.xlsx`
    XLSX.writeFile(workbook, filename)
  }

  /**
   * Exporte les membres en PDF
   */
  async exportMembersToPdf(options: ExportMembersOptions): Promise<void> {
    const { loadBrandLogo } = await import('@/lib/pdf/brand-pdf')
    const [entries, logo] = await Promise.all([this.buildExportEntries(options), loadBrandLogo()])
    const doc = await this.buildMembersPdf(entries, options, logo)
    doc.save(`export_membres_${format(new Date(), 'yyyy-MM-dd', { locale: fr })}.pdf`)
  }

  /**
   * PDF de la liste des membres. Le PDF ne peut pas porter toutes les colonnes
   * du CSV/Excel : il garde celles de la liste de référence, avec des en-têtes
   * courts et l'abonnement (état + date de fin) dans une seule cellule. Les
   * colonnes sont repérées par leur nom, pas par leur position.
   */
  async buildMembersPdf(
    entries: ExportEntry[],
    options: ExportMembersOptions,
    logo: BrandLogo | null = null,
  ) {
    const { createBrandedListPdf } = await import('@/lib/pdf/brand-pdf')
    const members = entries.map((entry) => entry.member)
    const withVehicleCount = members.filter((member) => Boolean(member.hasCar)).length
    const validSubscriptionCount = members.filter((member) => Boolean(member.isSubscriptionValid)).length

    const text = (row: ExportRow, key: string) => String(row[key] ?? '').trim()
    const SUBSCRIPTION_TONES: Record<string, BrandTone> = {
      Valide: 'success',
      'Expire bientôt': 'warning',
      Expiré: 'danger',
    }
    const columns: Array<{
      header: string
      width: number
      center?: boolean
      value: (row: ExportRow) => string
      tone?: (member: MemberWithSubscription, row: ExportRow) => BrandTone | undefined
    }> = [
      { header: 'Nom', width: 30, value: (row) => text(row, 'Nom') },
      { header: 'Prénom', width: 30, value: (row) => text(row, 'Prénom') },
      { header: 'Téléphones', width: 25, value: (row) => text(row, 'Téléphones').split(' | ').join('\n') },
      { header: 'Sexe', width: 16, center: true, value: (row) => text(row, 'Sexe') },
      {
        header: 'Type',
        width: 22,
        value: (row) => text(row, 'Type de membre'),
        tone: (member) =>
          member.membershipType === 'adherant' ? 'info' : member.membershipType === 'bienfaiteur' ? 'warning' : 'success',
      },
      { header: '1re adhésion', width: 19, center: true, value: (row) => text(row, 'Première adhésion') },
      { header: 'Début adhésion', width: 19, center: true, value: (row) => text(row, 'Début adhésion') },
      { header: 'Durée', width: 18, center: true, value: (row) => text(row, 'Durée') },
      {
        header: 'Abonnement',
        width: 25,
        center: true,
        value: (row) => {
          const end = text(row, "Fin d'abonnement")
          return end ? `${text(row, 'Abonnement')}\nau ${end}` : text(row, 'Abonnement')
        },
        tone: (_member, row) => SUBSCRIPTION_TONES[text(row, 'Abonnement')],
      },
      { header: 'Naissance', width: 18, center: true, value: (row) => text(row, 'Date de naissance') },
      { header: 'Charité 1', width: 15, center: true, value: (row) => text(row, 'Charité 1') },
      { header: 'Charité 2', width: 15, center: true, value: (row) => text(row, 'Charité 2') },
      {
        header: 'Voiture',
        width: 14,
        center: true,
        value: (row) => text(row, 'Voiture'),
        tone: (member) => (member.hasCar ? 'success' : 'danger'),
      },
    ]

    const period =
      options.dateStart && options.dateEnd
        ? `Adhésion du ${this.formatDate(options.dateStart)} au ${this.formatDate(options.dateEnd)}`
        : 'Adhésion : toutes les dates'
    const list = options.situation && options.situation !== 'all' ? ` • Liste : ${MEMBERS_SITUATION_LABELS[options.situation]}` : ''

    return createBrandedListPdf({
      title: 'Liste des Membres',
      // Deux lignes au plus sous le titre.
      lines: [`${period}${list}`, `Véhicule : ${this.getVehicleFilterLabel(options.vehicleFilter)} • Tri : ${options.sortOrder}`],
      logo,
      fontSize: 7,
      cards: [
        { label: 'Total membres', value: `${members.length}`, tone: 'info' },
        { label: 'Abonnements valides', value: `${validSubscriptionCount}`, tone: 'success' },
        { label: 'Avec véhicule', value: `${withVehicleCount}`, tone: 'warning' },
        { label: 'Sans véhicule', value: `${members.length - withVehicleCount}`, tone: 'danger' },
      ],
      emptyMessage: 'Aucun membre à exporter avec les critères actuels.',
      headers: columns.map((column) => column.header),
      rows: entries.map(({ row }) => columns.map((column) => column.value(row) || '-')),
      columnStyles: Object.fromEntries(
        columns.map((column, index) => [index, { cellWidth: column.width, ...(column.center ? { halign: 'center' } : {}) }]),
      ),
      cellTone: (rowIndex, columnIndex) => {
        const entry = entries[rowIndex]
        const column = columns[columnIndex]
        return entry && column?.tone ? column.tone(entry.member, entry.row) : undefined
      },
    })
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
