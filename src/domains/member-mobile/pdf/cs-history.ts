/* eslint-disable no-restricted-imports -- Réutilise le gabarit officiel des versements après contrôle de propriété membre. */
// Parcours et pagination : kara-members-front/features/caisse-speciale/services/versementPdfExport.ts.
import { gabonDateISO } from '@/utils/gabon-date'
import jsPDF from 'jspdf'
import { buildVersementPDFFirstTwoPages } from '@/services/caisse/versementPdfExport'
import type { FinancePdfDelivery } from '@/services/finance-pdf-delivery'
export type GenerateFullVersementPdfParams = {
  contract: any
  contractId: string
  member: any
  group: any
  payments: any[]
  getAdminDisplayName: (id: string) => string
}
export async function generateFullVersementPDF(
  params: GenerateFullVersementPdfParams,
  delivery: FinancePdfDelivery,
): Promise<void> {
  const { contract, contractId, member, group, payments, getAdminDisplayName } =
    params
  const logoDataUrl = delivery.logo
  const sortedPayments = [...payments].sort(
    (a, b) => a.dueMonthIndex - b.dueMonthIndex,
  )
  const doc = new jsPDF('l', 'mm', 'a4')
  const { drawPaymentBlock, firstBlockY, drawFooter } = buildVersementPDFFirstTwoPages(doc, {
    contract,
    contractId,
    member,
    group,
    sortedPayments,
    logoDataUrl,
    getAdminDisplayName,
  })

  // Les blocs s'enchaînent ; drawPaymentBlock ouvre une page quand il le faut
  // et ignore les échéances sans versement enregistré.
  let blockY = firstBlockY
  sortedPayments.forEach((payment) => {
    const end = drawPaymentBlock(payment, blockY)
    if (end !== blockY) blockY = end + 6
  })
  drawFooter()

  const dateStr = gabonDateISO()
  await delivery.deliver(
    doc,
    `historique_versement_caisse_speciale_${contractId}_${dateStr}.pdf`,
  )
}
