import { firebaseCollectionNames } from '@/constantes/firebase-collection-names'
import { auth } from '@/firebase/auth'
import { collection, db, deleteField, doc, runTransaction, serverTimestamp } from '@/firebase/firestore'
import { earlyWithdrawalDraftDetails, matchesEarlyWithdrawalDraft, type EarlyWithdrawalDraft, type EarlyWithdrawalDraftDetails } from '@/services/caisse/early-withdrawal-draft'
import { assertContractUnlocked, isCaisseSpecialeContractLocked } from '@/utils/contract-lock'
import { EARLY_REFUND_PAYOUT_DAYS } from '@/utils/refund-payout'
import { addDays } from 'date-fns'

const contractRef = (id: string) => doc(db, firebaseCollectionNames.caisseContracts, id)
const activeAdmin = () => {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Reconnectez-vous pour continuer.')
  return uid
}

export async function saveEarlyWithdrawalDraft(id: string, expectedRevision: string | null, input: EarlyWithdrawalDraftDetails) {
  const adminId = activeAdmin()
  const details = earlyWithdrawalDraftDetails.parse(input)
  const contract = contractRef(id)
  const draft: EarlyWithdrawalDraft = { revision: doc(collection(contract, 'refunds')).id, details }

  await runTransaction(db, async tx => {
    const data = (await tx.get(contract)).data()
    if (!data) throw new Error('Contrat introuvable.')
    assertContractUnlocked(isCaisseSpecialeContractLocked(data.status))
    if (typeof data.nominalPaid === 'number' && details.withdrawalAmount > data.nominalPaid) {
      throw new Error('Le montant dépasse le total versé sur le contrat.')
    }
    if ((data.earlyWithdrawalDraft?.revision ?? null) !== expectedRevision) {
      throw new Error('La préparation a changé. Fermez puis rouvrez le formulaire.')
    }
    tx.update(contract, {
      earlyWithdrawalDraft: { ...draft, savedBy: adminId, savedAt: serverTimestamp() },
    })
  })
  return draft
}

export async function discardEarlyWithdrawalDraft(id: string, revision: string) {
  activeAdmin()
  const contract = contractRef(id)
  await runTransaction(db, async tx => {
    const data = (await tx.get(contract)).data()
    if (data?.earlyWithdrawalDraft?.revision !== revision) throw new Error('La préparation a changé. Actualisez le contrat.')
    tx.update(contract, { earlyWithdrawalDraft: deleteField() })
  })
}

export async function submitPreparedEarlyWithdrawal(
  id: string,
  revision: string,
  details: EarlyWithdrawalDraftDetails,
  refundData: Record<string, unknown> & { document?: { url?: string }; withdrawalProofUrl?: string },
) {
  const adminId = activeAdmin()
  const documentUrl = refundData.document?.url
  if (!documentUrl || !refundData.withdrawalProofUrl) {
    throw new Error('Joignez le PDF signé et le justificatif de la demande.')
  }
  const contract = contractRef(id)
  const refund = doc(collection(contract, 'refunds'), revision)
  await runTransaction(db, async tx => {
    const data = (await tx.get(contract)).data()
    const previous = await tx.get(refund)
    if (previous.exists()) throw new Error('Cette demande a déjà été soumise.')
    if (!data) throw new Error('Contrat introuvable.')
    assertContractUnlocked(isCaisseSpecialeContractLocked(data.status))
    const draft = data.earlyWithdrawalDraft as EarlyWithdrawalDraft | undefined
    if (draft?.revision !== revision || !matchesEarlyWithdrawalDraft(details, draft)) {
      throw new Error('La préparation a changé. Téléchargez la dernière version à faire signer.')
    }
    if (typeof data.nominalPaid === 'number' && details.withdrawalAmount > data.nominalPaid) {
      throw new Error('Le montant dépasse le solde actuel. Enregistrez une nouvelle version à signer.')
    }
    tx.set(refund, {
      ...refundData,
      type: 'EARLY',
      status: 'PENDING',
      preparedRevision: revision,
      documentUrl,
      contractStatusBeforeSubmission: data.status,
      submittedBy: adminId,
      createdAt: serverTimestamp(),
    })
    tx.update(contract, {
      status: 'EARLY_REFUND_PENDING',
      earlyWithdrawalDraft: deleteField(),
      updatedAt: serverTimestamp(),
    })
  })
}

export async function reviewPreparedCaisseRefund(id: string, refundId: string, archiveReason?: string) {
  const adminId = activeAdmin()
  const refund = doc(collection(contractRef(id), 'refunds'), refundId)
  await runTransaction(db, async tx => {
    const contractDoc = contractRef(id)
    const contract = (await tx.get(contractDoc)).data()
    const current = (await tx.get(refund)).data()
    if (
      !current || !['EARLY', 'FINAL'].includes(current.type) ||
      contract?.status !== (current.type === 'EARLY' ? 'EARLY_REFUND_PENDING' : 'FINAL_REFUND_PENDING') ||
      current.status !== 'PENDING' || !current.preparedRevision || !current.document?.url
    ) {
      throw new Error('Cette demande signée n’est plus en attente de validation.')
    }
    if (archiveReason?.trim()) {
      tx.update(refund, {
        status: 'ARCHIVED',
        archivedAt: serverTimestamp(),
        archivedBy: adminId,
        archiveReason: archiveReason.trim(),
        updatedAt: serverTimestamp(),
      })
      const previousStatus = current.contractStatusBeforeSubmission
      tx.update(contractDoc, {
        status: typeof previousStatus === 'string' && !isCaisseSpecialeContractLocked(previousStatus) ? previousStatus : 'ACTIVE',
        updatedAt: serverTimestamp(),
      })
      return
    }

    const approvedAt = new Date()
    const payoutDueAt = addDays(approvedAt, EARLY_REFUND_PAYOUT_DAYS)
    tx.update(refund, {
      status: 'APPROVED',
      approvedAt,
      approvedBy: adminId,
      ...(current.type === 'EARLY' ? { payoutDueAt, deadlineAt: payoutDueAt } : {}),
      updatedAt: serverTimestamp(),
    })
  })
}

export async function submitPreparedFinalRefund(
  id: string,
  draft: EarlyWithdrawalDraft,
  refundData: Record<string, unknown> & { document?: { url?: string } },
) {
  const adminId = activeAdmin()
  const documentUrl = refundData.document?.url
  if (!documentUrl) throw new Error('Joignez le PDF signé avant de soumettre la demande.')
  const contract = contractRef(id)
  const refund = doc(collection(contract, 'refunds'), draft.revision)
  await runTransaction(db, async tx => {
    const data = (await tx.get(contract)).data()
    const previous = await tx.get(refund)
    if (previous.exists()) throw new Error('Cette demande a déjà été soumise.')
    if (!data) throw new Error('Contrat introuvable.')
    assertContractUnlocked(isCaisseSpecialeContractLocked(data.status))
    if (data.finalRefundDraft?.revision !== draft.revision || !matchesEarlyWithdrawalDraft(draft.details, data.finalRefundDraft)) {
      throw new Error('La préparation a changé. Téléchargez le dernier PDF à faire signer.')
    }
    tx.set(refund, {
      ...refundData,
      documentUrl,
      type: 'FINAL',
      status: 'PENDING',
      preparedRevision: draft.revision,
      contractStatusBeforeSubmission: data.status,
      submittedBy: adminId,
      createdAt: serverTimestamp(),
    })
    tx.update(contract, {
      status: 'FINAL_REFUND_PENDING',
      finalRefundDraft: deleteField(),
      updatedAt: serverTimestamp(),
    })
  })
}
