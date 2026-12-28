/**
 * Marqueurs de changement pour le suivi en direct de l'admin web.
 *
 * Les listes de l'admin se rafraîchissent quand un autre admin modifie une
 * collection. Avant, chaque écran écoutait la collection entière : chaque
 * ouverture relisait (et facturait) tous les documents. Désormais chaque
 * écriture ou suppression, d'où qu'elle vienne (écran, app mobile, fonction,
 * tâche planifiée), touche `syncMarkers/{collection}` ; l'écran n'écoute que
 * ce document.
 */
import * as admin from 'firebase-admin'
import { onDocumentWritten } from 'firebase-functions/v2/firestore'

if (admin.apps.length === 0) {
  admin.initializeApp()
}

const SYNC_MARKERS_COLLECTION = 'syncMarkers'

function changeMarker(collection: string) {
  return onDocumentWritten(
    { document: `${collection}/{docId}`, region: 'europe-west1', memory: '256MiB', maxInstances: 5 },
    async () => {
      try {
        await admin.firestore().collection(SYNC_MARKERS_COLLECTION).doc(collection).set(
          { changedAt: admin.firestore.FieldValue.serverTimestamp() },
          { merge: true },
        )
      } catch (error) {
        // Au mieux : lors d'une rafale d'écritures, le marqueur suivant suffit.
        console.warn(`[syncMarkers] ${collection} :`, error)
      }
    },
  )
}

export const changeMarkerMembershipRequests = changeMarker('membership-requests')
export const changeMarkerDuplicateGroups = changeMarker('duplicate-groups')
export const changeMarkerCaisseContracts = changeMarker('caisseContracts')
export const changeMarkerCaisseSpecialeDemands = changeMarker('caisseSpecialeDemands')
export const changeMarkerContractsCI = changeMarker('contractsCI')
export const changeMarkerCaisseImprevueDemands = changeMarker('caisseImprevueDemands')
export const changeMarkerCreditContracts = changeMarker('creditContracts')
export const changeMarkerCreditDemands = changeMarker('creditDemands')
export const changeMarkerPlacements = changeMarker('placements')
export const changeMarkerPlacementDemands = changeMarker('placementDemands')
export const changeMarkerVehicleInsurances = changeMarker('vehicle-insurances')
export const changeMarkerCharityEvents = changeMarker('charity-events')
