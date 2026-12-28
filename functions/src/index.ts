import { onSchedule } from 'firebase-functions/v2/scheduler'
import { onDocumentCreated } from 'firebase-functions/v2/firestore'
import { sendPushForNotification } from './push/sendPushOnNotification'
import { generateBirthdayNotifications } from './scheduled/birthdayNotifications'
import { processScheduledNotifications } from './scheduled/scheduledNotifications'
import { checkAndNotifyOverdueCommissions } from './scheduled/overdueCommissions'
import { checkAndNotifyCreditPaymentDue } from './scheduled/creditPaymentDue'
import { checkAndNotifyCIPaymentDue } from './scheduled/ciPaymentDue'
import { checkAndNotifyVehicleInsuranceExpiring } from './scheduled/vehicleInsuranceExpiring'
import { notifyInsuranceProspects } from './scheduled/insuranceProspects'
import { generateAgentRecouvrementNotifications } from './scheduled/agentRecouvrementNotifications'
import { transformCreditSpecialeToFixe } from './scheduled/transformCreditSpeciale'
import { remindPendingCaisseSpecialeDemands, remindApprovedNotConvertedCaisseSpecialeDemands } from './scheduled/caisseSpecialeDemandReminders'
import { remindPendingCaisseImprevueDemands, remindApprovedNotConvertedCaisseImprevueDemands } from './scheduled/caisseImprevueDemandReminders'
import { verifySecurityCode } from './membership-requests/verifySecurityCode'
import { submitCorrections } from './membership-requests/submitCorrections'
import { renewSecurityCode } from './membership-requests/renewSecurityCode'
import { approveMembershipRequest } from './membership-requests/approveMembershipRequest'
import { updateMembershipRequest } from './membership-requests/updateMembershipRequest'
import { backfillMemberCharityStars } from './caisse-speciale/backfillMemberCharityStars'
import { transformMembersAlgoliaPayload } from './algolia/transformMembersAlgoliaPayload'
import { transformMembershipRequestsAlgoliaPayload } from './algolia/transformMembershipRequestsAlgoliaPayload'

// Job quotidien à 8h00 (heure locale Gabon, UTC+1)
export const dailyBirthdayNotifications = onSchedule(
  {
    schedule: '0 8 * * *', // 8h00 tous les jours
    timeZone: 'Africa/Libreville', // Fuseau horaire du Gabon
    memory: '512MiB',
    timeoutSeconds: 540, // 9 minutes max
  },
  async (event) => {
    console.log('Démarrage du job quotidien pour les anniversaires')
    await generateBirthdayNotifications()
    console.log('Job terminé avec succès')
  }
)

// Job quotidien à 8h30 pour les notifications agents de recouvrement (anniversaire + pièce expirée)
export const dailyAgentRecouvrementNotifications = onSchedule(
  {
    schedule: '30 8 * * *', // 8h30 tous les jours
    timeZone: 'Africa/Libreville',
    memory: '512MiB',
    timeoutSeconds: 540,
  },
  async () => {
    console.log('Démarrage des notifications agents de recouvrement')
    await generateAgentRecouvrementNotifications()
    console.log('Job terminé avec succès')
  }
)

// Job horaire pour traiter les notifications programmées
export const hourlyScheduledNotifications = onSchedule(
  {
    schedule: '0 * * * *', // Toutes les heures
    timeZone: 'Africa/Libreville',
    memory: '256MiB',
    timeoutSeconds: 300, // 5 minutes max
  },
  async (event) => {
    console.log('Démarrage du job horaire pour notifications programmées')
    await processScheduledNotifications()
    console.log('Job terminé avec succès')
  }
)

// Job quotidien à 9h00 pour vérifier les commissions en retard (Placement)
export const dailyOverdueCommissions = onSchedule(
  {
    schedule: '0 9 * * *', // 9h00 tous les jours
    timeZone: 'Africa/Libreville',
    memory: '512MiB',
    timeoutSeconds: 540, // 9 minutes max
  },
  async (event) => {
    console.log('Démarrage du job quotidien pour les commissions en retard')
    await checkAndNotifyOverdueCommissions()
    console.log('Job terminé avec succès')
  }
)

// Job quotidien à 9h30 pour vérifier les échéances de paiement (Crédit Spéciale)
export const dailyCreditPaymentDue = onSchedule(
  {
    schedule: '30 9 * * *', // 9h30 tous les jours
    timeZone: 'Africa/Libreville',
    memory: '512MiB',
    timeoutSeconds: 540, // 9 minutes max
  },
  async (event) => {
    console.log('Démarrage du job quotidien pour les échéances de paiement de crédit spéciale')
    await checkAndNotifyCreditPaymentDue()
    console.log('Job terminé avec succès')
  }
)

// Job quotidien à 10h00 pour vérifier les échéances de versement (Caisse Imprevue)
export const dailyCIPaymentDue = onSchedule(
  {
    schedule: '0 10 * * *', // 10h00 tous les jours
    timeZone: 'Africa/Libreville',
    memory: '512MiB',
    timeoutSeconds: 540, // 9 minutes max
  },
  async (event) => {
    console.log('Démarrage du job quotidien pour les échéances de versement de caisse imprévue')
    await checkAndNotifyCIPaymentDue()
    console.log('Job terminé avec succès')
  }
)

// Job quotidien à 10h30 pour vérifier les assurances qui expirent (Véhicules)
export const dailyVehicleInsuranceExpiring = onSchedule(
  {
    schedule: '30 10 * * *', // 10h30 tous les jours
    timeZone: 'Africa/Libreville',
    memory: '512MiB',
    timeoutSeconds: 540, // 9 minutes max
  },
  async (event) => {
    console.log('Démarrage du job quotidien pour les assurances véhicules qui expirent')
    const results = await Promise.allSettled([checkAndNotifyVehicleInsuranceExpiring(), notifyInsuranceProspects()])
    if (results.some(result => result.status === 'rejected')) throw Error('Une vérification des assurances ou prospects a échoué.')
    console.log('Job terminé avec succès')
  }
)

// Job quotidien à 11h00 pour transformer les crédits spéciaux en crédit fixe après 7 mois
export const dailyTransformCreditSpeciale = onSchedule(
  {
    schedule: '0 11 * * *', // 11h00 tous les jours
    timeZone: 'Africa/Libreville',
    memory: '512MiB',
    timeoutSeconds: 540, // 9 minutes max
  },
  async (event) => {
    console.log('Démarrage du job quotidien pour la transformation des crédits spéciaux en crédit fixe')
    await transformCreditSpecialeToFixe()
    console.log('Job terminé avec succès')
  }
)

// Job quotidien à 9h00 pour rappeler les demandes en attente (Caisse Spéciale)
export const dailyCaisseSpecialePendingReminders = onSchedule(
  {
    schedule: '0 9 * * *', // 9h00 tous les jours
    timeZone: 'Africa/Libreville',
    memory: '512MiB',
    timeoutSeconds: 540, // 9 minutes max
  },
  async (event) => {
    console.log('Démarrage du job quotidien pour les rappels de demandes en attente (Caisse Spéciale)')
    await remindPendingCaisseSpecialeDemands()
    console.log('Job terminé avec succès')
  }
)

// Job quotidien à 10h00 pour rappeler les demandes acceptées non converties (Caisse Spéciale)
export const dailyCaisseSpecialeApprovedNotConvertedReminders = onSchedule(
  {
    schedule: '0 10 * * *', // 10h00 tous les jours
    timeZone: 'Africa/Libreville',
    memory: '512MiB',
    timeoutSeconds: 540, // 9 minutes max
  },
  async (event) => {
    console.log('Démarrage du job quotidien pour les rappels de demandes acceptées non converties (Caisse Spéciale)')
    await remindApprovedNotConvertedCaisseSpecialeDemands()
    console.log('Job terminé avec succès')
  }
)

// Job quotidien à 11h00 pour rappeler les demandes en attente (Caisse Imprévue)
export const dailyCaisseImprevuePendingReminders = onSchedule(
  {
    schedule: '0 11 * * *', // 11h00 tous les jours
    timeZone: 'Africa/Libreville',
    memory: '512MiB',
    timeoutSeconds: 540, // 9 minutes max
  },
  async (event) => {
    console.log('Démarrage du job quotidien pour les rappels de demandes en attente (Caisse Imprévue)')
    await remindPendingCaisseImprevueDemands()
    console.log('Job terminé avec succès')
  }
)

// Job quotidien à 11h30 pour rappeler les demandes acceptées non converties (Caisse Imprévue)
export const dailyCaisseImprevueApprovedNotConvertedReminders = onSchedule(
  {
    schedule: '30 11 * * *', // 11h30 tous les jours
    timeZone: 'Africa/Libreville',
    memory: '512MiB',
    timeoutSeconds: 540, // 9 minutes max
  },
  async (event) => {
    console.log('Démarrage du job quotidien pour les rappels de demandes acceptées non converties (Caisse Imprévue)')
    await remindApprovedNotConvertedCaisseImprevueDemands()
    console.log('Job terminé avec succès')
  }
)

// ==================== CLOUD FUNCTIONS - MEMBERSHIP REQUESTS ====================

// Cloud Function pour vérifier un code de sécurité (transaction atomique)
export { verifySecurityCode }

// Cloud Function pour soumettre les corrections (transaction atomique)
export { submitCorrections }

// Cloud Function pour régénérer le code de sécurité (transaction atomique)
export { renewSecurityCode }

// Cloud Function pour approuver une demande d'adhésion (transaction atomique)
export { approveMembershipRequest }

// Cloud Function pour modifier une demande d'adhésion
export { updateMembershipRequest }

// Cloud Function pour supprimer définitivement une demande rejetée
export { deleteMembershipRequest } from './membership-requests/deleteMembershipRequest'

// Détection des doublons (membership-requests)
export { onMembershipRequestWrite } from './membership-requests/detectDuplicates'
export { onDuplicateGroupResolved } from './membership-requests/onDuplicateGroupResolved'
export { migrateExistingDuplicates } from './membership-requests/migrateExistingDuplicates'

// Rattrapage ponctuel des étoiles de charité sur les donations antérieures.
export { backfillMemberCharityStars }
export { replaceAdhesionPdf } from './membership-requests/replaceAdhesionPdf'

// ✅ ACTIVÉ : Cloud Function pour synchroniser les demandes d'adhésion vers Algolia
// (L'extension Algolia Firebase pose problème, cette fonction est plus fiable)
export { syncToAlgolia } from './membership-requests/syncToAlgolia'

// ==================== CLOUD FUNCTIONS - MEMBERS ====================

// ✅ ACTIVÉ : Cloud Function pour synchroniser les membres vers Algolia
// (L'extension Algolia Firebase pose problème, cette fonction est plus fiable)
export { syncMembersToAlgolia } from './members/syncMembersToAlgolia'

// ==================== CAISSE SPÉCIALE – CACHE ÉLIGIBILITÉ CHARITY ====================
export { syncMemberCharitySummary } from './caisse-speciale/syncMemberCharitySummary'
export { syncCSPaymentsToCentralizedPayments } from './caisse-speciale/syncCSPaymentsToCentralizedPayments'

// ==================== CAISSE IMPRÉVUE – SYNC DES VERSEMENTS VERS PAYMENTS ====================
export { syncCIPaymentsToCentralizedPayments } from './caisse-imprevue/syncCIPaymentsToCentralizedPayments'
export { syncCISupportsToCentralizedPayments } from './caisse-imprevue/syncCIPaymentsToCentralizedPayments'

// ==================== ALGOLIA EXTENSION - TRANSFORM FUNCTIONS ====================
// Fonctions HTTP appelées par l’extension Firebase Algolia (TRANSFORM_FUNCTION)
export { transformMembersAlgoliaPayload, transformMembershipRequestsAlgoliaPayload }

// ==================== PUSH WEB (FCM) ====================
// Push déclenché à la création de chaque notification in-app :
// recipientId présent → push au membre ; sinon → push aux admins.
export const sendPushOnNotification = onDocumentCreated(
  {
    document: 'notifications/{notificationId}',
    region: 'europe-west1',
    memory: '256MiB',
    maxInstances: 10,
  },
  async (event) => {
    const data = event.data?.data()
    if (!data) return
    try {
      await sendPushForNotification(event.params.notificationId, data)
    } catch (err) {
      // Best-effort : un échec de push ne doit pas faire boucler le trigger.
      console.error('[push] échec envoi:', err)
    }
  }
)

// ==================== SUIVI EN DIRECT (ADMIN WEB) ====================
// Un document `syncMarkers/{collection}` par collection suivie : l'admin web
// écoute ce seul document au lieu de la collection entière.
export * from './sync/changeMarkers'
