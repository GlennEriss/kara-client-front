import { adminAuth } from '@/firebase/adminAuth'

/**
 * Aligne le compte Firebase Auth sur l'état de la fiche (administrateur ou
 * membre). Désactivé : Firebase refuse la connexion, sur l'admin web comme sur
 * l'espace membre et les apps, et les sessions en cours sont révoquées.
 * Réactivé : la connexion redevient possible. Une fiche sans compte de
 * connexion n'a rien à bloquer.
 */
export async function syncAccountAuthStatus(uid: string, isActive: boolean) {
  if (!adminAuth) throw new Error('FIREBASE_ADMIN_AUTH_UNAVAILABLE')
  try {
    await adminAuth.updateUser(uid, { disabled: !isActive })
  } catch (error) {
    if ((error as { code?: string })?.code === 'auth/user-not-found') return
    throw error
  }
  if (!isActive) await adminAuth.revokeRefreshTokens(uid)
}

/** Nom historique, pour les administrateurs. */
export const syncAdminAuthStatus = syncAccountAuthStatus
