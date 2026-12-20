import type { CommissionPaymentPlacement, Placement } from '@/types/types'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const adminRepository = {}

vi.mock('@/factories/RepositoryFactory', () => ({
  RepositoryFactory: {
    getAdminRepository: () => adminRepository,
    getMemberRepository: () => ({}),
    getPlacementDemandRepository: () => ({}),
  },
}))

vi.mock('@/factories/ServiceFactory', () => ({
  ServiceFactory: {
    getNotificationService: () => ({ createNotification: vi.fn() }),
  },
}))

const logAdminAction = vi.fn().mockResolvedValue(undefined)
vi.mock('@/services/audit/auditLog', () => ({
  logAdminAction: (...args: unknown[]) => logAdminAction(...args),
}))

import { PlacementService } from '@/services/placement/PlacementService'

const activePlacement = {
  id: 'placement-1',
  benefactorId: 'member-1',
  amount: 1_000_000,
  rate: 5,
  periodMonths: 3,
  payoutMode: 'MonthlyCommission_CapitalEnd',
  status: 'Active',
  startDate: new Date('2026-01-01T00:00:00'),
  createdAt: new Date('2026-01-01T00:00:00'),
  updatedAt: new Date('2026-01-01T00:00:00'),
  createdBy: 'admin-1',
} satisfies Placement

const dueCommission = {
  id: 'commission-1',
  placementId: activePlacement.id,
  dueDate: new Date('2026-02-01T00:00:00'),
  amount: 50_000,
  status: 'Due',
  createdAt: new Date(),
  updatedAt: new Date(),
  createdBy: 'admin-1',
} satisfies CommissionPaymentPlacement

describe('PlacementService - noyau financier', () => {
  let placementRepository: {
    getById: ReturnType<typeof vi.fn>
    listCommissions: ReturnType<typeof vi.fn>
    updateCommission: ReturnType<typeof vi.fn>
    update: ReturnType<typeof vi.fn>
    saveEarlyExit: ReturnType<typeof vi.fn>
    getAll: ReturnType<typeof vi.fn>
    createCommissions: ReturnType<typeof vi.fn>
    create: ReturnType<typeof vi.fn>
  }
  let documentRepository: {
    uploadDocumentFile: ReturnType<typeof vi.fn>
    createDocument: ReturnType<typeof vi.fn>
  }
  let memberRepository: {
    getMemberById: ReturnType<typeof vi.fn>
    updateMemberRoles: ReturnType<typeof vi.fn>
  }
  let notificationService: {
    createNotification: ReturnType<typeof vi.fn>
  }
  let service: PlacementService

  beforeEach(() => {
    placementRepository = {
      getById: vi.fn(),
      listCommissions: vi.fn(),
      updateCommission: vi.fn(),
      update: vi.fn(),
      saveEarlyExit: vi.fn(),
      getAll: vi.fn(),
      createCommissions: vi.fn(),
      create: vi.fn(),
    }
    documentRepository = {
      uploadDocumentFile: vi.fn(),
      createDocument: vi.fn(),
    }
    memberRepository = {
      getMemberById: vi.fn(),
      updateMemberRoles: vi.fn(),
    }
    notificationService = {
      createNotification: vi.fn(),
    }
    logAdminAction.mockClear()

    service = new PlacementService(
      placementRepository as any,
      {} as any,
      documentRepository as any,
      memberRepository as any,
      notificationService as any,
      {} as any
    )
  })

  it('applique les invariants financiers avant toute création', async () => {
    await expect(service.createPlacement({
      benefactorId: activePlacement.benefactorId,
      amount: 999,
      rate: activePlacement.rate,
      periodMonths: activePlacement.periodMonths,
      payoutMode: activePlacement.payoutMode,
      startDate: activePlacement.startDate,
      createdBy: 'admin-1',
    }, 'admin-1')).rejects.toThrow('capital')

    expect(memberRepository.getMemberById).not.toHaveBeenCalled()
    expect(placementRepository.create).not.toHaveBeenCalled()
  })

  it.each([
    [{ amount: 999 }, 'capital'],
    [{ amount: 1_000.5 }, 'capital'],
    [{ amount: 100_000_001 }, 'capital'],
    [{ amount: Number.NaN }, 'capital'],
    [{ rate: -0.01 }, 'taux mensuel'],
    [{ rate: 10.01 }, 'taux mensuel'],
    [{ rate: Number.POSITIVE_INFINITY }, 'taux mensuel'],
    [{ periodMonths: 0 }, 'durée'],
    [{ periodMonths: 8 }, 'durée'],
    [{ periodMonths: 1.5 }, 'durée'],
  ])('refuse les paramètres financiers hors invariants lors d’une mise à jour', async (data, message) => {
    await expect(service.updatePlacement(activePlacement.id, data, 'admin-1'))
      .rejects.toThrow(message)
    expect(placementRepository.update).not.toHaveBeenCalled()
  })

  it('accepte les bornes des invariants financiers lors d’une mise à jour', async () => {
    placementRepository.getById.mockResolvedValue({ ...activePlacement, status: 'Draft' })
    placementRepository.update.mockResolvedValue({
      ...activePlacement,
      amount: 100_000_000,
      rate: 10,
      periodMonths: 7,
    })

    await service.updatePlacement(activePlacement.id, {
      amount: 100_000_000,
      rate: 10,
      periodMonths: 7,
    }, 'admin-1')

    expect(placementRepository.update).toHaveBeenCalledWith(
      activePlacement.id,
      expect.objectContaining({ amount: 100_000_000, rate: 10, periodMonths: 7 })
    )
  })

  it('refuse de modifier un placement dont le contrat est signé', async () => {
    placementRepository.getById.mockResolvedValue(activePlacement)

    await expect(service.updatePlacement(activePlacement.id, { rate: 2 }, 'admin-1'))
      .rejects.toThrow('brouillon')
    expect(placementRepository.update).not.toHaveBeenCalled()
  })

  it('met à jour le nom du bienfaiteur quand il change sur un brouillon', async () => {
    placementRepository.getById.mockResolvedValue({ ...activePlacement, status: 'Draft' })
    memberRepository.getMemberById.mockResolvedValue({ id: 'member-2', lastName: 'NZE', firstName: 'Paul', contacts: ['+241 77 11 22 33'] })
    placementRepository.update.mockResolvedValue(activePlacement)

    await service.updatePlacement(activePlacement.id, { benefactorId: 'member-2' }, 'admin-1')

    expect(placementRepository.update).toHaveBeenCalledWith(
      activePlacement.id,
      expect.objectContaining({ benefactorId: 'member-2', benefactorName: 'NZE Paul', benefactorPhone: '+241 77 11 22 33' })
    )
  })

  describe('convention d’échéancier', () => {
    const createArrearsPlacement = async (payoutMode: Placement['payoutMode']) => {
      memberRepository.getMemberById.mockResolvedValue({ id: 'member-1', matricule: '0001', roles: ['Bienfaiteur'] })
      placementRepository.create.mockImplementation(async (data: any) => ({ ...data, id: 'placement-new' }))

      return service.createPlacement({
        benefactorId: 'member-1',
        amount: 1_000_000,
        rate: 5,
        periodMonths: 3,
        payoutMode,
        startDate: new Date('2026-08-06T00:00:00'),
        createdBy: 'admin-1',
      } as any, 'admin-1')
    }

    it('estampille les nouveaux placements à terme échu', async () => {
      await createArrearsPlacement('MonthlyCommission_CapitalEnd')

      expect(placementRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ commissionConvention: 'arrears' }),
        expect.any(String)
      )
    })

    it('fait courir un placement à terme échu sur la durée pleine', async () => {
      const created = await createArrearsPlacement('MonthlyCommission_CapitalEnd')

      // Remise le 06/08, 3 mois pleins : fin le 06/11 et non le 06/10.
      expect(created.startDate).toEqual(new Date('2026-08-06T00:00:00'))
      expect(created.endDate).toEqual(new Date('2026-11-06T00:00:00'))
      expect(created.nextCommissionDate).toEqual(new Date('2026-09-06T00:00:00'))
    })

    it('génère la 1re commission un mois après la remise en terme échu', async () => {
      const placement = {
        ...activePlacement,
        commissionConvention: 'arrears' as const,
        startDate: new Date('2026-08-06T00:00:00'),
        endDate: new Date('2026-11-06T00:00:00'),
      }
      placementRepository.createCommissions.mockResolvedValue([])
      placementRepository.listCommissions.mockResolvedValue([])
      placementRepository.update.mockResolvedValue(placement)

      await (service as any).generateCommissions(placement, 'admin-1')

      const [, commissions] = placementRepository.createCommissions.mock.calls[0]
      expect(commissions.map((c: any) => c.dueDate)).toEqual([
        new Date('2026-09-06T00:00:00'),
        new Date('2026-10-06T00:00:00'),
        new Date('2026-11-06T00:00:00'),
      ])
    })

    it('conserve l’échéancier historique des placements sans convention', async () => {
      // Aucun `commissionConvention` : document créé avant le changement.
      const legacy = {
        ...activePlacement,
        startDate: new Date('2026-08-06T00:00:00'),
        endDate: new Date('2026-10-06T00:00:00'),
      }
      placementRepository.createCommissions.mockResolvedValue([])
      placementRepository.listCommissions.mockResolvedValue([])
      placementRepository.update.mockResolvedValue(legacy)

      await (service as any).generateCommissions(legacy, 'admin-1')

      const [, commissions] = placementRepository.createCommissions.mock.calls[0]
      expect(commissions.map((c: any) => c.dueDate)).toEqual([
        new Date('2026-08-06T00:00:00'),
        new Date('2026-09-06T00:00:00'),
        new Date('2026-10-06T00:00:00'),
      ])
    })

    it('ne bascule pas la convention d’un placement existant lors d’une mise à jour', async () => {
      placementRepository.getById.mockResolvedValue({
        ...activePlacement,
        status: 'Draft',
        startDate: new Date('2026-08-06T00:00:00'),
      })
      placementRepository.update.mockResolvedValue(activePlacement)

      await service.updatePlacement(activePlacement.id, { periodMonths: 3 }, 'admin-1')

      // Convention legacy conservée : fin = début + (durée - 1).
      expect(placementRepository.update).toHaveBeenCalledWith(
        activePlacement.id,
        expect.objectContaining({ endDate: new Date('2026-10-06T00:00:00') })
      )
    })

    it('fait courir le placement depuis la date de la demande, pas depuis la remise des fonds', async () => {
      const demand = {
        id: 'demand-1',
        benefactorId: 'member-1',
        amount: 1_000_000,
        rate: 5,
        periodMonths: 3,
        payoutMode: 'MonthlyCommission_CapitalEnd' as const,
        desiredDate: '2026-08-06',
        status: 'APPROVED' as const,
        createdAt: new Date(),
        updatedAt: new Date(),
        createdBy: 'admin-1',
      }
      memberRepository.getMemberById.mockResolvedValue({ id: 'member-1', matricule: '0001', roles: ['Bienfaiteur'] })
      placementRepository.create.mockImplementation(async (data: any) => ({ ...data, id: 'placement-new' }))
      const demandRepository = {
        getDemandById: vi.fn().mockResolvedValue(demand),
        updateDemand: vi.fn().mockResolvedValue({ ...demand, status: 'CONVERTED' }),
      }
      const localService = new PlacementService(
        placementRepository as any,
        {} as any,
        documentRepository as any,
        memberRepository as any,
        notificationService as any,
        demandRepository as any
      )

      await localService.convertDemandToPlacement('demand-1', 'admin-1', {
        // Remise effectuée bien plus tard : elle ne doit pas décaler l'échéancier.
        handoverDate: new Date('2026-09-20T00:00:00'),
        // Un appelant qui dériverait `startDate` de la remise doit être ignoré :
        // c'est précisément la régression corrigée ici.
        startDate: new Date('2026-09-20T10:30:00'),
      } as any)

      // `desiredDate` est une date nue « YYYY-MM-DD » : on compare à son propre
      // parsing plutôt qu'à un littéral, pour ne pas dépendre du fuseau du CI.
      expect(placementRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ startDate: new Date(demand.desiredDate) }),
        expect.any(String)
      )
    })

    it('place l’unique échéance du mode « tout à la fin » au terme du placement', async () => {
      const created = await createArrearsPlacement('CapitalPlusCommission_End')

      expect(created.endDate).toEqual(new Date('2026-11-06T00:00:00'))
      expect(created.nextCommissionDate).toEqual(new Date('2026-11-06T00:00:00'))
    })
  })

  it('refuse un paiement dont le montant soumis diffère du montant dû avant tout upload', async () => {
    placementRepository.getById.mockResolvedValue(activePlacement)
    placementRepository.listCommissions.mockResolvedValue([dueCommission])

    await expect(
      service.payCommissionWithProof(
        activePlacement.id,
        dueCommission.id,
        new File(['proof'], 'proof.png', { type: 'image/png' }),
        activePlacement.benefactorId,
        new Date(),
        'admin-1',
        { paidAmount: 49_999, paymentMode: 'cash' }
      )
    ).rejects.toThrow('exactement de 50000 FCFA')

    expect(documentRepository.uploadDocumentFile).not.toHaveBeenCalled()
    expect(placementRepository.updateCommission).not.toHaveBeenCalled()
  })

  it('enregistre le montant contrôlé sans clôturer automatiquement le placement', async () => {
    const paidCommission = { ...dueCommission, status: 'Paid' as const, paidAmount: 50_000 }
    placementRepository.getById.mockResolvedValue(activePlacement)
    placementRepository.listCommissions
      .mockResolvedValueOnce([dueCommission])
      .mockResolvedValueOnce([paidCommission])
    documentRepository.uploadDocumentFile.mockResolvedValue({ url: 'url', path: 'path', size: 5 })
    documentRepository.createDocument.mockResolvedValue({ id: 'proof-1' })
    placementRepository.updateCommission
      .mockResolvedValueOnce({ ...dueCommission, proofDocumentId: 'proof-1' })
      .mockResolvedValueOnce(paidCommission)
    placementRepository.update.mockResolvedValue(activePlacement)

    const result = await service.payCommissionWithProof(
      activePlacement.id,
      dueCommission.id,
      new File(['proof'], 'proof.png', { type: 'image/png' }),
      activePlacement.benefactorId,
      new Date('2026-02-01T10:00:00'),
      'admin-1',
      { paidAmount: 50_000, paymentMode: 'cash' }
    )

    expect(result.commission.paidAmount).toBe(50_000)
    expect(placementRepository.updateCommission).toHaveBeenLastCalledWith(
      activePlacement.id,
      dueCommission.id,
      expect.objectContaining({ amount: 50_000, paidAmount: 50_000, status: 'Paid' })
    )
    expect(placementRepository.update).not.toHaveBeenCalledWith(
      activePlacement.id,
      expect.objectContaining({ status: 'Closed' })
    )
  })

  it('refuse la clôture tant qu’une commission n’est pas payée', async () => {
    placementRepository.getById.mockResolvedValue(activePlacement)
    placementRepository.listCommissions.mockResolvedValue([dueCommission])

    await expect(
      service.closePlacement(
        activePlacement.id,
        new File(['pdf'], 'quittance.pdf', { type: 'application/pdf' }),
        'Remboursement intégral du capital',
        'admin-1'
      )
    ).rejects.toThrow('Toutes les commissions doivent être payées')

    expect(documentRepository.uploadDocumentFile).not.toHaveBeenCalled()
  })

  it('enregistre le capital restitué lors de la clôture explicite', async () => {
    const paidCommission = { ...dueCommission, status: 'Paid' as const, paidAmount: 50_000 }
    const closedPlacement = { ...activePlacement, status: 'Closed' as const, capitalRepaidAmount: 1_000_000 }
    placementRepository.getById.mockResolvedValue(activePlacement)
    placementRepository.listCommissions.mockResolvedValue([paidCommission])
    documentRepository.uploadDocumentFile.mockResolvedValue({ url: 'url', path: 'path', size: 5 })
    documentRepository.createDocument.mockResolvedValue({ id: 'final-1' })
    placementRepository.update
      .mockResolvedValueOnce({ ...activePlacement, finalQuittanceDocumentId: 'final-1' })
      .mockResolvedValueOnce(closedPlacement)

    await service.closePlacement(
      activePlacement.id,
      new File(['pdf'], 'quittance.pdf', { type: 'application/pdf' }),
      'Remboursement intégral du capital',
      'admin-1'
    )

    expect(placementRepository.update).toHaveBeenLastCalledWith(
      activePlacement.id,
      expect.objectContaining({
        status: 'Closed',
        capitalRepaidAmount: 1_000_000,
        capitalRepaidAt: expect.any(Date),
      })
    )
    expect(notificationService.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining(
          'Capital restitué : 1\u202f000\u202f000 FCFA. Commissions versées : 50\u202f000 FCFA. Total cumulé versé : 1\u202f050\u202f000 FCFA.'
        ),
        metadata: expect.objectContaining({
          capitalRepaidAmount: 1_000_000,
          paidCommissionsAmount: 50_000,
          totalPaidAmount: 1_050_000,
        }),
      })
    )
  })

  describe('journalisation', () => {
    it('journalise la clôture, chemin appelé directement par l’écran', async () => {
      const paidCommission = { ...dueCommission, status: 'Paid' as const, paidAmount: 50_000 }
      placementRepository.getById.mockResolvedValue(activePlacement)
      placementRepository.listCommissions.mockResolvedValue([paidCommission])
      documentRepository.uploadDocumentFile.mockResolvedValue({ url: 'url', path: 'path', size: 5 })
      documentRepository.createDocument.mockResolvedValue({ id: 'final-1' })
      placementRepository.update.mockResolvedValue({ ...activePlacement, status: 'Closed' as const })

      await service.closePlacement(
        activePlacement.id,
        new File(['pdf'], 'quittance.pdf', { type: 'application/pdf' }),
        'Remboursement intégral du capital',
        'admin-1'
      )
      // La journalisation est « best-effort » : elle part sans être attendue.
      await new Promise((resolve) => setTimeout(resolve, 0))

      expect(logAdminAction).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'validate',
          module: 'placements',
          targetType: 'placement',
          targetId: activePlacement.id,
          adminId: 'admin-1',
        })
      )
    })

    it('journalise le paiement d’une commission en ciblant l’échéance', async () => {
      placementRepository.getById.mockResolvedValue(activePlacement)
      placementRepository.listCommissions.mockResolvedValue([dueCommission])
      placementRepository.updateCommission.mockResolvedValue({ ...dueCommission, status: 'Paid' })
      placementRepository.update.mockResolvedValue(activePlacement)
      documentRepository.uploadDocumentFile.mockResolvedValue({ url: 'url', path: 'path', size: 5 })
      documentRepository.createDocument.mockResolvedValue({ id: 'proof-1' })

      await service.payCommissionWithProof(
        activePlacement.id,
        dueCommission.id,
        new File(['img'], 'preuve.jpg', { type: 'image/jpeg' }),
        activePlacement.benefactorId,
        new Date('2026-02-01T10:00:00'),
        'admin-1',
        { paidAmount: 50_000, paymentMode: 'cash' }
      )
      await new Promise((resolve) => setTimeout(resolve, 0))

      expect(logAdminAction).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'payment',
          module: 'placements',
          targetType: 'commission',
          // L'échéance, pas le placement : c'est ce qui manquait au journal.
          targetId: dueCommission.id,
          metadata: expect.objectContaining({ placementId: activePlacement.id, amount: 50_000 }),
        })
      )
    })
  })

  it('ignore les montants soumis et persiste ceux recalculés à la date effective', async () => {
    // Le client calcule sur le jour courant, le service sur la date de retrait
    // saisie : l'écart ne doit pas bloquer l'enregistrement, seule la valeur
    // recalculée fait foi (ni commission dictée, ni restitution partielle).
    placementRepository.getById.mockResolvedValue(activePlacement)
    placementRepository.listCommissions.mockResolvedValue([])
    placementRepository.update.mockResolvedValue({ ...activePlacement, status: 'EarlyExit' })
    placementRepository.saveEarlyExit.mockResolvedValue({
      id: 'current',
      placementId: activePlacement.id,
      commissionDue: 50_000,
      payoutAmount: 1_050_000,
      requestedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
      createdBy: 'admin-1',
    })
    ;(service as any).notifyEarlyExitRequest = vi.fn().mockResolvedValue(undefined)
    ;(service as any).generateEarlyExitAddendum = vi.fn().mockResolvedValue({ documentId: 'addendum-1' })

    await service.requestEarlyExit(
      activePlacement.id,
      {
        commissionDue: 0,
        payoutAmount: 900_000,
        withdrawalAmount: 900_000,
        withdrawalDate: '2026-02-01',
        withdrawalTime: '10:00',
      },
      activePlacement.benefactorId,
      'admin-1'
    )

    expect(placementRepository.saveEarlyExit).toHaveBeenCalledWith(
      activePlacement.id,
      expect.objectContaining({
        commissionDue: 50_000,
        payoutAmount: 1_050_000,
        withdrawalAmount: 1_050_000,
      })
    )
  })

  it('refuse une date de retrait antérieure au début du placement', async () => {
    placementRepository.getById.mockResolvedValue(activePlacement)

    await expect(
      service.requestEarlyExit(
        activePlacement.id,
        {
          commissionDue: 0,
          payoutAmount: 1_000_000,
          withdrawalAmount: 1_000_000,
          withdrawalDate: '2025-12-15',
          withdrawalTime: '10:00',
        },
        activePlacement.benefactorId,
        'admin-1'
      )
    ).rejects.toThrow('ne peut pas précéder le début du placement')

    expect(placementRepository.saveEarlyExit).not.toHaveBeenCalled()
  })

  it('règle les commissions échues avec la sortie anticipée et annule les suivantes', async () => {
    const dueCommission2 = { ...dueCommission, id: 'commission-2', dueDate: new Date('2026-03-01') }
    const canceledCommissions = [
      { ...dueCommission, status: 'Paid' as const, settledByEarlyExit: true },
      { ...dueCommission2, status: 'Canceled' as const },
    ]
    const earlyExit = {
      id: 'current',
      placementId: activePlacement.id,
      commissionDue: 50_000,
      payoutAmount: 1_050_000,
      requestedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
      createdBy: 'admin-1',
    }

    placementRepository.getById.mockResolvedValue(activePlacement)
    placementRepository.saveEarlyExit.mockResolvedValue(earlyExit)
    placementRepository.update.mockResolvedValue({ ...activePlacement, status: 'EarlyExit' })
    placementRepository.listCommissions
      .mockResolvedValueOnce([dueCommission, dueCommission2])
      .mockResolvedValueOnce([dueCommission, dueCommission2])
      .mockResolvedValueOnce(canceledCommissions)
    placementRepository.updateCommission.mockImplementation(
      async (_placementId: string, commissionId: string) =>
        canceledCommissions.find(commission => commission.id === commissionId)
    )
    ;(service as any).notifyEarlyExitRequest = vi.fn().mockResolvedValue(undefined)
    ;(service as any).generateEarlyExitAddendum = vi.fn().mockResolvedValue({ documentId: 'addendum-1' })

    const result = await service.requestEarlyExit(
      activePlacement.id,
      {
        commissionDue: 50_000,
        payoutAmount: 1_050_000,
        withdrawalAmount: 1_050_000,
        withdrawalDate: '2026-02-01',
        withdrawalTime: '10:00',
      },
      activePlacement.benefactorId,
      'admin-1'
    )

    expect(result.payoutAmount).toBe(1_050_000)
    expect(placementRepository.saveEarlyExit).toHaveBeenCalledWith(
      activePlacement.id,
      expect.objectContaining({ commissionDue: 50_000, payoutAmount: 1_050_000 })
    )
    expect(placementRepository.updateCommission).toHaveBeenCalledTimes(2)
    // Échue le jour de la sortie : réglée avec le capital, pas perdue.
    expect(placementRepository.updateCommission).toHaveBeenCalledWith(
      activePlacement.id,
      dueCommission.id,
      expect.objectContaining({ status: 'Paid', settledByEarlyExit: true, paidAmount: 50_000 })
    )
    // Pas encore échue : annulée.
    expect(placementRepository.updateCommission).toHaveBeenCalledWith(
      activePlacement.id,
      dueCommission2.id,
      expect.objectContaining({ status: 'Canceled' })
    )
    expect(placementRepository.update).toHaveBeenLastCalledWith(
      activePlacement.id,
      expect.objectContaining({ nextCommissionDate: null, hasOverdueCommission: false })
    )
  })

  it('exclut les commissions annulées des agrégats financiers', async () => {
    placementRepository.getAll.mockResolvedValue([activePlacement])
    placementRepository.listCommissions.mockResolvedValue([
      { ...dueCommission, status: 'Paid', paidAmount: 50_000 },
      { ...dueCommission, id: 'commission-2', status: 'Due', amount: 50_000 },
      { ...dueCommission, id: 'commission-3', status: 'Canceled', amount: 50_000 },
    ])

    const stats = await service.getPlacementStats()

    expect(stats.totalAmount).toBe(1_000_000)
    expect(stats.totalCommissionsAmount).toBe(100_000)
    expect(stats.paidCommissionsAmount).toBe(50_000)
  })

  describe('règles corrigées', () => {
    const arrears = {
      ...activePlacement,
      commissionConvention: 'arrears' as const,
      startDate: new Date('2026-01-01T00:00:00'),
      endDate: new Date('2026-04-01T00:00:00'),
    }
    const commission = (id: string, due: string, status: CommissionPaymentPlacement['status'] = 'Due') => ({
      ...dueCommission,
      id,
      dueDate: new Date(`${due}T00:00:00`),
      status,
    })
    const exitPayload = (date: string) => ({
      commissionDue: 0,
      payoutAmount: 0,
      withdrawalDate: date,
      withdrawalTime: '10:00',
    })

    it('verse les commissions échues impayées avec le capital lors d’une sortie anticipée', async () => {
      const commissions = [
        commission('c1', '2026-02-01'),
        commission('c2', '2026-03-01'),
        commission('c3', '2026-04-01'),
      ]
      placementRepository.getById.mockResolvedValue(arrears)
      placementRepository.listCommissions.mockResolvedValue(commissions)
      placementRepository.update.mockResolvedValue({ ...arrears, status: 'EarlyExit' })
      placementRepository.updateCommission.mockResolvedValue({})
      placementRepository.saveEarlyExit.mockImplementation(async (_id: string, data: any) => ({ ...data, id: 'exit' }))
      ;(service as any).notifyEarlyExitRequest = vi.fn().mockResolvedValue(undefined)
      ;(service as any).generateEarlyExitAddendum = vi.fn().mockResolvedValue({ documentId: 'a' })

      await service.requestEarlyExit(arrears.id, exitPayload('2026-03-15'), arrears.benefactorId, 'admin-1')

      // Deux commissions échues (février, mars) non payées : elles sont dues.
      expect(placementRepository.saveEarlyExit).toHaveBeenCalledWith(
        arrears.id,
        expect.objectContaining({ commissionDue: 100_000, payoutAmount: 1_100_000 })
      )
      const statuses = Object.fromEntries(
        placementRepository.updateCommission.mock.calls.map(([, id, data]: any[]) => [id, data.status])
      )
      expect(statuses).toEqual({ c1: 'Paid', c2: 'Paid', c3: 'Canceled' })
    })

    it('n’ajoute pas de commission en plus quand les échues sont déjà payées', async () => {
      placementRepository.getById.mockResolvedValue(arrears)
      placementRepository.listCommissions.mockResolvedValue([
        commission('c1', '2026-02-01', 'Paid'),
        commission('c2', '2026-03-01'),
        commission('c3', '2026-04-01'),
      ])

      const amounts = await service.calculateEarlyExitAmounts(arrears.id, new Date('2026-02-20T10:00:00'))

      expect(amounts).toEqual({ commissionDue: 0, payoutAmount: 1_000_000 })
    })

    it('refuse une sortie anticipée au terme ou après', async () => {
      placementRepository.getById.mockResolvedValue(arrears)
      placementRepository.listCommissions.mockResolvedValue([commission('c3', '2026-04-01')])

      await expect(
        service.requestEarlyExit(arrears.id, exitPayload('2026-04-01'), arrears.benefactorId, 'admin-1')
      ).rejects.toThrow('clôturez-le normalement')
      expect(placementRepository.saveEarlyExit).not.toHaveBeenCalled()
    })

    it('refuse la clôture avant le terme, même si toutes les commissions sont payées', async () => {
      const future = { ...arrears, endDate: new Date('2099-04-01T00:00:00') }
      placementRepository.getById.mockResolvedValue(future)
      placementRepository.listCommissions.mockResolvedValue([commission('c1', '2026-02-01', 'Paid')])

      await expect(
        service.closePlacement(
          future.id,
          new File(['pdf'], 'quittance.pdf', { type: 'application/pdf' }),
          'Remboursement intégral du capital',
          'admin-1'
        )
      ).rejects.toThrow('la clôture n’est possible qu’à partir de cette date')
      expect(documentRepository.uploadDocumentFile).not.toHaveBeenCalled()
    })

    it('refuse de supprimer un placement dont une commission a été versée', async () => {
      const deletion = { ...placementRepository, delete: vi.fn() }
      const localService = new PlacementService(
        deletion as any, {} as any, documentRepository as any, memberRepository as any, notificationService as any,
        { findDemandByPlacementId: vi.fn(), deleteDemand: vi.fn() } as any
      )
      deletion.getById.mockResolvedValue(arrears)
      deletion.listCommissions.mockResolvedValue([commission('c1', '2026-02-01', 'Paid')])

      await expect(localService.deletePlacement(arrears.id)).rejects.toThrow('ne peut plus être supprimé')
      expect(deletion.delete).not.toHaveBeenCalled()
    })

    it('fixe la 1re commission à la date choisie et répète ce jour chaque mois', async () => {
      memberRepository.getMemberById.mockResolvedValue({ id: 'member-1', matricule: '0001', roles: ['Bienfaiteur'] })
      placementRepository.create.mockImplementation(async (data: any) => ({ ...data, id: 'placement-new' }))

      const created = await service.createPlacement({
        benefactorId: 'member-1',
        amount: 1_000_000,
        rate: 5,
        periodMonths: 3,
        payoutMode: 'MonthlyCommission_CapitalEnd',
        startDate: new Date('2026-08-06T00:00:00'),
        firstCommissionDate: new Date('2026-08-25T00:00:00'),
        createdBy: 'admin-1',
      } as any, 'admin-1')

      // 1re le 25/08, puis le 25 de chaque mois ; la fin tombe avec la dernière.
      expect(created.firstCommissionDate).toEqual(new Date('2026-08-25T00:00:00'))
      expect(created.nextCommissionDate).toEqual(new Date('2026-08-25T00:00:00'))
      expect(created.endDate).toEqual(new Date('2026-10-25T00:00:00'))

      placementRepository.createCommissions.mockResolvedValue([])
      placementRepository.listCommissions.mockResolvedValue([])
      placementRepository.update.mockResolvedValue(created)
      await (service as any).generateCommissions({ ...created, status: 'Active' }, 'admin-1')
      const [, commissions] = placementRepository.createCommissions.mock.calls[0]
      expect(commissions.map((c: any) => c.dueDate)).toEqual([
        new Date('2026-08-25T00:00:00'),
        new Date('2026-09-25T00:00:00'),
        new Date('2026-10-25T00:00:00'),
      ])
    })

    it('accepte une 1re commission plusieurs mois après le début et en fait partir les échéances', async () => {
      memberRepository.getMemberById.mockResolvedValue({ id: 'member-1', matricule: '0001', roles: ['Bienfaiteur'] })
      placementRepository.create.mockImplementation(async (data: any) => ({ ...data, id: 'placement-new' }))

      const created = await service.createPlacement({
        benefactorId: 'member-1',
        amount: 1_000_000,
        rate: 5,
        periodMonths: 3,
        payoutMode: 'MonthlyCommission_CapitalEnd',
        startDate: new Date('2026-08-06T00:00:00'),
        firstCommissionDate: new Date('2026-11-15T00:00:00'),
        createdBy: 'admin-1',
      } as any, 'admin-1')

      expect(created.nextCommissionDate).toEqual(new Date('2026-11-15T00:00:00'))
      expect(created.endDate).toEqual(new Date('2027-01-15T00:00:00'))

      placementRepository.createCommissions.mockResolvedValue([])
      placementRepository.listCommissions.mockResolvedValue([])
      placementRepository.update.mockResolvedValue(created)
      await (service as any).generateCommissions({ ...created, status: 'Active' }, 'admin-1')
      const [, commissions] = placementRepository.createCommissions.mock.calls[0]
      expect(commissions.map((c: any) => c.dueDate)).toEqual([
        new Date('2026-11-15T00:00:00'),
        new Date('2026-12-15T00:00:00'),
        new Date('2027-01-15T00:00:00'),
      ])
    })

    it('refuse une 1re commission le jour du début', async () => {
      memberRepository.getMemberById.mockResolvedValue({ id: 'member-1', matricule: '0001', roles: ['Bienfaiteur'] })

      await expect(
        service.createPlacement({
          benefactorId: 'member-1',
          amount: 1_000_000,
          rate: 5,
          periodMonths: 3,
          payoutMode: 'MonthlyCommission_CapitalEnd',
          startDate: new Date('2026-08-06T00:00:00'),
          firstCommissionDate: new Date('2026-08-06T00:00:00'),
          createdBy: 'admin-1',
        } as any, 'admin-1')
      ).rejects.toThrow('après la date de début')
      expect(placementRepository.create).not.toHaveBeenCalled()
    })
  })

  describe('suppression en cascade (comme le crédit spécial)', () => {
    const draft = { ...activePlacement, status: 'Draft' as const, contractDocumentId: 'doc-contract' }
    const setup = (demand: any = null) => {
      const repo = { ...placementRepository, delete: vi.fn().mockResolvedValue(undefined) }
      const docs = {
        ...documentRepository,
        getDocumentsByContractId: vi.fn().mockResolvedValue([
          { id: 'doc-contract', path: 'placements/contract.pdf' },
          { id: 'doc-proof', path: 'placements/proof.jpg' },
        ]),
        getDocumentById: vi.fn(),
        deleteFile: vi.fn().mockResolvedValue(undefined),
        deleteDocument: vi.fn().mockResolvedValue(undefined),
      }
      const demands = {
        getDemandById: vi.fn().mockResolvedValue(demand),
        findDemandByPlacementId: vi.fn().mockResolvedValue(demand),
        deleteDemand: vi.fn().mockResolvedValue(undefined),
      }
      const local = new PlacementService(repo as any, {} as any, docs as any, memberRepository as any, notificationService as any, demands as any)
      return { repo, docs, demands, local }
    }
    const demand = { id: 'MK_DEMANDE_PL_0001', benefactorId: 'member-1', amount: 1_000_000, placementId: draft.id, status: 'CONVERTED' }

    it('supprime les documents, le placement puis la demande dont il est issu', async () => {
      const { repo, docs, demands, local } = setup(demand)
      repo.getById.mockResolvedValue(draft)
      repo.listCommissions.mockResolvedValue([{ ...dueCommission }])

      await local.deletePlacement(draft.id)

      expect(docs.deleteFile).toHaveBeenCalledWith('placements/contract.pdf')
      expect(docs.deleteFile).toHaveBeenCalledWith('placements/proof.jpg')
      expect(docs.deleteDocument).toHaveBeenCalledTimes(2)
      expect(repo.delete).toHaveBeenCalledWith(draft.id)
      expect(demands.deleteDemand).toHaveBeenCalledWith(demand.id)
    })

    it('supprime une demande et son placement', async () => {
      const { repo, demands, local } = setup(demand)
      repo.getById.mockResolvedValue(draft)
      repo.listCommissions.mockResolvedValue([])

      await local.deleteDemand(demand.id)

      expect(repo.delete).toHaveBeenCalledWith(draft.id)
      expect(demands.deleteDemand).toHaveBeenCalledWith(demand.id)
    })

    it('supprime une demande dont le placement n’existe plus', async () => {
      const { repo, demands, local } = setup(demand)
      repo.getById.mockResolvedValue(null)

      await local.deleteDemand(demand.id)

      expect(repo.delete).not.toHaveBeenCalled()
      expect(demands.deleteDemand).toHaveBeenCalledWith(demand.id)
    })

    it('ne supprime rien si une commission du placement a été versée', async () => {
      const { repo, docs, demands, local } = setup(demand)
      repo.getById.mockResolvedValue({ ...draft, status: 'Active' })
      repo.listCommissions.mockResolvedValue([{ ...dueCommission, status: 'Paid' }])

      await expect(local.deleteDemand(demand.id)).rejects.toThrow('ne peut plus être supprimé')
      expect(docs.deleteDocument).not.toHaveBeenCalled()
      expect(repo.delete).not.toHaveBeenCalled()
      expect(demands.deleteDemand).not.toHaveBeenCalled()
    })

    it('ne supprime pas la demande d’un placement clos', async () => {
      const { repo, demands, local } = setup(demand)
      repo.getById.mockResolvedValue({ ...draft, status: 'Closed' })

      await expect(local.deleteDemand(demand.id)).rejects.toThrow()
      expect(demands.deleteDemand).not.toHaveBeenCalled()
    })
  })
})
