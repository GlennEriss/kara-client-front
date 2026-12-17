import { describe, expect, it, vi } from 'vitest'
import type { CreditContract, CreditDemand, CreditPayment } from '@/types/types'
import { buildPostTermPenaltyHistory } from '@/utils/credit-losses'

vi.mock('@/db/upload-image.db', () => ({
  createFile: vi.fn(),
  deleteFile: vi.fn(),
}))
vi.mock('@/factories/RepositoryFactory', () => ({
  RepositoryFactory: {
    getContractCIRepository: () => ({}),
    getPaymentCIRepository: () => ({}),
    getMemberRepository: () => ({}),
    getCreditInstallmentRepository: () => ({}),
    getDocumentRepository: () => ({}),
  },
}))
vi.mock('@/factories/ServiceFactory', () => ({
  ServiceFactory: {
    getNotificationService: () => ({ createNotification: vi.fn() }),
  },
}))
import { CreditSpecialeService } from '../CreditSpecialeService'

// Cas réel : crédit aide de 677 000 FCFA, 250 000 versés, transformé avec 427 000 de reste.
const aide = (patch: Partial<CreditContract> = {}) =>
  ({
    id: 'MK_CA_9361',
    creditType: 'AIDE',
    status: 'TRANSFORMED',
    clientId: 'member-1',
    clientFirstName: 'GUY ROBERT',
    clientLastName: 'GNOUNDOU',
    clientContacts: ['+24100000000'],
    amount: 677_000,
    totalAmount: 677_000,
    amountPaid: 250_000,
    amountRemaining: 427_000,
    duration: 3,
    interestRate: 0,
    monthlyPaymentAmount: 225_667,
    firstPaymentDate: new Date('2026-10-17'),
    createdAt: new Date('2026-09-18'),
    transformedAt: new Date('2026-12-16T14:15:00'),
    guarantorId: 'guarantor-1',
    guarantorFirstName: 'Jean',
    guarantorLastName: 'Garant',
    guarantorRelation: 'Frère',
    guarantorIsMember: true,
    ...patch,
  }) as CreditContract

function fixture(source: CreditContract, demands: Record<string, CreditDemand> = {}) {
  const contracts: Record<string, CreditContract> = { [source.id]: source }
  const updateContract = vi.fn(async (id: string, patch: Partial<CreditContract>) => {
    contracts[id] = { ...contracts[id], ...patch }
    return contracts[id]
  })
  const createContract = vi.fn(async (data: Omit<CreditContract, 'id'>, id: string) => {
    contracts[id] = { ...(data as CreditContract), id }
    return contracts[id]
  })
  const createDemand = vi.fn(async (data: Omit<CreditDemand, 'id'>, id: string) => {
    demands[id] = { ...(data as CreditDemand), id }
    return demands[id]
  })
  const updateDemand = vi.fn(async (id: string, patch: Partial<CreditDemand>) => {
    demands[id] = { ...demands[id], ...patch }
    return demands[id]
  })
  const getUnpaidPenaltiesByCreditId = vi.fn(async () => [])
  const service = new CreditSpecialeService(
    { createDemand, updateDemand, getDemandById: async (id: string) => demands[id] ?? null } as never,
    {
      getContractById: async (id: string) => contracts[id] ?? null,
      getContractsWithFilters: async () => [],
      updateContract,
      createContract,
    } as never,
    { getPaymentsByCreditId: async () => [] as CreditPayment[] } as never,
    { getUnpaidPenaltiesByCreditId } as never,
    {} as never,
    {} as never,
    {
      members: { getMemberById: async () => ({ matricule: '9361.MK.010101' }) } as never,
      notifications: { createNotification: vi.fn(), notifyMember: vi.fn() } as never,
    },
  )
  return { service, contracts, demands, updateContract, createDemand, getUnpaidPenaltiesByCreditId }
}

describe('bascule d’un crédit aide transformé en crédit spécial', () => {
  it('crée une demande de crédit spécial préremplie avec le reste dû, sans contrôle des pénalités', async () => {
    const { service, contracts, getUnpaidPenaltiesByCreditId } = fixture(aide())
    const demand = await service.createTakeoverDemand('MK_CA_9361', 'admin-1')

    expect(demand).toMatchObject({
      creditType: 'SPECIALE',
      status: 'PENDING',
      amount: 427_000,
      clientId: 'member-1',
      guarantorId: 'guarantor-1',
      guarantorIsMember: true,
      takeover: { sourceContractId: 'MK_CA_9361', sourceCreditType: 'AIDE', amount: 427_000 },
      createdBy: 'admin-1',
    })
    expect(demand.cause).toContain('MK_CA_9361')
    expect(contracts.MK_CA_9361.takeoverDemandId).toBe(demand.id)
    // Les pénalités de la caisse aide ne bloquent pas la reprise.
    expect(getUnpaidPenaltiesByCreditId).not.toHaveBeenCalled()
  })

  it('refuse un crédit non transformé, déjà repris, ou avec une demande en cours', async () => {
    await expect(fixture(aide({ status: 'PARTIAL' })).service.createTakeoverDemand('MK_CA_9361', 'a'))
      .rejects.toThrow('« Transformé »')
    await expect(fixture(aide({ takeoverContractId: 'MK_CS_1' })).service.createTakeoverDemand('MK_CA_9361', 'a'))
      .rejects.toThrow('déjà été repris')
    const pending = { id: 'DEM-1', status: 'PENDING' } as CreditDemand
    await expect(fixture(aide({ takeoverDemandId: 'DEM-1' }), { 'DEM-1': pending }).service.createTakeoverDemand('MK_CA_9361', 'a'))
      .rejects.toThrow('déjà en cours')
    const rejected = { id: 'DEM-1', status: 'REJECTED' } as CreditDemand
    await expect(fixture(aide({ takeoverDemandId: 'DEM-1' }), { 'DEM-1': rejected }).service.createTakeoverDemand('MK_CA_9361', 'a'))
      .resolves.toMatchObject({ amount: 427_000 })
  })

  it('crée le contrat relié au crédit aide, sans décaissement, et arrête les pénalités à la bascule', async () => {
    const { service, contracts, demands } = fixture(aide())
    const demand = await service.createTakeoverDemand('MK_CA_9361', 'admin-1')
    demands[demand.id] = { ...demands[demand.id], status: 'APPROVED', score: 5 }
    const simulation = {
      amount: 427_000,
      interestRate: 5,
      monthlyPaymentAmount: 70_000,
      duration: 7,
      firstPaymentDate: new Date('2027-01-17'),
      totalAmount: 490_000,
      disbursementPaymentMode: 'cash' as const,
      disbursementLocation: 'Libreville',
      disbursementDate: new Date('2020-01-01'),
    }

    await expect(service.createContractFromDemand(demand.id, 'admin-1', { ...simulation, amount: 400_000 }))
      .rejects.toThrow('reste dû repris')

    const created = await service.createContractFromDemand(demand.id, 'admin-1', simulation)
    expect(created).toMatchObject({ creditType: 'SPECIALE', amount: 427_000, parentContractId: 'MK_CA_9361' })
    expect(created.disbursementPaymentMode).toBeUndefined()
    expect(created.disbursementLocation).toBeUndefined()
    expect(created.disbursementDate?.getFullYear()).not.toBe(2020)

    const source = contracts.MK_CA_9361
    expect(source.takeoverContractId).toBe(created.id)
    expect(source.takeoverAt).toBeInstanceOf(Date)

    // Pénalités : 17/01 générée avant la bascule, plus rien après.
    const takenOver = { ...source, takeoverAt: new Date('2027-01-20') }
    const history = buildPostTermPenaltyHistory(takenOver, [{ id: 'p', creditId: source.id, amount: 250_000, paymentDate: new Date('2026-10-17') } as CreditPayment], new Date('2027-06-01'))
    expect(history.map((row) => row.lossAmount)).toEqual([42_700])

    await expect(service.createTakeoverDemand('MK_CA_9361', 'admin-1')).rejects.toThrow('déjà été repris')
  })
})
