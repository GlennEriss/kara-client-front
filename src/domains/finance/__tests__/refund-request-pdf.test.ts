import { describe, expect, it } from 'vitest'
import { renderRefundPreparationPdf, refundPdfInput } from '../server/refund-request-pdf'

describe('PDF de remboursement à signer dans l’application', () => {
  const input = refundPdfInput.parse({
    refundType: 'FINAL',
    reason: 'Remboursement à la fin du contrat',
    day: '2026-12-07',
    reference: 'version-test',
  })
  const data = {
    productLabel: 'Caisse Spéciale',
    member: { firstName: 'Membre', lastName: 'Fictif' },
    contract: { id: 'CS-TEST' },
  }

  it('génère un PDF de demande versionné avant le paiement', async () => {
    const document = await renderRefundPreparationPdf(data, input, 105000)
    expect(document.filename).toBe('demande-final-CS-TEST-version-test.pdf')
    expect(document.mime).toBe('application/pdf')
    expect(Buffer.from(document.base64, 'base64').subarray(0, 4).toString()).toBe('%PDF')
  })

  it('refuse un montant nul', async () => {
    await expect(renderRefundPreparationPdf(data, input, 0)).rejects.toThrow('montant')
  })
})
