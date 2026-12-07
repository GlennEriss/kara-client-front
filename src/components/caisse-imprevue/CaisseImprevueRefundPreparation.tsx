'use client'

import { useAuth } from '@/hooks/useAuth'
import { useMember } from '@/hooks/useMembers'
import { useContractPaymentStats, useRequestEarlyRefundCI, useRequestFinalRefundCI } from '@/hooks/caisse-imprevue'
import { firebaseCollectionNames } from '@/constantes/firebase-collection-names'
import EarlyWithdrawalRequestModal from '@/components/shared/EarlyWithdrawalRequestModal'
import { useRefundSignaturePreparation } from '@/components/refunds/useRefundSignaturePreparation'
import type { ContractCI } from '@/types/types'
import { buildCIRefundRequestData } from './refundRequestPdfData'
import { toast } from 'sonner'

export interface CaisseImprevueRefundProps {
  isOpen: boolean
  onClose: () => void
  contract: ContractCI
  onSuccess?: () => void | Promise<void>
}

export function CaisseImprevueRefundPreparation({
  isOpen, onClose, contract, onSuccess, type,
}: CaisseImprevueRefundProps & { type: 'EARLY' | 'FINAL' }) {
  const { user } = useAuth()
  const { data: member } = useMember(contract.memberId)
  const { data: stats } = useContractPaymentStats(contract.id)
  const early = useRequestEarlyRefundCI()
  const final = useRequestFinalRefundCI()
  const isFinal = type === 'FINAL'
  const preparation = useRefundSignaturePreparation(
    firebaseCollectionNames.contractsCI,
    contract.id,
    isFinal ? 'finalRefundDraft' : 'earlyWithdrawalDraft',
    isOpen,
  )
  const amount = stats?.totalAmountPaid ?? 0
  const memberName = [member?.firstName ?? contract.memberFirstName, member?.lastName ?? contract.memberLastName].filter(Boolean).join(' ')

  return (
    <EarlyWithdrawalRequestModal
      isOpen={isOpen && !preparation.isLoading}
      onClose={onClose}
      isSubmitting={early.isPending || final.isPending}
      approvalOnly={!isFinal}
      allowOtherMode={!isFinal}
      memberDisplayName={memberName}
      contractDisplayLabel={`Contrat #${contract.id} - Caisse Imprévue`}
      maxAmount={amount}
      lockAmount={isFinal}
      separateHandover={isFinal}
      collectFees={!isFinal}
      title={isFinal ? 'Remboursement final' : 'Retrait anticipé'}
      description={isFinal
        ? 'Préparez le PDF à signer. Revenez avec le document signé et la preuve lorsque les fonds ont été réellement remis.'
        : 'Préparez le PDF à signer. Revenez avec le document signé avant de valider la demande.'}
      submitLabel={isFinal ? 'Confirmer la remise des fonds' : 'Approuver la demande signée'}
      preparation={{
        draft: preparation.data,
        save: preparation.save,
        discard: preparation.discard,
        filename: saved => `caisse-imprevue-${type.toLowerCase()}-${contract.id}-${saved.revision}.pdf`,
        pdf: ({ details, revision }) => {
          const data = buildCIRefundRequestData({
            contract,
            member,
            type,
            amount: details.withdrawalAmount,
            withdrawalMode: details.withdrawalMode,
            paymentMethodOther: details.paymentMethodOther,
            reason: details.reason,
            requestedAt: details.withdrawalDate,
          })
          return { ...data, request: { ...data.request, preparationReference: revision, preparationTime: details.withdrawalTime } }
        },
      }}
      onSubmit={async values => {
        const draft = preparation.data
        if (!draft || !user?.uid) {
          toast.error('Reconnectez-vous et reprenez la préparation avant de continuer.')
          throw new Error('Préparation indisponible.')
        }
        try {
          await preparation.assertCurrent(draft.revision)
        } catch (error) {
          toast.error(error instanceof Error ? error.message : 'Impossible de vérifier la préparation.')
          throw error
        }
        if (isFinal) {
          if (values.withdrawalMode === 'other') throw new Error('Choisissez un autre mode de remise.')
          if (!values.handoverDate || !values.handoverTime) throw new Error('Renseignez la remise réelle.')
          await final.mutateAsync({
            ...values,
            withdrawalDate: values.handoverDate,
            withdrawalTime: values.handoverTime,
            withdrawalMode: values.withdrawalMode,
            contractId: contract.id,
            userId: user.uid,
          })
        } else {
          await early.mutateAsync({ formData: values, contractId: contract.id, userId: user.uid })
        }
        try {
          await preparation.discard()
          await onSuccess?.()
        } catch {
          toast.info('Actualisez le contrat pour afficher le remboursement enregistré.')
        }
      }}
    />
  )
}
