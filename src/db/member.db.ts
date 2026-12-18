import { db } from '@/firebase/firestore'
import { Subscription, User, UserFilters, UserStats } from '@/types/types'
import {
    arrayRemove,
    arrayUnion,
    collection,
    doc,
    DocumentSnapshot,
    getCountFromServer,
    getDoc,
    getDocs,
    limit,
    orderBy,
    query,
    QueryConstraint,
    serverTimestamp,
    startAfter,
    updateDoc,
    where
} from 'firebase/firestore'

/**
 * Interface pour les résultats paginés des membres
 */
export interface PaginatedMembers {
  data: User[]
  pagination: {
    currentPage: number
    totalPages: number
    totalItems: number
    itemsPerPage: number
    hasNextPage: boolean
    hasPrevPage: boolean
    nextCursor: any
    prevCursor: any
  }
}

/**
 * Interface pour un membre avec sa dernière subscription
 */
export interface MemberWithSubscription extends User {
  lastSubscription?: Subscription | null
  isSubscriptionValid?: boolean
  /** Début du plus ancien abonnement (première adhésion), si une date est connue. */
  firstSubscriptionStart?: Date | null
}

/** Garde la plus ancienne des dates connues (les abonnements sans date de début sont ignorés). */
function earliestDate(current: Date | null | undefined, candidate: Date | null | undefined): Date | null {
  if (!candidate) return current ?? null
  if (!current) return candidate
  return candidate.getTime() < current.getTime() ? candidate : current
}
const createMemberDatabaseDefaults = {db,arrayRemove,arrayUnion,collection,doc,getCountFromServer,getDoc,getDocs,limit,orderBy,query,serverTimestamp,startAfter,updateDoc,where};
export function createMemberDatabase(overrides: Partial<typeof createMemberDatabaseDefaults> = {}) {
const {db,arrayRemove,arrayUnion,collection,doc,getCountFromServer,getDoc,getDocs,limit,orderBy,query,serverTimestamp,startAfter,updateDoc,where} = {...createMemberDatabaseDefaults,...overrides};


/**
 * Fonction helper pour convertir les dates Firestore
 */
function convertFirestoreDate(dateField: any): Date | null {
  if (!dateField) return null
  if (dateField.toDate && typeof dateField.toDate === 'function') {
    return dateField.toDate()
  }
  if (dateField instanceof Date) {
    return dateField
  }
  if (typeof dateField === 'string') {
    return new Date(dateField)
  }
  return null
}

/**
 * Compte le nombre de membres rattachés à un groupId
 */
async function countMembersByGroup(groupId: string): Promise<number> {
  try {
    const membersRef = collection(db, 'users')
    const memberRoles = ['Adherant', 'Bienfaiteur', 'Sympathisant']
    const q = query(membersRef, where('roles', 'array-contains-any', memberRoles), where('groupIds', 'array-contains', groupId))
    const snap = await getCountFromServer(q as any)
    return snap.data().count || 0
  } catch (e) {
    console.error('Erreur countMembersByGroup:', e)
    return 0
  }
}

/**
 * Retire un membre d'un groupe en mettant à jour updatedBy et updatedAt
 */
async function removeMemberFromGroup(userId: string, groupId: string, updatedBy: string): Promise<boolean> {
  try {
    const userRef = doc(db, 'users', userId)
    // Récupérer les groupes actuels et retirer le groupe spécifique
    const userDoc = await getDoc(userRef)
    const currentGroupIds = userDoc.data()?.groupIds || []
    const newGroupIds = currentGroupIds.filter((id: string) => id !== groupId)

    await updateDoc(userRef, {
      groupIds: newGroupIds,
      updatedBy,
      updatedAt: serverTimestamp(),
    } as any)
    return true
  } catch (e) {
    console.error('Erreur removeMemberFromGroup:', e)
    return false
  }
}

/**
 * Associe un contrat de Caisse Spéciale à un membre (User) ou un groupe
 */
async function addCaisseContractToEntity(entityId: string, contractId: string, entityType: 'USER' | 'GROUP'): Promise<boolean> {
  try {
    if (entityType === 'USER') {
      const userRef = doc(db, 'users', entityId)
      await updateDoc(userRef, {
        caisseContractIds: arrayUnion(contractId),
        updatedAt: serverTimestamp(),
      } as any)
    } else if (entityType === 'GROUP') {
      const groupRef = doc(db, 'groups', entityId)
      await updateDoc(groupRef, {
        caisseContractIds: arrayUnion(contractId),
        updatedAt: serverTimestamp(),
      } as any)
    }
    return true
  } catch (e) {
    console.error('Erreur addCaisseContractToEntity:', e)
    return false
  }
}

/**
 * Associe un contrat de Caisse Spéciale à un membre (User) - Compatibilité
 */
async function addCaisseContractToUser(userId: string, contractId: string): Promise<boolean> {
  return addCaisseContractToEntity(userId, contractId, 'USER')
}

/**
 * Retire un contrat Caisse Spéciale d'un membre ou d'un groupe (caisseContractIds).
 */
async function removeCaisseContractFromEntity(
  entityId: string,
  contractId: string,
  entityType: 'USER' | 'GROUP'
): Promise<boolean> {
  try {
    if (entityType === 'USER') {
      const userRef = doc(db, 'users', entityId)
      await updateDoc(userRef, {
        caisseContractIds: arrayRemove(contractId),
        updatedAt: serverTimestamp(),
      } as any)
    } else if (entityType === 'GROUP') {
      const groupRef = doc(db, 'groups', entityId)
      await updateDoc(groupRef, {
        caisseContractIds: arrayRemove(contractId),
        updatedAt: serverTimestamp(),
      } as any)
    }
    return true
  } catch (e) {
    console.error('Erreur removeCaisseContractFromEntity:', e)
    return false
  }
}

/**
 * Enrichit une liste de membres avec leur dernier abonnement + sa validité.
 *
 * Optimisation : au lieu d'une requête abonnement PAR membre (N+1), on récupère
 * les abonnements en BATCH via `where('userId', 'in', [...])` par paquets de 10
 * (limite Firestore). Évite aussi le re-getDoc du membre (déjà chargé).
 */
async function enrichWithSubscriptionsBatch(members: User[]): Promise<MemberWithSubscription[]> {
  if (members.length === 0) return []
  const now = new Date()
  const ids = members.map((m) => m.id).filter(Boolean) as string[]

  const subsByUser = new Map<string, Subscription[]>()
  const firstStartByUser = new Map<string, Date | null>()

  // Firestore "in" est limité à 10 valeurs → découper en paquets de 10
  const chunks: string[][] = []
  for (let i = 0; i < ids.length; i += 10) chunks.push(ids.slice(i, i + 10))

  await Promise.all(
    chunks.map(async (chunk) => {
      try {
        const q = query(collection(db, 'subscriptions'), where('userId', 'in', chunk))
        const snap = await getDocs(q)
        snap.docs.forEach((d) => {
          const subData = d.data() as any
          const dateStart = convertFirestoreDate(subData.dateStart) || convertFirestoreDate(subData.startDate)
          const dateEnd = convertFirestoreDate(subData.dateEnd) || convertFirestoreDate(subData.endDate)
          const sub = {
            id: d.id,
            ...subData,
            dateStart: dateStart || new Date(),
            dateEnd: dateEnd || new Date(),
            type: subData.type || subData.membershipType,
            createdAt: convertFirestoreDate(subData.createdAt) || new Date(),
            updatedAt: convertFirestoreDate(subData.updatedAt) || new Date(),
          } as Subscription
          const uid = String(subData.userId)
          firstStartByUser.set(uid, earliestDate(firstStartByUser.get(uid), dateStart))
          const list = subsByUser.get(uid) || []
          list.push(sub)
          subsByUser.set(uid, list)
        })
      } catch (e) {
        console.warn('[enrichWithSubscriptionsBatch] échec d\'un paquet:', e)
      }
    }),
  )

  return members.map((member) => {
    const subs = (subsByUser.get(member.id as string) || []).sort(
      (a, b) => b.dateEnd.getTime() - a.dateEnd.getTime(),
    )
    const lastSubscription = subs[0] || null
    const isSubscriptionValid = lastSubscription ? lastSubscription.dateEnd > now : false
    const firstSubscriptionStart = firstStartByUser.get(member.id as string) ?? null
    return { ...member, lastSubscription, isSubscriptionValid, firstSubscriptionStart } as MemberWithSubscription
  })
}

/**
 * Récupère la liste des membres avec pagination et filtres
 * 
 * Note: Firestore ne supporte pas l'offset natif.
 * Pour la pagination par page, on récupère tous les documents jusqu'à la page demandée
 * et on ne garde que ceux de la page courante.
 * Pour les grands datasets, utiliser la pagination par curseur.
 */
async function getMembers(
  filters: UserFilters = {},
  page: number = 1,
  itemsPerPage: number = 10,
  cursor?: DocumentSnapshot
): Promise<PaginatedMembers> {
  try {
    const membersRef = collection(db, 'users')

    // Construction des contraintes de requête
    const constraints: QueryConstraint[] = []
    
    // Calculer l'offset pour la pagination par page (si pas de curseur)
    const offset = (page - 1) * itemsPerPage

    // Filtrer par rôles (seulement les membres, pas les admins)
    const memberRoles = ['Adherant', 'Bienfaiteur', 'Sympathisant']
    if (filters.roles && filters.roles.length > 0) {
      const filteredRoles = filters.roles.filter(role => memberRoles.includes(role))
      if (filteredRoles.length > 0) {
        constraints.push(where('roles', 'array-contains-any', filteredRoles))
      }
    } else {
      constraints.push(where('roles', 'array-contains-any', memberRoles))
    }

    // Filtrer par type de membership
    if (filters.membershipType && filters.membershipType.length > 0) {
      constraints.push(where('membershipType', 'in', filters.membershipType))
    }

    // Filtrer par nationalité
    if (filters.nationality && filters.nationality.length > 0) {
      constraints.push(where('nationality', 'in', filters.nationality))
    }

    // Filtrer par possession de voiture
    if (filters.hasCar !== undefined) {
      constraints.push(where('hasCar', '==', filters.hasCar))
    }

    // Filtrer par statut actif
    if (filters.isActive !== undefined) {
      constraints.push(where('isActive', '==', filters.isActive))
    }

    // Tri
    const orderField = filters.orderByField || 'createdAt'
    const orderDirection = filters.orderByDirection || 'desc'
    constraints.push(orderBy(orderField, orderDirection))

    // Obtenir le total avec getCountFromServer (mêmes filtres Firestore, sans pagination)
    // Note: Les filtres côté client (searchQuery, adresse, profession) ne sont pas inclus
    // car ils sont appliqués après récupération. Le total sera donc une approximation.
    const countQuery = query(membersRef, ...constraints)
    let totalItems = 0
    try {
      const countSnapshot = await getCountFromServer(countQuery)
      totalItems = countSnapshot.data().count
    } catch (countError) {
      // Si getCountFromServer échoue (index manquant), on utilisera une approximation
      console.warn('⚠️ [getMembers] getCountFromServer failed, using approximation:', countError)
    }

    // Pagination : soit par curseur, soit par offset (page)
    if (cursor) {
      // Pagination par curseur (plus efficace pour navigation séquentielle)
      constraints.push(startAfter(cursor))
      constraints.push(limit(itemsPerPage + 1))
    } else if (page > 1) {
      // Pagination par page : récupérer tous les docs jusqu'à la page demandée
      // Firestore ne supporte pas l'offset natif, donc on doit récupérer plus de documents
      constraints.push(limit(offset + itemsPerPage + 1))
    } else {
      // Page 1 sans curseur
      constraints.push(limit(itemsPerPage + 1))
    }

    const q = query(membersRef, ...constraints)
    const querySnapshot = await getDocs(q)

    // Calculer les documents à traiter en fonction du mode de pagination
    let docsToProcess: typeof querySnapshot.docs
    let hasNextPage: boolean
    
    if (cursor) {
      // Mode curseur : prendre les premiers documents
      docsToProcess = querySnapshot.docs.slice(0, itemsPerPage)
      hasNextPage = querySnapshot.docs.length > itemsPerPage
    } else if (page > 1) {
      // Mode offset : sauter les premiers documents et prendre la page demandée
      docsToProcess = querySnapshot.docs.slice(offset, offset + itemsPerPage)
      hasNextPage = querySnapshot.docs.length > offset + itemsPerPage
    } else {
      // Page 1 : prendre les premiers documents
      docsToProcess = querySnapshot.docs.slice(0, itemsPerPage)
      hasNextPage = querySnapshot.docs.length > itemsPerPage
    }

    // Construire les membres depuis les docs déjà chargés (pas de getDoc redondant)
    // puis enrichir les abonnements en BATCH (userId in [...]) au lieu d'1 requête/membre.
    const baseMembers: User[] = docsToProcess.map((d) => {
      const data = d.data() as User
      return {
        ...data,
        id: d.id,
        createdAt: convertFirestoreDate(data.createdAt) || new Date(),
        updatedAt: convertFirestoreDate(data.updatedAt) || new Date(),
      }
    })
    const members: MemberWithSubscription[] = await enrichWithSubscriptionsBatch(baseMembers)

    // Appliquer les filtres côté client
    let filteredMembers = members

    // Filtre de recherche textuelle (champs optionnels pour certains users)
    if (filters.searchQuery) {
      const searchLower = filters.searchQuery.toLowerCase()
      filteredMembers = filteredMembers.filter(member => {
        const firstName = (member.firstName || '').toLowerCase()
        const lastName = (member.lastName || '').toLowerCase()
        const matricule = (member.matricule || '').toLowerCase()
        const email = (member.email || '').toLowerCase()
        return (
          firstName.includes(searchLower) ||
          lastName.includes(searchLower) ||
          matricule.includes(searchLower) ||
          email.includes(searchLower)
        )
      })
    }

    // Filtres d'adresse
    const normalizeLocation = (value?: string | null) =>
      typeof value === 'string' ? value.trim().toLowerCase() : undefined

    if (filters.province) {
      filteredMembers = filteredMembers.filter(member =>
        normalizeLocation(member.address?.province) === normalizeLocation(filters.province)
      )
    }

    if (filters.city) {
      filteredMembers = filteredMembers.filter(member =>
        normalizeLocation(member.address?.city) === normalizeLocation(filters.city)
      )
    }

    if (filters.arrondissement) {
      filteredMembers = filteredMembers.filter(member => {
        const memberArrondissement = member.address?.arrondissement
        const isMatch =
          normalizeLocation(memberArrondissement) === normalizeLocation(filters.arrondissement)
        if (process.env.NODE_ENV === 'development') {
          console.log(
            '🧭 [getMembers] Arrondissement check:',
            {
              memberId: member.id,
              memberName: `${member.firstName} ${member.lastName}`,
              memberArrondissement,
              filterArrondissement: filters.arrondissement,
              normalizedMemberArrondissement: normalizeLocation(memberArrondissement),
              normalizedFilterArrondissement: normalizeLocation(filters.arrondissement),
              isMatch
            }
          )
        }
        return isMatch
      })
    }

    if (filters.district) {
      filteredMembers = filteredMembers.filter(member => {
        const memberDistrict = member.address?.district
        const isMatch = normalizeLocation(memberDistrict) === normalizeLocation(filters.district)
        if (process.env.NODE_ENV === 'development') {
          console.log(
            '🧭 [getMembers] District check:',
            {
              memberId: member.id,
              memberName: `${member.firstName} ${member.lastName}`,
              memberDistrict,
              filterDistrict: filters.district,
              normalizedMemberDistrict: normalizeLocation(memberDistrict),
              normalizedFilterDistrict: normalizeLocation(filters.district),
              isMatch
            }
          )
        }
        return isMatch
      })
    }

    // Filtres professionnels
    if (filters.companyName) {
      filteredMembers = filteredMembers.filter(member =>
        member.companyName === filters.companyName
      )
    }

    if (filters.profession) {
      filteredMembers = filteredMembers.filter(member =>
        member.profession === filters.profession
      )
    }

    // Log du résultat final en mode debug
    if (process.env.NODE_ENV === 'development') {
      const activeFilters = Object.entries(filters)
        .filter(([key, value]) => {
          if (key === 'page' || key === 'limit' || key === 'orderByField' || key === 'orderByDirection') return false
          if (Array.isArray(value)) return value.length > 0
          return value !== undefined && value !== null
        })
        .map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(', ') : value}`)
        .join(', ')

      console.log(`🎯 [getMembers] Processed ${filteredMembers.length} members${activeFilters ? ` with filters: ${activeFilters}` : ''}`)
      console.log(`📊 [getMembers] Total Firestore: ${totalItems}, Filtered: ${filteredMembers.length}`)
    }

    // Calculer le curseur pour la page suivante
    // Pour le mode offset, utiliser le dernier document de la page courante
    let nextCursor: DocumentSnapshot | null = null
    if (docsToProcess.length > 0) {
      if (cursor) {
        // Mode curseur : utiliser le dernier document récupéré
        nextCursor = querySnapshot.docs[Math.min(itemsPerPage - 1, querySnapshot.docs.length - 1)]
      } else {
        // Mode offset : utiliser le dernier document de la page courante
        const lastDocIndex = offset + docsToProcess.length - 1
        if (lastDocIndex < querySnapshot.docs.length) {
          nextCursor = querySnapshot.docs[lastDocIndex]
        }
      }
    }

    // Si des filtres côté client sont appliqués et qu'on a moins de résultats que prévu,
    // ajuster le totalItems pour refléter la réalité (mais cela reste une approximation)
    let adjustedTotalItems = totalItems
    let adjustedHasNextPage = hasNextPage
    
    if (filters.searchQuery || filters.province || filters.city || filters.arrondissement || 
        filters.district || filters.companyName || filters.profession) {
      // Si on a récupéré tous les résultats (moins que itemsPerPage), utiliser le nombre filtré
      if (filteredMembers.length < itemsPerPage && !hasNextPage) {
        adjustedTotalItems = filteredMembers.length
        adjustedHasNextPage = false
      }
      // Si après filtrage on a exactement itemsPerPage résultats, vérifier si on est vraiment sur la dernière page
      // En calculant le totalPages basé sur les résultats filtrés
      else if (filteredMembers.length === itemsPerPage) {
        // On garde hasNextPage tel quel car on ne peut pas savoir avec certitude sans charger la page suivante
        // Mais on ajustera dans le composant de pagination en vérifiant currentPage vs totalPages
      }
      // Sinon, garder le total Firestore comme approximation
    }

    // Calculer totalPages basé sur le total ajusté
    const totalPages = adjustedTotalItems > 0 ? Math.ceil(adjustedTotalItems / itemsPerPage) : 0
    
    // Corriger hasNextPage : si on est sur la dernière page, il ne peut pas y avoir de page suivante
    if (page >= totalPages) {
      adjustedHasNextPage = false
    }

    return {
      data: filteredMembers,
      pagination: {
        currentPage: page,
        totalPages,
        totalItems: adjustedTotalItems,
        itemsPerPage,
        hasNextPage: adjustedHasNextPage,
        hasPrevPage: page > 1,
        nextCursor,
        prevCursor: null
      }
    }
  } catch (error) {
    console.error('Erreur lors de la récupération des membres:', error)
    throw new Error('Impossible de récupérer les membres')
  }
}

/**
 * Récupère un membre avec sa dernière subscription via requête directe
 */
async function getMemberWithSubscription(userId: string): Promise<MemberWithSubscription | null> {
  try {
    // Récupérer le membre
    const userDoc = await getDoc(doc(db, 'users', userId))
    if (!userDoc.exists()) {
      return null
    }

    const userData = userDoc.data() as User
    const member: User = {
      ...userData,
      id: userDoc.id,
      createdAt: convertFirestoreDate(userData.createdAt) || new Date(),
      updatedAt: convertFirestoreDate(userData.updatedAt) || new Date()
    }

    // Récupérer les subscriptions directement via requête sur la collection
    let lastSubscription: Subscription | null = null
    let isSubscriptionValid = false
    let firstSubscriptionStart: Date | null = null

    try {
      // Requête pour récupérer toutes les subscriptions de cet utilisateur
      const subscriptionsQuery = query(
        collection(db, 'subscriptions'),
        where('userId', '==', userId)
      )

      const subscriptionsSnapshot = await getDocs(subscriptionsQuery)

      if (!subscriptionsSnapshot.empty) {
        // Récupérer toutes les subscriptions et les trier côté client
        const subscriptions: Subscription[] = []

        subscriptionsSnapshot.docs.forEach(doc => {
          const subData = doc.data()
          // ✅ Fallback : supporter startDate/endDate (ancien format) et dateStart/dateEnd (nouveau format)
          const dateStart = convertFirestoreDate(subData.dateStart) || convertFirestoreDate(subData.startDate)
          const dateEnd = convertFirestoreDate(subData.dateEnd) || convertFirestoreDate(subData.endDate)
          firstSubscriptionStart = earliestDate(firstSubscriptionStart, dateStart)
          
          subscriptions.push({
            id: doc.id,
            ...subData,
            dateStart: dateStart || new Date(),
            dateEnd: dateEnd || new Date(),
            // ✅ Fallback : supporter membershipType (ancien) et type (nouveau)
            type: subData.type || subData.membershipType,
            createdAt: convertFirestoreDate(subData.createdAt) || new Date(),
            updatedAt: convertFirestoreDate(subData.updatedAt) || new Date()
          } as Subscription)
        })

        // Trier par date de fin décroissante et prendre la plus récente
        subscriptions.sort((a, b) => b.dateEnd.getTime() - a.dateEnd.getTime())
        lastSubscription = subscriptions[0]

        // Vérifier si la subscription est valide (date de fin > maintenant)
        const now = new Date()
        isSubscriptionValid = lastSubscription.dateEnd > now


      }
    } catch (queryError) {
      console.error(`Error querying subscriptions for user ${userId}:`, queryError)

      // Fallback: essayer avec l'ancienne méthode si la requête échoue
      if (member.subscriptions && member.subscriptions.length > 0) {
        const subscriptionPromises = member.subscriptions.map(async (subId) => {
          const subDoc = await getDoc(doc(db, 'subscriptions', subId))
          if (subDoc.exists()) {
          const subData = subDoc.data()
          // ✅ Fallback : supporter startDate/endDate (ancien format) et dateStart/dateEnd (nouveau format)
          const dateStart = convertFirestoreDate(subData.dateStart) || convertFirestoreDate(subData.startDate)
          const dateEnd = convertFirestoreDate(subData.dateEnd) || convertFirestoreDate(subData.endDate)
          
          return {
            id: subDoc.id,
            ...subData,
            dateStart: dateStart || new Date(),
            dateEnd: dateEnd || new Date(),
            // ✅ Fallback : supporter membershipType (ancien) et type (nouveau)
            type: subData.type || subData.membershipType,
            createdAt: convertFirestoreDate(subData.createdAt) || new Date(),
            updatedAt: convertFirestoreDate(subData.updatedAt) || new Date()
          } as Subscription
          }
          return null
        })

        const subscriptions = (await Promise.all(subscriptionPromises)).filter(Boolean) as Subscription[]

        if (subscriptions.length > 0) {
          subscriptions.sort((a, b) => b.dateEnd.getTime() - a.dateEnd.getTime())
          lastSubscription = subscriptions[0]
          isSubscriptionValid = lastSubscription.dateEnd > new Date()
        }
      }
    }

    return {
      ...member,
      lastSubscription,
      isSubscriptionValid,
      firstSubscriptionStart,
    }
  } catch (error) {
    console.error('Erreur lors de la récupération du membre avec subscription:', error)
    throw new Error('Impossible de récupérer le membre')
  }
}

/**
 * Récupère toutes les subscriptions d'un membre via requête directe
 */
async function getMemberSubscriptions(userId: string): Promise<Subscription[]> {
  try {
    // Requête pour récupérer toutes les subscriptions de cet utilisateur
    const subscriptionsQuery = query(
      collection(db, 'subscriptions'),
      where('userId', '==', userId),
      orderBy('createdAt', 'desc')
    )

    const subscriptionsSnapshot = await getDocs(subscriptionsQuery)

    const subscriptions: Subscription[] = []

    subscriptionsSnapshot.docs.forEach(doc => {
      const subData = doc.data()
      // ✅ Fallback : supporter startDate/endDate (ancien format) et dateStart/dateEnd (nouveau format)
      const dateStart = convertFirestoreDate(subData.dateStart) || convertFirestoreDate(subData.startDate)
      const dateEnd = convertFirestoreDate(subData.dateEnd) || convertFirestoreDate(subData.endDate)
      
      subscriptions.push({
        id: doc.id,
        ...subData,
        dateStart: dateStart || new Date(),
        dateEnd: dateEnd || new Date(),
        // ✅ Fallback : supporter membershipType (ancien) et type (nouveau)
        type: subData.type || subData.membershipType,
        createdAt: convertFirestoreDate(subData.createdAt) || new Date(),
        updatedAt: convertFirestoreDate(subData.updatedAt) || new Date()
      } as Subscription)
    })

    return subscriptions
  } catch (error) {
    console.error('Erreur lors de la récupération des subscriptions:', error)
    throw new Error('Impossible de récupérer les subscriptions')
  }
}

/**
 * Récupère les statistiques des membres
 */
async function getMemberStats(): Promise<UserStats> {
  try {
    const membersRef = collection(db, 'users')
    const memberRoles = ['Adherant', 'Bienfaiteur', 'Sympathisant']

    // Requête pour tous les membres
    const allMembersQuery = query(
      membersRef,
      where('roles', 'array-contains-any', memberRoles)
    )
    const allMembersSnapshot = await getDocs(allMembersQuery)

    let total = 0
    let active = 0
    let inactive = 0
    let withCar = 0
    let withoutCar = 0
    let newThisMonth = 0
    let newThisYear = 0

    const byMembershipType = {
      adherant: 0,
      bienfaiteur: 0,
      sympathisant: 0
    }

    const now = new Date()
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1)
    const startOfYear = new Date(now.getFullYear(), 0, 1)

    allMembersSnapshot.docs.forEach(doc => {
      const data = doc.data() as User
      total++

      // Statut actif/inactif
      if (data.isActive) {
        active++
      } else {
        inactive++
      }

      // Possession de voiture
      if (data.hasCar) {
        withCar++
      } else {
        withoutCar++
      }

      // Type de membership
      if (data.membershipType && byMembershipType.hasOwnProperty(data.membershipType)) {
        byMembershipType[data.membershipType]++
      }

      // Nouveaux membres ce mois et cette année
      const createdAt = convertFirestoreDate(data.createdAt) || new Date()
      if (createdAt >= startOfMonth) {
        newThisMonth++
      }
      if (createdAt >= startOfYear) {
        newThisYear++
      }
    })

    return {
      total,
      active,
      inactive,
      byMembershipType,
      withCar,
      withoutCar,
      newThisMonth,
      newThisYear
    }
  } catch (error) {
    console.error('Erreur lors de la récupération des statistiques:', error)
    throw new Error('Impossible de récupérer les statistiques')
  }
}

/**
 * Récupère les membres d'un groupe spécifique
 */
async function getMembersByGroup(groupId: string): Promise<User[]> {
  try {
    const membersRef = collection(db, 'users')

    // Firebase ne permet qu'une seule clause array-contains par requête
    // On utilise d'abord groupIds puis on filtre côté client pour les rôles
    const q = query(
      membersRef,
      where('groupIds', 'array-contains', groupId)
    )

    const querySnapshot = await getDocs(q)
    const members: User[] = []
    const memberRoles = ['Adherant', 'Bienfaiteur', 'Sympathisant']

    querySnapshot.docs.forEach(doc => {
      const data = doc.data()
      const user = {
        id: doc.id,
        ...data,
        createdAt: convertFirestoreDate(data.createdAt) || new Date(),
        updatedAt: convertFirestoreDate(data.updatedAt) || new Date(),
      } as User

      // Filtrer côté client pour les rôles de membre
      if (user.roles && Array.isArray(user.roles)) {
        const hasMemberRole = user.roles.some(role => memberRoles.includes(role))
        if (hasMemberRole) {
          members.push(user)
        }
      }
    })

    // Trier par nom de famille puis prénom
    members.sort((a, b) => {
      const lastNameComparison = (a.lastName || '').localeCompare(b.lastName || '')
      if (lastNameComparison !== 0) return lastNameComparison
      return (a.firstName || '').localeCompare(b.firstName || '')
    })

    return members
  } catch (error) {
    console.error('Erreur lors de la récupération des membres du groupe:', error)
    throw new Error('Impossible de récupérer les membres du groupe')
  }
}

/**
 * Récupère le MembershipRequest associé à un User via son dossier
 */
async function getMembershipRequestByDossier(dossierId: string) {
  try {
    const dossierDoc = await getDoc(doc(db, 'membership-requests', dossierId))
    if (!dossierDoc.exists()) {
      return null
    }

    const data = dossierDoc.data()

    return {
      ...data,
      id: dossierDoc.id,
      createdAt: convertFirestoreDate(data.createdAt) || new Date(),
      updatedAt: convertFirestoreDate(data.updatedAt) || new Date(),
      processedAt: convertFirestoreDate(data.processedAt),
      // Convertir les dates dans l'identity si nécessaire
      identity: {
        ...data.identity,
        birthDate: convertFirestoreDate(data.identity?.birthDate) || data.identity?.birthDate
      },
      // Convertir les dates dans les documents si nécessaire
      documents: {
        ...data.documents,
        expirationDate: convertFirestoreDate(data.documents?.expirationDate) || data.documents?.expirationDate,
        issuingDate: convertFirestoreDate(data.documents?.issuingDate) || data.documents?.issuingDate
      }
    }
  } catch (error) {
    console.error('Erreur lors de la récupération du dossier:', error)
    throw new Error('Impossible de récupérer le dossier')
  }
}

/**
 * Met à jour le statut hasCar d'un membre
 * @param memberId - ID du membre
 * @param hasCar - Nouveau statut (true = avec véhicule, false = sans véhicule)
 * @param updatedBy - ID de l'administrateur qui effectue la mise à jour
 * @returns Promise<boolean>
 */
async function updateMemberHasCar(
  memberId: string,
  hasCar: boolean,
  updatedBy: string
): Promise<boolean> {
  try {
    const memberRef = doc(db, 'users', memberId)
    await updateDoc(memberRef, {
      hasCar,
      updatedBy,
      updatedAt: serverTimestamp()
    } as any)
    return true
  } catch (error) {
    console.error('Erreur lors de la mise à jour du statut véhicule:', error)
    return false
  }
}

/**
 * Recherche des membres par terme de recherche
 */
async function searchMembers(searchTerm: string, limit: number = 10): Promise<User[]> {
  try {
    const rawTerm = searchTerm.trim()
    if (rawTerm.length < 2) {
      return []
    }

    const normalizeText = (value: string) =>
      value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim()

    const compactText = (value: string) => normalizeText(value).replace(/[^a-z0-9]/g, '')

    const membersRef = collection(db, 'users')
    const memberRoles = ['Adherant', 'Bienfaiteur', 'Sympathisant']

    // Pour une recherche simple, on récupère tous les membres et on filtre côté client
    // Dans un vrai système, on utiliserait un service de recherche comme Algolia
    const q = query(
      membersRef,
      where('roles', 'array-contains-any', memberRoles),
      orderBy('createdAt', 'desc')
    )

    const querySnapshot = await getDocs(q)
    const members: User[] = []

    const searchLower = normalizeText(rawTerm)
    const searchCompact = compactText(rawTerm)
    const searchTokens = searchLower
      .split(/\s+/)
      .map(token => token.trim())
      .filter(Boolean)

    querySnapshot.docs.forEach(doc => {
      const data = doc.data()
      const member: User = {
        id: doc.id,
        ...data,
        createdAt: convertFirestoreDate(data.createdAt) || new Date(),
        updatedAt: convertFirestoreDate(data.updatedAt) || new Date()
      } as User

      // Filtrer par terme de recherche (champs optionnels pour certains users)
      const firstName = normalizeText(member.firstName || '')
      const lastName = normalizeText(member.lastName || '')
      const fullName = `${firstName} ${lastName}`.trim()
      const matricule = normalizeText(member.matricule || '')
      const matriculeCompact = compactText(member.matricule || '')
      const email = normalizeText(member.email || '')
      const contacts = (member.contacts || []).map(contact => normalizeText(contact))
      const contactsCompact = (member.contacts || []).map(contact => compactText(contact))

      const tokenMatch = searchTokens.every(token =>
        firstName.includes(token) ||
        lastName.includes(token) ||
        fullName.includes(token) ||
        matricule.includes(token) ||
        email.includes(token) ||
        contacts.some(contact => contact.includes(token))
      )

      const compactMatch =
        matriculeCompact.includes(searchCompact) ||
        contactsCompact.some(contact => contact.includes(searchCompact))

      if (tokenMatch || compactMatch) {
        members.push(member)
      }
    })

    return members.slice(0, limit)
  } catch (error) {
    console.error('Erreur lors de la recherche des membres:', error)
    throw new Error('Impossible de rechercher les membres')
  }
}
return {enrichWithSubscriptionsBatch,countMembersByGroup,removeMemberFromGroup,addCaisseContractToEntity,addCaisseContractToUser,removeCaisseContractFromEntity,getMembers,getMemberWithSubscription,getMemberSubscriptions,getMemberStats,getMembersByGroup,getMembershipRequestByDossier,updateMemberHasCar,searchMembers};
}
export const {countMembersByGroup,removeMemberFromGroup,addCaisseContractToEntity,addCaisseContractToUser,removeCaisseContractFromEntity,getMembers,getMemberWithSubscription,getMemberSubscriptions,getMemberStats,getMembersByGroup,getMembershipRequestByDossier,updateMemberHasCar,searchMembers} = createMemberDatabase();
