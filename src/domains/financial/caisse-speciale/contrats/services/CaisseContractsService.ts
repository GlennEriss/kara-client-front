import type { CaisseContract } from '@/types/types'
import { getCaisseSpecialePaymentDeletionBlocker } from '@/utils/payment-deletion-order'
import { assertContractUnlocked, isCaisseSpecialeContractLocked } from '@/utils/contract-lock'
import { CaisseContractsRepository } from '../repositories/CaisseContractsRepository'
import type { ContractFilters, PaginationParams, PaginatedContracts, ContractStats } from '../entities/contract-filters.types'
import type { ContractPayment, CreateCaisseContractInput, ContractPdfMetadata, UploadContractPdfInput } from '../entities/contract.types'
import { RepositoryFactory } from '@/factories/RepositoryFactory'
import { deleteFile, createFile } from '@/db/upload-image.db'
import { removeCaisseContractFromEntity } from '@/db/member.db'
import { updateContractPdf, updateContract } from '@/db/caisse/contracts.db'
import { updatePayment } from '@/db/caisse/payments.db'
import { computeNextDueAt } from '@/services/caisse/engine'
import { recomputeNow } from '@/services/caisse/readers'
import { listRefunds } from '@/db/caisse/refunds.db'
import { getActiveSettings } from '@/db/caisse/settings.db'
import { computeContractBonusFromPayments, sumContractNominalPaid, sumContractPenalties } from '@/services/caisse/bonus'
import type { CaisseType } from '@/services/caisse/types'

const ALLOWED_REPLACE_PDF_STATUSES = ['DRAFT', 'ACTIVE', 'LATE_NO_PENALTY', 'LATE_WITH_PENALTY'] as const

/** Statuts pour lesquels on peut supprimer un versement (pas terminé, pas en remboursement final/anticipé). */
const ALLOWED_DELETE_PAYMENT_STATUSES = ['DRAFT', 'ACTIVE', 'LATE_NO_PENALTY', 'LATE_WITH_PENALTY'] as const

const browserCaisseContractServiceOperations = { listRefunds, getDocuments: () => RepositoryFactory.getDocumentRepository(), getDemands: () => RepositoryFactory.getCaisseSpecialeDemandRepository(), deleteFile, createFile, removeCaisseContractFromEntity, updateContractPdf, updateContract, updatePayment, computeNextDueAt, recomputeNow, getActiveSettings }

export class CaisseContractsService {
  private static instance: CaisseContractsService
  private readonly operations: typeof browserCaisseContractServiceOperations
  constructor(private readonly repo = CaisseContractsRepository.getInstance(), overrides: Partial<typeof browserCaisseContractServiceOperations> = {}) { this.operations = { ...browserCaisseContractServiceOperations, ...overrides } }

  static getInstance(): CaisseContractsService {
    if (!CaisseContractsService.instance) {
      CaisseContractsService.instance = new CaisseContractsService()
    }
    return CaisseContractsService.instance
  }

  async getContractsWithFilters(filters?: ContractFilters, pagination?: PaginationParams | null): Promise<PaginatedContracts> {
    return this.repo.getContractsWithFilters(filters, pagination)
  }

  async getContractsForExport(filters: ContractFilters) {
    const result = await this.repo.getContractsWithFilters(filters, null)
    return result.items
  }

  async getContractsStats(filters?: ContractFilters): Promise<ContractStats> {
    return this.repo.getContractsStats(filters)
  }

  async getContractById(id: string): Promise<CaisseContract | null> {
    return this.repo.getContractById(id)
  }

  async createContract(input: CreateCaisseContractInput): Promise<string> {
    return this.repo.createContract(input)
  }

  async uploadContractPdf(input: UploadContractPdfInput): Promise<ContractPdfMetadata> {
    const contract = await this.repo.getContractById(input.contractId)
    assertContractUnlocked(isCaisseSpecialeContractLocked(contract?.status))
    return this.repo.uploadContractPdf(input)
  }

  async getContractPayments(contractId: string): Promise<ContractPayment[]> {
    return this.repo.getContractPayments(contractId)
  }

  /**
   * Indique si la suppression d'un versement est autorisée pour ce contrat (selon son statut).
   */
  canDeletePayment(contract: CaisseContract | null): boolean {
    if (!contract) return false
    return ALLOWED_DELETE_PAYMENT_STATUSES.includes(contract.status as any)
  }

  /**
   * Supprime un versement (mauvaise date, erreur de saisie, etc.).
   * Autorisé uniquement si le contrat est en DRAFT, ACTIVE, LATE_NO_PENALTY ou LATE_WITH_PENALTY.
   * Interdit si contrat clos (CLOSED/RESCINDED) ou en remboursement final/anticipé.
   * Recalcule les totaux du contrat (nominalPaid, bonusAccrued, penaltiesTotal) et la prochaine échéance.
   */
  async deleteContractPayment(
    contractId: string,
    paymentId: string,
    adminId: string,
    contributionId?: string
  ): Promise<void> {
    const { updateContract, updatePayment, computeNextDueAt, recomputeNow, getActiveSettings } = this.operations

    const contract = await this.repo.getContractById(contractId)
    if (!contract) {
      throw new Error('Contrat introuvable')
    }
    if (!ALLOWED_DELETE_PAYMENT_STATUSES.includes(contract.status as any)) {
      throw new Error(
        'Impossible de supprimer un versement : le contrat est clos, ou en remboursement final ou anticipé. ' +
        'Seuls les contrats actifs (Actif, Retard J+0..3, Retard J+4..12) permettent de supprimer un versement.'
      )
    }

    const payments = await this.repo.getContractPayments(contractId)
    const payment = payments.find((p: any) => p.id === paymentId)
    if (!payment) {
      throw new Error('Versement introuvable')
    }
    // Comme au crédit spécial : le dernier versement d'abord, puis le précédent.
    const orderBlocker = getCaisseSpecialePaymentDeletionBlocker(payments as any[], paymentId, contributionId)
    if (orderBlocker) throw new Error(orderBlocker)

    const contribs = Array.isArray((payment as any).contribs) ? (payment as any).contribs : []

    // Cas journalier: un paiement peut regrouper plusieurs contributions.
    // On supprime uniquement la contribution ciblée, pas tout le paiement.
    if (contribs.length > 1) {
      if (!contributionId) {
        throw new Error('Contribution introuvable pour ce versement. Merci de reouvrir le detail du jour puis reessayer.')
      }

      const nextContribs = contribs.filter((c: any) => String(c?.id ?? '') !== String(contributionId))
      if (nextContribs.length === contribs.length) {
        throw new Error('Contribution a supprimer introuvable')
      }

      if (nextContribs.length === 0) {
        await this.repo.deletePayment(contractId, paymentId)
      } else {
        const nextAccumulatedAmount = nextContribs.reduce((sum: number, c: any) => sum + (Number(c?.amount) || 0), 0)
        const fallbackContrib = nextContribs[nextContribs.length - 1] ?? null

        await updatePayment(contractId, paymentId, {
          contribs: nextContribs,
          accumulatedAmount: nextAccumulatedAmount,
          amount: nextAccumulatedAmount,
          paidAt: fallbackContrib?.paidAt,
          time: fallbackContrib?.time,
          mode: fallbackContrib?.mode,
          proofUrl: fallbackContrib?.proofUrl,
          agentRecouvrementId: fallbackContrib?.agentRecouvrementId ?? null,
          updatedBy: adminId,
        })
      }
    } else {
      // JOURNALIÈRE : les paiements sont créés au fil de l'eau → on supprime le doc.
      // STANDARD / LIBRE : l'échéancier est pré-créé → on REMET le mois à DUE
      // (supprimer le doc ferait disparaître l'échéance de la grille).
      const isDaily = contract.caisseType === 'JOURNALIERE' || contract.caisseType === 'JOURNALIERE_CHARITABLE'
      if (isDaily) {
        await this.repo.deletePayment(contractId, paymentId)
      } else {
        await updatePayment(contractId, paymentId, {
          status: 'DUE',
          amount: 0,
          accumulatedAmount: 0,
          contribs: [],
          paidAt: null,
          time: null,
          mode: null,
          proofUrl: null,
          bonusApplied: 0,
          penaltyApplied: 0,
          agentRecouvrementId: null,
          updatedBy: adminId,
        } as any)
      }
    }

    const remaining = await this.repo.getContractPayments(contractId)
    const nominalPaid = sumContractNominalPaid(remaining)
    const settings = await getActiveSettings(contract.caisseType as CaisseType)
    const bonusAccrued = computeContractBonusFromPayments(
      { ...contract, nominalPaid }, remaining, settings as any,
    ).amount
    const penaltiesTotal = sumContractPenalties(remaining)
    const paidIndices = remaining.filter((p: any) => p.status === 'PAID').map((p: any) => p.dueMonthIndex ?? 0)
    const currentMonthIndex = paidIndices.length > 0 ? Math.max(...paidIndices) + 1 : 0
    const nextDueAt = computeNextDueAt({
      ...contract,
      currentMonthIndex,
      contractStartAt: contract.contractStartAt,
    } as any)

    await updateContract(contractId, {
      nominalPaid,
      bonusAccrued,
      penaltiesTotal,
      currentMonthIndex,
      nextDueAt,
      updatedBy: adminId,
    })

    await recomputeNow(contractId)
  }

  /**
   * Remplace le PDF téléversé d'un contrat (cleanup ancien fichier + documents ADHESION_CS, upload nouveau, update contrat + doc).
   */
  async replaceContractPdf(contractId: string, file: File, adminId: string): Promise<ContractPdfMetadata> {
    const { deleteFile, createFile, updateContractPdf } = this.operations

    const contract = await this.repo.getContractById(contractId)
    if (!contract) {
      throw new Error('Contrat introuvable')
    }
    if (!ALLOWED_REPLACE_PDF_STATUSES.includes(contract.status as any)) {
      throw new Error('Contrat non modifiable : remplacement du PDF interdit pour ce statut')
    }
    if (!contract.contractPdf?.path) {
      throw new Error('Aucun contrat téléversé à remplacer')
    }

    try {
      await deleteFile(contract.contractPdf.path)
    } catch (err) {
      console.error('Erreur suppression ancien PDF:', err)
    }

    const documentRepo = this.operations.getDocuments()
    try {
      const docs = await documentRepo.getDocumentsByContractId(contractId)
      const oldDocs = docs.filter((d) => d.type === 'ADHESION_CS')
      for (const d of oldDocs) {
        if (d.id) await documentRepo.deleteDocument(d.id)
      }
    } catch (err) {
      console.error('Erreur suppression documents ADHESION_CS:', err)
    }

    const upload = await createFile(file, contractId, `contracts/${contractId}`)
    const payload: ContractPdfMetadata = {
      fileSize: file.size,
      path: upload.path,
      originalFileName: file.name,
      uploadedAt: new Date(),
      url: upload.url,
    }

    await updateContractPdf(contractId, payload, adminId)

    const memberIdForDoc = contract.memberId || (contract.groupeId ? `GROUP_${contract.groupeId}` : contractId)
    await documentRepo.createDocument({
      type: 'ADHESION_CS',
      format: 'pdf',
      libelle: `Contrat Caisse Spéciale #${contractId.slice(-6)}`,
      path: upload.path,
      url: upload.url,
      size: file.size,
      memberId: memberIdForDoc,
      contractId,
      createdBy: adminId,
      updatedBy: adminId,
    })

    return payload
  }

  /**
   * Valide le contrat signé par le membre : upload du contrat doublement signé,
   * mise à jour de contractPdf et passage à VALIDATED.
   */
  async validateMemberSignedCSContract(
    contractId: string,
    adminId: string,
    file: File
  ): Promise<void> {
    const { createFile, updateContractPdf, updateContract } = this.operations

    const contract = await this.repo.getContractById(contractId)
    if (!contract) throw new Error('Contrat introuvable')

    const upload = await createFile(file, contractId, `contracts/${contractId}`)
    const payload = {
      fileSize: file.size,
      path: upload.path,
      originalFileName: file.name,
      uploadedAt: new Date(),
      url: upload.url,
    }

    const documentRepo = this.operations.getDocuments()
    const memberIdForDoc = contract.memberId || contractId
    await documentRepo.createDocument({
      type: 'ADHESION_CS',
      format: 'pdf',
      libelle: `Contrat Caisse Spéciale #${contractId.slice(-6)}`,
      path: upload.path,
      url: upload.url,
      size: file.size,
      memberId: memberIdForDoc,
      contractId,
      createdBy: adminId,
      updatedBy: adminId,
    })

    await updateContractPdf(contractId, payload, adminId)
    await updateContract(contractId, {
      memberSignedStatus: 'VALIDATED',
      memberSignedDocumentId: null,
      updatedBy: adminId,
    })
  }

  /**
   * Refuse le contrat signé par le membre.
   */
  async rejectMemberSignedCSContract(contractId: string, adminId: string): Promise<void> {
    const { updateContract } = this.operations

    await updateContract(contractId, {
      memberSignedStatus: 'REJECTED',
      memberSignedDocumentId: null,
      updatedBy: adminId,
    })
  }

  /**
   * Supprime définitivement un contrat Caisse Spéciale.
   * Réactive la demande liée si présente, supprime le PDF en Storage, les sous-collections et le document contrat.
   */
  async deleteCaisseContract(contractId: string, adminId: string): Promise<void> {
    const { deleteFile, removeCaisseContractFromEntity } = this.operations

    const contract = await this.repo.getContractById(contractId)
    if (!contract) {
      throw new Error('Contrat introuvable')
    }
    assertContractUnlocked(isCaisseSpecialeContractLocked(contract.status))

    const demandRepo = this.operations.getDemands()
    const demand = await demandRepo.getByContractId(contractId)

    if (contract.contractPdf?.path) {
      try {
        await deleteFile(contract.contractPdf.path)
      } catch (err) {
        console.error('Erreur suppression PDF contrat:', err)
      }
    }

    // Preuves de versement et de remboursement (Storage) avant de vider les sous-collections.
    try {
      const { collectStoragePaths } = await import('@/lib/storagePaths')
      const { listRefunds } = this.operations
      const [payments, refunds] = await Promise.all([
        this.repo.getContractPayments(contractId),
        listRefunds(contractId),
      ])
      const paths: string[] = []
      collectStoragePaths(payments, paths)
      collectStoragePaths(refunds, paths)
      for (const p of paths) {
        try {
          await deleteFile(p)
        } catch (err) {
          console.error('Erreur suppression preuve Storage', p, err)
        }
      }
    } catch (err) {
      console.error('Erreur collecte des preuves à supprimer:', err)
    }

    await this.repo.deletePayments(contractId)
    await this.repo.deleteRefunds(contractId)

    // Demande liée : supprimée (plus de remise en attente).
    if (demand) {
      try {
        await demandRepo.deleteDemand(demand.id)
      } catch (err) {
        console.error('Erreur suppression demande liée:', err)
      }
    }

    if (contract.memberId) {
      await removeCaisseContractFromEntity(contract.memberId, contractId, 'USER')
    }
    if (contract.groupeId) {
      await removeCaisseContractFromEntity(contract.groupeId, contractId, 'GROUP')
    }

    await this.repo.deleteContract(contractId)
  }
}
