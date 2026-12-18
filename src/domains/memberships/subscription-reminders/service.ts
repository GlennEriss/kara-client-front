import { addDoc, collection, getDocs, query, serverTimestamp, Timestamp, where } from 'firebase/firestore'
import { db } from '@/firebase/firestore'
import { firebaseCollectionNames } from '@/constantes/firebase-collection-names'
import { mapSubscriptionReminder, type SubscriptionReminder, type SubscriptionReminderTarget } from './model'

import { SUBSCRIPTION_REMINDERS_WINDOW_DAYS } from './window'

export { SUBSCRIPTION_REMINDERS_WINDOW_DAYS }

export interface RecordSubscriptionReminderInput extends SubscriptionReminderTarget {
  sentBy: string
  sentByName: string
}

const defaults = { addDoc, collection, getDocs, query, serverTimestamp, Timestamp, where, db }

export function createSubscriptionRemindersService(overrides: Partial<typeof defaults> = {}) {
  const { addDoc, collection, getDocs, query, serverTimestamp, Timestamp, where, db } = { ...defaults, ...overrides }
  const reminders = () => collection(db, firebaseCollectionNames.subscriptionReminders)

  /** Enregistre l'ouverture d'une relance WhatsApp (trace non modifiable). */
  async function recordSubscriptionReminder(input: RecordSubscriptionReminderInput): Promise<string> {
    const ref = await addDoc(reminders(), {
      memberId: input.memberId,
      memberName: input.memberName,
      phone: input.phone,
      subscriptionEnd: input.subscriptionEnd,
      kind: input.kind,
      channel: 'whatsapp',
      sentBy: input.sentBy,
      sentByName: input.sentByName,
      sentAt: serverTimestamp(),
    })
    return ref.id
  }

  /** Relances récentes, tous administrateurs confondus. */
  async function listRecentSubscriptionReminders(now = new Date()): Promise<SubscriptionReminder[]> {
    const since = new Date(now.getTime() - SUBSCRIPTION_REMINDERS_WINDOW_DAYS * 24 * 60 * 60 * 1000)
    const snapshot = await getDocs(query(reminders(), where('sentAt', '>=', Timestamp.fromDate(since))))
    return snapshot.docs
      .map((item) => mapSubscriptionReminder(item.id, item.data()))
      .filter((item): item is SubscriptionReminder => item !== null)
      .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())
  }

  return { recordSubscriptionReminder, listRecentSubscriptionReminders }
}

export const { recordSubscriptionReminder, listRecentSubscriptionReminders } = createSubscriptionRemindersService()
