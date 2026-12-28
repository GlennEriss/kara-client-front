/**
 * Service métier pour les Demandes Caisse Imprévue V2
 *
 * Orchestre les repositories et implémente la logique métier
 * avec traçabilité complète selon le workflow V2.
 */

import { gabonDateISO } from '@/utils/gabon-date'
import { assertContractUnlocked, isCaisseImprevueContractLocked } from '@/utils/contract-lock'
import { DemandCIRepository } from '../repositories/DemandCIRepository'
import { RepositoryFactory } from '@/factories/RepositoryFactory'
import { firebaseCollectionNames } from '@/constantes/firebase-collection-names'
import type { IContractCIRepository } from '@/repositories/caisse-imprevu/IContractCIRepository'
import type { ContractCI } from '@/types/types'
import type {
  CaisseImprevueDemand,
  CreateCaisseImprevueDemandInput,
  UpdateCaisseImprevueDemandInput,
  AcceptDemandInput,
  RejectDemandInput,
  ReopenDemandInput,
} from '../entities/demand.types'
import type {
  DemandFilters,
  PaginationParams,
  SortParams,
  PaginatedDemands,
  DemandStats,
} from '../entities/demand-filters.types'

interface CaisseImprevueServicePorts {
  demands: DemandCIRepository;
  contracts: IContractCIRepository;
  members: ReturnType<typeof RepositoryFactory.getMemberRepository>;
  documents: ReturnType<typeof RepositoryFactory.getDocumentRepository>;
  subscriptions: ReturnType<typeof RepositoryFactory.getSubscriptionCIRepository>;
  firestore: () => Promise<typeof import('@/firebase/firestore')>;
}

export class CaisseImprevueService {
  private static instance: CaisseImprevueService
  private demandRepository: DemandCIRepository
  private contractRepository: IContractCIRepository
  private memberRepository: ReturnType<typeof RepositoryFactory.getMemberRepository>

  private readonly ports: CaisseImprevueServicePorts
  constructor(ports: Partial<CaisseImprevueServicePorts> = {}) {
    this.demandRepository = ports.demands ?? DemandCIRepository.getInstance()
    this.contractRepository = ports.contracts ?? RepositoryFactory.getContractCIRepository()
    this.memberRepository = ports.members ?? RepositoryFactory.getMemberRepository()
    this.ports = { demands: this.demandRepository, contracts: this.contractRepository, members: this.memberRepository,
      documents: ports.documents ?? RepositoryFactory.getDocumentRepository(),
      subscriptions: ports.subscriptions ?? RepositoryFactory.getSubscriptionCIRepository(),
      firestore: () => import('@/firebase/firestore'), ...ports }
  }

  static getInstance(): CaisseImprevueService {
    if (!CaisseImprevueService.instance) {
      CaisseImprevueService.instance = new CaisseImprevueService()
    }
    return CaisseImprevueService.instance
  }

  /**
   * Crée une nouvelle demande avec validation et traçabilité
   */
  async createDemand(
    data: CreateCaisseImprevueDemandInput,
    createdBy: string
  ): Promise<CaisseImprevueDemand> {
    // Validation métier
    if (!data.memberId) {
      throw new Error('Le membre est requis')
    }

    if (!data.cause || data.cause.length < 10 || data.cause.length > 500) {
      throw new Error('Le motif de la demande doit contenir entre 10 et 500 caractères')
    }

    if (!data.subscriptionCIID) {
      throw new Error('Le forfait est requis')
    }

    if (!data.emergencyContact) {
      throw new Error('Le contact d\'urgence est requis')
    }

    // Récupérer le matricule du membre pour générer l'ID
    const member = await this.memberRepository.getMemberById(data.memberId)
    if (!member) {
      throw new Error('Membre non trouvé')
    }

    if (!member.matricule) {
      throw new Error('Le matricule du membre est requis pour générer l\'ID de la demande')
    }

    // Créer la demande avec traçabilité
    const demandData: CreateCaisseImprevueDemandInput = {
      ...data,
      createdBy,
    }

    return await this.demandRepository.create(demandData, member.matricule)
  }

  /**
   * Met à jour une demande avec traçabilité
   */
  async updateDemand(
    id: string,
    data: UpdateCaisseImprevueDemandInput,
    updatedBy: string
  ): Promise<CaisseImprevueDemand> {
    // Validation métier
    if (data.cause && (data.cause.length < 10 || data.cause.length > 500)) {
      throw new Error('Le motif de la demande doit contenir entre 10 et 500 caractères')
    }

    return await this.demandRepository.update(id, data, updatedBy)
  }

  /**
   * Accepte une demande avec traçabilité
   */
  async acceptDemand(
    id: string,
    input: AcceptDemandInput,
    acceptedBy: string
  ): Promise<CaisseImprevueDemand> {
    // Validation métier
    if (!input.reason || input.reason.length < 10) {
      throw new Error('La raison d\'acceptation doit contenir au moins 10 caractères')
    }

    // Vérifier que la demande est en statut PENDING ou REOPENED
    const demand = await this.demandRepository.getById(id)
    if (!demand) {
      throw new Error('Demande non trouvée')
    }

    if (demand.status !== 'PENDING' && demand.status !== 'REOPENED') {
      throw new Error(`Impossible d'accepter une demande en statut ${demand.status}`)
    }

    return await this.demandRepository.accept(id, input, acceptedBy)
  }

  /**
   * Refuse une demande avec traçabilité
   */
  async rejectDemand(
    id: string,
    input: RejectDemandInput,
    rejectedBy: string
  ): Promise<CaisseImprevueDemand> {
    // Validation métier
    if (!input.reason || input.reason.length < 10) {
      throw new Error('Le motif de refus doit contenir au moins 10 caractères')
    }

    // Vérifier que la demande est en statut PENDING ou REOPENED
    const demand = await this.demandRepository.getById(id)
    if (!demand) {
      throw new Error('Demande non trouvée')
    }

    if (demand.status !== 'PENDING' && demand.status !== 'REOPENED') {
      throw new Error(`Impossible de refuser une demande en statut ${demand.status}`)
    }

    return await this.demandRepository.reject(id, input, rejectedBy)
  }

  /**
   * Réouvre une demande refusée avec traçabilité
   */
  async reopenDemand(
    id: string,
    input: ReopenDemandInput,
    reopenedBy: string
  ): Promise<CaisseImprevueDemand> {
    // Vérifier que la demande est en statut REJECTED
    const demand = await this.demandRepository.getById(id)
    if (!demand) {
      throw new Error('Demande non trouvée')
    }

    if (demand.status !== 'REJECTED') {
      throw new Error(`Impossible de réouvrir une demande en statut ${demand.status}`)
    }

    return await this.demandRepository.reopen(id, input, reopenedBy)
  }

  /**
   * Supprime une demande avec traçabilité
   */
  /** Supprime tous les documents d'une sous-collection d'un contrat CI, par lots. */
  private async deleteSubcollection(contractId: string, subName: string): Promise<void> {
    const { db, collection, getDocs, writeBatch, doc } = await this.ports.firestore()
    const col = firebaseCollectionNames.contractsCI || 'contractsCI'
    const snap = await getDocs(collection(db, col, contractId, subName))
    const ids = snap.docs.map((d) => d.id)
    for (let i = 0; i < ids.length; i += 400) {
      const batch = writeBatch(db)
      for (const sid of ids.slice(i, i + 400)) batch.delete(doc(db, col, contractId, subName, sid))
      await batch.commit()
    }
  }

  /** Efface les fichiers de preuve (Storage) puis les documents d'une sous-collection. */
  private async deleteSubcollectionWithFiles(contractId: string, subName: string): Promise<void> {
    const { db, collection, getDocs, writeBatch, doc } = await this.ports.firestore()
    const { collectStoragePaths } = await import('@/lib/storagePaths')
    const col = firebaseCollectionNames.contractsCI || 'contractsCI'
    const snap = await getDocs(collection(db, col, contractId, subName))
    const documentRepository = this.ports.documents

    const paths: string[] = []
    for (const d of snap.docs) collectStoragePaths(d.data(), paths)
    for (const p of paths) {
      try {
        await documentRepository.deleteFile(p)
      } catch (err) {
        console.error('Erreur suppression preuve Storage', p, err)
      }
    }

    const ids = snap.docs.map((d) => d.id)
    for (let i = 0; i < ids.length; i += 400) {
      const batch = writeBatch(db)
      for (const sid of ids.slice(i, i + 400)) batch.delete(doc(db, col, contractId, subName, sid))
      await batch.commit()
    }
  }

  /** Supprime tous les documents d'une collection où `field == value`, par lots. */
  private async deleteAllWhere(colName: string, field: string, value: string): Promise<void> {
    const { db, collection, query, where, getDocs, writeBatch, doc } = await this.ports.firestore()
    const snap = await getDocs(query(collection(db, colName), where(field, '==', value)))
    const ids = snap.docs.map((d) => d.id)
    for (let i = 0; i < ids.length; i += 400) {
      const batch = writeBatch(db)
      for (const id of ids.slice(i, i + 400)) batch.delete(doc(db, colName, id))
      await batch.commit()
    }
  }

  /**
   * Suppression EN CASCADE d'un contrat CI et de ses sous-collections
   * (payments, supports, earlyRefunds), puis le contrat. Irréversible.
   */
  private async cascadeDeleteContractCI(contractId: string): Promise<void> {
    await this.deleteSubcollection(contractId, 'payments')
    await this.deleteSubcollection(contractId, 'supports')
    await this.deleteSubcollection(contractId, 'earlyRefunds')
    await this.contractRepository.deleteContract(contractId)
  }

  async deleteDemand(id: string, deletedBy: string): Promise<void> {
    // Vérifier que la demande existe
    const demand = await this.demandRepository.getById(id)
    if (!demand) {
      throw new Error('Demande non trouvée')
    }

    // Cascade : contrat généré (+ sous-collections) et paiements centralisés liés,
    // puis la demande. (Autorisé au superAdmin par les règles pour tout statut.)
    if (demand.contractId) {
      await this.cascadeDeleteContractCI(demand.contractId)
    }
    // Paiements centralisés (historique) rattachés à la demande (beneficiaryId == demandId)
    await this.deleteAllWhere(firebaseCollectionNames.payments || 'payments', 'beneficiaryId', id)

    await this.demandRepository.delete(id, deletedBy)
  }

  /**
   * Récupère les demandes avec pagination serveur
   */
  async getPaginatedDemands(
    filters?: DemandFilters,
    pagination?: PaginationParams | null,
    sort?: SortParams
  ): Promise<PaginatedDemands> {
    return await this.demandRepository.getPaginated(filters, pagination, sort)
  }

  /**
   * Récupère une demande par ID
   */
  async getDemandById(id: string): Promise<CaisseImprevueDemand | null> {
    return await this.demandRepository.getById(id)
  }

  /**
   * Recherche des demandes par nom/prénom
   */
  async searchDemands(
    searchQuery: string,
    filters?: DemandFilters,
    limit?: number
  ): Promise<CaisseImprevueDemand[]> {
    return await this.demandRepository.search(searchQuery, filters, limit)
  }

  /**
   * Récupère les statistiques des demandes
   */
  async getDemandsStats(filters?: DemandFilters): Promise<DemandStats> {
    return await this.demandRepository.getStats(filters)
  }

  /**
   * Convertit une date (Date, Timestamp Firestore, string) en string YYYY-MM-DD
   */
  private toDateString(value: Date | string | { toDate?: () => Date } | undefined): string {
    if (!value) return gabonDateISO()
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.split('T')[0]
    const date = value instanceof Date ? value : (value as { toDate?: () => Date })?.toDate?.() ?? new Date(value as string)
    return gabonDateISO(date)
  }

  /**
   * Crée un contrat depuis une demande acceptée avec traçabilité
   * Conforme à la doc : SEQ_CreerContrat.puml et CreerContrat.puml
   */
  async createContractFromDemand(
    demandId: string,
    convertedBy: string
  ): Promise<{ contractId: string; demand: CaisseImprevueDemand }> {
    // Validation : la demande doit être acceptée
    const demand = await this.demandRepository.getById(demandId)
    if (!demand) {
      throw new Error('Demande non trouvée')
    }

    if (demand.status !== 'APPROVED') {
      throw new Error(`Impossible de créer un contrat depuis une demande en statut ${demand.status}`)
    }

    if (demand.contractId) {
      throw new Error('Cette demande a déjà été convertie en contrat')
    }

    // Générer l'ID du contrat : MK_CI_CONTRACT_{memberId}_{DDMMYY}_{HHMM}
    const now = new Date()
    const day = String(now.getDate()).padStart(2, '0')
    const month = String(now.getMonth() + 1).padStart(2, '0')
    const year = String(now.getFullYear()).slice(-2)
    const hours = String(now.getHours()).padStart(2, '0')
    const minutes = String(now.getMinutes()).padStart(2, '0')
    const contractId = `MK_CI_CONTRACT_${demand.memberId}_${day}${month}${year}_${hours}${minutes}`

    // Créer le contrat à partir des données de la demande
    // demandId requis par les règles Firestore pour traçabilité
    const contractData: Omit<ContractCI, 'createdAt' | 'updatedAt'> & { demandId: string } = {
      id: contractId,
      demandId,
      memberId: demand.memberId,
      memberFirstName: demand.memberFirstName || '',
      memberLastName: demand.memberLastName || '',
      memberContacts: demand.memberContacts || [],
      memberEmail: demand.memberEmail,
      subscriptionCIID: demand.subscriptionCIID,
      subscriptionCICode: demand.subscriptionCICode,
      subscriptionCILabel: demand.subscriptionCILabel,
      subscriptionCIAmountPerMonth: demand.subscriptionCIAmountPerMonth,
      subscriptionCINominal: demand.subscriptionCINominal ?? demand.subscriptionCIAmountPerMonth * demand.subscriptionCIDuration,
      subscriptionCIDuration: demand.subscriptionCIDuration,
      subscriptionCISupportMin: demand.subscriptionCISupportMin ?? 0,
      subscriptionCISupportMax: demand.subscriptionCISupportMax ?? 0,
      paymentFrequency: demand.paymentFrequency,
      firstPaymentDate: this.toDateString(demand.firstPaymentDate ?? demand.desiredStartDate),
      emergencyContact: {
        ...demand.emergencyContact,
        documentPhotoUrl: demand.emergencyContact.documentPhotoUrl ?? '',
      },
      status: 'ACTIVE',
      totalMonthsPaid: 0,
      isEligibleForSupport: false,
      supportHistory: [],
      createdBy: convertedBy,
      updatedBy: convertedBy,
    }

    const contract = await this.contractRepository.createContract(contractData)

    // Mettre à jour la demande : status CONVERTED + contractId (traçabilité)
    const converted = await this.demandRepository.convert(
      demandId,
      { contractId: contract.id },
      convertedBy
    )

    return {
      contractId: contract.id,
      demand: converted,
    }
  }

  /**
   * Supprime définitivement un contrat CI.
   * Réactive la demande si demandId, nettoie les documents liés, puis supprime le contrat.
   */
  async deleteContractCI(contractId: string, adminId: string): Promise<void> {
    const contract = await this.contractRepository.getContractById(contractId)
    if (!contract) {
      throw new Error('Contrat introuvable')
    }
    assertContractUnlocked(isCaisseImprevueContractLocked(contract.status))
    const documentRepository = this.ports.documents

    // 1) Sous-collections + fichiers de preuve (versements, aides, remboursements).
    await this.deleteSubcollectionWithFiles(contractId, 'payments')
    await this.deleteSubcollectionWithFiles(contractId, 'supports')
    await this.deleteSubcollectionWithFiles(contractId, 'earlyRefunds')

    // 2) Documents contractuels liés (PDF signé, résiliation, clôture, remboursements)
    //    → fichier Storage + fiche `documents`.
    const documentIds = [
      contract.contractStartId,
      contract.contractCanceledId,
      contract.contractFinishedId,
      contract.earlyRefundDocumentId,
      contract.finalRefundDocumentId,
    ].filter((id): id is string => Boolean(id))

    for (const id of documentIds) {
      try {
        const doc = await documentRepository.getDocumentById(id)
        if (doc?.path) {
          await documentRepository.deleteFile(doc.path)
        }
        await documentRepository.deleteDocument(id)
      } catch (err) {
        console.error('Erreur nettoyage document', id, err)
      }
    }

    // 3) Le contrat lui-même.
    await this.contractRepository.deleteContract(contractId)

    // 4) Demande liée : supprimée (et ses versements centralisés), plus de remise en attente.
    //    Après le contrat : les règles n'autorisent la suppression d'une demande convertie
    //    que lorsque son contrat n'existe plus.
    if (contract.demandId) {
      try {
        await this.deleteAllWhere(firebaseCollectionNames.payments || 'payments', 'beneficiaryId', contract.demandId)
        await this.demandRepository.delete(contract.demandId, adminId)
      } catch (err) {
        console.error('Erreur suppression demande liée', contract.demandId, err)
      }
    }
  }

  /**
   * Remplace le PDF du contrat déjà téléversé (contractStartId).
   * Autorisé uniquement si statut ACTIVE et contractStartId existant.
   */
  async replaceContractDocument(contractId: string, file: File, adminId: string): Promise<ContractCI> {
    const contract = await this.contractRepository.getContractById(contractId)
    if (!contract) {
      throw new Error('Contrat introuvable')
    }
    if (contract.status !== 'ACTIVE') {
      throw new Error('Contrat non actif : remplacement interdit')
    }
    if (!contract.contractStartId) {
      throw new Error('Aucun contrat téléversé à remplacer')
    }

    const documentRepository = this.ports.documents

    try {
      const oldDoc = await documentRepository.getDocumentById(contract.contractStartId)
      if (oldDoc?.path) {
        await documentRepository.deleteFile(oldDoc.path)
      }
      await documentRepository.deleteDocument(contract.contractStartId)
    } catch (err) {
      console.error('Erreur suppression ancien contrat', err)
    }

    const { url, path, size } = await documentRepository.uploadDocumentFile(
      file,
      contract.memberId,
      'ADHESION_CI'
    )

    const doc = await documentRepository.createDocument({
      type: 'ADHESION_CI',
      format: 'pdf',
      libelle: `Contrat CI - ${contract.memberId}`,
      path,
      url,
      size,
      memberId: contract.memberId,
      contractId: contract.id,
      createdBy: adminId,
      updatedBy: adminId,
    })

    const updated = await this.contractRepository.updateContract(contractId, {
      contractStartId: doc.id,
      updatedBy: adminId,
    })
    if (!updated) {
      throw new Error('Erreur lors de la mise à jour du contrat')
    }
    return updated
  }

  /**
   * Valide le contrat signé par le membre : l'admin uploade la version
   * doublement signée qui devient le document officiel (contractStartId).
   */
  async validateMemberSignedContract(
    contractId: string,
    adminId: string,
    file: File
  ): Promise<ContractCI> {
    const contract = await this.contractRepository.getContractById(contractId)
    if (!contract) throw new Error('Contrat introuvable')
    if (!contract.memberSignedDocumentId) throw new Error('Aucun document membre à valider')

    const documentRepository = this.ports.documents

    const { url, path, size } = await documentRepository.uploadDocumentFile(
      file,
      contract.memberId,
      'ADHESION_CI'
    )

    const doc = await documentRepository.createDocument({
      type: 'ADHESION_CI',
      format: 'pdf',
      libelle: `Contrat CI signé - ${contract.memberId}`,
      path,
      url,
      size,
      memberId: contract.memberId,
      contractId: contract.id,
      createdBy: adminId,
      updatedBy: adminId,
    })
    if (!doc?.id) throw new Error('Erreur lors de la création du document')

    const updated = await this.contractRepository.updateContract(contractId, {
      contractStartId: doc.id,
      memberSignedStatus: 'VALIDATED',
      updatedBy: adminId,
    })
    if (!updated) throw new Error('Erreur lors de la mise à jour du contrat')
    return updated
  }

  /**
   * Rejette le document signé par le membre (document illisible, incomplet, etc.).
   * Le membre pourra re-téléverser un nouveau document.
   */
  async rejectMemberSignedContract(
    contractId: string,
    adminId: string
  ): Promise<ContractCI> {
    const contract = await this.contractRepository.getContractById(contractId)
    if (!contract) throw new Error('Contrat introuvable')

    const updated = await this.contractRepository.updateContract(contractId, {
      memberSignedStatus: 'REJECTED',
      updatedBy: adminId,
    })
    if (!updated) throw new Error('Erreur lors de la mise à jour du contrat')
    return updated
  }

  /**
   * Met à jour la catégorie (forfait) d'un contrat CI.
   * Remplace toutes les données du forfait sur le contrat par celles du forfait cible.
   */
  async updateContractSubscription(
    contractId: string,
    newSubscriptionId: string,
    adminId: string
  ): Promise<ContractCI> {
    const contract = await this.contractRepository.getContractById(contractId)
    if (!contract) {
      throw new Error('Contrat introuvable')
    }
    assertContractUnlocked(isCaisseImprevueContractLocked(contract.status))
    const subscriptionRepository = this.ports.subscriptions
    const subscription = await subscriptionRepository.getSubscriptionById(newSubscriptionId)
    if (!subscription) {
      throw new Error('Forfait introuvable')
    }
    if (subscription.status !== 'ACTIVE') {
      throw new Error('Le forfait sélectionné n\'est pas actif')
    }
    const updated = await this.contractRepository.updateContract(contractId, {
      subscriptionCIID: subscription.id,
      subscriptionCICode: subscription.code,
      subscriptionCILabel: subscription.label,
      subscriptionCIAmountPerMonth: subscription.amountPerMonth,
      subscriptionCINominal: subscription.nominal,
      subscriptionCIDuration: subscription.durationInMonths,
      subscriptionCISupportMin: subscription.supportMin,
      subscriptionCISupportMax: subscription.supportMax,
      updatedBy: adminId,
    })
    if (!updated) {
      throw new Error('Erreur lors de la mise à jour du contrat')
    }
    return updated
  }
}
