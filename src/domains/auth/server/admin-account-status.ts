import { adminAuth } from '@/firebase/adminAuth'

/**
 * Aligne le compte Firebase Auth sur l'état de la fiche administrateur.
 * Désactivé : connexion refusée par Firebase et sessions en cours révoquées,
 * ce qui coupe aussi l'accès direct aux données (les règles Firestore lisent
 * le rôle du jeton). Réactivé : la connexion redevient possible.
 */
export async function syncAdminAuthStatus(uid: string, isActive: boolean) {
  if (!adminAuth) throw new Error('FIREBASE_ADMIN_AUTH_UNAVAILABLE')
  await adminAuth.updateUser(uid, { disabled: !isActive })
  if (!isActive) await adminAuth.revokeRefreshTokens(uid)
}
