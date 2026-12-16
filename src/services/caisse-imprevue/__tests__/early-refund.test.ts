import { describe, expect, it, vi } from 'vitest'
vi.mock('@/factories/ServiceFactory', () => ({ ServiceFactory: {} }))
vi.mock('@/factories/RepositoryFactory', () => ({ RepositoryFactory: {} }))
import { CaisseImprevueService } from '../CaisseImprevueService'

function fixture(existing: any[] = []) {
  const contract: any = {
    id: 'CI', status: 'ACTIVE', memberId: 'MEMBER', memberFirstName: 'Marie', memberLastName: 'Test',
    paymentFrequency: 'MONTHLY', subscriptionCIDuration: 12, subscriptionCIAmountPerMonth: 10000,
  }
  const payments = [
    { id: 'p1', status: 'PAID', accumulatedAmount: 10000 },
    { id: 'p2', status: 'PAID', accumulatedAmount: 10000 },
    { id: 'p3', status: 'DUE', accumulatedAmount: 0 },
  ]
  const contracts = {
    getContractById: vi.fn(async () => contract),
    updateContract: vi.fn(async (_id: string, patch: any) => Object.assign(contract, patch)),
  }
  const refunds = {
    getEarlyRefundsByContractId: vi.fn(async () => existing),
    getEarlyRefundById: vi.fn(async (_c: string, id: string) => existing.find((r) => r.id === id) ?? null),
    createEarlyRefund: vi.fn(async (_id: string, data: any) => ({ ...data, id: 'NEW' })),
    updateEarlyRefund: vi.fn(async (_c: string, id: string, patch: any) => ({ id, ...patch })),
  }
  const service = new CaisseImprevueService(
    {} as never, {} as never, contracts as never,
    { getAdminById: async () => ({ firstName: 'Admin', lastName: 'Test' }) } as never,
    {
      uploadDocumentFile: vi.fn(async () => ({ url: 'https://example.test/doc', path: 'doc', size: 1 })),
      createDocument: vi.fn(async () => ({ id: 'DOC' })),
    } as never,
    { getPaymentsByContractId: async () => payments } as never,
    {} as never, refunds as never, {} as never,
    { createNotification: async () => {} } as never,
  )
  const input = (withdrawalAmount: number) => ({
    reason: 'Besoin', withdrawalDate: '2026-12-14', withdrawalTime: '10:00', withdrawalAmount,
    withdrawalMode: 'cash' as const, userId: 'ADMIN',
    withdrawalProof: new File(['p'], 'p.jpg', { type: 'image/jpeg' }),
    documentPdf: new File(['d'], 'd.pdf', { type: 'application/pdf' }),
  })
  return { service, contract, contracts, refunds, input }
}

describe('retrait anticipé caisse imprévue', () => {
  it('refuse un montant supérieur au total versé', async () => {
    const f = fixture()
    await expect(f.service.requestEarlyRefundCI('CI', f.input(25000))).rejects.toThrow('total versé')
    expect(f.refunds.createEarlyRefund).not.toHaveBeenCalled()
  })

  it('accepte une nouvelle demande après une demande refusée', async () => {
    const f = fixture([{ id: 'OLD', type: 'EARLY', status: 'REJECTED' }])
    await f.service.requestEarlyRefundCI('CI', f.input(20000))
    expect(f.refunds.createEarlyRefund).toHaveBeenCalled()
  })

  it('remet le contrat en cours quand le retrait qui l’avait résilié est refusé', async () => {
    const f = fixture([{ id: 'R1', type: 'EARLY', status: 'APPROVED', documentId: 'DOC' }])
    Object.assign(f.contract, { status: 'CANCELED', earlyRefundDocumentId: 'DOC' })
    await f.service.rejectRefundCI('CI', 'R1', { reason: 'Erreur de saisie', userId: 'ADMIN' })
    expect(f.refunds.updateEarlyRefund).toHaveBeenCalledWith('CI', 'R1', expect.objectContaining({ status: 'REJECTED', rejectionReason: 'Erreur de saisie' }))
    expect(f.contract.status).toBe('ACTIVE')
    expect(f.contract.earlyRefundDocumentId).toBeNull()
  })

  it('ne refuse pas une demande déjà remise', async () => {
    const f = fixture([{ id: 'R1', type: 'EARLY', status: 'PAID' }])
    await expect(f.service.rejectRefundCI('CI', 'R1', { reason: 'x', userId: 'ADMIN' })).rejects.toThrow()
    expect(f.refunds.updateEarlyRefund).not.toHaveBeenCalled()
  })
})
