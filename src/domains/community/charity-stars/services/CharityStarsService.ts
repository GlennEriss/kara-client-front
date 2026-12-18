/**
 * Lecture et ajustement des étoiles de charité d'un membre.
 *
 * Les étoiles acquises sont maintenues par la Cloud Function
 * `syncMemberCharitySummary` ; ce service ne les écrit jamais. Il ne touche qu'à
 * `starDeductions` et au registre `star-adjustments`, ce que les règles
 * Firestore imposent également.
 */

import { firebaseCollectionNames } from '@/constantes/firebase-collection-names'
import {
  addDoc,
  arrayUnion,
  collection,
  db,
  doc,
  documentId,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
} from '@/firebase/firestore'
import {
  computeCharityStars,
  type CharityStarAdjustment,
  type MemberCharityStars,
} from '../entities/charity-stars.types'
const createCharityStarsServiceDefaults = {addDoc,arrayUnion,collection,db,doc,documentId,getDoc,getDocs,orderBy,query,serverTimestamp,Timestamp,updateDoc,where};
export function createCharityStarsService(overrides: Partial<typeof createCharityStarsServiceDefaults> = {}) {
const {addDoc,arrayUnion,collection,db,doc,documentId,getDoc,getDocs,orderBy,query,serverTimestamp,Timestamp,updateDoc,where} = {...createCharityStarsServiceDefaults,...overrides};


const SUMMARY_COLLECTION = firebaseCollectionNames.memberCharitySummary
const ADJUSTMENTS_SUBCOLLECTION = 'star-adjustments'
const CHARITY_EVENTS_COLLECTION = 'charity-events'

/** Firestore limite `in` à 30 valeurs par requête. */
const IN_QUERY_CHUNK_SIZE = 30

function toDate(value: unknown): Date {
  if (value instanceof Date) return value
  if (value && typeof (value as { toDate?: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate()
  }
  const parsed = new Date(value as string | number)
  return Number.isNaN(parsed.getTime()) ? new Date(0) : parsed
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

class CharityStarsService {
  private static instance: CharityStarsService

  static getInstance(): CharityStarsService {
    if (!CharityStarsService.instance) {
      CharityStarsService.instance = new CharityStarsService()
    }
    return CharityStarsService.instance
  }

  /** Solde d'un membre. Un membre sans résumé a zéro étoile, pas d'erreur. */
  async getMemberStars(memberId: string): Promise<MemberCharityStars> {
    const snap = await getDoc(doc(db, SUMMARY_COLLECTION, memberId))
    if (!snap.exists()) return computeCharityStars({ memberId })

    const data = snap.data()
    return computeCharityStars({
      memberId,
      starredEvents: data?.starredEvents,
      deductions: data?.starDeductions,
    })
  }

  /**
   * Soldes de plusieurs membres, pour les listes. Une seule requête par lot de
   * 30 identifiants au lieu d'une lecture par ligne affichée.
   */
  async getMemberStarsMany(memberIds: string[]): Promise<Map<string, MemberCharityStars>> {
    const result = new Map<string, MemberCharityStars>()
    const uniqueIds = Array.from(new Set(memberIds.filter(Boolean)))
    if (uniqueIds.length === 0) return result

    // Les membres sans document de résumé n'apparaissent pas dans la réponse :
    // on les initialise à zéro pour que l'appelant ait toujours une entrée.
    uniqueIds.forEach((id) => result.set(id, computeCharityStars({ memberId: id })))

    const batches = chunk(uniqueIds, IN_QUERY_CHUNK_SIZE)
    const snapshots = await Promise.all(
      batches.map((ids) =>
        getDocs(query(collection(db, SUMMARY_COLLECTION), where(documentId(), 'in', ids)))
      )
    )

    for (const snapshot of snapshots) {
      for (const docSnap of snapshot.docs) {
        const data = docSnap.data()
        result.set(
          docSnap.id,
          computeCharityStars({
            memberId: docSnap.id,
            starredEvents: data?.starredEvents,
            deductions: data?.starDeductions,
          })
        )
      }
    }

    return result
  }

  /**
   * Membres qui ont au moins une étoile aujourd'hui, avec leur solde. Lit tous
   * les résumés : seuls les membres ayant déjà donné en ont un, et le solde se
   * recalcule à la lecture (une étoile expire sans écriture).
   */
  async getStarredMembers(now: Date = new Date()): Promise<Map<string, number>> {
    const snapshot = await getDocs(collection(db, SUMMARY_COLLECTION))
    const result = new Map<string, number>()
    for (const docSnap of snapshot.docs) {
      const data = docSnap.data()
      const { stars } = computeCharityStars({
        memberId: docSnap.id,
        starredEvents: data?.starredEvents,
        deductions: data?.starDeductions,
        now,
      })
      if (stars > 0) result.set(docSnap.id, stars)
    }
    return result
  }

  /**
   * Œuvres de charité soutenues par plusieurs membres, de la plus récente à la
   * plus ancienne, avec leur titre.
   *
   * Contrairement aux étoiles, aucune fenêtre de six ans : toutes les
   * participations du résumé sont rendues. `participatedAt` est la date du
   * premier don confirmé du membre à cette œuvre (participation directe, pas
   * via un groupe), telle que tenue par `syncMemberCharitySummary`.
   */
  async getSupportedEventsMany(
    memberIds: string[]
  ): Promise<Map<string, Array<{ eventId: string; title: string; participatedAt: Date }>>> {
    const result = new Map<string, Array<{ eventId: string; title: string; participatedAt: Date }>>()
    const uniqueIds = Array.from(new Set(memberIds.filter(Boolean)))
    if (uniqueIds.length === 0) return result

    const summaries = await Promise.all(
      chunk(uniqueIds, IN_QUERY_CHUNK_SIZE).map((ids) =>
        getDocs(query(collection(db, SUMMARY_COLLECTION), where(documentId(), 'in', ids)))
      )
    )

    const raw = new Map<string, Array<{ eventId: string; participatedAt: Date }>>()
    const eventIds = new Set<string>()
    for (const snapshot of summaries) {
      for (const docSnap of snapshot.docs) {
        const entries: Array<{ eventId: string; participatedAt: Date }> = []
        for (const entry of (docSnap.data()?.starredEvents ?? []) as Array<{ eventId?: unknown; earnedAt?: unknown }>) {
          const eventId = typeof entry?.eventId === 'string' ? entry.eventId : ''
          const participatedAt = entry?.earnedAt ? toDate(entry.earnedAt) : null
          if (!eventId || !participatedAt || participatedAt.getTime() === 0) continue
          entries.push({ eventId, participatedAt })
          eventIds.add(eventId)
        }
        if (entries.length > 0) raw.set(docSnap.id, entries)
      }
    }
    if (raw.size === 0) return result

    const titles = new Map<string, string>()
    const events = await Promise.all(
      chunk(Array.from(eventIds), IN_QUERY_CHUNK_SIZE).map((ids) =>
        getDocs(query(collection(db, CHARITY_EVENTS_COLLECTION), where(documentId(), 'in', ids)))
      )
    )
    for (const snapshot of events) {
      for (const docSnap of snapshot.docs) {
        const title = docSnap.data()?.title
        if (typeof title === 'string' && title.trim()) titles.set(docSnap.id, title.trim())
      }
    }

    for (const [memberId, entries] of raw) {
      result.set(
        memberId,
        entries
          .map((entry) => ({ ...entry, title: titles.get(entry.eventId) ?? 'Œuvre supprimée' }))
          .sort((a, b) => b.participatedAt.getTime() - a.participatedAt.getTime())
      )
    }
    return result
  }

  /**
   * Identifiants des dernières œuvres organisées, de la plus récente à la plus
   * ancienne : déjà commencées (en cours, clôturées ou archivées), ni brouillon
   * ni à venir. Lit toutes les œuvres (peu nombreuses) et trie ici, sans index.
   */
  async getLatestOrganizedEventIds(count = 2, now: Date = new Date()): Promise<string[]> {
    const snapshot = await getDocs(collection(db, CHARITY_EVENTS_COLLECTION))
    return snapshot.docs
      .map((docSnap) => {
        const data = docSnap.data()
        const startDate = data?.startDate ? toDate(data.startDate) : null
        return { id: docSnap.id, status: data?.status as string | undefined, startDate }
      })
      .filter(
        (event): event is { id: string; status: string | undefined; startDate: Date } =>
          !!event.startDate &&
          event.startDate.getTime() > 0 &&
          event.startDate.getTime() <= now.getTime() &&
          event.status !== 'draft' &&
          event.status !== 'upcoming',
      )
      .sort((a, b) => b.startDate.getTime() - a.startDate.getTime())
      .slice(0, count)
      .map((event) => event.id)
  }

  /** Historique des retraits, du plus récent au plus ancien. */
  async listAdjustments(memberId: string): Promise<CharityStarAdjustment[]> {
    const ref = collection(db, SUMMARY_COLLECTION, memberId, ADJUSTMENTS_SUBCOLLECTION)
    const snapshot = await getDocs(query(ref, orderBy('createdAt', 'desc')))

    return snapshot.docs.map((docSnap) => {
      const data = docSnap.data()
      return {
        id: docSnap.id,
        memberId,
        delta: Number(data?.delta ?? 0),
        reason: String(data?.reason ?? ''),
        createdAt: toDate(data?.createdAt),
        createdBy: String(data?.createdBy ?? ''),
        createdByName: data?.createdByName ?? undefined,
      }
    })
  }

  /**
   * Retranche une étoile : trace la décision puis enregistre sa date.
   *
   * Le registre est écrit en premier — si l'incrément échoue, il reste une trace
   * exploitable ; l'ordre inverse amputerait le solde sans motif consultable.
   */
  async deductStar(params: {
    memberId: string
    reason: string
    adminId: string
    adminName?: string
  }): Promise<void> {
    const reason = params.reason.trim()
    if (reason.length < 10) {
      throw new Error('Le motif du retrait doit contenir au moins 10 caractères')
    }

    const current = await this.getMemberStars(params.memberId)
    if (current.stars <= 0) {
      throw new Error('Ce membre n’a aucune étoile à retrancher')
    }

    await addDoc(collection(db, SUMMARY_COLLECTION, params.memberId, ADJUSTMENTS_SUBCOLLECTION), {
      delta: -1,
      reason,
      createdAt: serverTimestamp(),
      createdBy: params.adminId,
      ...(params.adminName ? { createdByName: params.adminName } : {}),
    })

    // Une date, pas un compteur : le retrait suit la même fenêtre de six ans
    // que l'étoile qu'il vise. `arrayUnion` évite d'écraser les retraits
    // concurrents d'un autre admin.
    await updateDoc(doc(db, SUMMARY_COLLECTION, params.memberId), {
      starDeductions: arrayUnion(Timestamp.fromDate(new Date())),
    })
  }
}
return {CharityStarsService};
}
export const {CharityStarsService} = createCharityStarsService();
export type CharityStarsService = InstanceType<ReturnType<typeof createCharityStarsService>['CharityStarsService']>;
