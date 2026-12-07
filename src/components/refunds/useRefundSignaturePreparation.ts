'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { db, doc, getDoc, runTransaction, deleteField, serverTimestamp } from '@/firebase/firestore'
import { auth } from '@/firebase/auth'
import { earlyWithdrawalDraftDetails, type EarlyWithdrawalDraft, type EarlyWithdrawalDraftDetails } from '@/services/caisse/early-withdrawal-draft'

type RefundPreparationField = 'earlyWithdrawalDraft' | 'finalRefundDraft'

/** Enregistre uniquement les champs du PDF. Les fichiers signés et le paiement restent dans leur parcours dédié. */
export function useRefundSignaturePreparation(
  collection: string,
  id: string,
  field: RefundPreparationField,
  enabled: boolean,
) {
  const cache = useQueryClient()
  const key = ['refund-preparation', collection, id, field] as const
  const record = doc(db, collection, id)
  const query = useQuery({
    queryKey: key,
    queryFn: async () => ((await getDoc(record)).data()?.[field] as EarlyWithdrawalDraft | undefined) ?? null,
    enabled: enabled && !!id,
  })

  const persist = async (details: EarlyWithdrawalDraftDetails | null) => {
    const uid = auth.currentUser?.uid
    if (!uid) throw new Error('Reconnectez-vous pour continuer.')
    const expected = query.data?.revision ?? null
    const next = details ? { revision: crypto.randomUUID(), details: earlyWithdrawalDraftDetails.parse(details) } : null
    await runTransaction(db, async tx => {
      const snapshot = await tx.get(record)
      const data = snapshot.data()
      if (!data) throw new Error('Contrat introuvable.')
      if (next && ['CLOSED', 'Closed', 'CANCELED', 'FINISHED', 'RESCINDED'].includes(data.status)) {
        throw new Error('Ce contrat est terminé.')
      }
      if ((data[field]?.revision ?? null) !== expected) {
        throw new Error('La préparation a changé. Fermez et rouvrez le formulaire.')
      }
      tx.update(record, { [field]: next ? { ...next, savedAt: serverTimestamp(), savedBy: uid } : deleteField() })
    })
    cache.setQueryData(key, next)
  }

  const assertCurrent = async (revision: string) => {
    const current = (await getDoc(record)).data()?.[field]
    if (current?.revision !== revision) {
      await cache.invalidateQueries({ queryKey: key })
      throw new Error('La préparation a changé. Téléchargez la dernière version à faire signer.')
    }
  }

  return { ...query, save: (details: EarlyWithdrawalDraftDetails) => persist(details), discard: () => persist(null), assertCurrent }
}
