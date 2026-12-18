import { doc, serverTimestamp, updateDoc } from 'firebase/firestore'
import { db } from '@/firebase/firestore'
import { firebaseCollectionNames } from '@/constantes/firebase-collection-names'
import { deactivationUpdate, reactivationUpdate, type AccountStatusActor } from './model'

const defaults = { doc, serverTimestamp, updateDoc, db }

export function createMemberAccountStatusService(overrides: Partial<typeof defaults> = {}) {
  const { doc, serverTimestamp, updateDoc, db } = { ...defaults, ...overrides }
  const ref = (memberId: string) => doc(db, firebaseCollectionNames.users, memberId)

  async function deactivateMemberAccount(memberId: string, actor: AccountStatusActor, reason: string) {
    // Le motif est validé avant toute écriture.
    await updateDoc(ref(memberId), deactivationUpdate(actor, reason, serverTimestamp()))
  }

  async function reactivateMemberAccount(memberId: string, actor: AccountStatusActor) {
    await updateDoc(ref(memberId), reactivationUpdate(actor, serverTimestamp()))
  }

  return { deactivateMemberAccount, reactivateMemberAccount }
}

export const { deactivateMemberAccount, reactivateMemberAccount } = createMemberAccountStatusService()
