import type { UserFilters } from '@/types/types'
import type { MemberWithSubscription, PaginatedMembers } from '@/db/member.db'

export type MembersTab =
  | 'all'
  | 'adherents'
  | 'bienfaiteurs'
  | 'sympathisants'
  | 'abonnement-valide'
  | 'expire-bientot'
  | 'abonnement-expire'
  | 'sans-abonnement'
  | 'avec-etoiles'
  | 'desactives'
  | 'anniversaires'

/** Onglets affichés dans la liste des membres, dans l'ordre. */
export const MEMBERS_TABS: readonly MembersTab[] = [
  'all',
  'adherents',
  'bienfaiteurs',
  'sympathisants',
  'abonnement-valide',
  'expire-bientot',
  'abonnement-expire',
  'sans-abonnement',
  'avec-etoiles',
  'desactives',
]

/** Onglet lu dans l'URL : un onglet inconnu ou retiré revient à « Tous ». */
export function parseMembersTab(value: string | null | undefined): MembersTab {
  return value && (MEMBERS_TABS as readonly string[]).includes(value) ? (value as MembersTab) : 'all'
}

/** Onglets dont le critère se calcule depuis les abonnements (absent de Firestore). */
export type SubscriptionTab = 'abonnement-valide' | 'expire-bientot' | 'abonnement-expire' | 'sans-abonnement'

export function isSubscriptionTab(tab?: MembersTab | null): tab is SubscriptionTab {
  return tab === 'abonnement-valide' || tab === 'expire-bientot' || tab === 'abonnement-expire' || tab === 'sans-abonnement'
}

/** Fenêtre de l'onglet « Expire bientôt ». */
export const EXPIRING_SOON_DAYS = 30

function toDate(value: unknown): Date | null {
  if (!value) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (typeof (value as { toDate?: unknown }).toDate === 'function') return (value as { toDate: () => Date }).toDate()
  const date = new Date(value as string)
  return Number.isNaN(date.getTime()) ? null : date
}

/**
 * Situation d'abonnement d'un membre :
 * - `valid` : abonnement en cours (« Expire bientôt » en est un sous-cas) ;
 * - `expired` : a eu un abonnement, terminé ;
 * - `none` : n'a jamais eu d'abonnement.
 */
export function subscriptionSituation(member: MemberWithSubscription): 'valid' | 'expired' | 'none' {
  if (member.isSubscriptionValid) return 'valid'
  return member.lastSubscription ? 'expired' : 'none'
}

/** Abonnement valide qui se termine dans les `EXPIRING_SOON_DAYS` prochains jours. */
export function isSubscriptionExpiringSoon(member: MemberWithSubscription, now = new Date()): boolean {
  if (!member.isSubscriptionValid) return false
  const end = toDate(member.lastSubscription?.dateEnd)
  if (!end) return false
  const limit = new Date(now)
  limit.setDate(limit.getDate() + EXPIRING_SOON_DAYS)
  return end.getTime() >= now.getTime() && end.getTime() <= limit.getTime()
}

/** Le membre appartient-il à l'onglet d'abonnement donné ? */
export function matchesSubscriptionTab(member: MemberWithSubscription, tab: SubscriptionTab, now = new Date()): boolean {
  switch (tab) {
    case 'abonnement-valide':
      return subscriptionSituation(member) === 'valid'
    case 'expire-bientot':
      return isSubscriptionExpiringSoon(member, now)
    case 'abonnement-expire':
      return subscriptionSituation(member) === 'expired'
    case 'sans-abonnement':
      return subscriptionSituation(member) === 'none'
  }
}

/**
 * La liste des membres se filtre sur deux axes qui se combinent :
 * - le type de membre (onglets) ;
 * - la situation (pastilles) : abonnement, étoiles de charité, compte désactivé.
 */
export type MembersTypeTab = 'all' | 'adherents' | 'bienfaiteurs' | 'sympathisants'
export const MEMBERS_TYPE_TABS: readonly MembersTypeTab[] = ['all', 'adherents', 'bienfaiteurs', 'sympathisants']

export type MembersSituation = 'all' | SubscriptionTab | 'avec-etoiles' | 'desactives'
export const MEMBERS_SITUATIONS: readonly MembersSituation[] = [
  'all',
  'abonnement-valide',
  'expire-bientot',
  'abonnement-expire',
  'sans-abonnement',
  'avec-etoiles',
  'desactives',
]

/** Libellés des listes « Autres listes », pour l'export et les récapitulatifs. */
export const MEMBERS_SITUATION_LABELS: Record<MembersSituation, string> = {
  all: 'Tous les membres',
  'abonnement-valide': 'Abonnement valide',
  'expire-bientot': 'Abonnement qui expire dans les 30 jours',
  'abonnement-expire': 'Abonnement expiré',
  'sans-abonnement': 'Sans abonnement',
  'avec-etoiles': 'Avec étoiles',
  desactives: 'Comptes désactivés',
}

export function isMembersTypeTab(value?: string | null): value is MembersTypeTab {
  return !!value && (MEMBERS_TYPE_TABS as readonly string[]).includes(value)
}

export function isMembersSituation(value?: string | null): value is MembersSituation {
  return !!value && (MEMBERS_SITUATIONS as readonly string[]).includes(value)
}

/** Type lu dans l'URL (`?tab=`) ; une ancienne situation dans `tab` revient à « Tous ». */
export function parseMembersTypeTab(tab: string | null | undefined): MembersTypeTab {
  return isMembersTypeTab(tab) ? tab : 'all'
}

/**
 * Situation lue dans l'URL (`?situation=`). Les anciens liens la portaient dans
 * `?tab=` (ex. `?tab=abonnement-expire`) : ils restent valables.
 */
export function parseMembersSituation(situation: string | null | undefined, legacyTab?: string | null): MembersSituation {
  if (isMembersSituation(situation)) return situation
  return isMembersSituation(legacyTab) ? legacyTab : 'all'
}

const MEMBERSHIP_TYPE_OF_TAB: Record<Exclude<MembersTypeTab, 'all'>, string> = {
  adherents: 'adherant',
  bienfaiteurs: 'bienfaiteur',
  sympathisants: 'sympathisant',
}

export function matchesMembersTypeTab(member: MemberWithSubscription, tab: MembersTypeTab): boolean {
  return tab === 'all' || member.membershipType === MEMBERSHIP_TYPE_OF_TAB[tab]
}

/** Le membre est-il dans la situation donnée ? `starred` : membres qui ont au moins une étoile. */
export function matchesMembersSituation(
  member: MemberWithSubscription,
  situation: MembersSituation,
  starred: ReadonlyMap<string, number> | undefined,
  now = new Date(),
): boolean {
  if (situation === 'all') return true
  if (situation === 'desactives') return member.isActive === false
  if (situation === 'avec-etoiles') return !!starred?.has(member.id)
  return matchesSubscriptionTab(member, situation, now)
}

export interface MembersTabCounts {
  types: Record<MembersTypeTab, number>
  situations: Record<MembersSituation, number>
  /** `false` tant que les étoiles ne sont pas chargées : la pastille reste sans nombre. */
  starsKnown: boolean
}

/**
 * Nombres affichés sur les onglets et les pastilles, croisés : chaque onglet de
 * type compte les membres de la situation choisie, chaque pastille compte ceux
 * du type choisi.
 */
export function membersTabCounts(
  members: MemberWithSubscription[],
  current: { type: MembersTypeTab; situation: MembersSituation },
  starred: ReadonlyMap<string, number> | undefined,
  now = new Date(),
): MembersTabCounts {
  const types = Object.fromEntries(MEMBERS_TYPE_TABS.map((tab) => [tab, 0])) as Record<MembersTypeTab, number>
  const situations = Object.fromEntries(MEMBERS_SITUATIONS.map((value) => [value, 0])) as Record<MembersSituation, number>
  for (const member of members) {
    if (matchesMembersSituation(member, current.situation, starred, now)) {
      for (const tab of MEMBERS_TYPE_TABS) if (matchesMembersTypeTab(member, tab)) types[tab]++
    }
    if (matchesMembersTypeTab(member, current.type)) {
      for (const value of MEMBERS_SITUATIONS) if (matchesMembersSituation(member, value, starred, now)) situations[value]++
    }
  }
  return { types, situations, starsKnown: !!starred }
}

export interface MembershipStats {
  total: number
  active: number
  expired: number
  noSub: number
  men: number
  women: number
  activePercentage: number
  expiredPercentage: number
  noSubPercentage: number
  menPercentage: number
  womenPercentage: number
}

export class MembershipsListService {
  /**
   * Construit les filtres effectifs à partir des filtres de base + du tab sélectionné.
   * Pour l’instant le mapping est minimal ; il pourra être enrichi progressivement.
   */
  static buildFiltersForTab(baseFilters: UserFilters = {}, tab?: MembersTab): UserFilters {
    if (!tab || tab === 'all') {
      return baseFilters
    }

    const filters: UserFilters = { ...baseFilters }

    switch (tab) {
      case 'adherents':
        filters.membershipType = ['adherant']
        break

      case 'bienfaiteurs':
        filters.membershipType = ['bienfaiteur']
        break

      case 'sympathisants':
        filters.membershipType = ['sympathisant']
        break

      case 'abonnement-valide':
      case 'expire-bientot':
      case 'abonnement-expire':
      case 'sans-abonnement':
        // La situation d'abonnement n'est PAS un champ Firestore : elle est calculée
        // depuis la collection subscriptions. Aucun filtre Firestore ici ; le hook de
        // liste charge tous les membres puis applique `matchesSubscriptionTab`.
        break

      case 'avec-etoiles':
        // Les étoiles vivent dans member-charity-summary et expirent sans écriture :
        // aucun filtre Firestore ici, le hook de liste garde les membres étoilés.
        break

      case 'desactives':
        // Comptes désactivés par un administrateur.
        filters.isActive = false
        break

      case 'anniversaires':
        // Aucun filtre Firestore spécifique pour l’instant : la logique
        // restera côté client (ex: isBirthdayToday) jusqu’au refacto complet.
        break

      default:
        break
    }

    return filters
  }

  /**
   * Calcule les statistiques affichées dans le carrousel à partir des données paginées.
   * Reprend la logique existante de `MembershipList.tsx` pour garder le même rendu.
   */
  static calculateStats(paginated: PaginatedMembers | null): MembershipStats | null {
    if (!paginated) return null

    const membersWithSubscriptions: MemberWithSubscription[] = paginated.data as MemberWithSubscription[]
    const total = paginated.pagination.totalItems

    if (total === 0) {
      return {
        total: 0,
        active: 0,
        expired: 0,
        noSub: 0,
        men: 0,
        women: 0,
        activePercentage: 0,
        expiredPercentage: 0,
        noSubPercentage: 0,
        menPercentage: 0,
        womenPercentage: 0,
      }
    }

    const activeMembers = membersWithSubscriptions.filter((m) => m.isSubscriptionValid).length
    const expiredMembers = membersWithSubscriptions.filter(
      (m) => m.lastSubscription && !m.isSubscriptionValid,
    ).length
    const noSubscription = membersWithSubscriptions.filter((m) => !m.lastSubscription).length

    const men = membersWithSubscriptions.filter((m) => m.gender === 'Homme').length
    const women = membersWithSubscriptions.filter((m) => m.gender === 'Femme').length

    const toPercentage = (value: number) => (total > 0 ? (value / total) * 100 : 0)

    return {
      total,
      active: activeMembers,
      expired: expiredMembers,
      noSub: noSubscription,
      men,
      women,
      activePercentage: toPercentage(activeMembers),
      expiredPercentage: toPercentage(expiredMembers),
      noSubPercentage: toPercentage(noSubscription),
      menPercentage: toPercentage(men),
      womenPercentage: toPercentage(women),
    }
  }
}

