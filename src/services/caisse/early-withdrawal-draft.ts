import { z } from 'zod'
import { earlyRefundCISchema } from '@/schemas/caisse-imprevue/early-refund-ci.schema'

const fields = earlyRefundCISchema.shape

export const earlyWithdrawalDraftDetails = z.object({
  reason: z.string().trim().min(10, 'Le motif doit contenir au moins 10 caractères.').max(500, 'Le motif ne peut pas dépasser 500 caractères.'),
  withdrawalDate: fields.withdrawalDate,
  withdrawalTime: fields.withdrawalTime,
  withdrawalAmount: fields.withdrawalAmount,
  withdrawalMode: fields.withdrawalMode,
  withFees: fields.withFees,
  paymentMethodOther: fields.paymentMethodOther,
}).superRefine((values, ctx) => {
  if ((values.withdrawalMode === 'airtel_money' || values.withdrawalMode === 'mobicash') && values.withFees === undefined) {
    ctx.addIssue({ code: 'custom', path: ['withFees'], message: 'Précisez avec ou sans frais.' })
  }
  if (values.withdrawalMode === 'other' && !values.paymentMethodOther) {
    ctx.addIssue({ code: 'custom', path: ['paymentMethodOther'], message: 'Précisez le mode de règlement.' })
  }
}).transform(({ withdrawalMode, withFees, paymentMethodOther, ...values }) => ({
  ...values,
  withdrawalMode,
  ...((withdrawalMode === 'airtel_money' || withdrawalMode === 'mobicash') ? { withFees } : {}),
  ...(withdrawalMode === 'other' ? { paymentMethodOther } : {}),
}))

export type EarlyWithdrawalDraftDetails = z.output<typeof earlyWithdrawalDraftDetails>
export interface EarlyWithdrawalDraft {
  revision: string
  details: EarlyWithdrawalDraftDetails
}

export function matchesEarlyWithdrawalDraft(values: Partial<EarlyWithdrawalDraftDetails>, draft?: EarlyWithdrawalDraft | null): boolean {
  if (!draft) return false
  const result = earlyWithdrawalDraftDetails.safeParse(values)
  return result.success && Object.entries(result.data).every(([key, value]) =>
    draft.details[key as keyof EarlyWithdrawalDraftDetails] === value
  )
}
