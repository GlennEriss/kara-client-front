import { ICreditSpecialeService, UpdateCreditDemandInput } from "./ICreditSpecialeService";
import { CreditDemand, CreditContract, CreditPayment, CreditPenalty, CreditInstallment, GuarantorRemuneration, GuarantorPayment, CreditDemandStatus, CreditContractStatus, CreditDurationUnit, CreditType, CreditPaymentMode, StandardSimulation, CustomSimulation, Notification, PaymentMode, SignedQuittanceUploadData } from "@/types/types";
import { ICreditDemandRepository, CreditDemandFilters, CreditDemandStats } from "@/repositories/credit-speciale/ICreditDemandRepository";
import { ICreditContractRepository, CreditContractFilters, CreditContractStats } from "@/repositories/credit-speciale/ICreditContractRepository";
import { ICreditPaymentRepository, CreditPaymentFilters } from "@/repositories/credit-speciale/ICreditPaymentRepository";
import { ICreditPenaltyRepository } from "@/repositories/credit-speciale/ICreditPenaltyRepository";
import { ICreditInstallmentRepository } from "@/repositories/credit-speciale/ICreditInstallmentRepository";
import { IGuarantorRemunerationRepository, GuarantorRemunerationFilters } from "@/repositories/credit-speciale/IGuarantorRemunerationRepository";
import { IGuarantorPaymentRepository } from "@/repositories/credit-speciale/IGuarantorPaymentRepository";
import { createFile, deleteFile } from "@/db/upload-image.db";
import { IContractCIRepository } from "@/repositories/caisse-imprevu/IContractCIRepository";
import { IPaymentCIRepository } from "@/repositories/caisse-imprevu/IPaymentCIRepository";
import { IMemberRepository } from "@/repositories/members/IMemberRepository";
import { IDocumentRepository } from "@/domains/infrastructure/documents/repositories/IDocumentRepository";
import { RepositoryFactory } from "@/factories/RepositoryFactory";
import { getStorageInstance } from "@/firebase/storage";
import { ref, deleteObject } from "@/firebase/storage";
import { firebaseCollectionNames } from "@/constantes/firebase-collection-names";
import { ServiceFactory } from "@/factories/ServiceFactory";
import { NotificationService } from "@/services/notifications/NotificationService";
import { EmergencyContact } from "@/schemas/emergency-contact.schema";
import { CreditFixeSimulationService } from "@/domains/financial/credit-speciale/fixe/simulation/services/CreditFixeSimulationService";
import {
    buildCreditSpecialeHistory,
    buildCreditPaymentId,
    getCreditContractCycles,
    getCreditPaymentCycleNumber,
    getCreditPaymentsForCurrentCycle,
    getCreditPaymentMonthNumber,
    getCurrentCreditContractCycle,
    getNextDueFromCreditSpecialeHistory,
    canCreditContractBeInFixedPhase,
    getCreditContractFixedPhase,
} from "@/utils/credit-speciale-history";
import { getCreditPaymentDeletionBlocker } from "@/utils/credit-payment-deletion";
import { buildWriteOffAmounts, canWriteOffContract, computeWriteOffLoss, isCreditContractEnded } from "@/utils/credit-write-off";
import { computeMissedEarningsBalance, computePostTermPenaltyBalance, simpleCreditPlannedInstallments, simpleCreditRemainingAmount } from "@/utils/credit-losses";
import { simpleCreditTermsError } from "@/utils/simple-credit-terms";
import { getMonthPenaltyReferenceDate } from "@/utils/credit-penalty-due-date";
import { WEEKLY_CREDIT_MAX_WEEKS, applyShopPartnerTerms, clampShopCreditInstallments, getWeeklyCreditStartDate, isFlatCredit, isWeeklyCredit, splitFlatInstallments } from "@/utils/credit-weekly";
import { getCreditPeriodDueDate, getCreditPeriodIndex } from '@/utils/credit-periods';
import { getShopArticle, getShopCreditPartner } from "@/db/shops.db";
import { CREDIT_SCORING_ENABLED } from "@/constantes/credit-scoring";
import { assertContractUnlocked, isCreditContractLocked } from "@/utils/contract-lock";
import {
    buildGuarantorRemunerationDocId,
    getDefaultGuarantorRate,
    getGuarantorRemunerationCycleNumber,
    isUnknownGuarantor,
} from "@/utils/guarantor-commission";
import { addContractMonths } from '@/utils/contract-months'
import { getCreditExtensionStartDate, getCreditInitialStartDate } from '@/utils/credit-cycle-dates'
import { canUploadSignedCreditContract, isCreditContractActivationUpload } from '@/utils/credit-contract-documents'

export interface CreditServicePorts {
    notifications: NotificationService;
    contractsCI: IContractCIRepository;
    paymentsCI: IPaymentCIRepository;
    members: IMemberRepository;
    documents: IDocumentRepository;
    installments: ICreditInstallmentRepository;
    firestore: () => Promise<typeof import('@/firebase/firestore')>;
    createFile: typeof createFile;
    deleteFile: typeof deleteFile;
    getShopArticle: typeof getShopArticle;
    getShopCreditPartner: typeof getShopCreditPartner;
    removeStorageFile: (path: string) => Promise<void>;
}

export class CreditSpecialeService implements ICreditSpecialeService {
    readonly name = "CreditSpecialeService";
    private notificationService: NotificationService;
    private contractCIRepository: IContractCIRepository;
    private paymentCIRepository: IPaymentCIRepository;
    private memberRepository: IMemberRepository;
    private documentRepository: IDocumentRepository;
    private fixedSimulationService: CreditFixeSimulationService;
    private readonly ports: CreditServicePorts;

    private creditInstallmentRepository: ICreditInstallmentRepository;

    private buildContractSnapshotForCycle(contract: CreditContract, cycleNumber: number) {
        const cycle = getCreditContractCycles(contract).find((entry) => entry.cycleNumber === cycleNumber);

        if (!cycle) {
            return contract;
        }

        return {
            ...contract,
            amount: cycle.amount,
            interestRate: cycle.interestRate,
            monthlyPaymentAmount: cycle.monthlyPaymentAmount,
            totalAmount: cycle.totalAmount,
            duration: cycle.duration,
            firstPaymentDate: cycle.firstPaymentDate,
            restMonths: cycle.restMonths ?? [],
            customSchedule: cycle.customSchedule,
            fixedTransitionMode: cycle.fixedTransitionMode,
            fixedTransitionAt: cycle.fixedTransitionAt,
            fixedTransitionBy: cycle.fixedTransitionBy,
            fixedTransitionReason: cycle.fixedTransitionReason,
            fixedTransitionStartMonth: cycle.fixedTransitionStartMonth,
            createdAt: cycle.startedAt ?? contract.createdAt,
            disbursementDate: cycle.type === 'INITIAL' ? contract.disbursementDate : cycle.startedAt,
            initialStartAt: cycle.startedAt,
            creditCycles: undefined,
        };
    }

    private getPaymentsForCycle(
        contract: CreditContract,
        payments: CreditPayment[],
        cycleNumber: number
    ): CreditPayment[] {
        return payments.filter((existingPayment) => getCreditPaymentCycleNumber(contract, existingPayment) === cycleNumber);
    }

    private normalizeOptionalString(value?: string | null): string | undefined {
        if (typeof value !== 'string') {
            return undefined;
        }

        const trimmed = value.trim();
        return trimmed.length > 0 ? trimmed : undefined;
    }

    private updateCurrentCycleDocuments(
        contract: CreditContract,
        docs: {
            contractUrl?: string;
            signedContractUrl?: string;
            signedContractPath?: string;
            signedContractDocumentId?: string;
        }
    ) {
        if (!contract.creditCycles || contract.creditCycles.length === 0) {
            return undefined;
        }

        const cycles = getCreditContractCycles(contract);
        const currentCycleNumber = cycles.at(-1)?.cycleNumber;
        if (!currentCycleNumber) {
            return undefined;
        }

        return cycles.map((cycle) =>
            cycle.cycleNumber === currentCycleNumber
                ? {
                    ...cycle,
                    contractUrl: docs.contractUrl ?? cycle.contractUrl,
                    signedContractUrl: docs.signedContractUrl ?? cycle.signedContractUrl,
                    signedContractPath: docs.signedContractPath ?? cycle.signedContractPath,
                    signedContractDocumentId: docs.signedContractDocumentId ?? cycle.signedContractDocumentId,
                }
                : cycle
        );
    }

    constructor(
        private creditDemandRepository: ICreditDemandRepository,
        private creditContractRepository: ICreditContractRepository,
        private creditPaymentRepository: ICreditPaymentRepository,
        private creditPenaltyRepository: ICreditPenaltyRepository,
        private guarantorRemunerationRepository: IGuarantorRemunerationRepository,
        private guarantorPaymentRepository: IGuarantorPaymentRepository,
        ports: Partial<CreditServicePorts> = {}
    ) {
        this.notificationService = ports.notifications ?? ServiceFactory.getNotificationService();
        this.contractCIRepository = ports.contractsCI ?? RepositoryFactory.getContractCIRepository();
        this.paymentCIRepository = ports.paymentsCI ?? RepositoryFactory.getPaymentCIRepository();
        this.memberRepository = ports.members ?? RepositoryFactory.getMemberRepository();
        this.documentRepository = ports.documents ?? RepositoryFactory.getDocumentRepository();
        this.creditInstallmentRepository = ports.installments ?? RepositoryFactory.getCreditInstallmentRepository();
        this.fixedSimulationService = CreditFixeSimulationService.getInstance();
        this.ports = {
            notifications: this.notificationService, contractsCI: this.contractCIRepository,
            paymentsCI: this.paymentCIRepository, members: this.memberRepository,
            documents: this.documentRepository, installments: this.creditInstallmentRepository,
            firestore: () => import('@/firebase/firestore'), createFile, deleteFile,
            getShopArticle, getShopCreditPartner,
            removeStorageFile: path => deleteObject(ref(getStorageInstance(), path)),
            ...ports,
        };
    }

    private getDemandIdPrefixByCreditType(creditType: CreditType): string {
        if (creditType === 'FIXE') {
            return 'MK_DEMANDE_CF';
        }
        if (creditType === 'AIDE') {
            return 'MK_DEMANDE_CA';
        }
        return 'MK_DEMANDE_CSP';
    }

    private getContractIdPrefixByCreditType(creditType: CreditType): string {
        if (creditType === 'FIXE') {
            return 'MK_CF';
        }
        if (creditType === 'AIDE') {
            return 'MK_CA';
        }
        return 'MK_CSP';
    }

    // ==================== DEMANDES ====================

    async createDemand(data: Omit<CreditDemand, 'id' | 'createdAt' | 'updatedAt'>): Promise<CreditDemand> {
        // Récupérer le matricule du membre
        const member = await this.memberRepository.getMemberById(data.clientId);
        if (!member || !member.matricule) {
            throw new Error('Membre non trouvé ou matricule manquant');
        }

        // Extraire la partie numérique du matricule (ex: "0001" depuis "0001.MK.040825")
        const matriculePart = member.matricule.split('.')[0] || member.matricule.replace(/[^0-9]/g, '').slice(0, 4);
        const matriculeFormatted = matriculePart.padStart(4, '0');

        // Générer la date et l'heure au format demandé
        const now = new Date();
        const day = String(now.getDate()).padStart(2, '0');
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const year = String(now.getFullYear()).slice(-2);
        const dateFormatted = `${day}${month}${year}`;

        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        const timeFormatted = `${hours}${minutes}`;

        // Générer l'ID au format: MK_DEMANDE_{PREFIX}_matricule_date_heure
        const demandPrefix = this.getDemandIdPrefixByCreditType(data.creditType);
        const customId = `${demandPrefix}_${matriculeFormatted}_${dateFormatted}_${timeFormatted}${data.groupProject?.contributionId ? `_${crypto.randomUUID().slice(0, 8)}` : ""}`;

        // Calculer le score initial basé sur l'historique des crédits précédents
        const initialScore = await this.calculateInitialScore(data.clientId);

        // Ajouter le score initial à la demande
        const demandData = {
            ...data,
            // Firestore refuse les champs imbriqués à `undefined`.
            ...(data.shopPurchase
                ? {
                    shopPurchase: Object.fromEntries(
                        Object.entries(data.shopPurchase).filter(([, value]) => value !== undefined)
                    ) as CreditDemand['shopPurchase'],
                }
                : {}),
            score: initialScore,
            scoreUpdatedAt: new Date(),
        };

        const demand = await this.creditDemandRepository.createDemand(demandData, customId);

        // Notification pour les admins
        try {
            await this.notificationService.createNotification({
                module: 'credit_speciale',
                entityId: demand.id,
                type: 'new_request',
                title: 'Nouvelle demande de crédit',
                message: `Nouvelle demande de ${data.creditType} ${data.amount != null ? `de ${data.amount.toLocaleString('fr-FR')} FCFA ` : ''}par ${data.clientFirstName} ${data.clientLastName}`,
                metadata: {
                    demandId: demand.id,
                    creditType: data.creditType,
                    amount: data.amount,
                    clientId: data.clientId,
                },
            });
        } catch {
            // Erreur lors de la création de la notification - continue sans
        }

        return demand;
    }

    /**
     * Bascule d'un crédit aide « Transformé » : crée la demande de crédit spécial
     * qui reprend le reste dû (capital), préremplie depuis le contrat. Elle suit le
     * circuit habituel (approbation, contrat, contrat signé), sans décaissement.
     * Pas de contrôle d'éligibilité : les pénalités de la caisse aide reprise ne
     * bloquent pas la reprise ; elles restent à payer sur la caisse aide.
     */
    async createTakeoverDemand(
        aideContractId: string,
        adminId: string,
        input: { cause?: string; desiredDate?: string } = {},
    ): Promise<CreditDemand> {
        const contract = await this.creditContractRepository.getContractById(aideContractId);
        if (!contract) throw new Error('Contrat introuvable');
        if (contract.creditType !== 'AIDE' || contract.status !== 'TRANSFORMED') {
            throw new Error('Seul un crédit aide au statut « Transformé » peut être basculé en crédit spécial.');
        }
        if (contract.takeoverContractId) {
            throw new Error('Ce crédit aide a déjà été repris en crédit spécial.');
        }
        if (contract.takeoverDemandId) {
            const existing = await this.creditDemandRepository.getDemandById(contract.takeoverDemandId);
            if (existing && !['REJECTED', 'CANCELED'].includes(existing.status)) {
                throw new Error('Une demande de reprise en crédit spécial est déjà en cours pour ce crédit aide.');
            }
        }

        const stored = Math.round(Number(contract.amountRemaining) || 0);
        const amount = stored > 0
            ? stored
            : simpleCreditRemainingAmount(contract, await this.creditPaymentRepository.getPaymentsByCreditId(contract.id));
        if (amount < 1000) {
            throw new Error('Le reste dû est inférieur à 1 000 FCFA : enregistrez plutôt un versement final.');
        }

        const cause = input.cause?.trim()
            || `Reprise en crédit spécial du crédit aide ${contract.id} : reste dû non remboursé à la dernière échéance prévue.`;
        if (cause.length < 10 || cause.length > 500) {
            throw new Error('Le motif doit contenir entre 10 et 500 caractères.');
        }
        const today = new Date();
        const desiredDate = input.desiredDate
            || `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

        const demand = await this.createDemand({
            clientId: contract.clientId,
            clientFirstName: contract.clientFirstName,
            clientLastName: contract.clientLastName,
            clientContacts: contract.clientContacts ?? [],
            creditType: 'SPECIALE',
            amount,
            desiredDate,
            cause,
            status: 'PENDING',
            guarantorId: contract.guarantorId,
            guarantorFirstName: contract.guarantorFirstName,
            guarantorLastName: contract.guarantorLastName,
            guarantorRelation: contract.guarantorRelation,
            guarantorIsMember: !!contract.guarantorIsMember,
            takeover: { sourceContractId: contract.id, sourceCreditType: 'AIDE', amount },
            createdBy: adminId,
            updatedBy: adminId,
        });

        await this.creditContractRepository.updateContract(contract.id, {
            takeoverDemandId: demand.id,
            updatedBy: adminId,
        });
        return demand;
    }

    async getDemandById(id: string): Promise<CreditDemand | null> {
        return await this.creditDemandRepository.getDemandById(id);
    }

    async getDemandsWithFilters(filters?: CreditDemandFilters): Promise<CreditDemand[]> {
        return await this.creditDemandRepository.getDemandsWithFilters(filters);
    }

    async getDemandsStats(filters?: CreditDemandFilters): Promise<CreditDemandStats> {
        return await this.creditDemandRepository.getDemandsStats(filters);
    }

    async updateDemandDetails(demandId: string, data: UpdateCreditDemandInput, adminId: string): Promise<CreditDemand | null> {
        const demand = await this.creditDemandRepository.getDemandById(demandId);
        if (!demand) return null;
        if (demand.status !== 'PENDING') {
            throw new Error('Seules les demandes en attente peuvent être modifiées');
        }
        return this.creditDemandRepository.updateDemand(demandId, {
            ...data,
            updatedBy: adminId,
        });
    }

    /** Supprime tous les documents d'une collection où `field == value`, par lots de 400. */
    private async deleteAllWhere(colName: string, field: string, value: string): Promise<void> {
        const { db, collection, query, where, getDocs, writeBatch, doc } = await this.ports.firestore();
        const snap = await getDocs(query(collection(db, colName), where(field, "==", value)));
        const ids = snap.docs.map((d) => d.id);
        for (let i = 0; i < ids.length; i += 400) {
            const batch = writeBatch(db);
            for (const id of ids.slice(i, i + 400)) batch.delete(doc(db, colName, id));
            await batch.commit();
        }
    }

    /**
     * Suppression EN CASCADE d'un contrat crédit et de TOUTES ses données liées
     * (échéances, paiements, pénalités, rémunérations/paiements garant, documents +
     * fichiers Storage), puis le contrat lui-même. Irréversible.
     */
    private async cascadeDeleteCreditContract(contractId: string): Promise<void> {
        const C = firebaseCollectionNames;
        // Échéances, versements et pénalités portent `creditId` : les chercher
        // par `contractId` seul les laissait orphelins après la suppression.
        // `contractId` reste couvert pour d'éventuelles fiches plus anciennes.
        for (const colName of [C.creditInstallments || "creditInstallments", C.creditPayments || "creditPayments", C.creditPenalties || "creditPenalties"]) {
            await this.deleteAllWhere(colName, "creditId", contractId);
            await this.deleteAllWhere(colName, "contractId", contractId);
        }
        await this.deleteAllWhere(C.guarantorRemunerations || "guarantorRemunerations", "creditId", contractId);
        await this.deleteAllWhere(C.guarantorPayments || "guarantorPayments", "creditId", contractId);

        // Documents (+ fichiers Storage) — best effort
        try {
            const documents = await this.documentRepository.getDocumentsByContractId(contractId);
            for (const d of documents) {
                if (d.path) {
                    try { await this.ports.removeStorageFile(d.path); } catch { /* non bloquant */ }
                }
                if (d.id) {
                    try { await this.documentRepository.deleteDocument(d.id); } catch { /* non bloquant */ }
                }
            }
        } catch { /* non bloquant */ }

        // Le contrat lui-même
        await this.creditContractRepository.deleteContract(contractId);
    }

    async deleteDemand(demandId: string): Promise<void> {
        const demand = await this.creditDemandRepository.getDemandById(demandId);
        if (!demand) {
            throw new Error('Demande introuvable');
        }

        if (demand.groupProject?.contributionId) throw new Error('Détachez d’abord cette demande non affectée de sa cotisation pour préserver le suivi.');

        // Cascade : si la demande a généré un contrat, on supprime le contrat et
        // TOUTES ses données liées, puis la demande. (Réservé au superAdmin par les
        // règles Firestore pour les demandes hors statut supprimable.)
        if (demand.contractId) {
            await this.cascadeDeleteCreditContract(demand.contractId);
        }

        await this.creditDemandRepository.deleteDemand(demandId);
    }

    async updateDemandStatus(id: string, status: CreditDemandStatus, adminId: string, comments?: string, amount?: number, monthlyPaymentAmount?: number): Promise<CreditDemand | null> {
        // Approbation et rejet ne portent que sur une demande en attente ; la
        // réouverture, que sur une demande rejetée. Une demande qui a son
        // contrat garde son statut.
        const current = await this.creditDemandRepository.getDemandById(id);
        if (!current) throw new Error('Demande introuvable');
        if (current.contractId) throw new Error('Cette demande a déjà son contrat : son statut ne change plus.');
        if ((status === 'APPROVED' || status === 'REJECTED') && current.status !== 'PENDING') {
            throw new Error('Seule une demande en attente peut être approuvée ou rejetée');
        }
        if (status === 'PENDING' && current.status !== 'REJECTED') {
            throw new Error('Seules les demandes rejetées peuvent être réouvertes');
        }

        const demand = await this.creditDemandRepository.updateDemand(id, {
            status,
            updatedBy: adminId,
            ...(comments && { adminComments: comments }),
            ...(amount != null && { amount }),
            ...(monthlyPaymentAmount != null && { monthlyPaymentAmount }),
        });

        if (demand) {
            // Notification au client
            try {
                let title = 'Statut de demande mis à jour'
                let message = `Votre demande de crédit ${demand.creditType} a été mise à jour`

                if (status === 'APPROVED') {
                    title = 'Demande approuvée'
                    message = `Votre demande de crédit ${demand.creditType} a été approuvée`
                } else if (status === 'REJECTED') {
                    title = 'Demande rejetée'
                    message = `Votre demande de crédit ${demand.creditType} a été rejetée`
                } else if (status === 'PENDING' && comments && comments.startsWith('Réouverture:')) {
                    // Réouverture d'une demande rejetée
                    title = 'Demande réouverte'
                    message = `Votre demande de crédit ${demand.creditType} a été réouverte et sera réexaminée`
                }

                await this.notificationService.createNotification({
                    module: 'credit_speciale',
                    entityId: demand.id,
                    type: 'status_update',
                    title,
                    message,
                    metadata: {
                        demandId: demand.id,
                        status,
                        clientId: demand.clientId,
                    },
                });

                // Notification membre
                if (demand.clientId) {
                    void this.notificationService.notifyMember({
                        recipientId: demand.clientId,
                        module: 'credit_speciale',
                        entityId: demand.id,
                        type: 'status_update',
                        title,
                        message,
                        metadata: { demandId: demand.id, status },
                    });
                }
            } catch {
                // Erreur lors de la création de la notification - continue sans
            }
        }

        return demand;
    }

    // ==================== CONTRATS ====================

    async createContractFromDemand(
        demandId: string,
        adminId: string,
        simulationData: {
            amount: number;
            interestRate: number;
            monthlyPaymentAmount: number;
            duration: number;
            firstPaymentDate: Date;
            totalAmount: number;
            durationUnit?: CreditDurationUnit;
            installmentsChangeReason?: string;
            customSchedule?: Array<{ month: number; amount: number }>;
            emergencyContact?: EmergencyContact;
            guarantorRemunerationPercentage?: number;
            disbursementPaymentMode?: PaymentMode;
            disbursementWithFees?: boolean;
            disbursementLocation?: string;
            disbursementDate?: Date;
            disbursementPaymentMethodOther?: string;
        }
    ): Promise<CreditContract> {
        const demand = await this.creditDemandRepository.getDemandById(demandId);
        if (!demand || demand.status !== 'APPROVED') {
            throw new Error('La demande doit être approuvée pour créer un contrat');
        }

        // Vérifier si un contrat existe déjà pour cette demande
        if (demand.contractId) {
            throw new Error('Un contrat a déjà été créé pour cette demande');
        }

        // Fixe / aide : le total saisi devient le reste dû, il doit suivre le taux et les limites du type.
        const simpleTermsError = simpleCreditTermsError(demand.creditType, simulationData);
        if (simpleTermsError) throw new Error(simpleTermsError);

        // Reprise d'un crédit aide transformé : même montant que le reste dû, pas de décaissement.
        const takeover = demand.takeover;
        const takeoverAt = new Date();
        if (takeover) {
            const source = await this.creditContractRepository.getContractById(takeover.sourceContractId);
            if (!source || source.creditType !== 'AIDE' || source.status !== 'TRANSFORMED') {
                throw new Error('Le crédit aide repris n’est plus au statut « Transformé » : la reprise est impossible.');
            }
            if (source.takeoverContractId) {
                throw new Error('Ce crédit aide a déjà été repris en crédit spécial.');
            }
            if (Math.round(simulationData.amount) !== Math.round(takeover.amount)) {
                throw new Error(`Le montant du crédit spécial doit être égal au reste dû repris (${Math.round(takeover.amount).toLocaleString('fr-FR')} FCFA).`);
            }
        }

        // Vérifier si le garant est parrain
        let guarantorIsParrain = false;
        if (demand.guarantorId && demand.guarantorIsMember) {
            try {
                const guarantor = await this.memberRepository.getMemberById(demand.guarantorId);
                if (guarantor && guarantor.matricule) {
                    const filleuls = await this.memberRepository.getFilleulsByIntermediaryCode(guarantor.matricule);
                    guarantorIsParrain = filleuls.length > 0;
                }
            } catch {
                // Erreur lors de la vérification du parrain - continue sans
            }
        }
        const shouldApplyGuarantorRemuneration = demand.creditType === 'SPECIALE' && !isUnknownGuarantor(demand);

        // La prochaine échéance d'un contrat nouvellement créé correspond au premier versement.
        const nextDueAt = new Date(simulationData.firstPaymentDate);
        // Achat en boutique partenaire : intérêts une fois, 2 ou 3 mensualités égales.
        // La remise et le montant versé au vendeur suivent la convention en vigueur.
        let shopPurchase = demand.creditType === 'SPECIALE' ? demand.shopPurchase : undefined;
        if (shopPurchase) {
            const partner = await this.ports.getShopCreditPartner(shopPurchase.shopId);
            if (!partner?.enabled) {
                throw new Error(`La boutique « ${shopPurchase.shopName} » n'est plus partenaire de l'achat à crédit`);
            }
            // Article du catalogue : il doit être encore publié. Le prix reste celui
            // de la demande, convenu au moment où le membre l'a faite.
            if (shopPurchase.articleId) {
                const article = await this.ports.getShopArticle(shopPurchase.articleId);
                if (!article || article.status !== 'approved') {
                    throw new Error(`L'article « ${shopPurchase.article} » n'est plus publié dans la boutique`);
                }
            }
            shopPurchase = applyShopPartnerTerms(shopPurchase, partner);
        }
        const isWeekly = demand.creditType === 'SPECIALE' && !shopPurchase && simulationData.durationUnit === 'WEEKS';
        if (shopPurchase && Math.round(simulationData.amount) !== Math.round(shopPurchase.price)) {
            throw new Error("Le montant du crédit doit être égal au prix de l'article acheté en boutique");
        }
        // Le membre a choisi 2 ou 3 mensualités : un autre choix exige un motif, qu'il verra.
        if (shopPurchase?.desiredInstallments) {
            const retained = clampShopCreditInstallments(simulationData.duration);
            const reason = simulationData.installmentsChangeReason?.trim();
            if (retained !== shopPurchase.desiredInstallments && !reason) {
                throw new Error(`Le membre a choisi ${shopPurchase.desiredInstallments} mensualités : indiquez le motif du changement`);
            }
            shopPurchase = {
                ...shopPurchase,
                installmentsChangeReason: retained !== shopPurchase.desiredInstallments ? reason : undefined,
            };
        }
        const normalizedDuration = shopPurchase
            ? clampShopCreditInstallments(simulationData.duration)
            : isWeekly
            ? Math.min(Math.max(1, simulationData.duration), WEEKLY_CREDIT_MAX_WEEKS)
            : demand.creditType === 'SPECIALE'
                ? Math.min(Math.max(1, simulationData.duration), 7)
                : simulationData.duration;
        const initialAmountRemaining = demand.creditType === 'SPECIALE'
            ? Math.round(simulationData.amount + (simulationData.amount * simulationData.interestRate / 100))
            : simulationData.totalAmount;

        // Utiliser le score de la demande s'il existe, sinon calculer le score initial basé sur l'historique
        const initialScore = demand.score !== undefined && demand.score !== null
            ? demand.score
            : await this.calculateInitialScore(demand.clientId);

        // Générer l'ID personnalisé au format: MK_{PREFIX}_matricule_date_heure
        const member = await this.memberRepository.getMemberById(demand.clientId);
        if (!member || !member.matricule) {
            throw new Error('Membre non trouvé ou matricule manquant');
        }

        // Extraire la partie numérique du matricule (ex: "0001" depuis "0001.MK.040825")
        const matriculePart = member.matricule.split('.')[0] || member.matricule.replace(/[^0-9]/g, '').slice(0, 4);
        const matriculeFormatted = matriculePart.padStart(4, '0');

        // Générer la date et l'heure au format demandé
        const now = new Date();
        const day = String(now.getDate()).padStart(2, '0');
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const year = String(now.getFullYear()).slice(-2);
        const dateFormatted = `${day}${month}${year}`;

        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        const timeFormatted = `${hours}${minutes}`;

        const contractPrefix = this.getContractIdPrefixByCreditType(demand.creditType);
        const customContractId = `${contractPrefix}_${matriculeFormatted}_${dateFormatted}_${timeFormatted}${demand.groupProject?.contributionId ? `_${crypto.randomUUID().slice(0, 8)}` : ""}`;

        const contract: Omit<CreditContract, 'id' | 'createdAt' | 'updatedAt'> = {
            demandId: demand.id,
            ...(demand.groupProject ? { groupProject: demand.groupProject } : {}),
            clientId: demand.clientId,
            clientFirstName: demand.clientFirstName,
            clientLastName: demand.clientLastName,
            clientContacts: demand.clientContacts,
            creditType: demand.creditType,
            amount: simulationData.amount,
            interestRate: simulationData.interestRate,
            monthlyPaymentAmount: shopPurchase
                ? splitFlatInstallments(initialAmountRemaining, normalizedDuration)[0]
                : simulationData.monthlyPaymentAmount,
            totalAmount: shopPurchase ? initialAmountRemaining : simulationData.totalAmount,
            duration: normalizedDuration,
            ...(isWeekly ? { durationUnit: 'WEEKS' as const, repaymentModel: 'DEGRESSIVE' as const } : {}),
            ...(shopPurchase
                ? {
                    repaymentModel: 'FLAT' as const,
                    shopPurchase: { ...shopPurchase, vendorStatus: 'PENDING' as const },
                }
                : {}),
            ...(!shopPurchase && simulationData.customSchedule && simulationData.customSchedule.length > 0
                ? { customSchedule: simulationData.customSchedule }
                : {}),
            firstPaymentDate: simulationData.firstPaymentDate,
            nextDueAt,
            status: 'PENDING',
            amountPaid: 0,
            amountRemaining: initialAmountRemaining,
            score: initialScore,
            scoreUpdatedAt: new Date(),
            guarantorId: demand.guarantorId,
            guarantorFirstName: demand.guarantorFirstName,
            guarantorLastName: demand.guarantorLastName,
            guarantorRelation: demand.guarantorRelation,
            guarantorIsMember: demand.guarantorIsMember,
            guarantorIsParrain: shouldApplyGuarantorRemuneration ? guarantorIsParrain : false,
            guarantorRemunerationPercentage: shouldApplyGuarantorRemuneration
                ? (simulationData.guarantorRemunerationPercentage ?? (demand.guarantorIsMember ? getDefaultGuarantorRate(demand) : 0))
                : 0,
            emergencyContact: simulationData.emergencyContact,
            ...(takeover
                ? {
                    // Aucun argent remis : le contrat démarre à la date de la bascule.
                    parentContractId: takeover.sourceContractId,
                    disbursementDate: takeoverAt,
                    initialStartAt: isWeekly
                        ? getWeeklyCreditStartDate(simulationData.firstPaymentDate, normalizedDuration)
                        : takeoverAt,
                }
                : {
                    disbursementPaymentMode: simulationData.disbursementPaymentMode,
                    disbursementWithFees: simulationData.disbursementWithFees,
                    disbursementLocation: simulationData.disbursementLocation,
                    disbursementDate: simulationData.disbursementDate,
                    initialStartAt: isWeekly
                        ? getWeeklyCreditStartDate(simulationData.firstPaymentDate, normalizedDuration)
                        : simulationData.disbursementDate,
                    disbursementPaymentMethodOther: simulationData.disbursementPaymentMethodOther,
                }),
            createdBy: adminId,
            updatedBy: adminId,
        };

        const createdContract = await this.creditContractRepository.createContract(contract, customContractId);

        // Ne plus créer les installments - ils seront calculés dynamiquement à partir des paiements

        // Mettre à jour la demande avec l'ID du contrat (relation 1:1)
        await this.creditDemandRepository.updateDemand(demandId, {
            contractId: createdContract.id,
            updatedBy: adminId,
        });

        // Bascule effective : le crédit aide pointe vers son crédit spécial et ses
        // pénalités après terme s'arrêtent à cette date.
        if (takeover) {
            await this.creditContractRepository.updateContract(takeover.sourceContractId, {
                takeoverContractId: createdContract.id,
                takeoverAt,
                updatedBy: adminId,
            });
        }

        // Notification
        try {
            await this.notificationService.createNotification({
                module: 'credit_speciale',
                entityId: createdContract.id,
                type: 'contract_created',
                title: 'Contrat créé',
                message: `Un contrat de crédit ${createdContract.creditType} a été créé pour ${createdContract.clientFirstName} ${createdContract.clientLastName}`,
                metadata: {
                    contractId: createdContract.id,
                    demandId: demand.id,
                    clientId: createdContract.clientId,
                },
            });
        } catch {
            // Erreur lors de la création de la notification - continue sans
        }

        return createdContract;
    }

    async getContractById(id: string): Promise<CreditContract | null> {
        return await this.creditContractRepository.getContractById(id);
    }

    async getContractsWithFilters(filters?: CreditContractFilters): Promise<CreditContract[]> {
        return await this.creditContractRepository.getContractsWithFilters(filters);
    }

    /**
     * Statistiques des contrats (nombres de contrats et partie fixe).
     *
     * Les pénalités n'y sont plus calculées : elles sont affichées dans les
     * totaux de la sélection (`getPenaltiesByContract`), pas dans les cartes.
     */
    async getContractsStats(filters?: CreditContractFilters): Promise<CreditContractStats> {
        const stats = await this.creditContractRepository.getContractsStats(filters);

        let contracts: CreditContract[];
        try {
            contracts = await this.creditContractRepository.getContractsWithFilters(filters);
        } catch (error) {
            console.error('[CreditSpecialeService] chargement des contrats impossible:', error);
            return { ...stats, nonFixedPhase: null };
        }
        if (contracts.length === 0) return { ...stats, nonFixedPhase: 0 };

        // Une panne de ce calcul ne doit pas priver la page de toutes ses
        // statistiques : on garde la valeur du dépôt en cas d'erreur.
        const fixedPhase = await this.countFixedPhaseContracts(contracts).catch((error) => {
            console.error('[CreditSpecialeService] calcul de la partie fixe impossible:', error);
            return null;
        });

        return {
            ...stats, fixedPhase: fixedPhase ?? stats.fixedPhase,
            nonFixedPhase: fixedPhase === null ? null : Math.max(0,
                contracts.filter(c => c.creditType === 'SPECIALE' && !isCreditContractEnded(c.status)).length - fixedPhase),
        };
    }

    /**
     * Pénalités générées par contrat : pénalités enregistrées, plus, pour un
     * crédit fixe ou aide, les pénalités après terme (10 % par mois). Payées ou
     * non : c'est le montant généré, comme l'ancienne carte « Pénalités ».
     */
    async getPenaltiesByContract(contracts: CreditContract[]): Promise<Map<string, number>> {
        const result = new Map<string, number>(contracts.map((contract) => [contract.id, 0]));
        if (contracts.length === 0) return result;

        // Les pénalités portent `creditId` : on ne garde que celles des contrats donnés.
        const penalties = await this.creditPenaltyRepository.getAllPenalties();
        for (const penalty of penalties) {
            if (result.has(penalty.creditId)) {
                result.set(penalty.creditId, (result.get(penalty.creditId) ?? 0) + (Number(penalty.amount) || 0));
            }
        }

        await Promise.all(contracts.filter(contract => ['FIXE', 'AIDE'].includes(contract.creditType)).map(async contract => {
            const postTerm = computePostTermPenaltyBalance(contract, await this.getPaymentsByCreditId(contract.id)).gross;
            result.set(contract.id, (result.get(contract.id) ?? 0) + postTerm);
        }));
        return result;
    }

    /** Contrats spéciale non clôturés dont les intérêts ne courent plus (même règle que l'onglet « Partie fixe »). */
    private async countFixedPhaseContracts(contracts: CreditContract[]): Promise<number> {
        const candidates = contracts.filter(canCreditContractBeInFixedPhase);
        const inFixedPhase = await Promise.all(
            candidates.map(async (contract) =>
                Boolean(getCreditContractFixedPhase(contract, await this.getPaymentsByCreditId(contract.id)))
            ),
        );
        return inFixedPhase.filter(Boolean).length;
    }

    async recordRestMonth(creditId: string, monthNumber: number, reason: string, recordedBy: string, recordedByName: string): Promise<void> {
        const contract = await this.creditContractRepository.getContractById(creditId);
        if (!contract) {
            throw new Error('Contrat introuvable');
        }
        assertContractUnlocked(isCreditContractLocked(contract.status));
        if (isFlatCredit(contract) || isWeeklyCredit(contract)) {
            throw new Error('Un crédit en semaines ou un achat en boutique ne peut pas avoir de mois de repos.');
        }
        const existing = contract.restMonths ?? [];
        if (existing.some((r) => r.monthNumber === monthNumber)) {
            throw new Error(`Le mois ${monthNumber} est déjà enregistré comme mois de repos.`);
        }
        const newEntry = {
            monthNumber,
            reason: reason.trim(),
            recordedBy,
            recordedByName,
            recordedAt: new Date(),
        };
        const nextRestMonths = [...existing, newEntry];
        const payments = getCreditPaymentsForCurrentCycle(
            contract,
            await this.creditPaymentRepository.getPaymentsByCreditId(creditId)
        );
        const history = contract.creditType === 'SPECIALE'
            ? buildCreditSpecialeHistory({ ...contract, restMonths: nextRestMonths }, payments, {
                projectUntilZero: true,
            })
            : [];
        const nextDue = getNextDueFromCreditSpecialeHistory(history);
        const creditCycles = contract.creditCycles?.length
            ? contract.creditCycles.map((cycle, index, cycles) =>
                index === cycles.length - 1
                    ? { ...cycle, restMonths: nextRestMonths }
                    : cycle
            )
            : undefined;

        await this.creditContractRepository.updateContract(creditId, {
            creditCycles,
            restMonths: nextRestMonths,
            nextDueAt: nextDue?.date,
            amountRemaining: nextDue ? Math.round(nextDue.amountDue) : contract.amountRemaining,
            updatedBy: recordedBy,
        });
    }

    async deleteContract(id: string, _adminId: string): Promise<void> {
        const contract = await this.creditContractRepository.getContractById(id);
        if (!contract) {
            throw new Error('Contrat introuvable');
        }
        if (contract.groupProject?.contributionId) throw new Error('Détachez d’abord ce contrat non affecté de sa cotisation pour préserver le suivi.');
        assertContractUnlocked(isCreditContractLocked(contract.status));
        const demandId = contract.demandId;

        // 1) Cascade complète : échéances, paiements, pénalités, rémunérations/paiements
        //    garant, documents + fichiers Storage, puis le contrat lui-même.
        await this.cascadeDeleteCreditContract(id);

        // Contrat de reprise supprimé : le crédit aide redevient « à basculer » et
        // ses pénalités après terme reprennent.
        if (contract.parentContractId) {
            const source = await this.creditContractRepository.getContractById(contract.parentContractId);
            if (source?.takeoverContractId === id) {
                await this.creditContractRepository.updateContract(source.id, {
                    takeoverContractId: null as unknown as undefined,
                    takeoverAt: null as unknown as undefined,
                    takeoverDemandId: null as unknown as undefined,
                    updatedBy: _adminId,
                });
            }
        }

        // 2) Demande liée : supprimée (plus de simple déliaison).
        if (demandId) {
            try {
                await this.creditDemandRepository.deleteDemand(demandId);
            } catch (err) {
                console.error('Erreur suppression demande crédit liée', demandId, err);
            }
        }
    }

    async updateContractStatus(id: string, status: CreditContractStatus, adminId: string): Promise<CreditContract | null> {
        const contract = await this.creditContractRepository.getContractById(id);
        if (!contract) return null;

        const updatedContract = await this.creditContractRepository.updateContract(id, {
            status,
            updatedBy: adminId,
        });

        // Notification si le statut change vers TRANSFORMED (clôturé/transformé)
        if (status === 'TRANSFORMED') {
            try {
                await this.notificationService.createNotification({
                    module: 'credit_speciale',
                    entityId: id,
                    type: 'contract_finished',
                    title: 'Contrat transformé',
                    message: `Le contrat de crédit ${contract.creditType} de ${contract.clientFirstName} ${contract.clientLastName} a été transformé.`,
                    metadata: {
                        contractId: id,
                        clientId: contract.clientId,
                        creditType: contract.creditType,
                        status,
                    },
                });
            } catch {
                // Erreur lors de la création de la notification de changement de statut - continue sans
            }
        }

        return updatedContract;
    }

    // ==================== SIMULATIONS ====================

    async calculateStandardSimulation(
        amount: number,
        interestRate: number,
        monthlyPayment: number,
        firstPaymentDate: Date,
        creditType: CreditType
    ): Promise<StandardSimulation> {
        if (creditType === 'FIXE') {
            const fixedResult = this.fixedSimulationService.calculateStandardSimulation({
                amount,
                interestRate,
                firstPaymentDate,
                targetMonths: 14,
            });

            return {
                amount: fixedResult.summary.amount,
                interestRate: fixedResult.summary.interestRate,
                monthlyPayment: fixedResult.summary.averageMonthlyPayment,
                firstPaymentDate: new Date(firstPaymentDate),
                duration: fixedResult.summary.duration,
                totalAmount: fixedResult.summary.totalAmount,
                isValid: fixedResult.isValid,
            };
        }

        if (creditType === 'AIDE') {
            if (interestRate > 5) {
                throw new Error('Le taux du crédit aide ne peut pas dépasser 5%');
            }

            const maxDuration = 3;
            const principal = Math.round(amount);
            const totalAmount = Math.round(principal + (principal * interestRate / 100));
            const monthlyPaymentAmount = Math.max(0, Math.round(monthlyPayment));

            if (monthlyPaymentAmount <= 0) {
                throw new Error('La mensualité doit être supérieure à 0');
            }

            let remaining = totalAmount;
            let duration = 0;

            for (let month = 0; month < maxDuration && remaining > 0; month++) {
                remaining = Math.max(0, remaining - monthlyPaymentAmount);
                duration += 1;
            }

            const isValid = remaining <= 0;

            return {
                amount: principal,
                interestRate,
                monthlyPayment: monthlyPaymentAmount,
                firstPaymentDate: new Date(firstPaymentDate),
                duration,
                totalAmount,
                isValid,
                ...(isValid ? {} : { suggestedMinimumAmount: remaining }),
            };
        }

        // Taux d'intérêt mensuel (le taux saisi est mensuel, pas annuel)
        const monthlyRate = interestRate / 100;
        let duration = 0;
        let remainingAmount = amount;
        let totalInterest = 0;
        let totalPaid = 0;

        const maxDuration = creditType === 'SPECIALE' ? 7 : creditType === 'AIDE' ? 3 : Infinity;

        if (monthlyRate === 0) {
            // Sans intérêts
            duration = Math.ceil(amount / monthlyPayment);
            totalPaid = duration * monthlyPayment;
        } else {
            // Avec intérêts composés mensuels
            // Formule : Nouveau solde = (Solde actuel × (1 + taux)) - versement
            // Pour crédit spéciale, toujours calculer jusqu'à 7 mois même si solde = 0
            const maxIterations = maxDuration !== Infinity ? maxDuration : 120;

            // Pour crédit spéciale, toujours calculer jusqu'à 7 mois
            for (let month = 0; month < maxIterations && (remainingAmount > 0.01 || creditType === 'SPECIALE'); month++) {
                // 1. Calcul des intérêts sur le solde actuel
                const interest = remainingAmount * monthlyRate;
                // 2. Ajout des intérêts au solde
                const balanceWithInterest = remainingAmount + interest;
                // 3. Versement effectué : si le montant global est inférieur ou égal à la mensualité, payer le montant global
                let payment: number;
                if (balanceWithInterest <= monthlyPayment) {
                    payment = balanceWithInterest;
                    remainingAmount = 0;
                } else {
                    payment = monthlyPayment;
                    remainingAmount = Math.max(0, balanceWithInterest - payment);
                }

                totalInterest += interest;
                totalPaid += payment; // Somme des mensualités affichées (qui incluent déjà les intérêts)
                duration++;

                // Arrondir pour éviter les erreurs de virgule flottante
                if (remainingAmount < 0.01) {
                    remainingAmount = 0;
                }

                // Si le solde est à 0, on peut arrêter même pour crédit spéciale
                if (remainingAmount <= 0.01) {
                    break;
                }

                // Pour crédit spéciale, arrêter à 7 mois même si solde > 0
                if (creditType === 'SPECIALE' && duration >= 7) {
                    break;
                }
            }
        }

        // Pour crédit spéciale, vérifier si la durée dépasse 7 mois
        let remainingAtMaxDuration = remainingAmount; // Par défaut
        let isValid = duration <= maxDuration;
        let suggestedMonthlyPayment = monthlyPayment;

        if (creditType === 'SPECIALE' && maxDuration === 7) {
            // Si la durée calculée dépasse 7 mois, la simulation est invalide
            if (duration > 7) {
                isValid = false;
                // Calculer la mensualité minimale pour rembourser en exactement 7 mois
                let minPayment = monthlyPayment;
                let maxPayment = amount * 2; // Limite supérieure raisonnable
                let optimalPayment = maxPayment;

                // Recherche binaire pour trouver la mensualité minimale
                for (let iteration = 0; iteration < 50; iteration++) {
                    const testPayment = Math.ceil((minPayment + maxPayment) / 2);
                    let testRemaining = amount;

                    for (let month = 0; month < maxDuration; month++) {
                        if (testRemaining <= 0.01) break;

                        const interest = testRemaining * monthlyRate;
                        const balanceWithInterest = testRemaining + interest;
                        let payment: number;
                        if (balanceWithInterest <= testPayment) {
                            payment = balanceWithInterest;
                            testRemaining = 0;
                        } else {
                            payment = testPayment;
                            testRemaining = Math.max(0, balanceWithInterest - payment);
                        }

                        if (testRemaining < 0.01) {
                            testRemaining = 0;
                        }
                    }

                    if (testRemaining <= 0.01) {
                        optimalPayment = testPayment;
                        maxPayment = testPayment - 1;
                    } else {
                        minPayment = testPayment + 1;
                    }

                    if (minPayment > maxPayment) break;
                }

                suggestedMonthlyPayment = optimalPayment;
            } else {
                // Si la durée est <= 7 mois, calculer le solde restant au 7ème mois (ou à la fin si remboursé avant)
                let testRemaining = amount;
                let calculatedDuration = 0;

                for (let month = 0; month < 7; month++) {
                    if (testRemaining <= 0.01) {
                        break;
                    }

                    const interest = testRemaining * monthlyRate;
                    const balanceWithInterest = testRemaining + interest;

                    let mensualite: number;
                    if (balanceWithInterest <= monthlyPayment) {
                        mensualite = balanceWithInterest;
                        testRemaining = 0;
                    } else {
                        mensualite = monthlyPayment;
                        testRemaining = Math.max(0, balanceWithInterest - mensualite);
                    }

                    calculatedDuration++;

                    if (testRemaining < 0.01) {
                        testRemaining = 0;
                    }

                    if (testRemaining <= 0.01) {
                        break;
                    }
                }

                remainingAtMaxDuration = testRemaining;
                isValid = remainingAtMaxDuration <= 0.01;
            }
        }

        // Total à rembourser = somme des mensualités affichées (qui incluent déjà les intérêts)
        const totalAmount = Math.round(totalPaid);

        return {
            amount,
            interestRate,
            monthlyPayment,
            firstPaymentDate,
            duration,
            totalAmount,
            isValid,
            // Pour crédit spéciale, toujours retourner remainingAtMaxDuration et suggestedMonthlyPayment si solde > 0
            ...(creditType === 'SPECIALE' && maxDuration === 7 && remainingAtMaxDuration > 0 ? {
                remainingAtMaxDuration,
                suggestedMonthlyPayment,
            } : creditType === 'SPECIALE' && maxDuration === 7 ? {
                remainingAtMaxDuration: 0, // Solde à 0 au 7ème mois
            } : isValid ? {} : { suggestedMinimumAmount: amount * (duration / maxDuration) }),
        };
    }

    async calculateCustomSimulation(
        amount: number,
        interestRate: number,
        monthlyPayments: Array<{ month: number; amount: number }>,
        firstPaymentDate: Date,
        creditType: CreditType
    ): Promise<CustomSimulation> {
        if (creditType === 'FIXE') {
            const fixedResult = this.fixedSimulationService.calculateCustomSimulation({
                amount,
                interestRate,
                firstPaymentDate,
                monthlyPayments,
            });

            return {
                amount: fixedResult.summary.amount,
                interestRate: fixedResult.summary.interestRate,
                monthlyPayments: fixedResult.schedule.map((row) => ({
                    month: row.month,
                    amount: row.payment,
                })),
                firstPaymentDate: new Date(firstPaymentDate),
                duration: fixedResult.summary.duration,
                totalAmount: fixedResult.summary.totalAmount,
                isValid: fixedResult.isValid,
                ...(fixedResult.summary.remaining > 0
                    ? { suggestedMinimumAmount: fixedResult.summary.remaining }
                    : {}),
            };
        }

        if (creditType === 'AIDE') {
            if (interestRate > 5) {
                throw new Error('Le taux du crédit aide ne peut pas dépasser 5%');
            }

            const maxDuration = 3;
            const normalizedPayments = monthlyPayments.map((payment, index) => ({
                month: index + 1,
                amount: Math.max(0, Math.round(payment.amount)),
            }));
            const duration = normalizedPayments.length;
            const totalAmount = Math.round(amount + (amount * interestRate / 100));
            const totalPlanned = normalizedPayments.reduce((sum, payment) => sum + payment.amount, 0);
            const remaining = Math.max(0, totalAmount - totalPlanned);
            const isValid = duration <= maxDuration && remaining <= 0;

            return {
                amount: Math.round(amount),
                interestRate,
                monthlyPayments: normalizedPayments,
                firstPaymentDate: new Date(firstPaymentDate),
                duration,
                totalAmount,
                isValid,
                ...(remaining > 0 ? { suggestedMinimumAmount: remaining } : {}),
            };
        }

        const duration = monthlyPayments.length;
        // Taux d'intérêt mensuel (le taux saisi est mensuel, pas annuel)
        const monthlyRate = interestRate / 100;

        let totalInterest = 0;
        let totalPaid = 0;
        let remainingAmount = amount;

        monthlyPayments.forEach((payment) => {
            // Toujours calculer les intérêts sur le solde actuel (même si 0)
            // 1. Calcul des intérêts sur le solde actuel
            const interest = remainingAmount * monthlyRate;
            // 2. Ajout des intérêts au solde
            const balanceWithInterest = remainingAmount + interest;
            // 3. Soustraction du versement
            const actualPayment = Math.min(payment.amount, balanceWithInterest);
            remainingAmount = balanceWithInterest - actualPayment;

            totalInterest += interest;
            totalPaid += actualPayment;

            // Arrondir pour éviter les erreurs de virgule flottante
            if (remainingAmount < 1) {
                remainingAmount = 0;
            }
        });

        // Total à rembourser = somme des mensualités prévues (qui sont déjà les montants totaux à payer)
        const totalAmount = totalPaid;
        const maxDuration = creditType === 'SPECIALE' ? 7 : creditType === 'AIDE' ? 3 : Infinity;
        const isValid = duration <= maxDuration && remainingAmount <= 0;

        return {
            amount,
            interestRate,
            monthlyPayments,
            firstPaymentDate,
            duration,
            totalAmount,
            isValid,
            ...(isValid ? {} : { suggestedMinimumAmount: amount * (duration / maxDuration) }),
        };
    }

    async calculateProposedSimulation(
        amount: number, // Montant emprunté (pas le total à rembourser)
        duration: number,
        interestRate: number,
        firstPaymentDate: Date,
        creditType: CreditType
    ): Promise<StandardSimulation> {
        if (creditType === 'FIXE') {
            if (duration > 14) {
                throw new Error('La durée maximum est de 14 mois pour un crédit fixe');
            }

            const principal = Math.round(amount);
            const totalAmount = Math.round(principal + (principal * interestRate / 100));

            return {
                amount: principal,
                interestRate,
                monthlyPayment: Math.round(totalAmount / duration),
                firstPaymentDate: new Date(firstPaymentDate),
                duration,
                totalAmount,
                isValid: true,
            };
        }

        if (creditType === 'AIDE') {
            if (duration > 3) {
                throw new Error('La durée maximum est de 3 mois pour un crédit aide');
            }
            if (interestRate > 5) {
                throw new Error('Le taux du crédit aide ne peut pas dépasser 5%');
            }

            const principal = Math.round(amount);
            const totalAmount = Math.round(principal + (principal * interestRate / 100));

            return {
                amount: principal,
                interestRate,
                monthlyPayment: Math.ceil(totalAmount / duration),
                firstPaymentDate: new Date(firstPaymentDate),
                duration,
                totalAmount,
                isValid: true,
            };
        }

        // Taux d'intérêt mensuel (le taux saisi est mensuel, pas annuel)
        const monthlyRate = interestRate / 100;
        const maxDuration = creditType === 'SPECIALE' ? 7 : creditType === 'AIDE' ? 3 : Infinity;

        // Vérifier que la durée est valide
        if (duration > maxDuration) {
            throw new Error(`La durée maximum est de ${maxDuration} mois pour un crédit ${creditType === 'SPECIALE' ? 'spéciale' : 'aide'}`);
        }

        // Recherche binaire pour trouver la mensualité optimale
        // qui permet de rembourser le montant emprunté en exactement `duration` mois
        let minPayment = Math.ceil(amount / duration);
        let maxPayment = amount * 2;
        let optimalMonthlyPayment = maxPayment;

        for (let iteration = 0; iteration < 50; iteration++) {
            const testPayment = Math.ceil((minPayment + maxPayment) / 2);
            let testRemaining = amount;

            // Simuler les `duration` mois avec cette mensualité
            for (let month = 0; month < duration; month++) {
                const interest = testRemaining * monthlyRate;
                const balanceWithInterest = testRemaining + interest;
                const payment = Math.min(testPayment, balanceWithInterest);
                testRemaining = balanceWithInterest - payment;

                if (testRemaining < 1) {
                    testRemaining = 0;
                }
            }

            if (testRemaining <= 0) {
                // La mensualité est suffisante, on peut essayer plus petit
                optimalMonthlyPayment = testPayment;
                maxPayment = testPayment - 1;
            } else {
                // La mensualité est insuffisante, il faut augmenter
                minPayment = testPayment + 1;
            }

            if (minPayment > maxPayment) break;
        }

        // Calculer avec la mensualité optimale pour obtenir les valeurs exactes
        let finalRemaining = amount;
        let totalInterest = 0;
        let totalPaid = 0;

        for (let month = 0; month < duration; month++) {
            const interest = finalRemaining * monthlyRate;
            totalInterest += interest;
            const balanceWithInterest = finalRemaining + interest;

            // Si c'est le dernier mois ou si le reste dû est inférieur à la mensualité
            let payment: number;
            if (month === duration - 1 || finalRemaining < optimalMonthlyPayment) {
                // Payer le montant global complet (reste dû + intérêts) pour que le solde soit 0
                payment = balanceWithInterest;
            } else {
                payment = optimalMonthlyPayment;
            }

            totalPaid += payment;
            finalRemaining = Math.max(0, balanceWithInterest - payment);

            if (finalRemaining < 1) {
                finalRemaining = 0;
            }
        }

        const isValid = finalRemaining <= 0;
        // Total à rembourser = somme des paiements effectués
        const totalAmount = totalPaid;

        return {
            amount: Math.round(amount),
            interestRate,
            monthlyPayment: optimalMonthlyPayment,
            firstPaymentDate,
            duration,
            totalAmount: Math.round(totalAmount),
            isValid,
        };
    }

    // ==================== ÉCHÉANCES (INSTALLMENTS) ====================

    /**
     * Génère toutes les échéances pour un contrat de crédit
     */
    async generateInstallmentsForContract(contract: CreditContract, adminId: string): Promise<CreditInstallment[]> {
        const monthlyRate = contract.interestRate / 100;
        const paymentAmount = contract.monthlyPaymentAmount;
        const duration = isWeeklyCredit(contract) ? 1 : contract.duration;

        let remaining = contract.amount;
        const installments: Array<Omit<CreditInstallment, 'id' | 'createdAt' | 'updatedAt'>> = [];

        for (let i = 0; i < duration; i++) {
            if (remaining <= 0 && contract.creditType !== 'SPECIALE') break;

            const dueDate = getCreditPeriodDueDate(contract, i + 1);
            dueDate.setHours(0, 0, 0, 0);

            const interest = remaining * monthlyRate;
            const balanceWithInterest = remaining + interest;

            // paymentAmount représente le capital (mensualité de base), le montant total à payer = capital + intérêts
            let principalAmount: number;
            let totalAmount: number;

            if (remaining < paymentAmount) {
                // Dernière échéance ou solde restant inférieur à la mensualité
                totalAmount = balanceWithInterest;
                principalAmount = remaining;
                remaining = 0;
            } else {
                // Le montant total à payer = capital (paymentAmount) + intérêts
                const totalPaymentAmount = paymentAmount + interest;
                // S'assurer qu'on ne dépasse pas balanceWithInterest
                totalAmount = Math.min(totalPaymentAmount, balanceWithInterest);
                principalAmount = paymentAmount; // Le capital est toujours paymentAmount
                remaining = Math.max(0, balanceWithInterest - totalAmount);
            }

            // Arrondir pour éviter les erreurs de virgule flottante
            if (remaining < 1) {
                remaining = 0;
            }

            installments.push({
                creditId: contract.id,
                installmentNumber: i + 1,
                dueDate,
                principalAmount: Math.round(principalAmount),
                interestAmount: Math.round(interest),
                totalAmount: Math.round(totalAmount),
                paidAmount: 0,
                remainingAmount: Math.round(totalAmount),
                status: i === 0 ? 'DUE' : 'PENDING',
                createdBy: adminId,
                updatedBy: adminId,
            });
        }

        return await this.creditInstallmentRepository.createInstallments(installments);
    }

    // ==================== PAIEMENTS ====================

    async createPayment(data: Omit<CreditPayment, 'id' | 'createdAt' | 'updatedAt'>, proofFile?: File, penaltyIds?: string[], installmentNumber?: number): Promise<CreditPayment> {
        // Récupérer le contrat pour générer la référence
        const contract = await this.creditContractRepository.getContractById(data.creditId);
        if (!contract) {
            throw new Error('Contrat introuvable');
        }
        if (contract.status === 'WRITTEN_OFF') {
            throw new Error('Contrat clôturé en perte : enregistrez la somme comme récupération');
        }
        assertContractUnlocked(isCreditContractLocked(contract.status));

        // Générer la référence unique du paiement
        const now = new Date(data.paymentDate);
        const day = String(now.getDate()).padStart(2, '0');
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const year = String(now.getFullYear()).slice(-2);
        const dateFormatted = `${day}${month}${year}`;

        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        const timeFormatted = `${hours}${minutes}`;

        // Extraire le matricule du client (4 premiers chiffres)
        // Fast path: lire le matricule depuis l'ID de contrat (ex: MK_CSP_7425_...)
        // Fallback: lire le membre si le format ne permet pas l'extraction.
        let matriculePart = '';
        const idMatriculeMatch = contract.id.match(/^MK_[A-Z_]+_(\d{3,})/)
        if (idMatriculeMatch?.[1]) {
            matriculePart = idMatriculeMatch[1]
        } else {
            const member = await this.memberRepository.getMemberById(contract.clientId);
            if (!member || !member.matricule) {
                throw new Error('Membre non trouvé ou matricule manquant');
            }
            matriculePart = member.matricule.split('.')[0] || member.matricule.replace(/[^0-9]/g, '').slice(0, 4);
        }
        const matriculeFormatted = matriculePart.padStart(4, '0');

        // Format: MK_PAIEMENT_{TYPE}_matricule_date_heure
        const paymentPrefix = contract.creditType === 'FIXE'
            ? 'MK_PAIEMENT_CF'
            : contract.creditType === 'AIDE'
                ? 'MK_PAIEMENT_CA'
                : 'MK_PAIEMENT_CSP';
        const reference = `${paymentPrefix}_${matriculeFormatted}_${dateFormatted}_${timeFormatted}`;

        // Upload de la preuve si fournie
        let proofUrl: string | undefined = data.proofUrl;
        if (proofFile) {
            try {
                const { url } = await this.documentRepository.uploadDocumentFile(
                    proofFile,
                    contract.clientId,
                    'CREDIT_SPECIALE_RECEIPT'
                );
                proofUrl = url;
            } catch (error) {
                console.error('Erreur lors de l\'upload de la preuve:', error);
                throw new Error('Échec de l\'upload de la preuve de paiement');
            }
        }

        // Ne plus utiliser les installments - calculer directement à partir des paiements
        // Récupérer tous les paiements existants pour calculer le reste dû
        // Inclure les paiements de 0 FCFA s'ils ont un commentaire explicite (pénalités uniquement ou paiement de 0)
        const allPayments = await this.creditPaymentRepository.getPaymentsByCreditId(contract.id);
        const realPayments = getCreditPaymentsForCurrentCycle(contract, allPayments).filter(p =>
            p.amount > 0 ||
            p.comment?.includes('Paiement de pénalités uniquement') ||
            p.comment?.includes('Paiement de 0 FCFA')
        );

        // Calculer le mois : utiliser installmentNumber si fourni, sinon calculer à partir de la date
        let monthNumber: number;
        if (installmentNumber !== undefined && installmentNumber > 0) {
            // Utiliser le numéro de mois fourni directement
            monthNumber = installmentNumber;
            console.log('[CreditSpecialeService] Utilisation du installmentNumber fourni:', monthNumber);
        } else {
            // Calculer le mois à partir de la date de paiement et de la première date de paiement
            const firstPaymentDate = new Date(contract.firstPaymentDate);
            const paymentDate = new Date(data.paymentDate);
            const monthsDiff = (paymentDate.getFullYear() - firstPaymentDate.getFullYear()) * 12 +
                              (paymentDate.getMonth() - firstPaymentDate.getMonth());
            monthNumber = getCreditPeriodIndex(contract, paymentDate);
            console.log('[CreditSpecialeService] Calcul du mois à partir de la date:', {
                firstPaymentDate: firstPaymentDate.toISOString(),
                paymentDate: paymentDate.toISOString(),
                monthsDiff,
                monthNumber
            });
        }

        const isSimpleCredit = contract.creditType === 'FIXE' || contract.creditType === 'AIDE';
        const monthlyRate = contract.interestRate / 100;
        const sortedPayments = [...realPayments].sort((a, b) =>
            new Date(a.paymentDate).getTime() - new Date(b.paymentDate).getTime()
        );

        // Calculer combien d'intérêts et de principal sont payés par ce paiement
        // Un paiement de 0 FCFA peut être soit un paiement de pénalités uniquement, soit un paiement de 0 FCFA normal
        const isPenaltyOnlyPayment = data.amount === 0 && data.comment?.includes('Paiement de pénalités uniquement');
        const isZeroPayment = data.amount === 0 && (data.comment?.includes('Paiement de 0 FCFA') || isPenaltyOnlyPayment);
        const paymentAmount = isZeroPayment ? 0 : data.amount;

        let remaining = contract.amount;
        let interestBeforePayment = 0;
        let totalWithInterest = contract.amount;

        if (isSimpleCredit) {
            const totalPaidBefore = sortedPayments.reduce((sum, existingPayment) => sum + existingPayment.amount, 0);
            remaining = Math.max(0, contract.totalAmount - totalPaidBefore);
            totalWithInterest = remaining;
        } else {
            const historyBeforePayment = buildCreditSpecialeHistory(contract, realPayments, {
                endMonth: monthNumber,
                projectUntilZero: false,
            });
            const monthHistory = historyBeforePayment.find((month) => month.month === monthNumber);

            if (!monthHistory) {
                throw new Error(`Impossible de reconstruire l'échéance M${monthNumber} pour ce contrat`);
            }

            remaining = monthHistory.capitalStart;
            interestBeforePayment = monthHistory.interest;
            totalWithInterest = monthHistory.amountDue;
            if (isWeeklyCredit(contract)) {
                const alreadyPaid = realPayments.filter(p => getCreditPaymentMonthNumber(contract, p) === monthNumber).reduce((sum, p) => sum + p.amount, 0);
                if (alreadyPaid > 0 && paymentAmount > 0 && getCreditPeriodIndex(contract, new Date(data.paymentDate)) > monthNumber) {
                    throw new Error('Une nouvelle échéance hebdomadaire est arrivée. Enregistrez ce versement sur cette nouvelle échéance.');
                }
                if (paymentAmount > Math.max(0, monthHistory.amountDue - alreadyPaid)) {
                    throw new Error('Le montant dépasse le solde de cette échéance. Actualisez le contrat et vérifiez l’échéance choisie.');
                }
            }

            // Intérêts appliqués une fois (crédit en semaines, achat en boutique) :
            // on paie la part d'intérêts des échéances jusqu'à celle-ci, moins ce
            // qui a déjà été payé, même si une échéance est réglée en plusieurs fois.
            if (isFlatCredit(contract) || isWeeklyCredit(contract)) {
                const interestPayments = isFlatCredit(contract) ? realPayments : realPayments.filter(p => getCreditPaymentMonthNumber(contract, p) === monthNumber);
                const interestAlreadyPaid = isWeeklyCredit(contract)
                    ? Math.min(monthHistory.interest, interestPayments.reduce((sum, p) => sum + p.amount, 0))
                    : interestPayments.reduce(
                    (sum, existingPayment) => sum + (Number(existingPayment.interestAmount) || 0),
                    0
                );
                const interestThroughMonth = historyBeforePayment
                    .filter((row) => isFlatCredit(contract) ? row.month <= monthNumber : row.month === monthNumber)
                    .reduce((sum, row) => sum + row.interest, 0);
                interestBeforePayment = Math.max(0, interestThroughMonth - interestAlreadyPaid);
            }
        }

        // Payer d'abord les intérêts, puis le principal (simple crédit: tout en principal)
        const interestPart = isSimpleCredit ? 0 : Math.min(paymentAmount, interestBeforePayment);
        const principalPart = isSimpleCredit
            ? Math.min(paymentAmount, totalWithInterest)
            : Math.max(0, paymentAmount - interestPart);

        // Générer l'ID personnalisé au format M{mois}_{idContrat}
        // Utiliser l'ID complet du contrat
        // Crédit à intérêts uniques : un complément sur une échéance ne doit pas
        // écraser le premier versement, qui porte le même identifiant de mois.
        const baseCustomPaymentId = buildCreditPaymentId(contract, monthNumber);
        const existingPaymentIds = new Set(allPayments.map((existingPayment) => existingPayment.id));
        let customPaymentId = baseCustomPaymentId;
        if (isFlatCredit(contract) || isWeeklyCredit(contract)) {
            let suffix = 2;
            while (existingPaymentIds.has(customPaymentId)) {
                customPaymentId = `${baseCustomPaymentId}_P${suffix}`;
                suffix += 1;
            }
        }
        console.log('[CreditSpecialeService] ID du paiement généré:', customPaymentId);

        // Créer le paiement
        const paymentData = {
            ...data,
            proofUrl,
            reference,
            principalAmount: principalPart,
            interestAmount: interestPart,
            penaltyAmount: 0, // Sera calculé si des pénalités sont payées
        };
        const payment = await this.creditPaymentRepository.createPayment(paymentData, customPaymentId);

        // Traiter les pénalités si sélectionnées
        let totalPenaltyAmount = 0;
        if (penaltyIds && penaltyIds.length > 0) {
            const penalties = await this.creditPenaltyRepository.getPenaltiesByCreditId(contract.id);
            const targetPenalties = penalties.filter((penalty) => penaltyIds.includes(penalty.id) && !penalty.paid);
            totalPenaltyAmount = targetPenalties.reduce((sum, penalty) => sum + penalty.amount, 0);

            await Promise.all(
                targetPenalties.map((penalty) =>
                    this.creditPenaltyRepository.updatePenalty(penalty.id, {
                        paid: true,
                        paidAt: new Date(),
                        paymentId: payment.id,
                        updatedBy: data.createdBy,
                    })
                )
            );

            // Mettre à jour le paiement avec le montant des pénalités
            if (totalPenaltyAmount > 0) {
                await this.creditPaymentRepository.updatePayment(payment.id, {
                    penaltyAmount: totalPenaltyAmount,
                });
            }
        }

        // Recalculer le montant total payé et restant à partir du snapshot local + paiement courant
        // (évite une requête Firestore complète supplémentaire)
        const mergedPayments = [...allPayments.filter((existingPayment) => existingPayment.id !== payment.id), payment];
        const updatedRealPayments = getCreditPaymentsForCurrentCycle(contract, mergedPayments).filter(p =>
            p.amount > 0 ||
            p.comment?.includes('Paiement de pénalités uniquement') ||
            p.comment?.includes('Paiement de 0 FCFA')
        );

        // Recalculer le reste dû avec tous les paiements
        let calculatedRemaining = contract.amount;
        const recalculatedPayments = [...updatedRealPayments].sort((a, b) =>
            new Date(a.paymentDate).getTime() - new Date(b.paymentDate).getTime()
        );
        const totalPaid = updatedRealPayments.reduce((sum, p) => sum + p.amount, 0);

        let totalRemaining = 0;
        let nextDueAt: Date | undefined;
        if (isSimpleCredit) {
            calculatedRemaining = Math.max(0, contract.totalAmount - totalPaid);
            totalRemaining = calculatedRemaining;
            nextDueAt = calculatedRemaining > 0
                ? (() => {
                    const lastPaymentDate = recalculatedPayments.length > 0
                        ? new Date(recalculatedPayments[recalculatedPayments.length - 1].paymentDate)
                        : new Date(contract.firstPaymentDate);
                    return addContractMonths(lastPaymentDate, 1);
                })()
                : undefined;
        } else {
            const updatedHistory = buildCreditSpecialeHistory(contract, updatedRealPayments, {
                projectUntilZero: true,
            });
            const nextDue = getNextDueFromCreditSpecialeHistory(updatedHistory);

            calculatedRemaining = nextDue ? nextDue.capitalStart : 0;
            totalRemaining = nextDue ? nextDue.amountDue : 0;
            nextDueAt = nextDue?.date;
        }

        let newStatus = contract.status;
        if (totalRemaining <= 0 || calculatedRemaining <= 0) {
            newStatus = 'DISCHARGED';
        } else if (totalPaid > 0) {
            newStatus = 'PARTIAL';
        }

        // Transformation au bout du nombre d'échéances prévues (1, 2 ou 3), pas
        // systématiquement au 3e mois.
        const plannedInstallments = simpleCreditPlannedInstallments(contract);
        const shouldTransformAideToSpeciale = contract.creditType === 'AIDE'
            && monthNumber >= plannedInstallments
            && totalRemaining > 0;

        if (shouldTransformAideToSpeciale) {
            newStatus = 'TRANSFORMED';
        }

        const isAutoDischargeTransition =
            newStatus === 'DISCHARGED' && contract.status !== 'DISCHARGED';

        await this.creditContractRepository.updateContract(contract.id, {
            ...(isWeeklyCredit(contract) ? { repaymentModel: 'DEGRESSIVE' as const } : {}),
            amountPaid: totalPaid,
            amountRemaining: Math.round(totalRemaining),
            status: newStatus,
            // Plus d'échéance (soldé, ou aide transformée) : null efface l'ancienne date,
            // undefined serait ignoré par Firestore et la laisserait en place.
            nextDueAt: (shouldTransformAideToSpeciale ? null : nextDueAt ?? null) as Date | undefined,
            ...(isAutoDischargeTransition
                ? {
                    dischargeMotif: 'Contrat soldé automatiquement après remboursement complet',
                    dischargedBy: data.createdBy,
                    dischargedAt: new Date(),
                }
                : {}),
            ...(shouldTransformAideToSpeciale ? {
                transformedAt: new Date(),
                blockedReason: `Crédit aide arrivé au terme de ses ${plannedInstallments} échéance${plannedInstallments > 1 ? 's' : ''} prévue${plannedInstallments > 1 ? 's' : ''}. Solde restant à transformer en crédit spéciale : ${Math.round(totalRemaining).toLocaleString('fr-FR')} FCFA.`,
            } : {}),
            updatedBy: data.createdBy,
        });

        void (async () => {
            // Calculer et créer les pénalités si nécessaire (basé sur les paiements, pas les installments)
            // Ne pas créer de pénalités pour les paiements de 0 FCFA
            if (!isZeroPayment && paymentAmount > 0) {
                try {
                    await this.checkAndCreatePenalties(contract.id, payment);
                } catch {
                    // Erreur non bloquante
                }
            }

            // Calculer le score en arrière-plan puis persister
            if (!isPenaltyOnlyPayment) {
                try {
                    const oldScore = contract.score || 5;
                    const newScore = await this.calculateScore(contract.id, payment);
                    const scoreVariation = newScore - oldScore;

                    await this.creditContractRepository.updateContract(contract.id, {
                        score: newScore,
                        scoreUpdatedAt: new Date(),
                        updatedBy: data.createdBy,
                    });

                    // Alerte score si variation forte (>= 2 points ou <= -2 points)
                    if (CREDIT_SCORING_ENABLED && Math.abs(scoreVariation) >= 2) {
                        const variationLabel = scoreVariation > 0 ? 'augmentation' : 'baisse';
                        const variationEmoji = scoreVariation > 0 ? '📈' : '📉';
                        await this.notificationService.createNotification({
                            module: 'credit_speciale',
                            entityId: contract.id,
                            type: 'reminder',
                            title: `${variationEmoji} Alerte : Variation importante du score`,
                            message: `Le score de fiabilité du contrat de crédit ${contract.creditType} de ${contract.clientFirstName} ${contract.clientLastName} a connu une ${variationLabel} importante : ${oldScore.toFixed(1)} → ${newScore.toFixed(1)} (${scoreVariation > 0 ? '+' : ''}${scoreVariation.toFixed(1)} point${Math.abs(scoreVariation) > 1 ? 's' : ''}).`,
                            metadata: {
                                contractId: contract.id,
                                clientId: contract.clientId,
                                creditType: contract.creditType,
                                oldScore,
                                newScore,
                                scoreVariation,
                                paymentId: payment.id,
                                paymentDate: payment.paymentDate.toISOString(),
                            },
                        });
                    }
                } catch {
                    // Erreur score/notification non bloquante
                }
            }

            // Notification si le contrat est terminé (DISCHARGED)
            if (newStatus === 'DISCHARGED' && contract.status !== 'DISCHARGED') {
                try {
                    await this.notificationService.createNotification({
                        module: 'credit_speciale',
                        entityId: contract.id,
                        type: 'contract_finished',
                        title: 'Contrat de crédit terminé',
                        message: `Le contrat de crédit ${contract.creditType} de ${contract.clientFirstName} ${contract.clientLastName} a été entièrement remboursé.`,
                        metadata: {
                            contractId: contract.id,
                            clientId: contract.clientId,
                            creditType: contract.creditType,
                            totalAmount: contract.totalAmount,
                        },
                    });
                } catch {
                    // Erreur notification non bloquante
                }
            }

            if (shouldTransformAideToSpeciale && contract.status !== 'TRANSFORMED') {
                try {
                    await this.notificationService.createNotification({
                        module: 'credit_speciale',
                        entityId: contract.id,
                        type: 'contract_finished',
                        title: 'Crédit aide à transformer',
                        message: `Le crédit aide de ${contract.clientFirstName} ${contract.clientLastName} a atteint sa dernière échéance prévue (${plannedInstallments}) avec un solde restant de ${Math.round(totalRemaining).toLocaleString('fr-FR')} FCFA. Créez un contrat de crédit spéciale pour ce solde.`,
                        metadata: {
                            contractId: contract.id,
                            clientId: contract.clientId,
                            creditType: contract.creditType,
                            remainingAmount: Math.round(totalRemaining),
                            actionRequired: 'transform_to_speciale',
                        },
                    });
                } catch {
                    // Erreur notification non bloquante
                }
            }

            // Calculer et créer la rémunération du garant si applicable.
            // Une seule commission par (cycle, mois), déclenchée par le premier
            // versement réel du mois : un paiement à 0 FCFA ou de pénalités
            // seules ne rembourse rien et ne rémunère donc pas le garant.
            if (contract.creditType === 'SPECIALE' &&
                contract.guarantorIsMember &&
                contract.guarantorId &&
                !isUnknownGuarantor(contract) &&
                contract.guarantorRemunerationPercentage > 0 &&
                !isZeroPayment &&
                data.amount > 0) {
                const month = getCreditPaymentMonthNumber(contract, payment);
                const cycleNumber = getCurrentCreditContractCycle(contract).cycleNumber;
                const historyBeforeCurrentPayment = buildCreditSpecialeHistory(contract, realPayments, {
                    endMonth: month,
                    projectUntilZero: false,
                });
                const monthHistory = historyBeforeCurrentPayment.find((entry) => entry.month === month);

                if (monthHistory && !monthHistory.isRest && monthHistory.phase === 'SPECIALE') {
                    const remunerationAmount = Math.round(
                        (monthHistory.capitalStart * contract.guarantorRemunerationPercentage) / 100
                    );

                    // Les commissions antérieures à l'identifiant déterministe ont un id aléatoire.
                    const existingRemunerations = await this.guarantorRemunerationRepository.getRemunerationsByCreditId(contract.id);
                    const alreadyRemunerated = existingRemunerations.some((remuneration) =>
                        remuneration.month === month &&
                        getGuarantorRemunerationCycleNumber(contract, remuneration) === cycleNumber
                    );

                    const created = remunerationAmount > 0 && !alreadyRemunerated
                        ? await this.guarantorRemunerationRepository.createRemunerationIfAbsent(
                            buildGuarantorRemunerationDocId(contract.id, cycleNumber, month),
                            {
                                creditId: contract.id,
                                guarantorId: contract.guarantorId,
                                paymentId: payment.id,
                                amount: remunerationAmount,
                                month,
                                cycleNumber,
                                createdBy: data.createdBy,
                                updatedBy: data.createdBy,
                            }
                        )
                        : null;

                    if (created) {
                        void this.notificationService.createNotification({
                            module: 'credit_speciale',
                            entityId: contract.id,
                            type: 'reminder', // Utiliser 'reminder' en attendant l'ajout de 'guarantor_remuneration' dans NotificationType
                            title: 'Rémunération reçue',
                            message: `Vous avez reçu ${remunerationAmount.toLocaleString('fr-FR')} FCFA de rémunération pour le crédit de ${contract.clientFirstName} ${contract.clientLastName}`,
                            metadata: {
                                contractId: contract.id,
                                paymentId: payment.id,
                                amount: remunerationAmount,
                                month,
                                guarantorId: contract.guarantorId, // ID du garant dans metadata pour filtrage
                                notificationType: 'guarantor_remuneration', // Type spécifique dans metadata
                            },
                        }).catch(() => {
                            // Erreur notification non bloquante
                        });
                    }
                }
            }

            // Générer automatiquement le reçu PDF en arrière-plan (non bloquant pour le formulaire)
            try {
                const receiptUrl = await this.generatePaymentReceiptPDF(payment, contract);
                if (receiptUrl) {
                    await this.creditPaymentRepository.updatePayment(payment.id, {
                        receiptUrl,
                    });
                }
            } catch {
                // Ne pas faire échouer la création du paiement si le reçu échoue
            }
        })();

        return payment;
    }

    /**
     * Met à jour un paiement existant (date, heure, montant, mode, preuve optionnelle) avec motif de modification.
     */
    async updatePayment(
        paymentId: string,
        data: { paymentDate?: Date; paymentTime?: string; amount?: number; mode?: import('@/types/types').CreditPaymentMode; comment?: string; note?: number; withFees?: boolean; agentRecouvrementId?: string },
        proofFile: File | undefined,
        modificationReason: string,
        userId: string
    ): Promise<CreditPayment> {
        const payment = await this.creditPaymentRepository.getPaymentById(paymentId);
        if (!payment) throw new Error('Paiement introuvable');
        const contract = await this.creditContractRepository.getContractById(payment.creditId);
        if (!contract) throw new Error('Contrat introuvable');
        assertContractUnlocked(isCreditContractLocked(contract.status));

        // Le même formulaire sert aux mois et aux semaines. Une correction
        // hebdomadaire doit également actualiser les soldes persistés lus par
        // le portail membre, et pas seulement le montant du versement.
        const weeklyCorrection = contract.creditType === 'SPECIALE' && isWeeklyCredit(contract)
            ? await this.prepareWeeklyPaymentCorrection(contract, payment, data, modificationReason, userId)
            : null;

        let proofUrl: string | undefined = payment.proofUrl;
        if (proofFile) {
            const { url } = await this.documentRepository.uploadDocumentFile(
                proofFile,
                contract.clientId,
                'CREDIT_SPECIALE_RECEIPT'
            );
            proofUrl = url;
        }

        const correctedPayment = weeklyCorrection?.payments.find((entry) => entry.id === paymentId);
        const payload: Partial<CreditPayment> = {
            ...(data.paymentDate != null && { paymentDate: data.paymentDate instanceof Date ? data.paymentDate : new Date(data.paymentDate) }),
            ...(data.paymentTime != null && { paymentTime: data.paymentTime }),
            ...(data.amount != null && { amount: data.amount }),
            ...(data.mode != null && { mode: data.mode }),
            ...(data.comment != null && { comment: data.comment }),
            ...(data.note != null && { note: data.note }),
            ...(data.withFees !== undefined && { withFees: data.withFees }),
            ...(data.agentRecouvrementId !== undefined && { agentRecouvrementId: data.agentRecouvrementId?.trim() || undefined }),
            ...(proofUrl != null && { proofUrl }),
            ...(correctedPayment ? {
                interestAmount: correctedPayment.interestAmount,
                principalAmount: correctedPayment.principalAmount,
                comment: correctedPayment.comment,
                receiptUrl: '',
            } : {}),
            updatedBy: userId,
            modificationReason,
        };

        const updated = await this.creditPaymentRepository.updatePayment(paymentId, payload);
        if (!updated) throw new Error('Échec de la mise à jour du paiement');
        if (!weeklyCorrection) return updated;

        for (const correction of weeklyCorrection.payments) {
            if (correction.id === paymentId) continue;
            const saved = await this.creditPaymentRepository.updatePayment(correction.id, {
                interestAmount: correction.interestAmount,
                principalAmount: correction.principalAmount,
                // Les anciens reçus ne doivent pas conserver des montants périmés.
                receiptUrl: '',
                updatedBy: userId,
            });
            if (!saved) throw new Error('Échec du recalcul du versement');
        }
        await this.creditContractRepository.updateContract(contract.id, weeklyCorrection.contract);
        return updated;
    }

    /** Valide toute la projection avant la première écriture (y compris les
     * échéances suivantes si un ancien montant est corrigé). */
    private async prepareWeeklyPaymentCorrection(
        contract: CreditContract,
        payment: CreditPayment,
        data: Partial<CreditPayment>,
        modificationReason: string,
        userId: string
    ): Promise<{ payments: CreditPayment[]; contract: Partial<CreditContract> } | null> {
        if (!modificationReason.trim()) throw new Error('Le motif de modification est obligatoire');
        const amount = data.amount ?? payment.amount;
        const paymentDate = new Date(data.paymentDate ?? payment.paymentDate);
        if (!Number.isFinite(amount) || amount < 0) throw new Error('Le montant du versement doit être positif ou nul');
        if (Number.isNaN(paymentDate.getTime())) throw new Error('La date du versement est invalide');

        const financialChange = amount !== payment.amount || paymentDate.getTime() !== new Date(payment.paymentDate).getTime();
        if (!financialChange) return null;

        if (getCreditPaymentCycleNumber(contract, payment) !== getCurrentCreditContractCycle(contract).cycleNumber) {
            throw new Error('Ce versement appartient à un cycle antérieur et ne peut plus être corrigé');
        }
        let comment = data.comment ?? payment.comment;
        if (amount === 0 && !comment?.includes('Paiement de 0 FCFA') && !comment?.includes('Paiement de pénalités uniquement')) {
            comment = `Paiement de 0 FCFA${comment ? ` - ${comment}` : ''}`;
        }
        const allPayments = await this.creditPaymentRepository.getPaymentsByCreditId(contract.id);
        const merged = allPayments.map((existing) => existing.id === payment.id
            ? { ...existing, ...data, amount, paymentDate, comment }
            : existing);
        const cyclePayments = getCreditPaymentsForCurrentCycle(contract, merged);
        const history = buildCreditSpecialeHistory(contract, cyclePayments, { projectUntilZero: true });
        const corrections: CreditPayment[] = [];
        for (const row of history) {
            const contributions = cyclePayments
                .filter((entry) => getCreditPaymentMonthNumber(contract, entry) === row.month)
                .sort((left, right) => new Date(left.paymentDate).getTime() - new Date(right.paymentDate).getTime()
                    || left.id.localeCompare(right.id, undefined, { numeric: true }));
            if (contributions.reduce((sum, entry) => sum + entry.amount, 0) > row.amountDue) {
                throw new Error(`Cette correction dépasse le solde de l’échéance ${row.month}, ou rend un versement suivant trop élevé. Corrigez d’abord les versements suivants.`);
            }
            let interestRemaining = row.interest;
            for (const contribution of contributions) {
                const interestAmount = Math.min(contribution.amount, interestRemaining);
                interestRemaining -= interestAmount;
                const principalAmount = contribution.amount - interestAmount;
                if (contribution.id === payment.id || contribution.interestAmount !== interestAmount || contribution.principalAmount !== principalAmount) {
                    corrections.push({ ...contribution, interestAmount, principalAmount });
                }
            }
        }
        const totals = this.computeContractTotalsAfterPaymentRemoval(contract, merged, userId);
        const settled = totals.amountRemaining === 0;
        return {
            payments: corrections,
            contract: {
                ...totals,
                status: settled ? 'DISCHARGED'
                    : contract.status === 'ACTIVE' && (totals.amountPaid ?? 0) > 0 ? 'PARTIAL' : totals.status,
                ...(settled ? {
                    dischargeMotif: 'Contrat soldé automatiquement après correction d’un versement',
                    dischargedBy: userId,
                    dischargedAt: new Date(),
                } : {}),
            },
        };
    }

    /**
     * Supprime un paiement saisi par erreur et remet le contrat dans l'état
     * d'avant ce paiement : pénalités, commission du garant, totaux et statut.
     */
    async deletePayment(paymentId: string, userId: string): Promise<void> {
        const payment = await this.creditPaymentRepository.getPaymentById(paymentId);
        if (!payment) throw new Error('Paiement introuvable');
        const contract = await this.creditContractRepository.getContractById(payment.creditId);
        if (!contract) throw new Error('Contrat introuvable');
        assertContractUnlocked(isCreditContractLocked(contract.status));

        const allPayments = await this.creditPaymentRepository.getPaymentsByCreditId(contract.id);
        const blocker = getCreditPaymentDeletionBlocker(contract, allPayments, payment);
        if (blocker) throw new Error(blocker);

        const cycleNumber = getCurrentCreditContractCycle(contract).cycleNumber;
        const month = getCreditPaymentMonthNumber(contract, payment);
        const installmentKey = `C${cycleNumber}_M${month}`;
        // Un crédit en semaines peut compter plusieurs versements sur son échéance :
        // la pénalité de retard et la commission du garant ne tombent que si plus
        // aucun versement ne reste sur ce mois.
        const monthKeepsOtherPayments = getCreditPaymentsForCurrentCycle(contract, allPayments).some(
            (other) => other.id !== payment.id && getCreditPaymentMonthNumber(contract, other) === month
        );

        // Pénalités : celles réglées par ce paiement redeviennent dues ; celle
        // créée pour le retard de ce mois disparaît si elle est impayée (le
        // contrôle des retards la recréera si le mois reste impayé).
        const penalties = await this.creditPenaltyRepository.getPenaltiesByCreditId(contract.id);
        await Promise.all(
            penalties.map((penalty) => {
                if (penalty.paymentId === payment.id) {
                    return this.creditPenaltyRepository.markPenaltyUnpaid(penalty.id, userId);
                }
                if (!monthKeepsOtherPayments && !penalty.paid && penalty.installmentId === installmentKey) {
                    return this.creditPenaltyRepository.deletePenalty(penalty.id);
                }
                return undefined;
            })
        );

        // Commission du garant gagnée sur ce mois.
        const remunerations = await this.guarantorRemunerationRepository.getRemunerationsByCreditId(contract.id);
        await Promise.all(
            remunerations
                .filter((remuneration) =>
                    !monthKeepsOtherPayments &&
                    remuneration.month === month &&
                    getGuarantorRemunerationCycleNumber(contract, remuneration) === cycleNumber
                )
                .map((remuneration) => this.guarantorRemunerationRepository.deleteRemuneration(remuneration.id))
        );

        await this.creditPaymentRepository.deletePayment(payment.id);

        const remainingPayments = allPayments.filter((existingPayment) => existingPayment.id !== payment.id);
        await this.creditContractRepository.updateContract(
            contract.id,
            this.computeContractTotalsAfterPaymentRemoval(contract, remainingPayments, userId)
        );
    }

    private computeContractTotalsAfterPaymentRemoval(
        contract: CreditContract,
        payments: CreditPayment[],
        userId: string
    ): Partial<CreditContract> {
        const realPayments = getCreditPaymentsForCurrentCycle(contract, payments).filter(p =>
            p.amount > 0 ||
            p.comment?.includes('Paiement de pénalités uniquement') ||
            p.comment?.includes('Paiement de 0 FCFA')
        );
        const totalPaid = realPayments.reduce((sum, p) => sum + p.amount, 0);

        let totalRemaining: number;
        let nextDueAt: Date | undefined;
        if (contract.creditType === 'FIXE' || contract.creditType === 'AIDE') {
            totalRemaining = Math.max(0, contract.totalAmount - totalPaid);
            const lastPayment = [...realPayments].sort(
                (a, b) => new Date(b.paymentDate).getTime() - new Date(a.paymentDate).getTime()
            )[0];
            nextDueAt = lastPayment
                ? addContractMonths(new Date(lastPayment.paymentDate), 1)
                : new Date(contract.firstPaymentDate);
        } else {
            const history = buildCreditSpecialeHistory(contract, realPayments, { projectUntilZero: true });
            const nextDue = getNextDueFromCreditSpecialeHistory(history);
            totalRemaining = nextDue ? nextDue.amountDue : 0;
            nextDueAt = nextDue?.date;
        }

        return {
            ...(isWeeklyCredit(contract) ? { repaymentModel: 'DEGRESSIVE' as const } : {}),
            amountPaid: totalPaid,
            amountRemaining: Math.round(totalRemaining),
            // Le blocage et le retard restent gérés par leurs propres règles ;
            // seul « partiellement remboursé » dépend directement des paiements.
            status: contract.status === 'PARTIAL' && totalPaid <= 0 ? 'ACTIVE' : contract.status,
            nextDueAt,
            updatedBy: userId,
        };
    }

    // ==================== GÉNÉRATION REÇU PDF ====================

    async generatePaymentReceiptPDF(payment: CreditPayment, contract: CreditContract): Promise<string> {
        try {
            // Importer jsPDF dynamiquement
            const { default: jsPDF } = await import('jspdf');
            const autoTable = (await import('jspdf-autotable')).default;

            const doc = new jsPDF('p', 'mm', 'a4');
            const pageWidth = doc.internal.pageSize.getWidth();
            const pageHeight = doc.internal.pageSize.getHeight();
            let yPos = 20;

            // En-tête
            doc.setFillColor(35, 77, 101); // #234D65
            doc.rect(0, 0, pageWidth, 40, 'F');

            doc.setTextColor(255, 255, 255);
            doc.setFontSize(24);
            doc.setFont('helvetica', 'bold');
            doc.text('REÇU DE PAIEMENT', pageWidth / 2, 20, { align: 'center' });

            doc.setFontSize(12);
            doc.setFont('helvetica', 'normal');
            doc.text('Crédit Spéciale - LE KARA', pageWidth / 2, 30, { align: 'center' });

            yPos = 50;

            // Informations du contrat
            doc.setTextColor(0, 0, 0);
            doc.setFillColor(240, 240, 240);
            doc.rect(10, yPos, pageWidth - 20, 50, 'F');

            yPos += 10;
            doc.setFontSize(10);
            doc.setFont('helvetica', 'bold');
            doc.text('INFORMATIONS DU CRÉDIT', 15, yPos);

            yPos += 7;
            doc.setFont('helvetica', 'normal');
            doc.text(`Client: ${contract.clientFirstName} ${contract.clientLastName}`, 15, yPos);
            doc.text(`N° Contrat: ${contract.id.slice(-8).toUpperCase()}`, pageWidth / 2 + 5, yPos);

            yPos += 7;
            doc.text(`Type: ${contract.creditType}`, 15, yPos);
            doc.text(`Montant emprunté: ${contract.amount.toLocaleString('fr-FR')} FCFA`, pageWidth / 2 + 5, yPos);

            yPos += 7;
            const paymentDate = new Date(payment.paymentDate);
            doc.text(`Date d'émission: ${paymentDate.toLocaleDateString('fr-FR')}`, 15, yPos);

            yPos += 15;

            // Informations du paiement
            doc.setFillColor(34, 197, 94); // green-600
            doc.rect(10, yPos, pageWidth - 20, 12, 'F');
            doc.setTextColor(255, 255, 255);
            doc.setFontSize(12);
            doc.setFont('helvetica', 'bold');
            doc.text('PAIEMENT ENREGISTRÉ', 15, yPos + 8);

            yPos += 20;

            // Détails du paiement
            const formatDateTime = (date: Date, time: string) => {
                return `${date.toLocaleDateString('fr-FR')} à ${time}`;
            };

            const formatAmount = (amount: number): string => {
                return amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
            };

            const paymentModeLabels: Record<string, string> = {
                airtel_money: 'Airtel Money',
                mobicash: 'Mobicash',
                cash: 'Espèce',
                bank_transfer: 'Virement bancaire',
                CASH: 'Espèces',
                MOBILE_MONEY: 'Mobile Money',
                BANK_TRANSFER: 'Virement bancaire',
                CHEQUE: 'Chèque',
            };

            const paymentData = [
                ['Date et heure', formatDateTime(paymentDate, payment.paymentTime)],
                ['Montant', `${formatAmount(payment.amount)} FCFA`],
                ['Moyen de paiement', paymentModeLabels[payment.mode] || payment.mode],
                ['Référence', payment.reference || 'N/A'],
            ];

            autoTable(doc, {
                startY: yPos,
                head: [['Détail', 'Valeur']],
                body: paymentData,
                theme: 'striped',
                headStyles: { fillColor: [35, 77, 101], textColor: 255, fontStyle: 'bold' },
                styles: { fontSize: 10 },
                margin: { left: 10, right: 10 },
            });

            yPos = (doc as any).lastAutoTable.finalY + 10;

            // Preuve de paiement si disponible
            if (payment.proofUrl) {
                doc.setFontSize(9);
                doc.setTextColor(100, 100, 100);
                doc.text('Preuve de paiement disponible dans le système', 15, yPos);
                yPos += 10;
            }

            // Pied de page
            doc.setPage(1);
            doc.setFontSize(8);
            doc.setTextColor(128, 128, 128);
            doc.text(
                'Ce document est généré automatiquement et certifie le paiement enregistré.',
                pageWidth / 2,
                pageHeight - 10,
                { align: 'center' }
            );

            // Convertir le PDF en blob puis en File pour l'upload
            const blob = doc.output('blob');
            const fileName = `recu-paiement-${contract.id.slice(-6)}-${payment.id.slice(-6)}.pdf`;
            const file = new File([blob], fileName, { type: 'application/pdf' });

            // Upload du PDF dans Firebase Storage
            const { url, path } = await this.documentRepository.uploadDocumentFile(
                file,
                contract.clientId,
                'CREDIT_SPECIALE_RECEIPT'
            );

            // Créer le document dans la collection documents
            await this.documentRepository.createDocument({
                type: 'CREDIT_SPECIALE_RECEIPT',
                format: 'pdf',
                libelle: `Reçu de paiement crédit ${contract.creditType}`,
                path,
                url,
                size: file.size,
                memberId: contract.clientId,
                contractId: contract.id,
                createdBy: payment.createdBy,
                updatedBy: payment.createdBy,
            });

            return url;
        } catch (error) {
            console.error('Erreur lors de la génération du reçu PDF:', error);
            throw error;
        }
    }

    // ==================== SCORING ====================

    /**
     * Calcule le score initial basé sur l'historique des crédits précédents du client
     * @param clientId ID du client
     * @returns Score initial (0-10), ou 5 par défaut si aucun historique
     */
    async calculateInitialScore(clientId: string): Promise<number> {
        try {
            // Récupérer tous les contrats précédents du client (terminés ou actifs)
            const previousContracts = await this.creditContractRepository.getContractsWithFilters({
                clientId,
            });

            // Filtrer les contrats qui ont un score (terminés ou en cours avec paiements)
            const contractsWithScore = previousContracts.filter(
                contract => contract.score !== undefined && contract.score !== null
            );

            if (contractsWithScore.length === 0) {
                // Aucun historique, retourner le score de base
                return 5;
            }

            // Calculer le score moyen pondéré par récence
            // Les contrats récents (moins de 12 mois) ont un poids de 1.0
            // Les contrats plus anciens (12-24 mois) ont un poids de 0.7
            // Les contrats très anciens (>24 mois) ont un poids de 0.5
            const now = new Date();
            let totalWeightedScore = 0;
            let totalWeight = 0;

            for (const contract of contractsWithScore) {
                const contractEndDate = contract.status === 'DISCHARGED' || contract.status === 'CLOSED' || contract.status === 'TRANSFORMED'
                    ? (contract.updatedAt || contract.createdAt)
                    : now;

                const monthsSinceEnd = Math.floor(
                    (now.getTime() - new Date(contractEndDate).getTime()) / (1000 * 60 * 60 * 24 * 30)
                );

                let weight = 1.0;
                if (monthsSinceEnd > 24) {
                    weight = 0.5;
                } else if (monthsSinceEnd > 12) {
                    weight = 0.7;
                }

                const contractScore = contract.score || 5;
                totalWeightedScore += contractScore * weight;
                totalWeight += weight;
            }

            if (totalWeight === 0) {
                return 5;
            }

            // Calculer la moyenne pondérée
            const averageScore = totalWeightedScore / totalWeight;

            // Appliquer les bornes (0-10) et arrondir à 1 décimale
            const initialScore = Math.max(0, Math.min(10, averageScore));
            return Math.round(initialScore * 10) / 10;
        } catch {
            // En cas d'erreur, retourner le score de base
            return 5;
        }
    }

    async calculateScore(creditId: string, payment: CreditPayment): Promise<number> {
        const contract = await this.creditContractRepository.getContractById(creditId);
        if (!contract) return 5; // Score de base

        const baseScore = contract.score || 5;
        const paymentDate = new Date(payment.paymentDate);

        // Utiliser l'échéance liée au paiement si disponible
        let dueDate: Date | null = null;
        if (payment.installmentId) {
            const installment = await this.creditInstallmentRepository.getInstallmentById(payment.installmentId);
            if (installment) {
                dueDate = new Date(installment.dueDate);
            }
        }

        // Sinon, utiliser nextDueAt du contrat
        if (!dueDate) {
            dueDate = contract.nextDueAt ? new Date(contract.nextDueAt) : null;
        }

        if (!dueDate) return baseScore;

        const daysDiff = Math.floor((paymentDate.getTime() - dueDate.getTime()) / (1000 * 60 * 60 * 24));

        let scoreChange = 0;

        // Règles de scoring
        if (daysDiff === 0) {
            // Paiement à J
            scoreChange = +1;
        } else if (daysDiff === 1) {
            // Paiement à J+1
            scoreChange = +0.5;
        } else if (daysDiff < 0) {
            // Paiement avant J
            scoreChange = +0.5;
        } else if (daysDiff > 1) {
            // Paiement après J+1
            scoreChange = -0.25 * daysDiff;
        }

        // Vérifier les pénalités impayées
        const unpaidPenalties = await this.getUnpaidPenaltiesByCreditId(creditId);
        if (unpaidPenalties.length > 0) {
            scoreChange -= 0.25 * unpaidPenalties.length;
        }

        // Facteur de récence (6 derniers mois)
        const sixMonthsAgo = new Date();
        sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
        if (paymentDate < sixMonthsAgo) {
            scoreChange *= 0.5;
        }

        // Appliquer les bornes (0-10)
        const newScore = Math.max(0, Math.min(10, baseScore + scoreChange));
        return Math.round(newScore * 10) / 10; // Arrondir à 1 décimale
    }

    // ==================== PÉNALITÉS ====================

    // Fonction supprimée : checkAndCreatePenaltiesForInstallment
    // Utiliser checkAndCreatePenalties() à la place, qui fonctionne avec l'échéancier actuel

    async checkAndCreatePenalties(creditId: string, payment: CreditPayment): Promise<void> {
        const contract = await this.creditContractRepository.getContractById(creditId);
        if (!contract) {
            return;
        }

        // Ignorer les paiements de 0 FCFA (pénalités uniquement ou paiement de 0)
        if (payment.amount === 0 && (
            payment.comment?.includes('Paiement de pénalités uniquement') ||
            payment.comment?.includes('Paiement de 0 FCFA')
        )) {
            return;
        }

        const cycleNumber = getCreditPaymentCycleNumber(contract, payment);
        const cycleContract = this.buildContractSnapshotForCycle(contract, cycleNumber);
        const monthNumber = getCreditPaymentMonthNumber(cycleContract, payment);
        const installmentKey = `C${cycleNumber}_M${monthNumber}`;

        // Calculer la date prévue de l'échéance pour ce mois
        const dueDate = getCreditPeriodDueDate(cycleContract, monthNumber);
        dueDate.setHours(0, 0, 0, 0);

        // Date de paiement
        const paymentDate = new Date(payment.paymentDate);
        paymentDate.setHours(0, 0, 0, 0);

        // Ne pas créer de pénalité pour un mois de repos
        const restMonths = cycleContract.restMonths ?? [];
        if (restMonths.some((r) => r.monthNumber === monthNumber)) {
            return;
        }

        // Tolérance de 3 jours : pas de pénalité si retard ≤ 3 jours. Au-delà, règle de 3.
        // La date prévue est la plus tôt possible : si le versement n'est pas en retard
        // par rapport à elle, il ne l'est pas non plus par rapport à l'échéance glissante.
        const MS_PER_DAY = 1000 * 60 * 60 * 24;
        if (Math.floor((paymentDate.getTime() - dueDate.getTime()) / MS_PER_DAY) <= 3) {
            return;
        }

        const allPayments = await this.getPaymentsByCreditId(creditId);
        const cyclePayments = this.getPaymentsForCycle(contract, allPayments, cycleNumber);

        // Crédit spécial en mois : seuls les retards pénalisables font évoluer le décalage
        // (échéance glissante). La pénalité garde la date prévue, qui la rattache à son mois.
        const referenceDate = cycleContract.creditType === 'SPECIALE' && !isFlatCredit(cycleContract)
            ? getMonthPenaltyReferenceDate(cycleContract, cyclePayments, monthNumber)
            : dueDate;
        const daysLate = Math.floor((paymentDate.getTime() - referenceDate.getTime()) / MS_PER_DAY);
        if (daysLate <= 3) {
            return;
        }
        const paymentsBeforeCurrent = cyclePayments.filter((existingPayment) => existingPayment.id !== payment.id);
        const history = cycleContract.creditType === 'SPECIALE'
            ? buildCreditSpecialeHistory(cycleContract, paymentsBeforeCurrent, {
                endMonth: monthNumber,
                projectUntilZero: false,
            })
            : [];
        const monthHistory = history.find((month) => month.month === monthNumber);
        const penaltyBase = cycleContract.creditType === 'SPECIALE'
            ? (monthHistory?.interest ?? payment.interestAmount ?? 0)
            : (payment.interestAmount ?? 0);

        const penaltyAmount = await this.calculatePenalties(creditId, daysLate, penaltyBase);
        if (penaltyAmount <= 0) {
            return;
        }

        const existingPenalties = await this.getPenaltiesByCreditId(creditId);
        const existingPenalty = existingPenalties.find((penalty) => {
            const sameInstallmentKey =
                typeof penalty.installmentId === 'string' &&
                penalty.installmentId.trim().length > 0 &&
                penalty.installmentId.trim() === installmentKey;
            if (sameInstallmentKey) {
                return true;
            }

            const penaltyDueDate = new Date(penalty.dueDate);
            penaltyDueDate.setHours(0, 0, 0, 0);
            // Compatibilité legacy: des anciennes pénalités n'ont pas de clé d'échéance.
            // On bloque toute recréation sur la même date d'échéance (payée ou impayée).
            return Math.abs(penaltyDueDate.getTime() - dueDate.getTime()) < 24 * 60 * 60 * 1000;
        });

        if (existingPenalty) {
            return;
        }

        const penalty = await this.createPenalty({
            creditId,
            installmentId: installmentKey,
            amount: Math.round(penaltyAmount),
            daysLate,
            dueDate,
            paid: false,
            reported: false,
            createdBy: payment.createdBy,
            updatedBy: payment.createdBy,
        });

        try {
            await this.notificationService.createNotification({
                module: 'credit_speciale',
                entityId: creditId,
                type: 'reminder',
                title: 'Pénalité appliquée',
                message: `Une pénalité de ${Math.round(penaltyAmount).toLocaleString('fr-FR')} FCFA a été appliquée au contrat de ${contract.clientFirstName} ${contract.clientLastName} (${daysLate} jour(s) de retard sur l'échéance du ${dueDate.toLocaleDateString('fr-FR')}${referenceDate.getTime() !== dueDate.getTime() ? `, attendue le ${referenceDate.toLocaleDateString('fr-FR')} après les retards déjà tolérés` : ''}).`,
                metadata: {
                    contractId: creditId,
                    penaltyId: penalty.id,
                    clientId: contract.clientId,
                    amount: Math.round(penaltyAmount),
                    daysLate,
                    dueDate: dueDate.toISOString(),
                    month: monthNumber,
                },
            });
        } catch {
            // Erreur lors de la création de la notification de pénalité - continue sans
        }
    }

    // ==================== ÉCHÉANCES (INSTALLMENTS) ====================

    async getInstallmentsByCreditId(creditId: string): Promise<CreditInstallment[]> {
        return await this.creditInstallmentRepository.getInstallmentsByCreditId(creditId);
    }

    async getPaymentsByCreditId(creditId: string): Promise<CreditPayment[]> {
        return await this.creditPaymentRepository.getPaymentsByCreditId(creditId);
    }

    async getPaymentsWithFilters(filters?: CreditPaymentFilters): Promise<CreditPayment[]> {
        return await this.creditPaymentRepository.getPaymentsWithFilters(filters);
    }

    // ==================== PÉNALITÉS ====================

    async calculatePenalties(creditId: string, daysLate: number, interestAmountBase: number): Promise<number> {
        // Règle métier officielle : pénalité = intérêt du mois * jours de retard / 30
        return (interestAmountBase * daysLate) / 30;
    }

    /**
     * Vérifie et crée les pénalités manquantes pour tous les paiements en retard
     * en appliquant la formule métier officielle sur l'intérêt du mois.
     */
    async checkAndCreateMissingPenalties(creditId: string): Promise<void> {
        const contractExists = await this.creditContractRepository.getContractById(creditId);
        if (!contractExists) {
            return;
        }

        // Nettoyage défensif des doublons legacy:
        // pour une même échéance (même date + montant + jours de retard), on conserve
        // la pénalité payée si elle existe (sinon la plus ancienne), et on supprime
        // uniquement les doublons impayés sans lien de paiement.
        try {
            const penalties = await this.getPenaltiesByCreditId(creditId);
            const groups = new Map<string, CreditPenalty[]>();

            penalties.forEach((penalty) => {
                const dueDate = new Date(penalty.dueDate);
                dueDate.setHours(0, 0, 0, 0);
                const groupKey = `${dueDate.getTime()}|${Math.round(penalty.amount)}|${penalty.daysLate}`;
                const bucket = groups.get(groupKey) ?? [];
                bucket.push(penalty);
                groups.set(groupKey, bucket);
            });

            for (const bucket of groups.values()) {
                if (bucket.length <= 1) continue;

                const sorted = [...bucket].sort(
                    (left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime()
                );
                const paidPenalty = sorted.find((penalty) => penalty.paid);
                const keeper = paidPenalty ?? sorted[0];

                const duplicatesToDelete = sorted.filter((penalty) =>
                    penalty.id !== keeper.id &&
                    !penalty.paid &&
                    !penalty.paymentId
                );

                if (duplicatesToDelete.length === 0) continue;

                await Promise.all(
                    duplicatesToDelete.map((penalty) =>
                        this.creditPenaltyRepository.deletePenalty(penalty.id).catch(() => {
                            // Échec non bloquant: on continue la consolidation
                        })
                    )
                );
            }
        } catch (error) {
            console.error('[checkAndCreateMissingPenalties] Erreur lors du nettoyage des doublons:', error);
        }

        // Récupérer tous les paiements
        const allPayments = await this.getPaymentsByCreditId(creditId);

        const realPayments = allPayments
            .filter(p => p.amount > 0 || !p.comment?.includes('Paiement de pénalités uniquement'));

        for (const payment of realPayments) {
            try {
                await this.checkAndCreatePenalties(creditId, payment);
            } catch (error) {
                console.error('[checkAndCreateMissingPenalties] Erreur lors de la vérification d\'un paiement:', error);
            }
        }
    }

    async createPenalty(data: Omit<CreditPenalty, 'id' | 'createdAt' | 'updatedAt'>): Promise<CreditPenalty> {
        return await this.creditPenaltyRepository.createPenalty(data);
    }

    async getPenaltiesByCreditId(creditId: string): Promise<CreditPenalty[]> {
        return await this.creditPenaltyRepository.getPenaltiesByCreditId(creditId);
    }

    async getUnpaidPenaltiesByCreditId(creditId: string): Promise<CreditPenalty[]> {
        return await this.creditPenaltyRepository.getUnpaidPenaltiesByCreditId(creditId);
    }

    async payPenalty(
        penaltyId: string,
        data: {
            paymentDate: Date;
            paymentTime: string;
            amount: number;
            mode: CreditPaymentMode;
            withFees?: boolean;
            agentRecouvrementId?: string;
            comment?: string;
        },
        proofFile: File | undefined,
        adminId: string
    ): Promise<CreditPenalty> {
        const penalty = await this.creditPenaltyRepository.getPenaltyById(penaltyId);
        if (!penalty) {
            throw new Error('Pénalité introuvable');
        }
        const penaltyContract = await this.creditContractRepository.getContractById(penalty.creditId);
        if (penaltyContract?.status === 'WRITTEN_OFF') {
            throw new Error('Contrat clôturé en perte : enregistrez la somme comme récupération');
        }
        // Contrat soldé ou clos : il reste verrouillé, mais une pénalité impayée
        // peut encore être réglée par un versement après clôture (le paiement
        // ne modifie que la pénalité).
        const settledContract = penaltyContract?.status === 'DISCHARGED' || penaltyContract?.status === 'CLOSED';
        assertContractUnlocked(isCreditContractLocked(penaltyContract?.status) && !settledContract);
        if (penalty.paid) {
            throw new Error('Cette pénalité est déjà payée');
        }

        const expectedAmount = Math.round(penalty.amount);
        const receivedAmount = Math.round(data.amount);
        if (receivedAmount !== expectedAmount) {
            throw new Error('Le montant de la pénalité est fixe et ne peut pas être modifié');
        }

        if ((data.mode === 'airtel_money' || data.mode === 'mobicash') && data.withFees === undefined) {
            throw new Error('Veuillez préciser si le paiement mobile money est avec frais ou sans frais');
        }

        const contract = await this.creditContractRepository.getContractById(penalty.creditId);
        if (!contract) {
            throw new Error('Contrat introuvable');
        }

        let proofUrl: string | undefined;
        let proofPath: string | undefined;
        if (proofFile) {
            if (!proofFile.type.startsWith('image/')) {
                throw new Error('La preuve de paiement de pénalité doit être une image');
            }
            const uploadResult = await this.documentRepository.uploadDocumentFile(
                proofFile,
                contract.clientId,
                'CREDIT_SPECIALE_RECEIPT'
            );
            proofUrl = uploadResult.url;
            proofPath = uploadResult.path;
        }

        const paidAt = data.paymentDate instanceof Date ? new Date(data.paymentDate) : new Date(data.paymentDate);
        const [hours, minutes] = data.paymentTime.split(':').map((value) => parseInt(value, 10));
        paidAt.setHours(Number.isFinite(hours) ? hours : 0, Number.isFinite(minutes) ? minutes : 0, 0, 0);

        const updatedPenalty = await this.creditPenaltyRepository.updatePenalty(penaltyId, {
            paid: true,
            paidAt,
            paymentTime: data.paymentTime,
            paymentMode: data.mode,
            withFees: data.mode === 'airtel_money' || data.mode === 'mobicash' ? data.withFees : undefined,
            agentRecouvrementId: data.agentRecouvrementId?.trim() || undefined,
            proofUrl,
            proofPath,
            paymentComment: data.comment?.trim() || undefined,
            paymentRecordedBy: adminId,
            paymentRecordedAt: new Date(),
            paymentUpdatedBy: adminId,
            paymentUpdatedAt: new Date(),
            updatedBy: adminId,
        });

        if (!updatedPenalty) {
            throw new Error('Impossible de mettre à jour la pénalité');
        }

        return updatedPenalty;
    }

    async updatePenaltyPayment(
        penaltyId: string,
        data: {
            paymentDate: Date;
            paymentTime: string;
            amount: number;
            mode: CreditPaymentMode;
            withFees?: boolean;
            agentRecouvrementId?: string;
            comment?: string;
        },
        proofFile: File | undefined,
        adminId: string
    ): Promise<CreditPenalty> {
        const penalty = await this.creditPenaltyRepository.getPenaltyById(penaltyId);
        if (!penalty) {
            throw new Error('Pénalité introuvable');
        }
        if (!penalty.paid) {
            throw new Error('Cette pénalité doit être payée avant d’être modifiée');
        }
        const lockedContract = await this.creditContractRepository.getContractById(penalty.creditId);
        assertContractUnlocked(isCreditContractLocked(lockedContract?.status));

        const expectedAmount = Math.round(penalty.amount);
        const receivedAmount = Math.round(data.amount);
        if (receivedAmount !== expectedAmount) {
            throw new Error('Le montant de la pénalité est fixe et ne peut pas être modifié');
        }

        if ((data.mode === 'airtel_money' || data.mode === 'mobicash') && data.withFees === undefined) {
            throw new Error('Veuillez préciser si le paiement mobile money est avec frais ou sans frais');
        }

        const contract = await this.creditContractRepository.getContractById(penalty.creditId);
        if (!contract) {
            throw new Error('Contrat introuvable');
        }

        let proofUrl = penalty.proofUrl;
        let proofPath = penalty.proofPath;
        if (proofFile) {
            if (!proofFile.type.startsWith('image/')) {
                throw new Error('La preuve de paiement de pénalité doit être une image');
            }
            const uploadResult = await this.documentRepository.uploadDocumentFile(
                proofFile,
                contract.clientId,
                'CREDIT_SPECIALE_RECEIPT'
            );
            proofUrl = uploadResult.url;
            proofPath = uploadResult.path;

            if (penalty.proofPath && penalty.proofPath !== proofPath) {
                try {
                    await this.documentRepository.deleteFile(penalty.proofPath);
                } catch {
                    // Si l'ancienne preuve n'est pas supprimable, on conserve tout de même la mise à jour métier.
                }
            }
        }

        const paidAt = data.paymentDate instanceof Date ? new Date(data.paymentDate) : new Date(data.paymentDate);
        const [hours, minutes] = data.paymentTime.split(':').map((value) => parseInt(value, 10));
        paidAt.setHours(Number.isFinite(hours) ? hours : 0, Number.isFinite(minutes) ? minutes : 0, 0, 0);

        const updatedPenalty = await this.creditPenaltyRepository.updatePenalty(penaltyId, {
            paidAt,
            paymentTime: data.paymentTime,
            paymentMode: data.mode,
            withFees: data.mode === 'airtel_money' || data.mode === 'mobicash' ? data.withFees : false,
            agentRecouvrementId: data.agentRecouvrementId?.trim() || '',
            proofUrl,
            proofPath,
            paymentComment: data.comment?.trim() || '',
            paymentUpdatedBy: adminId,
            paymentUpdatedAt: new Date(),
            updatedBy: adminId,
        });

        if (!updatedPenalty) {
            throw new Error('Impossible de modifier le paiement de la pénalité');
        }

        return updatedPenalty;
    }

    // ==================== RÉMUNÉRATION GARANT ====================

    async getRemunerationsByCreditId(creditId: string): Promise<GuarantorRemuneration[]> {
        return await this.guarantorRemunerationRepository.getRemunerationsByCreditId(creditId);
    }

    async getRemunerationsByGuarantorId(guarantorId: string): Promise<GuarantorRemuneration[]> {
        return await this.guarantorRemunerationRepository.getRemunerationsByGuarantorId(guarantorId);
    }

    async getRemunerationsWithFilters(filters?: GuarantorRemunerationFilters): Promise<GuarantorRemuneration[]> {
        return await this.guarantorRemunerationRepository.getRemunerationsWithFilters(filters);
    }

    async recordGuarantorPayment(
        creditId: string,
        data: { paymentDate: Date; paymentTime: string; amount: number; mode: GuarantorPayment['mode']; reference?: string; comment?: string },
        proofFile: File | undefined,
        adminId: string
    ): Promise<GuarantorPayment> {
        const contract = await this.creditContractRepository.getContractById(creditId);
        if (!contract) throw new Error('Contrat introuvable');
        if (!contract.guarantorId) throw new Error('Ce contrat n\'a pas de garant');
        if (isUnknownGuarantor(contract)) throw new Error('LE KARA assure la garantie de ce contrat : aucune commission à verser');
        if (contract.creditType !== 'SPECIALE') throw new Error('Le paiement au garant ne s\'applique qu\'aux contrats crédit spéciale');
        if (contract.status === 'WRITTEN_OFF') throw new Error('Contrat clôturé en perte : la commission du garant a été annulée');
        if (data.amount <= 0) throw new Error('Le montant doit être strictement positif');

        let proofUrl: string | undefined;
        let proofPath: string | undefined;
        if (proofFile) {
            const location = `credit/${creditId}/guarantor-payments`;
            const { url, path } = await this.ports.createFile(proofFile, creditId, location);
            proofUrl = url;
            proofPath = path;
        }

        return this.guarantorPaymentRepository.createPayment({
            creditId,
            guarantorId: contract.guarantorId,
            paymentDate: data.paymentDate instanceof Date ? data.paymentDate : new Date(data.paymentDate),
            paymentTime: data.paymentTime,
            amount: data.amount,
            mode: data.mode,
            proofUrl,
            proofPath,
            reference: data.reference,
            comment: data.comment,
            createdBy: adminId,
        });
    }

    async getGuarantorPaymentsByCreditId(creditId: string): Promise<GuarantorPayment[]> {
        return this.guarantorPaymentRepository.getPaymentsByCreditId(creditId);
    }

    /**
     * Supprime un versement au garant saisi par erreur. Le reste à verser est
     * recalculé à l'affichage (commissions gagnées − versements restants).
     */
    async deleteGuarantorPayment(paymentId: string): Promise<void> {
        const payment = await this.guarantorPaymentRepository.getPaymentById(paymentId);
        if (!payment) throw new Error('Versement au garant introuvable');
        const guarantorContract = await this.creditContractRepository.getContractById(payment.creditId);
        assertContractUnlocked(isCreditContractLocked(guarantorContract?.status));

        await this.guarantorPaymentRepository.deletePayment(paymentId);

        if (payment.proofPath) {
            try {
                await this.ports.deleteFile(payment.proofPath);
            } catch {
                // Justificatif orphelin sans incidence : le versement est déjà supprimé.
            }
        }
    }

    // ==================== ÉLIGIBILITÉ ====================

    async checkEligibility(clientId: string, guarantorId?: string): Promise<{ eligible: boolean; reason?: string }> {
        // Vérifier si le client a des pénalités impayées en fin de contrat
        const allClientContracts = await this.creditContractRepository.getContractsWithFilters({
            clientId,
        });

        // Filtrer les contrats terminés (DISCHARGED, CLOSED, TRANSFORMED)
        const finishedContracts = allClientContracts.filter(c =>
            c.status === 'DISCHARGED' || c.status === 'CLOSED' || c.status === 'TRANSFORMED'
        );

        for (const contract of finishedContracts) {
            const unpaidPenalties = await this.creditPenaltyRepository.getUnpaidPenaltiesByCreditId(contract.id);
            const postTermBalance = ['FIXE', 'AIDE'].includes(contract.creditType)
                ? computePostTermPenaltyBalance(contract, await this.creditPaymentRepository.getPaymentsByCreditId(contract.id)).net : 0;
            if (unpaidPenalties.length > 0 || postTermBalance > 0) {
                const totalUnpaidPenalties = unpaidPenalties.reduce((sum, p) => sum + p.amount, postTermBalance);
                return {
                    eligible: false,
                    reason: `Le client a des pénalités impayées (${totalUnpaidPenalties.toLocaleString('fr-FR')} FCFA) sur un contrat précédent. Veuillez régulariser ces pénalités avant de créer une nouvelle demande.`,
                };
            }
        }

        // Vérifier si le client est à jour à la caisse imprévue
        const clientContracts = await this.contractCIRepository.getContractsByMemberId(clientId);
        const activeClientContracts = clientContracts.filter(c => c.status === 'ACTIVE');

        // Vérifier si au moins un contrat actif a des paiements récents (dernière cotisation dans les 30 derniers jours)
        let clientIsUpToDate = false;
        for (const contract of activeClientContracts) {
            try {
                const payments = await this.paymentCIRepository.getPaymentsByContractId(contract.id);
                const paidPayments = payments.filter(p => p.status === 'PAID' && p.versements.length > 0);

                if (paidPayments.length > 0) {
                    // Vérifier le dernier versement
                    const lastPayment = paidPayments[paidPayments.length - 1];
                    if (lastPayment.versements.length > 0) {
                        const lastVersement = lastPayment.versements[lastPayment.versements.length - 1];
                        const versementDate = new Date(lastVersement.date);
                        const thirtyDaysAgo = new Date();
                        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

                        if (versementDate >= thirtyDaysAgo) {
                            clientIsUpToDate = true;
                            break;
                        }
                    }
                }
            } catch {
                // Erreur lors de la vérification des paiements CI - continue sans
            }
        }

        if (clientIsUpToDate) {
            return { eligible: true };
        }

        // Si le client n'est pas à jour, vérifier le garant
        if (guarantorId) {
            const guarantorContracts = await this.contractCIRepository.getContractsByMemberId(guarantorId);
            const activeGuarantorContracts = guarantorContracts.filter(c => c.status === 'ACTIVE');

            let guarantorIsUpToDate = false;
            for (const contract of activeGuarantorContracts) {
                try {
                    const payments = await this.paymentCIRepository.getPaymentsByContractId(contract.id);
                    const paidPayments = payments.filter(p => p.status === 'PAID' && p.versements.length > 0);

                    if (paidPayments.length > 0) {
                        const lastPayment = paidPayments[paidPayments.length - 1];
                        if (lastPayment.versements.length > 0) {
                            const lastVersement = lastPayment.versements[lastPayment.versements.length - 1];
                            const versementDate = new Date(lastVersement.date);
                            const thirtyDaysAgo = new Date();
                            thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

                            if (versementDate >= thirtyDaysAgo) {
                                guarantorIsUpToDate = true;
                                break;
                            }
                        }
                    }
                } catch (error) {
                    console.error('Erreur lors de la vérification des paiements CI:', error);
                }
            }

            if (guarantorIsUpToDate) {
                return { eligible: true };
            }

            return {
                eligible: false,
                reason: 'Ni le client ni le garant ne sont à jour à la caisse imprévue (dernière cotisation > 30 jours)'
            };
        }

        return {
            eligible: false,
            reason: 'Le client n\'est pas à jour à la caisse imprévue (dernière cotisation > 30 jours) et aucun garant n\'a été fourni'
        };
    }

    // ==================== GÉNÉRATION ET UPLOAD DE CONTRATS PDF ====================

    async generateContractPDF(contractId: string, blank?: boolean, pdfFile?: File): Promise<{ url: string; path: string; documentId: string }> {
        const contract = await this.creditContractRepository.getContractById(contractId);
        if (!contract) {
            throw new Error('Contrat introuvable');
        }

        let url = '';
        let path = '';
        let size = 0;

        // Si un fichier PDF est fourni, l'uploader
        if (pdfFile) {
            const uploadResult = await this.documentRepository.uploadDocumentFile(
                pdfFile,
                contract.clientId,
                'CREDIT_SPECIALE_CONTRACT'
            );
            url = uploadResult.url;
            path = uploadResult.path;
            size = uploadResult.size;
        } else {
            // Sinon, créer un document placeholder (pour compatibilité)
            path = `credit-contracts/${contractId}/${blank ? 'blank' : 'filled'}-contract.pdf`;
        }

        // Créer le document dans la collection documents
        const document = await this.documentRepository.createDocument({
            type: 'CREDIT_SPECIALE_CONTRACT',
            format: 'pdf',
            libelle: `Contrat crédit ${contract.creditType} ${blank ? '(vierge)' : ''}`,
            path,
            url,
            size,
            memberId: contract.clientId,
            contractId: contract.id,
            createdBy: contract.createdBy,
            updatedBy: contract.createdBy,
        });

        // Mettre à jour le contrat avec l'URL du document
        if (url) {
            const updatedCycles = this.updateCurrentCycleDocuments(contract, { contractUrl: url });
            await this.creditContractRepository.updateContract(contractId, {
                contractUrl: url,
                creditCycles: updatedCycles,
                updatedBy: contract.createdBy,
            });
        }

        return {
            url,
            path,
            documentId: document.id || '',
        };
    }

    async uploadSignedContract(contractId: string, signedContractFile: File, adminId: string): Promise<CreditContract> {
        const contract = await this.creditContractRepository.getContractById(contractId);
        if (!contract) {
            throw new Error('Contrat introuvable');
        }
        assertContractUnlocked(isCreditContractLocked(contract.status));

        if (!canUploadSignedCreditContract(contract)) {
            throw new Error('Le téléversement d’un nouveau contrat signé n’est pas disponible pour ce dossier.');
        }
        if (signedContractFile.type !== 'application/pdf' || signedContractFile.size === 0) {
            throw new Error('Le contrat signé doit être un PDF non vide.');
        }
        const activate = isCreditContractActivationUpload(contract);

        // Upload du contrat signé
        const { url, path } = await this.documentRepository.uploadDocumentFile(
            signedContractFile,
            contract.clientId,
            'CREDIT_SPECIALE_CONTRACT_SIGNED'
        );

        // Créer le document dans la collection documents
        const document = await this.documentRepository.createDocument({
            type: 'CREDIT_SPECIALE_CONTRACT_SIGNED',
            format: 'pdf',
            libelle: `Contrat signé crédit ${contract.creditType}`,
            path,
            url,
            size: signedContractFile.size,
            memberId: contract.clientId,
            contractId: contract.id,
            createdBy: adminId,
            updatedBy: adminId,
        });

        const updatedCycles = this.updateCurrentCycleDocuments(contract, {
            signedContractUrl: url,
            signedContractPath: path,
            signedContractDocumentId: document.id,
        });

        // Un nouveau dépôt conserve les fichiers/documents précédents. Seule la
        // signature initiale d'un contrat en attente active la remise des fonds.
        const updatedContract = await this.creditContractRepository.updateContract(contractId, {
            signedContractUrl: url,
            signedContractPath: path,
            signedContractDocumentId: document.id,
            creditCycles: updatedCycles,
            ...(activate ? {
                status: 'ACTIVE' as const,
                activatedAt: new Date(),
                fundsReleasedAt: new Date(),
            } : {}),
            updatedBy: adminId,
        });

        if (!updatedContract) {
            throw new Error('Erreur lors de la mise à jour du contrat');
        }

        // Notifications
        try {
            await this.notificationService.createNotification({
                module: 'credit_speciale',
                entityId: contractId,
                type: activate ? 'contract_created' : 'status_update',
                title: activate ? 'Contrat activé' : 'Nouveau contrat signé téléversé',
                message: activate
                    ? `Le contrat de crédit ${contract.creditType} a été activé et les fonds ont été remis`
                    : `Un nouveau contrat signé a été ajouté au crédit ${contract.creditType}. Les versions précédentes sont conservées.`,
                metadata: {
                    contractId,
                    clientId: contract.clientId,
                },
            });
        } catch {
            // Erreur lors de la création de la notification - continue sans
        }

        return updatedContract;
    }

    /**
     * Remplace le contrat signé déjà téléversé par un nouveau PDF.
     * Interdit si statut DISCHARGED ou CLOSED. Cleanup ancien fichier/document (best effort).
     */
    async replaceSignedContract(contractId: string, file: File, adminId: string): Promise<CreditContract> {
        const contract = await this.creditContractRepository.getContractById(contractId);
        if (!contract) {
            throw new Error('Contrat introuvable');
        }
        assertContractUnlocked(isCreditContractLocked(contract.status));
        if (!contract.signedContractUrl) {
            throw new Error('Aucun contrat signé à remplacer');
        }

        // 1) Cleanup ancien fichier et document (best effort)
        if (contract.signedContractPath) {
            try {
                await this.ports.removeStorageFile(contract.signedContractPath);
            } catch (err) {
                console.error('Erreur suppression ancien fichier Storage (signedContractPath):', err);
            }
        }
        if (contract.signedContractDocumentId) {
            try {
                await this.documentRepository.deleteDocument(contract.signedContractDocumentId);
            } catch (err) {
                console.error('Erreur suppression ancien document:', err);
            }
        }

        // 2) Upload nouveau fichier
        const { url, path } = await this.documentRepository.uploadDocumentFile(
            file,
            contract.clientId,
            'CREDIT_SPECIALE_CONTRACT_SIGNED'
        );

        // 3) Créer nouvelle entrée document
        const doc = await this.documentRepository.createDocument({
            type: 'CREDIT_SPECIALE_CONTRACT_SIGNED',
            format: 'pdf',
            libelle: `Contrat signé crédit ${contract.creditType}`,
            path,
            url,
            size: file.size,
            memberId: contract.clientId,
            contractId: contract.id,
            createdBy: adminId,
            updatedBy: adminId,
        });

        const updatedCycles = this.updateCurrentCycleDocuments(contract, {
            signedContractUrl: url,
            signedContractPath: path,
            signedContractDocumentId: doc.id,
        });

        // 4) Mettre à jour le contrat (sans changer le statut)
        const updatedContract = await this.creditContractRepository.updateContract(contractId, {
            signedContractUrl: url,
            signedContractPath: path,
            signedContractDocumentId: doc.id,
            creditCycles: updatedCycles,
            updatedBy: adminId,
            updatedAt: new Date(),
        });

        if (!updatedContract) {
            throw new Error('Erreur lors de la mise à jour du contrat');
        }
        return updatedContract;
    }

    // ==================== CLÔTURE DE CONTRAT ====================

    /**
     * Valide le remboursement final (décharge) - Phase 1
     * Précondition : montant restant = 0 (calculé à partir des paiements réels)
     */
    async validateDischarge(contractId: string, motif: string, adminId: string): Promise<CreditContract> {
        const contract = await this.creditContractRepository.getContractById(contractId);
        if (!contract) {
            throw new Error('Contrat introuvable');
        }

        // Calculer le montant restant réel à partir des paiements (même logique que l'UI)
        const payments = await this.creditPaymentRepository.getPaymentsByCreditId(contractId);
        const totalPaid = payments.reduce((sum, p) => sum + (p.amount || 0), 0);

        // Calculer le montant total à rembourser (capital + intérêts)
        const interestRate = contract.interestRate || 10;
        const totalInterest = (contract.amount * interestRate) / 100;
        const totalAmountToRepay = contract.amount + totalInterest;

        const realRemainingAmount = isWeeklyCredit(contract)
            ? getNextDueFromCreditSpecialeHistory(buildCreditSpecialeHistory(contract, getCreditPaymentsForCurrentCycle(contract, payments), { projectUntilZero: true }))?.amountDue ?? 0
            : totalAmountToRepay - totalPaid;

        // Tolérance de 0.1 pour les erreurs d'arrondi (même que l'UI)
        if (realRemainingAmount > 0.1) {
            throw new Error(`Le montant restant doit être 0 pour valider le remboursement final (reste: ${Math.round(realRemainingAmount).toLocaleString('fr-FR')} FCFA)`);
        }
        if (!motif || motif.trim().length < 10 || motif.trim().length > 500) {
            throw new Error('Le motif doit contenir entre 10 et 500 caractères');
        }

        const updatedContract = await this.creditContractRepository.updateContract(contractId, {
            status: 'DISCHARGED',
            ...(isWeeklyCredit(contract) ? { repaymentModel: 'DEGRESSIVE' as const } : {}),
            dischargeMotif: motif.trim(),
            dischargedAt: new Date(),
            dischargedBy: adminId,
            updatedBy: adminId,
        });

        if (!updatedContract) {
            throw new Error('Erreur lors de la mise à jour du contrat');
        }

        return updatedContract;
    }

    /**
     * Génère et enregistre la quittance remplie - Phase 2
     * Le PDF est généré côté client et passé en paramètre
     */
    async generateQuittancePDF(contractId: string, pdfFile: File): Promise<{ url: string; documentId: string }> {
        const contract = await this.creditContractRepository.getContractById(contractId);
        if (!contract) {
            throw new Error('Contrat introuvable');
        }

        const { url, path, size } = await this.documentRepository.uploadDocumentFile(
            pdfFile,
            contract.clientId,
            'CREDIT_SPECIALE_QUITTANCE'
        );

        const document = await this.documentRepository.createDocument({
            type: 'CREDIT_SPECIALE_QUITTANCE',
            format: 'pdf',
            libelle: `Quittance crédit ${contract.creditType} - ${contract.clientFirstName} ${contract.clientLastName}`,
            path,
            url,
            size,
            memberId: contract.clientId,
            contractId: contract.id,
            createdBy: contract.createdBy,
            updatedBy: contract.createdBy,
        });

        return {
            url,
            documentId: document.id || '',
        };
    }

    /**
     * Téléverse la quittance signée par le membre - Phase 3
     * Enregistre aussi les données du remboursement final (moyen de paiement, date/heure, commentaire).
     */
    async uploadSignedQuittance(contractId: string, file: File, adminId: string, data: SignedQuittanceUploadData): Promise<CreditContract> {
        const contract = await this.creditContractRepository.getContractById(contractId);
        if (!contract) {
            throw new Error('Contrat introuvable');
        }

        if (file.type !== 'application/pdf') {
            throw new Error('Le fichier doit être un PDF');
        }
        const maxSize = 5 * 1024 * 1024; // 5 MB
        if (file.size > maxSize) {
            throw new Error('Le fichier ne doit pas dépasser 5 MB');
        }

        const { url, path, size } = await this.documentRepository.uploadDocumentFile(
            file,
            contract.clientId,
            'CREDIT_SPECIALE_QUITTANCE_SIGNED'
        );

        const document = await this.documentRepository.createDocument({
            type: 'CREDIT_SPECIALE_QUITTANCE_SIGNED',
            format: 'pdf',
            libelle: `Quittance signée crédit ${contract.creditType} - ${contract.clientFirstName} ${contract.clientLastName}`,
            path,
            url,
            size,
            memberId: contract.clientId,
            contractId: contract.id,
            createdBy: adminId,
            updatedBy: adminId,
        });

        const [y, m, d] = data.repaidAtDate.split('-').map(Number);
        const [h, min] = data.repaidAtTime.split(':').map(Number);
        const finalRepaymentRepaidAt = new Date(y, m - 1, d, h, min, 0, 0);

        const updatedContract = await this.creditContractRepository.updateContract(contractId, {
            signedQuittanceUrl: url,
            signedQuittanceDocumentId: document.id,
            finalRepaymentPaymentMode: data.paymentMode,
            finalRepaymentWithFees: data.paymentMode === 'airtel_money' || data.paymentMode === 'mobicash' ? data.withFees : undefined,
            finalRepaymentMethodOther: data.paymentMode === 'other' ? (data.methodOther?.trim() ?? '') : undefined,
            finalRepaymentRepaidAt,
            finalRepaymentComment: data.comment?.trim() || undefined,
            updatedBy: adminId,
        });

        if (!updatedContract) {
            throw new Error('Erreur lors de la mise à jour du contrat');
        }

        return updatedContract;
    }

    /**
     * Remplace la quittance signée existante : supprime l'ancienne (Storage + document), téléverse la nouvelle,
     * met à jour les données remboursement final et enregistre l'admin + motif de modification.
     */
    async replaceSignedQuittance(
        contractId: string,
        file: File,
        adminId: string,
        adminDisplayName: string,
        data: SignedQuittanceUploadData,
        modificationMotif: string
    ): Promise<CreditContract> {
        const contract = await this.creditContractRepository.getContractById(contractId);
        if (!contract) {
            throw new Error('Contrat introuvable');
        }
        if (!contract.signedQuittanceUrl || !contract.signedQuittanceDocumentId) {
            throw new Error('Aucune quittance signée à remplacer');
        }
        if (file.type !== 'application/pdf') {
            throw new Error('Le fichier doit être un PDF');
        }
        const maxSize = 5 * 1024 * 1024; // 5 MB
        if (file.size > maxSize) {
            throw new Error('Le fichier ne doit pas dépasser 5 MB');
        }
        const trimmedMotif = modificationMotif?.trim() ?? '';
        if (trimmedMotif.length < 10 || trimmedMotif.length > 500) {
            throw new Error('Le motif de modification doit contenir entre 10 et 500 caractères');
        }

        const oldDocument = await this.documentRepository.getDocumentById(contract.signedQuittanceDocumentId);
        if (oldDocument?.path) {
            try {
                await this.documentRepository.deleteFile(oldDocument.path);
            } catch (err) {
                console.warn('Erreur suppression ancien fichier quittance Storage:', err);
            }
            try {
                await this.documentRepository.deleteDocument(contract.signedQuittanceDocumentId);
            } catch (err) {
                console.warn('Erreur suppression ancien document quittance:', err);
            }
        }

        const { url, path, size } = await this.documentRepository.uploadDocumentFile(
            file,
            contract.clientId,
            'CREDIT_SPECIALE_QUITTANCE_SIGNED'
        );

        const document = await this.documentRepository.createDocument({
            type: 'CREDIT_SPECIALE_QUITTANCE_SIGNED',
            format: 'pdf',
            libelle: `Quittance signée crédit ${contract.creditType} - ${contract.clientFirstName} ${contract.clientLastName}`,
            path,
            url,
            size,
            memberId: contract.clientId,
            contractId: contract.id,
            createdBy: adminId,
            updatedBy: adminId,
        });

        const [y, m, d] = data.repaidAtDate.split('-').map(Number);
        const [h, min] = data.repaidAtTime.split(':').map(Number);
        const finalRepaymentRepaidAt = new Date(y, m - 1, d, h, min, 0, 0);

        const updatedContract = await this.creditContractRepository.updateContract(contractId, {
            signedQuittanceUrl: url,
            signedQuittanceDocumentId: document.id,
            finalRepaymentPaymentMode: data.paymentMode,
            finalRepaymentWithFees: data.paymentMode === 'airtel_money' || data.paymentMode === 'mobicash' ? data.withFees : undefined,
            finalRepaymentMethodOther: data.paymentMode === 'other' ? (data.methodOther?.trim() ?? '') : undefined,
            finalRepaymentRepaidAt,
            finalRepaymentComment: data.comment?.trim() || undefined,
            finalRepaymentModifiedBy: adminId,
            finalRepaymentModifiedByName: adminDisplayName.trim() || undefined,
            finalRepaymentModifiedAt: new Date(),
            finalRepaymentModificationMotif: trimmedMotif,
            updatedBy: adminId,
        });

        if (!updatedContract) {
            throw new Error('Erreur lors de la mise à jour du contrat');
        }
        return updatedContract;
    }

    /**
     * Encaisse du manque à gagner après la fin du contrat (soldé, clos ou en
     * perte). Le contrat reste terminé : seul l'encaissement est ajouté, dans
     * la limite du manque à gagner restant.
     */
    async recordMissedEarningsPayment(
        contractId: string,
        data: { amount: number; date: Date; paymentTime?: string; mode: CreditPaymentMode; withFees?: boolean; agentRecouvrementId?: string; comment?: string; proofFile?: File; adminId: string; adminName?: string }
    ): Promise<CreditContract> {
        const contract = await this.creditContractRepository.getContractById(contractId);
        if (!contract) {
            throw new Error('Contrat introuvable');
        }
        const simple = contract.creditType === 'FIXE' || contract.creditType === 'AIDE';
        if (!simple && !isCreditContractEnded(contract.status)) {
            throw new Error('Le manque à gagner ne s\'encaisse qu\'une fois le contrat terminé');
        }
        if (!Number.isFinite(new Date(data.date).getTime()) || new Date(data.date) > new Date()) throw new Error('La date de paiement doit être valide et ne peut pas être future');
        const amount = Math.round(Number(data.amount) || 0);
        if (amount <= 0) {
            throw new Error('Le montant doit être strictement positif');
        }
        const payments = await this.creditPaymentRepository.getPaymentsByCreditId(contractId);
        const { net } = simple ? computePostTermPenaltyBalance(contract, payments, data.date) : computeMissedEarningsBalance(contract, payments);
        if (amount > net) {
            throw new Error(`Le montant dépasse ${simple ? 'les pénalités après terme restantes' : 'le manque à gagner restant'} (${net.toLocaleString('fr-FR')} FCFA)`);
        }

        const isMobileMoney = data.mode === 'airtel_money' || data.mode === 'mobicash';
        if (isMobileMoney && data.withFees === undefined) {
            throw new Error('Veuillez préciser si le paiement mobile money est avec frais ou sans frais');
        }

        let proofUrl: string | undefined;
        let proofPath: string | undefined;
        if (data.proofFile) {
            if (!data.proofFile.type.startsWith('image/')) {
                throw new Error('La preuve de paiement doit être une image');
            }
            const upload = await this.documentRepository.uploadDocumentFile(
                data.proofFile,
                contract.clientId,
                'CREDIT_SPECIALE_RECEIPT'
            );
            proofUrl = upload.url;
            proofPath = upload.path;
        }

        const entry = {
            id: `MAG_${Date.now()}`,
            amount,
            date: data.date,
            paymentTime: data.paymentTime,
            mode: data.mode,
            withFees: isMobileMoney ? data.withFees : undefined,
            agentRecouvrementId: data.agentRecouvrementId?.trim() || undefined,
            proofUrl,
            proofPath,
            comment: data.comment?.trim() || undefined,
            recordedBy: data.adminId,
            recordedByName: data.adminName,
            recordedAt: new Date(),
        };
        const updatedContract = await this.creditContractRepository.updateContract(contractId, {
            missedEarningsPayments: [...(contract.missedEarningsPayments ?? []), entry],
            updatedBy: data.adminId,
        });
        if (!updatedContract) {
            throw new Error('Erreur lors de la mise à jour du contrat');
        }
        return updatedContract;
    }

    /**
     * Clôture en perte (défaut de paiement), décision réservée au SuperAdmin :
     * le contrat sort des échéanciers et des relances, le reste dû et les
     * pénalités impayées sont enregistrés comme perte, et la commission du
     * garant non versée est annulée.
     */
    async writeOffContract(
        contractId: string,
        data: { motif: string; guarantorCommissionDue: number; adminId: string; adminName?: string }
    ): Promise<CreditContract> {
        const contract = await this.creditContractRepository.getContractById(contractId);
        if (!contract) {
            throw new Error('Contrat introuvable');
        }
        if (!canWriteOffContract(contract)) {
            throw new Error('Seul un contrat en cours avec un reste à payer peut être clôturé en perte');
        }
        const motif = data.motif?.trim() ?? '';
        if (motif.length < 10 || motif.length > 500) {
            throw new Error('Le motif doit contenir entre 10 et 500 caractères');
        }

        const postTermPenalties = ['FIXE', 'AIDE'].includes(contract.creditType)
            ? computePostTermPenaltyBalance(contract, await this.creditPaymentRepository.getPaymentsByCreditId(contractId)).net : 0;
        const unpaidPenalties = (await this.creditPenaltyRepository.getUnpaidPenaltiesByCreditId(contractId))
            .reduce((sum, penalty) => sum + (Number(penalty.amount) || 0), postTermPenalties);
        const writtenOffAt = new Date();
        const effectiveRemaining = isWeeklyCredit(contract)
            ? this.computeContractTotalsAfterPaymentRemoval(contract, await this.creditPaymentRepository.getPaymentsByCreditId(contractId), data.adminId).amountRemaining ?? contract.amountRemaining
            : contract.amountRemaining;

        const updatedContract = await this.creditContractRepository.updateContract(contractId, {
            status: 'WRITTEN_OFF',
            ...(isWeeklyCredit(contract) ? { repaymentModel: 'DEGRESSIVE' as const, amountRemaining: effectiveRemaining } : {}),
            writeOff: {
                writtenOffAt,
                writtenOffBy: data.adminId,
                writtenOffByName: data.adminName,
                motif,
                ...buildWriteOffAmounts({
                    amountRemaining: effectiveRemaining,
                    unpaidPenalties,
                    guarantorCommissionDue: contract.guarantorId ? data.guarantorCommissionDue : 0,
                }),
            },
            closedAt: writtenOffAt,
            closedBy: data.adminId,
            motifCloture: motif,
            updatedBy: data.adminId,
        });
        if (!updatedContract) {
            throw new Error('Erreur lors de la mise à jour du contrat');
        }
        return updatedContract;
    }

    /** Somme récupérée auprès du membre après une clôture en perte : elle réduit la perte. */
    async recordWriteOffRecovery(
        contractId: string,
        data: { amount: number; date: Date; mode: CreditPaymentMode; comment?: string; adminId: string; adminName?: string }
    ): Promise<CreditContract> {
        const contract = await this.creditContractRepository.getContractById(contractId);
        if (!contract) {
            throw new Error('Contrat introuvable');
        }
        if (contract.status !== 'WRITTEN_OFF' || !contract.writeOff) {
            throw new Error('Les récupérations ne concernent que les contrats clôturés en perte');
        }
        const amount = Math.round(Number(data.amount) || 0);
        if (amount <= 0) {
            throw new Error('Le montant doit être strictement positif');
        }
        const { net } = computeWriteOffLoss(contract);
        if (amount > net) {
            throw new Error(`Le montant dépasse la perte restante (${net.toLocaleString('fr-FR')} FCFA)`);
        }

        const recovery = {
            id: `REC_${Date.now()}`,
            amount,
            date: data.date,
            mode: data.mode,
            comment: data.comment?.trim() || undefined,
            recordedBy: data.adminId,
            recordedByName: data.adminName,
            recordedAt: new Date(),
        };
        const updatedContract = await this.creditContractRepository.updateContract(contractId, {
            writeOffRecoveries: [...(contract.writeOffRecoveries ?? []), recovery],
            updatedBy: data.adminId,
        });
        if (!updatedContract) {
            throw new Error('Erreur lors de la mise à jour du contrat');
        }
        return updatedContract;
    }

    /**
     * Achat en boutique : l'association règle le vendeur (prix − remise), une
     * fois le contrat signé. La preuve est conservée sur le contrat.
     */
    async recordShopVendorPayment(
        contractId: string,
        data: { paidAt: Date; mode: PaymentMode; reference?: string; proofFile?: File; adminId: string; adminName?: string }
    ): Promise<CreditContract> {
        const contract = await this.creditContractRepository.getContractById(contractId);
        if (!contract) {
            throw new Error('Contrat introuvable');
        }
        const purchase = contract.shopPurchase;
        if (!purchase) {
            throw new Error("Ce contrat n'est pas un achat en boutique");
        }
        if (contract.status === 'PENDING' || contract.status === 'DRAFT') {
            throw new Error('Le contrat doit être signé avant de régler le vendeur');
        }
        if (purchase.vendorStatus !== 'PENDING') {
            throw new Error('Le vendeur a déjà été réglé');
        }

        let proofUrl: string | undefined;
        let proofPath: string | undefined;
        if (data.proofFile) {
            const uploaded = await this.documentRepository.uploadDocumentFile(
                data.proofFile,
                contract.clientId,
                'CREDIT_SHOP_VENDOR_PAYMENT'
            );
            proofUrl = uploaded.url;
            proofPath = uploaded.path;
        }

        const updated = await this.creditContractRepository.updateContract(contractId, {
            shopPurchase: {
                ...purchase,
                vendorStatus: 'PAID',
                vendorPayment: {
                    paidAt: data.paidAt,
                    mode: data.mode,
                    reference: data.reference?.trim() || undefined,
                    proofUrl,
                    proofPath,
                    paidBy: data.adminId,
                    paidByName: data.adminName,
                },
            },
            updatedBy: data.adminId,
        });
        if (!updated) {
            throw new Error('Erreur lors de la mise à jour du contrat');
        }
        return updated;
    }

    /** Achat en boutique : le membre a bien reçu l'article. */
    async confirmShopPurchaseDelivery(
        contractId: string,
        data: { deliveredAt: Date; comment?: string; adminId: string; adminName?: string }
    ): Promise<CreditContract> {
        const contract = await this.creditContractRepository.getContractById(contractId);
        if (!contract) {
            throw new Error('Contrat introuvable');
        }
        const purchase = contract.shopPurchase;
        if (!purchase) {
            throw new Error("Ce contrat n'est pas un achat en boutique");
        }
        if (purchase.vendorStatus !== 'PAID') {
            throw new Error(purchase.vendorStatus === 'DELIVERED' ? 'La livraison est déjà confirmée' : "Réglez d'abord le vendeur");
        }

        const updated = await this.creditContractRepository.updateContract(contractId, {
            shopPurchase: {
                ...purchase,
                vendorStatus: 'DELIVERED',
                delivery: {
                    deliveredAt: data.deliveredAt,
                    confirmedBy: data.adminId,
                    confirmedByName: data.adminName,
                    comment: data.comment?.trim() || undefined,
                },
            },
            updatedBy: data.adminId,
        });
        if (!updated) {
            throw new Error('Erreur lors de la mise à jour du contrat');
        }
        return updated;
    }

    /**
     * Clôture le contrat - Phase 4
     * Précondition : contrat DISCHARGED et quittance signée téléversée
     */
    async closeContract(contractId: string, data: { closedAt: Date; closedBy: string; motifCloture: string }): Promise<CreditContract> {
        const contract = await this.creditContractRepository.getContractById(contractId);
        if (!contract) {
            throw new Error('Contrat introuvable');
        }
        if (contract.status !== 'DISCHARGED') {
            throw new Error('Le contrat doit être déchargé avant la clôture');
        }
        if (!contract.signedQuittanceUrl) {
            throw new Error('La quittance signée doit être téléversée avant la clôture');
        }
        if (!data.motifCloture || data.motifCloture.trim().length < 10 || data.motifCloture.trim().length > 500) {
            throw new Error('Le motif de clôture doit contenir entre 10 et 500 caractères');
        }

        const updatedContract = await this.creditContractRepository.updateContract(contractId, {
            status: 'CLOSED',
            closedAt: data.closedAt,
            closedBy: data.closedBy,
            motifCloture: data.motifCloture.trim(),
            updatedBy: data.closedBy,
        });

        if (!updatedContract) {
            throw new Error('Erreur lors de la mise à jour du contrat');
        }

        return updatedContract;
    }

    // ==================== HISTORIQUE ====================

    /**
     * Récupère l'historique complet d'un crédit (demande, contrat, paiements, pénalités, notifications)
     */
    async getCreditHistory(contractId: string): Promise<{
        demand: CreditDemand | null;
        contract: CreditContract | null;
        payments: CreditPayment[];
        penalties: CreditPenalty[];
        notifications: Notification[];
    }> {
        try {
            // Récupérer le contrat
            const contract = await this.creditContractRepository.getContractById(contractId);
            if (!contract) {
                throw new Error('Contrat introuvable');
            }

            // Récupérer la demande associée
            let demand: CreditDemand | null = null;
            if (contract.demandId) {
                demand = await this.creditDemandRepository.getDemandById(contract.demandId);
            }

            // Récupérer les paiements
            const payments = await this.creditPaymentRepository.getPaymentsByCreditId(contractId);

            // Récupérer les pénalités
            const penalties = await this.creditPenaltyRepository.getPenaltiesByCreditId(contractId);

            // Récupérer les notifications liées au contrat et à la demande
            // On récupère toutes les notifications du module credit_speciale et on filtre
            const allNotifications = await this.notificationService.getNotifications({
                module: 'credit_speciale',
            });

            // Filtrer les notifications pertinentes (liées au contrat, à la demande ou au client de ce contrat)
            const relevantNotifications = allNotifications.filter(notif => {
                const metadata = notif.metadata || {};
                // Vérifier si la notification concerne ce contrat spécifique
                return (
                    notif.entityId === contractId ||
                    (contract.demandId && notif.entityId === contract.demandId) ||
                    metadata.contractId === contractId ||
                    (contract.demandId && metadata.demandId === contract.demandId) ||
                    metadata.clientId === contract.clientId
                );
            });

            return {
                demand,
                contract,
                payments,
                penalties,
                notifications: relevantNotifications,
            };
        } catch (error) {
            console.error('Erreur lors de la récupération de l\'historique:', error);
            throw error;
        }
    }

    // ==================== AUGMENTATION DE CRÉDIT ====================

    /**
     * Vérifie si un contrat peut être étendu (augmentation de crédit)
     */
    async checkExtensionEligibility(contractId: string): Promise<{
        eligible: boolean;
        reason?: string;
        currentContract?: CreditContract;
        paymentsCount: number;
        unpaidPenaltiesCount: number;
    }> {
        try {
            const contract = await this.creditContractRepository.getContractById(contractId);
            if (!contract) {
                return { eligible: false, reason: 'Contrat introuvable', paymentsCount: 0, unpaidPenaltiesCount: 0 };
            }

            if (isFlatCredit(contract) || isWeeklyCredit(contract)) {
                return {
                    eligible: false,
                    reason: 'Un crédit en semaines ou un achat en boutique ne peut pas être augmenté : faites une nouvelle demande.',
                    currentContract: contract,
                    paymentsCount: 0,
                    unpaidPenaltiesCount: 0,
                };
            }

            // Un seul rajout autorisé par contrat
            if (contract.rajoutEffectue === true) {
                return {
                    eligible: false,
                    reason: 'Un rajout a déjà été effectué sur ce contrat. Un seul rajout est autorisé.',
                    currentContract: contract,
                    paymentsCount: 0,
                    unpaidPenaltiesCount: 0,
                };
            }

            // Vérifier que le contrat est actif ou partiellement remboursé
            if (contract.status !== 'ACTIVE' && contract.status !== 'PARTIAL') {
                return {
                    eligible: false,
                    reason: `Le contrat doit être actif ou partiellement remboursé (statut actuel: ${contract.status})`,
                    currentContract: contract,
                    paymentsCount: 0,
                    unpaidPenaltiesCount: 0
                };
            }

            // Récupérer les paiements
            const payments = await this.creditPaymentRepository.getPaymentsByCreditId(contractId);
            const paymentsCount = payments.filter(p => p.amount > 0 || p.comment?.includes('Paiement de 0 FCFA')).length;

            // Récupérer les pénalités impayées
            const unpaidPenalties = await this.creditPenaltyRepository.getUnpaidPenaltiesByCreditId(contractId);
            const postTermPenalties = computePostTermPenaltyBalance(contract, payments);
            const unpaidPenaltiesCount = unpaidPenalties.length + (postTermPenalties.net > 0 ? 1 : 0);

            // Si des échéances ont été payées, vérifier qu'il n'y a pas de pénalités impayées
            if ((paymentsCount > 0 || postTermPenalties.net > 0) && unpaidPenaltiesCount > 0) {
                return {
                    eligible: false,
                    reason: `Le client a ${unpaidPenaltiesCount} pénalité(s) impayée(s). Il doit d'abord les rembourser avant de demander une augmentation.`,
                    currentContract: contract,
                    paymentsCount,
                    unpaidPenaltiesCount
                };
            }

            return {
                eligible: true,
                currentContract: contract,
                paymentsCount,
                unpaidPenaltiesCount
            };
        } catch (error) {
            console.error('Erreur lors de la vérification de l\'éligibilité à l\'extension:', error);
            throw error;
        }
    }

    /**
     * Calcule les montants pour une augmentation de crédit
     */
    async calculateExtensionAmounts(contractId: string): Promise<{
        originalAmount: number;
        interestRate: number;
        totalPaid: number;
        remainingCapital: number;
        remainingDue: number;
        suggestedMinMonthlyPayment?: number;
    }> {
        try {
            const contract = await this.creditContractRepository.getContractById(contractId);
            if (!contract) {
                throw new Error('Contrat introuvable');
            }

            // Récupérer les paiements effectués
            const payments = getCreditPaymentsForCurrentCycle(
                contract,
                await this.creditPaymentRepository.getPaymentsByCreditId(contractId)
            ).filter(
                (payment) =>
                    payment.amount > 0 ||
                    payment.comment?.includes('Paiement de 0 FCFA') ||
                    payment.comment?.includes('Paiement de pénalités uniquement')
            );
            const totalPaid = payments.reduce((sum, p) => sum + p.amount, 0);

            let remainingCapital = contract.amount;
            let remainingDue = contract.creditType === 'SPECIALE'
                ? Math.round(contract.amount + (contract.amount * contract.interestRate) / 100)
                : contract.totalAmount;

            if (contract.creditType === 'SPECIALE') {
                const history = buildCreditSpecialeHistory(contract, payments, {
                    projectUntilZero: true,
                });
                const nextDue = getNextDueFromCreditSpecialeHistory(history);
                const lastRecorded = history
                    .filter((month) => month.hasPaymentRecord || month.isRest)
                    .at(-1);

                if (lastRecorded) {
                    remainingCapital = Math.max(0, Math.round(lastRecorded.nextCapitalActual));
                }

                if (nextDue) {
                    remainingCapital = Math.max(0, Math.round(nextDue.capitalStart));
                    remainingDue = Math.max(0, Math.round(nextDue.amountDue));
                } else {
                    remainingCapital = 0;
                    remainingDue = 0;
                }
            } else {
                remainingCapital = Math.max(0, contract.totalAmount - totalPaid);
                remainingDue = remainingCapital;
            }

            return {
                originalAmount: contract.amount,
                interestRate: contract.interestRate,
                totalPaid,
                remainingCapital,
                remainingDue,
            };
        } catch (error) {
            console.error('Erreur lors du calcul des montants d\'extension:', error);
            throw error;
        }
    }

    /**
     * Rajoute un montant au contrat (augmentation de crédit).
     * L'augmentation ouvre un nouveau cycle dans le même contrat : l'historique est conservé,
     * mais les échéances repartent à M1 sur la base "capital reporté + montant ajouté".
     */
    async extendContract(
        contractId: string,
        additionalAmount: number,
        cause: string,
        simulationData: {
            interestRate: number;
            monthlyPaymentAmount: number;
            duration: number;
            firstPaymentDate: Date;
            totalAmount: number;
        },
        adminId: string,
        emergencyContact?: EmergencyContact,
        desiredDate?: string
    ): Promise<{ updatedContract: CreditContract }> {
        const eligibility = await this.checkExtensionEligibility(contractId);
        if (!eligibility.eligible) {
            throw new Error(eligibility.reason || 'Le contrat ne peut pas être augmenté');
        }

        const contract = eligibility.currentContract!;
        const extensionAmounts = await this.calculateExtensionAmounts(contractId);
        const initialAmount = contract.initialAmount ?? contract.amount;
        const carriedCapital = Math.max(0, extensionAmounts.remainingCapital);
        const newAmount = carriedCapital + additionalAmount;
        const now = new Date();
        const extensionStartDate = getCreditExtensionStartDate(simulationData.firstPaymentDate);
        if (!extensionStartDate) {
            throw new Error('La date de première échéance du nouveau cycle est invalide.');
        }
        const normalizedDuration = contract.creditType === 'SPECIALE'
            ? Math.min(Math.max(1, simulationData.duration), 7)
            : simulationData.duration;
        const amountRemaining = contract.creditType === 'SPECIALE'
            ? Math.round(newAmount + (newAmount * simulationData.interestRate) / 100)
            : Math.round(simulationData.totalAmount);

        const existingCycles = getCreditContractCycles(contract);
        const currentCycleNumber = existingCycles[existingCycles.length - 1]?.cycleNumber ?? 1;
        const currentCycleContractUrl = this.normalizeOptionalString(contract.contractUrl);
        const currentCycleSignedContractUrl = this.normalizeOptionalString(contract.signedContractUrl);
        const currentCycleSignedContractPath = this.normalizeOptionalString(contract.signedContractPath);
        const currentCycleSignedContractDocumentId = this.normalizeOptionalString(contract.signedContractDocumentId);
        const creditCycles = [
            ...existingCycles.map((cycle) =>
                cycle.cycleNumber === currentCycleNumber
                    ? {
                        ...cycle,
                        restMonths: cycle.restMonths ?? contract.restMonths ?? [],
                        contractUrl: currentCycleContractUrl ?? cycle.contractUrl,
                        signedContractUrl: currentCycleSignedContractUrl ?? cycle.signedContractUrl,
                        signedContractPath: currentCycleSignedContractPath ?? cycle.signedContractPath,
                        signedContractDocumentId: currentCycleSignedContractDocumentId ?? cycle.signedContractDocumentId,
                    }
                    : cycle
            ),
            {
                cycleNumber: currentCycleNumber + 1,
                type: 'AUGMENTATION' as const,
                amount: newAmount,
                interestRate: simulationData.interestRate,
                monthlyPaymentAmount: simulationData.monthlyPaymentAmount,
                totalAmount: simulationData.totalAmount,
                duration: normalizedDuration,
                firstPaymentDate: simulationData.firstPaymentDate,
                startedAt: extensionStartDate,
                recordedAt: now,
                additionalAmount,
                carriedCapital,
                cause,
                desiredDate,
                restMonths: [],
                createdBy: adminId,
            },
        ];

        const updated = await this.creditContractRepository.updateContract(contractId, {
            creditCycles,
            initialAmount,
            initialStartAt: getCreditInitialStartDate(contract) ?? undefined,
            rajoutAmount: additionalAmount,
            rajoutEffectue: true,
            amount: newAmount,
            interestRate: simulationData.interestRate,
            totalAmount: simulationData.totalAmount,
            duration: normalizedDuration,
            monthlyPaymentAmount: simulationData.monthlyPaymentAmount,
            firstPaymentDate: simulationData.firstPaymentDate,
            nextDueAt: simulationData.firstPaymentDate,
            amountPaid: 0,
            amountRemaining,
            // Nouveau cycle => nouveau lot documentaire obligatoire (PDF contrat + contrat signé).
            contractUrl: '',
            signedContractUrl: '',
            signedContractPath: '',
            signedContractDocumentId: '',
            fixedTransitionMode: undefined,
            fixedTransitionAt: undefined,
            fixedTransitionBy: undefined,
            fixedTransitionReason: undefined,
            fixedTransitionStartMonth: undefined,
            emergencyContact: emergencyContact ?? contract.emergencyContact,
            restMonths: [],
            status: 'ACTIVE',
            extendedAt: now,
            updatedBy: adminId,
        });

        if (!updated) {
            throw new Error('Échec de la mise à jour du contrat');
        }

        try {
            await this.notificationService.createNotification({
                module: 'credit_speciale',
                entityId: contractId,
                type: 'status_update',
                title: 'Rajout de crédit enregistré',
                message: `Un rajout de ${additionalAmount.toLocaleString('fr-FR')} FCFA a été enregistré pour ${contract.clientFirstName} ${contract.clientLastName}. Nouveau cycle sur ${newAmount.toLocaleString('fr-FR')} FCFA (capital reporté inclus).`,
                metadata: {
                    contractId,
                    additionalAmount,
                    newAmount,
                    carriedCapital,
                    clientId: contract.clientId,
                },
            });
        } catch {
            // Ne pas faire échouer l'opération
        }

        return { updatedContract: updated };
    }

    async switchToFixedPhase(
        contractId: string,
        reason: string,
        adminId: string
    ): Promise<CreditContract> {
        const trimmedReason = reason.trim();
        if (trimmedReason.length < 10) {
            throw new Error('La raison du basculement doit contenir au moins 10 caractères');
        }

        const contract = await this.creditContractRepository.getContractById(contractId);
        if (!contract) {
            throw new Error('Contrat introuvable');
        }
        assertContractUnlocked(isCreditContractLocked(contract.status));

        if (contract.creditType !== 'SPECIALE') {
            throw new Error('Seuls les crédits spéciaux peuvent basculer en partie fixe');
        }

        if (isFlatCredit(contract)) {
            throw new Error('Un crédit en semaines ou un achat en boutique ne bascule pas en partie fixe.');
        }

        const currentCycle = getCreditContractCycles(contract).at(-1);
        if (!currentCycle) {
            throw new Error('Aucun cycle actif trouvé pour ce contrat');
        }

        const allPayments = await this.getPaymentsByCreditId(contractId);
        const cyclePayments = this.getPaymentsForCycle(contract, allPayments, currentCycle.cycleNumber)
            .filter((payment) =>
                payment.amount > 0 ||
                payment.comment?.includes('Paiement de 0 FCFA') ||
                (!payment.comment?.includes('Paiement de pénalités uniquement') && payment.amount === 0)
            );

        const cycleContract = this.buildContractSnapshotForCycle(contract, currentCycle.cycleNumber);
        const historyBeforeSwitch = buildCreditSpecialeHistory(cycleContract, cyclePayments, {
            projectUntilZero: true,
        });
        const nextDueBeforeSwitch = getNextDueFromCreditSpecialeHistory(historyBeforeSwitch);

        if (!nextDueBeforeSwitch || nextDueBeforeSwitch.capitalStart <= 0) {
            throw new Error('Aucun solde restant à basculer en partie fixe');
        }

        if (nextDueBeforeSwitch.phase === 'FIXE') {
            throw new Error('Le contrat est déjà en partie fixe');
        }

        const now = new Date();
        const fixedTransitionStartMonth = nextDueBeforeSwitch.month;
        const updatedCycles = getCreditContractCycles(contract).map((cycle) =>
            cycle.cycleNumber === currentCycle.cycleNumber
                ? {
                    ...cycle,
                    fixedTransitionMode: 'MANUAL' as const,
                    fixedTransitionAt: now,
                    fixedTransitionBy: adminId,
                    fixedTransitionReason: trimmedReason,
                    fixedTransitionStartMonth,
                }
                : cycle
        );

        const switchedCycleContract = {
            ...cycleContract,
            fixedTransitionMode: 'MANUAL' as const,
            fixedTransitionAt: now,
            fixedTransitionBy: adminId,
            fixedTransitionReason: trimmedReason,
            fixedTransitionStartMonth,
        };
        const historyAfterSwitch = buildCreditSpecialeHistory(switchedCycleContract, cyclePayments, {
            projectUntilZero: true,
        });
        const nextDueAfterSwitch = getNextDueFromCreditSpecialeHistory(historyAfterSwitch);

        const updatedContract = await this.creditContractRepository.updateContract(contractId, {
            creditCycles: updatedCycles,
            fixedTransitionMode: 'MANUAL',
            fixedTransitionAt: now,
            fixedTransitionBy: adminId,
            fixedTransitionReason: trimmedReason,
            fixedTransitionStartMonth,
            amountRemaining: Math.round(nextDueAfterSwitch?.amountDue ?? nextDueBeforeSwitch.capitalStart),
            nextDueAt: nextDueAfterSwitch?.date ?? nextDueBeforeSwitch.date,
            updatedBy: adminId,
        });

        if (!updatedContract) {
            throw new Error('Échec du basculement en partie fixe');
        }

        try {
            await this.notificationService.createNotification({
                module: 'credit_speciale',
                entityId: contractId,
                type: 'status_update',
                title: 'Basculement en partie fixe',
                message: `Le contrat de ${contract.clientFirstName} ${contract.clientLastName} a été basculé manuellement en partie fixe.`,
                metadata: {
                    contractId,
                    cycleNumber: currentCycle.cycleNumber,
                    fixedTransitionStartMonth,
                    fixedTransitionReason: trimmedReason,
                    fixedTransitionBy: adminId,
                },
            });
        } catch {
            // Ne pas faire échouer le basculement si la notification échoue
        }

        return updatedContract;
    }

    /**
     * Récupère le contrat enfant (si extension)
     */
    async getChildContract(parentContractId: string): Promise<CreditContract | null> {
        try {
            const contracts = await this.creditContractRepository.getContractsWithFilters({});
            return contracts.find(c => c.parentContractId === parentContractId) || null;
        } catch {
            return null;
        }
    }

    /**
     * Récupère le contrat parent (si extension)
     */
    async getParentContract(childContractId: string): Promise<CreditContract | null> {
        try {
            const contract = await this.creditContractRepository.getContractById(childContractId);
            if (!contract || !contract.parentContractId) {
                return null;
            }
            return await this.creditContractRepository.getContractById(contract.parentContractId);
        } catch {
            return null;
        }
    }
}
