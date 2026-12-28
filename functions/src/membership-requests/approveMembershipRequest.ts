import * as admin from 'firebase-admin'
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https'
import { getAuth } from 'firebase-admin/auth'
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore'
import * as crypto from 'crypto'
import { getSubscriptionAmountFromPayments } from './utils/getSubscriptionAmountFromPayments'

/** Durée après laquelle une approbation interrompue (délai dépassé) n'empêche plus de réessayer. */
const APPROVAL_LOCK_MS = 2 * 60 * 1000

/**
 * Génère l'ID d'un abonnement au format MK_SUB_MatriculeMembre_date_heure
 * Exemple : MK_SUB_1614.MK.220126_160226_1604 pour le 16/02/2026 à 16:04
 */
function buildMembershipSubscriptionId(matricule: string, now: Date): string {
  const matriculeClean = (matricule || '').replace(/^#/, '').trim()
  if (!matriculeClean) {
    throw new Error('Le matricule est requis pour générer l\'ID d\'abonnement')
  }
  const day = String(now.getDate()).padStart(2, '0')
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const year = String(now.getFullYear() % 100).padStart(2, '0')
  const hours = String(now.getHours()).padStart(2, '0')
  const minutes = String(now.getMinutes()).padStart(2, '0')
  const dateStr = `${day}${month}${year}`
  const timeStr = `${hours}${minutes}`
  return `MK_SUB_${matriculeClean}_${dateStr}_${timeStr}`
}

/**
 * Cloud Function pour approuver une demande d'adhésion de manière atomique
 * 
 * Cette fonction effectue une opération atomique avec rollback automatique pour :
 * 1. Valider la demande (payée, statut 'pending' ou 'under_review')
 * 2. Générer email et mot de passe
 * 3. Créer utilisateur Firebase Auth
 * 4. Créer document users dans Firestore
 * 5. Créer abonnement (subscription)
 * 6. Mettre à jour statut de la demande (approved, approvedBy, approvedAt)
 * 7. Archiver PDF d'adhésion dans documents
 * 8. Créer notification d'approbation
 * 
 * @returns { success: boolean, matricule: string, email: string, password: string, subscriptionId: string }
 */
export const approveMembershipRequest = onCall(
  {
    memory: '512MiB',
    timeoutSeconds: 60,
    cors: true, // Permettre les appels depuis le client web
  },
  async (request) => {
    try {
      return await approve(request)
    } catch (error: any) {
      // Une erreur ordinaire arrive au site sous la forme « INTERNAL » : on
      // transmet son message pour que l'admin sache pourquoi c'est refusé.
      if (error instanceof HttpsError) throw error
      throw new HttpsError('failed-precondition', error?.message || 'Erreur lors de l\'approbation')
    }
  }
)

async function approve(request: CallableRequest<any>) {
  {
    const { requestId, adminId, membershipType, companyId, professionId, adhesionPdfURL } = request.data

    // ==================== VALIDATION DES PARAMÈTRES ====================
    if (!requestId || typeof requestId !== 'string') {
      throw new Error('requestId est requis et doit être une chaîne')
    }

    if (!adminId || typeof adminId !== 'string') {
      throw new Error('adminId est requis et doit être une chaîne')
    }

    if (!membershipType || !['adherant', 'bienfaiteur', 'sympathisant'].includes(membershipType)) {
      throw new Error('membershipType est requis et doit être valide (adherant, bienfaiteur, sympathisant)')
    }

    if (!adhesionPdfURL || typeof adhesionPdfURL !== 'string') {
      throw new Error('adhesionPdfURL est requis (PDF obligatoire)')
    }

    // ==================== VALIDATION DES PERMISSIONS ====================
    // Vérifier que l'utilisateur est authentifié
    if (!request.auth) {
      throw new Error('Utilisateur non authentifié')
    }

    // Vérifier que l'utilisateur est admin
    const userRole = (request.auth.token as any).role
    if (!userRole || !['Admin', 'SuperAdmin', 'Secretary'].includes(userRole)) {
      throw new Error('Permissions insuffisantes. Seuls les admins peuvent approuver.')
    }

    // Vérifier que l'adminId correspond à l'utilisateur authentifié
    if (request.auth.uid !== adminId) {
      throw new Error('L\'adminId ne correspond pas à l\'utilisateur authentifié')
    }

    const db = getFirestore()
    const auth = getAuth()
    const requestRef = db.collection('membership-requests').doc(requestId)

    // ==================== VALIDATION ET RÉSERVATION DE LA DEMANDE ====================
    // Lecture et réservation dans une transaction : deux admins qui approuvent
    // en même temps ne créent pas deux abonnements, et le second ne reçoit pas
    // un mot de passe qui n'a jamais été enregistré.
    const membershipRequest = await db.runTransaction(async (transaction) => {
      const requestDoc = await transaction.get(requestRef)
      if (!requestDoc.exists) {
        throw new Error('Demande d\'adhésion non trouvée')
      }
      const data = requestDoc.data()!

      // Vérifier que la demande est payée
      if (!data.isPaid) {
        throw new Error('La demande doit être payée avant approbation')
      }

      // Vérifier que le statut permet l'approbation
      if (data.status !== 'pending' && data.status !== 'under_review') {
        throw new Error(`La demande doit être en attente ou en cours de correction. Statut actuel: ${data.status}`)
      }

      const lockedAt = data.approvalInProgressAt?.toMillis?.() ?? 0
      if (lockedAt && Date.now() - lockedAt < APPROVAL_LOCK_MS) {
        throw new Error('Une approbation de cette demande est déjà en cours.')
      }

      transaction.update(requestRef, {
        approvalInProgressAt: Timestamp.now(),
        approvalInProgressBy: adminId,
      })
      return data
    })
    const releaseLock = async () => {
      try {
        await requestRef.update({
          approvalInProgressAt: FieldValue.delete(),
          approvalInProgressBy: FieldValue.delete(),
        })
      } catch (releaseError) {
        console.error('[approveMembershipRequest] Erreur lors de la libération de la demande:', releaseError)
      }
    }

    const matricule = membershipRequest.matricule || requestId

    // Une fiche membre existante serait écrasée (contrats, abonnements…).
    if ((await db.collection('users').doc(matricule).get()).exists) {
      await releaseLock()
      throw new Error(`Un membre existe déjà avec le matricule ${matricule} : approbation refusée.`)
    }

    // ==================== GÉNÉRATION EMAIL ET MOT DE PASSE ====================
    // Générer email : {firstName}{lastName}{4premiersChiffresMatricule}@kara.ga
    const rawFirstName = (membershipRequest.identity?.firstName || '').toString()
    const rawLastName = (membershipRequest.identity?.lastName || '').toString()
    const firstName = rawFirstName.toLowerCase().replace(/[^a-z]/g, '')
    const lastName = rawLastName.toLowerCase().replace(/[^a-z]/g, '')
    const matriculeDigits = matricule.replace(/\D/g, '').slice(0, 4)
    const namePart = (firstName + lastName) || 'member'
    const generatedEmail = `${namePart}${matriculeDigits}@kara.ga`

    // Générer mot de passe sécurisé (12+ caractères)
    function generateSecurePassword(length: number = 12): string {
      const charset = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*'
      const randomValues = new Uint8Array(length)
      crypto.randomFillSync(randomValues)
      return Array.from(randomValues, (byte: number) => charset[byte % charset.length]).join('')
    }

    const temporaryPassword = generateSecurePassword(12)

    // ==================== STRUCTURE DE ROLLBACK ====================
    const rollbackActions: Array<() => Promise<void>> = []
    let subscriptionRef: admin.firestore.DocumentReference | null = null
    let documentRef: admin.firestore.DocumentReference | null = null

    try {
      // ==================== 1. CRÉATION UTILISATEUR FIREBASE AUTH ====================
      console.log(`[approveMembershipRequest] Création utilisateur Auth: ${matricule}`)

      try {
        // Vérifier si l'utilisateur existe déjà
        try {
          const existingUser = await auth.getUser(matricule)
          // Compte de connexion sans fiche membre (reste d'une tentative) : on
          // lui donne les identifiants remis à l'admin, sinon ils seraient faux.
          await auth.updateUser(matricule, { email: generatedEmail, password: temporaryPassword, disabled: false })
          console.log(`[approveMembershipRequest] Utilisateur Auth existant mis à jour: ${matricule}`)
          if (existingUser.email !== generatedEmail) {
            rollbackActions.push(async () => {
              try {
                await auth.updateUser(matricule, { email: existingUser.email })
              } catch (rollbackError) {
                console.error(`[approveMembershipRequest] Erreur lors du rollback Auth:`, rollbackError)
              }
            })
          }
        } catch (error: any) {
          if (error.code === 'auth/user-not-found') {
            // Créer l'utilisateur
            await auth.createUser({
              uid: matricule,
              email: generatedEmail,
              password: temporaryPassword,
              disabled: false,
              emailVerified: true,
            })
            console.log(`[approveMembershipRequest] Utilisateur Auth créé: ${matricule}`)

            // Ajouter action de rollback
            rollbackActions.push(async () => {
              console.log(`[approveMembershipRequest] Rollback: Suppression utilisateur Auth ${matricule}`)
              try {
                await auth.deleteUser(matricule)
              } catch (rollbackError) {
                console.error(`[approveMembershipRequest] Erreur lors du rollback Auth:`, rollbackError)
              }
            })
          } else {
            throw error
          }
        }
      } catch (error: any) {
        console.error('[approveMembershipRequest] Erreur création utilisateur Auth:', error)
        throw new Error(`Erreur lors de la création de l'utilisateur Firebase Auth: ${error.message}`)
      }

      // ==================== 2. CRÉATION DOCUMENT UTILISATEUR (FIRESTORE) ====================
      console.log(`[approveMembershipRequest] Création document users: ${matricule}`)

      // Convertir membershipType en UserRole
      function membershipTypeToRole(membershipType: string): string {
        switch (membershipType) {
          case 'adherant':
            return 'Adherant'
          case 'bienfaiteur':
            return 'Bienfaiteur'
          case 'sympathisant':
            return 'Sympathisant'
          default:
            return 'Adherant'
        }
      }

      const userRole = membershipTypeToRole(membershipType)

      // Calculer les champs d'anniversaire à partir de birthDate
      function calculateBirthdayFields(birthDateStr: string | undefined): {
        birthMonth: number | null
        birthDay: number | null
        birthDayOfYear: number | null
      } {
        if (!birthDateStr) {
          return { birthMonth: null, birthDay: null, birthDayOfYear: null }
        }

        try {
          const birthDate = new Date(birthDateStr)
          if (isNaN(birthDate.getTime())) {
            console.warn(`[approveMembershipRequest] Date de naissance invalide: ${birthDateStr}`)
            return { birthMonth: null, birthDay: null, birthDayOfYear: null }
          }

          const birthMonth = birthDate.getMonth() + 1 // 1-12
          const birthDay = birthDate.getDate() // 1-31
          
          // Calculer le jour de l'année (1-366)
          const start = new Date(birthDate.getFullYear(), 0, 0)
          const diff = birthDate.getTime() - start.getTime()
          const oneDay = 1000 * 60 * 60 * 24
          const birthDayOfYear = Math.floor(diff / oneDay)

          return { birthMonth, birthDay, birthDayOfYear }
        } catch (error) {
          console.error(`[approveMembershipRequest] Erreur calcul champs anniversaire:`, error)
          return { birthMonth: null, birthDay: null, birthDayOfYear: null }
        }
      }

      const birthdayFields = calculateBirthdayFields(membershipRequest.identity?.birthDate)

      // Préparer les données utilisateur
      const userData = {
        matricule,
        firstName: membershipRequest.identity?.firstName || '',
        lastName: membershipRequest.identity?.lastName || '',
        birthDate: membershipRequest.identity?.birthDate || '',
        birthMonth: birthdayFields.birthMonth,
        birthDay: birthdayFields.birthDay,
        birthDayOfYear: birthdayFields.birthDayOfYear,
        birthPlace: membershipRequest.identity?.birthPlace || '',
        contacts: membershipRequest.identity?.contacts || [],
        gender: membershipRequest.identity?.gender || '',
        email: generatedEmail,
        nationality: membershipRequest.identity?.nationality || '',
        hasCar: membershipRequest.identity?.hasCar || false,
        address: membershipRequest.address || {},
        photoURL: membershipRequest.identity?.photoURL || null,
        photoPath: membershipRequest.identity?.photoPath || null,
        identityDocument: membershipRequest.documents?.identityDocument || '',
        identityDocumentNumber: membershipRequest.documents?.identityDocumentNumber || '',
        subscriptions: [], // Sera mis à jour après création de l'abonnement
        dossier: requestId,
        membershipType,
        roles: [userRole],
        isActive: true,
        companyId: companyId || null,
        professionId: professionId || null,
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      }

      // Créer le document users
      await db.collection('users').doc(matricule).set(userData)
      console.log(`[approveMembershipRequest] Document users créé: ${matricule}`)

      // Ajouter action de rollback
      rollbackActions.push(async () => {
        console.log(`[approveMembershipRequest] Rollback: Suppression document users ${matricule}`)
        try {
          await db.collection('users').doc(matricule).delete()
        } catch (rollbackError) {
          console.error(`[approveMembershipRequest] Erreur lors du rollback users:`, rollbackError)
        }
      })

      // ==================== 3. CRÉATION ABONNEMENT ====================
      console.log(`[approveMembershipRequest] Création abonnement pour: ${matricule}`)

      // Calculer les dates (1 an de validité)
      const dateStart = Timestamp.now()
      const dateEnd = new Date(dateStart.toDate())
      dateEnd.setFullYear(dateEnd.getFullYear() + 1)

      // Récupérer le montant réel du paiement depuis la demande
      const payments = membershipRequest.payments || []
      const finalAmount = getSubscriptionAmountFromPayments(payments, membershipType)
      
      console.log(`[approveMembershipRequest] Montant d'abonnement: ${finalAmount} XOF (depuis ${payments.length > 0 ? 'paiements' : 'montant par défaut'})`)

      const subscriptionData = {
        userId: matricule, // ✅ Utiliser userId au lieu de memberId (cohérence avec frontend)
        type: membershipType, // ✅ Utiliser 'type' selon l'interface TypeScript (au lieu de 'membershipType')
        dateStart, // ✅ Utiliser dateStart selon le diagramme UML et l'interface TypeScript
        dateEnd: Timestamp.fromDate(dateEnd), // ✅ Utiliser dateEnd selon le diagramme UML et l'interface TypeScript
        montant: finalAmount, // ✅ Utiliser le montant réel du paiement ou le montant par défaut
        currency: 'XOF', // ✅ Ajouter currency selon le diagramme UML
        createdBy: adminId, // ✅ Ajouter createdBy selon le diagramme UML
        status: 'active',
        adhesionPdfURL, // URL du PDF d'adhésion (obligatoire)
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      }

      // ID au format MK_SUB_MatriculeMembre_date_heure (ex. MK_SUB_1614.MK.220126_160226_1604)
      const now = new Date()
      const subscriptionId = buildMembershipSubscriptionId(matricule, now)

      // Créer l'abonnement avec l'ID personnalisé
      subscriptionRef = db.collection('subscriptions').doc(subscriptionId)
      await subscriptionRef.set(subscriptionData)
      console.log(`[approveMembershipRequest] Abonnement créé: ${subscriptionRef.id}`)

      // Ajouter action de rollback
      rollbackActions.push(async () => {
        if (subscriptionRef) {
          console.log(`[approveMembershipRequest] Rollback: Suppression abonnement ${subscriptionRef.id}`)
          try {
            await subscriptionRef.delete()
          } catch (rollbackError) {
            console.error(`[approveMembershipRequest] Erreur lors du rollback subscription:`, rollbackError)
          }
        }
      })

      // Mettre à jour le document users avec l'ID de l'abonnement
      await db.collection('users').doc(matricule).update({
        subscriptions: admin.firestore.FieldValue.arrayUnion(subscriptionRef.id),
        updatedAt: Timestamp.now(),
      })

      // ==================== 4. MISE À JOUR STATUT DE LA DEMANDE ====================
      console.log(`[approveMembershipRequest] Mise à jour statut demande: ${requestId}`)

      await requestRef.update({
        status: 'approved',
        approvedBy: adminId, // ID de l'admin qui a approuvé (obligatoire pour traçabilité)
        approvedAt: Timestamp.now(), // Date d'approbation (obligatoire pour traçabilité)
        adhesionPdfURL, // URL du PDF uploadé lors de l'approbation
        approvalInProgressAt: FieldValue.delete(),
        approvalInProgressBy: FieldValue.delete(),
        updatedAt: Timestamp.now(),
      })

      console.log(`[approveMembershipRequest] Statut mis à jour: approved`)
      console.log(`[approveMembershipRequest] Approuvé par: ${adminId} à ${new Date().toISOString()}`)

      // ==================== 5. ARCHIVAGE DOCUMENT PDF ====================
      console.log(`[approveMembershipRequest] Archivage document PDF: ${adhesionPdfURL}`)

      // Extraire le nom du fichier depuis l'URL
      const fileName = adhesionPdfURL.split('/').pop() || `adhesion_${matricule}.pdf`

      // Créer le document dans la collection documents
      const documentData = {
        type: 'ADHESION',
        format: 'pdf',
        libelle: `Fiche d'adhésion - ${matricule}`,
        memberId: matricule,
        url: adhesionPdfURL,
        path: adhesionPdfURL, // Chemin dans Firebase Storage
        fileName,
        size: null, // Taille en bytes (optionnel, peut être récupérée depuis Storage)
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      }

      documentRef = await db.collection('documents').add(documentData)
      console.log(`[approveMembershipRequest] Document archivé: ${documentRef.id}`)

      // Ajouter action de rollback
      rollbackActions.push(async () => {
        if (documentRef) {
          console.log(`[approveMembershipRequest] Rollback: Suppression document ${documentRef.id}`)
          try {
            await documentRef.delete()
          } catch (rollbackError) {
            console.error(`[approveMembershipRequest] Erreur lors du rollback document:`, rollbackError)
          }
        }
      })

      // ==================== 6. CRÉATION NOTIFICATION ====================
      console.log(`[approveMembershipRequest] Création notification d'approbation`)

      const memberName = `${membershipRequest.identity?.firstName || ''} ${membershipRequest.identity?.lastName || ''}`.trim()

      const notificationData = {
        module: 'memberships',
        entityId: requestId,
        type: 'status_update',
        title: 'Demande d\'adhésion approuvée',
        message: `La demande de ${memberName} a été approuvée. Matricule: ${matricule}`,
        isRead: false,
        createdAt: Timestamp.now(),
        metadata: {
          requestId,
          memberId: matricule,
          memberName,
          email: generatedEmail,
          status: 'approved',
          approvedBy: adminId,
          approvedAt: Timestamp.now(),
        },
      }

      await db.collection('notifications').add(notificationData)
      console.log(`[approveMembershipRequest] Notification créée`)

      // ==================== 7. RETOUR DE LA RÉPONSE ====================
      console.log(`[approveMembershipRequest] Approbation réussie: ${matricule}`)

      return {
        success: true,
        matricule,
        email: generatedEmail,
        password: temporaryPassword, // Retourné UNIQUEMENT dans la réponse HTTPS
        subscriptionId: subscriptionRef.id,
        companyId: companyId || null,
        professionId: professionId || null,
      }
    } catch (error: any) {
      // ==================== ROLLBACK EN CAS D'ERREUR ====================
      console.error('[approveMembershipRequest] Erreur, rollback en cours...', error)

      // Rollback en ordre inverse (dernier créé = premier supprimé)
      for (const rollbackAction of rollbackActions.reverse()) {
        try {
          await rollbackAction()
        } catch (rollbackError) {
          console.error('[approveMembershipRequest] Erreur lors du rollback:', rollbackError)
          // Logger pour intervention manuelle si nécessaire
        }
      }

      await releaseLock()
      throw new Error(`Erreur lors de l'approbation: ${error.message}`)
    }
  }
}
