import { createElement } from 'react'
import { renderToBuffer } from '@react-pdf/renderer'
import { z } from 'zod'
import DemandeRemboursementPDF, { type RefundRequestPdfData } from '@/components/pdf/mutuelle/DemandeRemboursementPDF'
import { WITHDRAWAL_MODES } from '@/schemas/caisse-imprevue/early-refund-ci.schema'
import { nativePdfLogo } from '@/domains/mobile-admin/server/pdf-logo'

export const refundPdfInput = z.object({
  refundType: z.enum(['EARLY', 'FINAL']),
  reason: z.string().trim().min(10).max(500),
  amount: z.coerce.number().int().positive().optional(),
  day: z.iso.date().optional(),
  time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  mode: z.enum(['cash', 'bank_transfer', 'airtel_money', 'mobicash', 'other']).optional(),
  paymentMethodOther: z.string().trim().max(80).optional(),
  reference: z.string().regex(/^[A-Za-z0-9-]{1,40}$/),
})

export async function renderRefundPreparationPdf(
  data: Pick<RefundRequestPdfData, 'productLabel' | 'member' | 'contract'>,
  input: z.infer<typeof refundPdfInput>,
  amount: number,
) {
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Renseignez un montant de remboursement valide.')
  const buffer = await renderToBuffer(createElement<any>(DemandeRemboursementPDF, {
    logoSrc: await nativePdfLogo(),
    data: {
      ...data,
      type: input.refundType,
      request: {
        amount,
        reason: input.reason,
        paymentMode: input.paymentMethodOther || WITHDRAWAL_MODES.find(mode => mode.value === input.mode)?.label,
        requestedAt: input.day,
        preparationReference: input.reference,
        preparationTime: input.time,
      },
    },
  }))
  return {
    base64: buffer.toString('base64'),
    mime: 'application/pdf',
    filename: `demande-${input.refundType.toLowerCase()}-${data.contract.id}-${input.reference}.pdf`,
  }
}
