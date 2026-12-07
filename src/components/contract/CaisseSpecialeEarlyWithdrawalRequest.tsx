'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import EarlyWithdrawalRequestModal from '@/components/shared/EarlyWithdrawalRequestModal'
import { discardEarlyWithdrawalDraft, saveEarlyWithdrawalDraft } from '@/db/caisse/early-withdrawal-draft.db'
import { requestEarlyRefund } from '@/services/caisse/mutations'
import { resolveContractEndAt } from '@/services/caisse/contractDates'
import type { EarlyWithdrawalDraft } from '@/services/caisse/early-withdrawal-draft'
import { WITHDRAWAL_MODES } from '@/schemas/caisse-imprevue/early-refund-ci.schema'
import type { User } from '@/types/types'

type DepositContract = {
  id?: string
  memberId?: string
  groupeId?: string
  contractType?: string
  caisseType?: string
  monthsPlanned?: number
  contractStartAt?: Date
  contractEndAt?: Date
  firstPaymentDate?: Date | string
  earlyWithdrawalDraft?: EarlyWithdrawalDraft
}

const caisseTypeLabels: Record<string, string> = {
  STANDARD: 'Standard',
  JOURNALIERE: 'Journalière',
  LIBRE: 'Libre',
  STANDARD_CHARITABLE: 'Standard charitable',
  JOURNALIERE_CHARITABLE: 'Journalière charitable',
  LIBRE_CHARITABLE: 'Libre charitable',
}

export function CaisseSpecialeEarlyWithdrawalRequest({
  contractId,
  contract,
  member,
  memberDisplayName,
  monthlyAmountLabel,
  maxAmount,
  isOpen,
  onClose,
  onChanged,
}: {
  contractId: string
  contract: DepositContract
  member?: User | null
  memberDisplayName: string
  monthlyAmountLabel: string
  maxAmount: number
  isOpen: boolean
  onClose: () => void
  onChanged: () => Promise<unknown>
}) {
  const [draft, setDraft] = useState(contract.earlyWithdrawalDraft)
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    setDraft(contract.earlyWithdrawalDraft)
  }, [contract.earlyWithdrawalDraft])

  const notifyChanged = async () => {
    try {
      await onChanged()
    } catch {
      toast.info('Actualisez la fiche pour afficher le dernier état de la demande.')
    }
  }

  return (
    <EarlyWithdrawalRequestModal
      approvalOnly
      isOpen={isOpen}
      onClose={onClose}
      isSubmitting={isSubmitting}
      memberDisplayName={memberDisplayName}
      contractDisplayLabel={`Contrat #${contractId} - Caisse Spéciale`}
      monthlyAmountLabel={monthlyAmountLabel}
      maxAmount={maxAmount}
      submitLabel="Soumettre pour validation"
      description="Préparez la demande, faites signer le PDF puis joignez-le pour validation."
      preparation={{
        draft,
        save: async details => {
          const saved = await saveEarlyWithdrawalDraft(contractId, draft?.revision ?? null, details)
          setDraft(saved)
          await notifyChanged()
        },
        discard: async () => {
          if (!draft) return
          await discardEarlyWithdrawalDraft(contractId, draft.revision)
          setDraft(undefined)
          await notifyChanged()
        },
        filename: saved => `retrait-anticipe-${contractId}-${saved.revision}.pdf`,
        pdf: saved => {
          const details = saved.details
          const mode = details.paymentMethodOther || WITHDRAWAL_MODES.find(item => item.value === details.withdrawalMode)?.label
          const feeLabel = details.withFees === undefined ? '' : details.withFees ? ' (avec frais)' : ' (sans frais)'
          const isGroup = contract.contractType === 'GROUP' || Boolean(contract.groupeId && !contract.memberId)
          return {
            productLabel: 'Caisse Spéciale',
            type: 'EARLY',
            member: isGroup ? {
              lastName: memberDisplayName,
              matricule: contract.groupeId,
            } : {
              ...member,
              lastName: member?.lastName || memberDisplayName,
              matricule: member?.matricule ?? contract.memberId,
            },
            contract: {
              id: contractId,
              formula: caisseTypeLabels[contract.caisseType ?? ''],
              durationMonths: contract.monthsPlanned,
              startDate: contract.contractStartAt ?? contract.firstPaymentDate,
              endDate: resolveContractEndAt(contract),
            },
            request: {
              amount: details.withdrawalAmount,
              paymentMode: mode ? mode + feeLabel : undefined,
              reason: details.reason,
              requestedAt: details.withdrawalDate,
              preparationReference: saved.revision,
              preparationTime: details.withdrawalTime,
            },
          }
        },
      }}
      onSubmit={async form => {
        if (!draft) throw new Error('Enregistrez d’abord la préparation pour signature.')
        setIsSubmitting(true)
        try {
          await requestEarlyRefund(contractId, { ...form, draftRevision: draft.revision })
          setDraft(undefined)
          toast.success('Demande signée soumise pour validation.')
          await notifyChanged()
        } catch (error) {
          toast.error(error instanceof Error ? error.message : 'Impossible de soumettre la demande.')
          throw error
        } finally {
          setIsSubmitting(false)
        }
      }}
    />
  )
}
