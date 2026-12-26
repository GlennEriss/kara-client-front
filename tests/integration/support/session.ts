/**
 * Connexion d'un compte de test avec le SDK client, comme le site : les
 * services testés passent alors par les règles Firestore de dev.
 */
import { auth, signInWithEmailAndPassword, signOut } from '@/firebase/auth'
import { credentialsFor, type TestRole } from '../../support/accounts'

export async function signInAs(role: TestRole) {
  if (auth.currentUser) await signOut(auth)
  const { email, password } = credentialsFor(role)
  const { user } = await signInWithEmailAndPassword(auth, email, password)
  return user
}

export async function signOutTestUser() {
  if (auth.currentUser) await signOut(auth)
}
