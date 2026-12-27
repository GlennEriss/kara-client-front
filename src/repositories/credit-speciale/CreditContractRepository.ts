import { isCreditContractOverdue } from '@/utils/credit-contract-overdue';
import { isCreditContractEnded } from '@/utils/credit-write-off';
import { ICreditContractRepository, CreditContractFilters, CreditContractStats } from "./ICreditContractRepository";
import { CreditContract } from "@/types/types";
import { firebaseCollectionNames } from "@/constantes/firebase-collection-names";
import { createWithFreeId } from "../shared/createWithFreeId";

const getFirestore = () => import("@/firebase/firestore");

const toDateValue = (value: any): Date | undefined => {
    if (!value) return undefined;
    if (typeof value.toDate === "function") {
        return value.toDate();
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? undefined : parsed;
};

const mapRestMonths = (
    restMonthsRaw: Array<{ monthNumber: number; reason: string; recordedBy: string; recordedByName: string; recordedAt: unknown }> | undefined
) =>
    restMonthsRaw?.map((r) => ({
        monthNumber: r.monthNumber,
        reason: r.reason,
        recordedBy: r.recordedBy,
        recordedByName: r.recordedByName,
        recordedAt: (r.recordedAt as any)?.toDate ? (r.recordedAt as any).toDate() : (r.recordedAt ? new Date(r.recordedAt as string) : new Date()),
    }));

/** Clôture en perte et récupérations : dates Firestore converties. */
const mapWriteOff = (raw: any) =>
    raw
        ? { ...raw, writtenOffAt: toDateValue(raw.writtenOffAt) ?? new Date() }
        : undefined;

const mapRecoveries = (raw: any[] | undefined) =>
    raw?.map((recovery) => ({
        ...recovery,
        date: toDateValue(recovery.date) ?? new Date(),
        recordedAt: toDateValue(recovery.recordedAt) ?? new Date(),
    }));

const mapCreditCycles = (cyclesRaw: any[] | undefined) =>
    cyclesRaw?.map((cycle, index) => ({
        cycleNumber: cycle.cycleNumber ?? index + 1,
        type: cycle.type ?? (index === 0 ? 'INITIAL' : 'AUGMENTATION'),
        amount: cycle.amount,
        interestRate: cycle.interestRate,
        monthlyPaymentAmount: cycle.monthlyPaymentAmount,
        totalAmount: cycle.totalAmount,
        duration: cycle.duration,
        firstPaymentDate: toDateValue(cycle.firstPaymentDate) ?? new Date(),
        startedAt: toDateValue(cycle.startedAt) ?? toDateValue(cycle.firstPaymentDate) ?? new Date(),
        recordedAt: toDateValue(cycle.recordedAt),
        customSchedule: Array.isArray(cycle.customSchedule) ? cycle.customSchedule : undefined,
        restMonths: mapRestMonths(cycle.restMonths),
        additionalAmount: cycle.additionalAmount,
        carriedCapital: cycle.carriedCapital,
        cause: cycle.cause,
        desiredDate: cycle.desiredDate,
        createdBy: cycle.createdBy,
        fixedTransitionMode: cycle.fixedTransitionMode,
        fixedTransitionAt: toDateValue(cycle.fixedTransitionAt),
        fixedTransitionBy: cycle.fixedTransitionBy,
        fixedTransitionReason: cycle.fixedTransitionReason,
        fixedTransitionStartMonth: cycle.fixedTransitionStartMonth,
        contractUrl: cycle.contractUrl,
        signedContractUrl: cycle.signedContractUrl,
        signedContractPath: cycle.signedContractPath,
        signedContractDocumentId: cycle.signedContractDocumentId,
    }));

const sanitizeFirestoreData = (value: any): any => {
    if (value === undefined) {
        return undefined;
    }

    if (value === null || value instanceof Date) {
        return value;
    }

    if (Array.isArray(value)) {
        return value
            .map((item) => sanitizeFirestoreData(item))
            .filter((item) => item !== undefined);
    }

    if (typeof value === "object") {
        const entries = Object.entries(value)
            .map(([key, nestedValue]) => [key, sanitizeFirestoreData(nestedValue)] as const)
            .filter(([, nestedValue]) => nestedValue !== undefined);

        return Object.fromEntries(entries);
    }

    return value;
};

export class CreditContractRepository implements ICreditContractRepository {
    constructor(private readonly firestore: typeof getFirestore = getFirestore, private readonly strict = false, private readonly createLinked: typeof import('@/domains/groups/project-credit-service').createLinkedCreditRecord = async (...args) => (await import('@/domains/groups/project-credit-service')).createLinkedCreditRecord(...args)) {}

    readonly name = "CreditContractRepository";

    async createContract(data: Omit<CreditContract, 'id' | 'createdAt' | 'updatedAt'>, customId?: string): Promise<CreditContract> {
        try {
            const sdk = await this.firestore();
            const { collection, doc, setDoc, db, serverTimestamp } = sdk;
            const collectionName = firebaseCollectionNames.creditContracts || "creditContracts";

            const cleanData = sanitizeFirestoreData(data);

            // Utiliser l'ID personnalisé si fourni, sinon générer un ID automatique
            let contractId = customId || doc(collection(db, collectionName)).id;
            const payload = { ...cleanData, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };

            if (cleanData.groupProject) {
                const createLinkedCreditRecord = this.createLinked;
                await createLinkedCreditRecord('creditContracts', contractId, cleanData);
            } else if (customId) {
                // Deux contrats du même membre dans la même minute : le second
                // prend un identifiant libre au lieu d'écraser le premier.
                contractId = await createWithFreeId(sdk, db, collectionName, customId, payload);
            } else await setDoc(doc(db, collectionName, contractId), payload);

            const created = await this.getContractById(contractId);
            if (!created) {
                throw new Error("Erreur lors de la récupération du contrat créé");
            }

            return created;
        } catch (error) {
      if (this.strict) throw error

            console.error("Erreur lors de la création du contrat:", error);
            throw error;
        }
    }

    async getContractById(id: string): Promise<CreditContract | null> {
        try {
            const { doc, getDoc, db } = await this.firestore();

            const contractRef = doc(db, firebaseCollectionNames.creditContracts || "creditContracts", id);
            const docSnap = await getDoc(contractRef);

            if (!docSnap.exists()) {
                return null;
            }

            const data = docSnap.data();
            const restMonthsRaw = (data as any).restMonths as Array<{ monthNumber: number; reason: string; recordedBy: string; recordedByName: string; recordedAt: unknown }> | undefined;
            const restMonths = mapRestMonths(restMonthsRaw);
            const creditCycles = mapCreditCycles((data as any).creditCycles);

            return {
                id: docSnap.id,
                ...(data as any),
                creditCycles,
                restMonths,
                writeOff: mapWriteOff((data as any).writeOff),
                writeOffRecoveries: mapRecoveries((data as any).writeOffRecoveries),
                missedEarningsPayments: mapRecoveries((data as any).missedEarningsPayments),
                createdAt: (data.createdAt as any)?.toDate ? (data.createdAt as any).toDate() : new Date(),
                updatedAt: (data.updatedAt as any)?.toDate ? (data.updatedAt as any).toDate() : new Date(),
                firstPaymentDate: (data.firstPaymentDate as any)?.toDate ? (data.firstPaymentDate as any).toDate() : (data.firstPaymentDate ? new Date(data.firstPaymentDate) : undefined),
                nextDueAt: (data.nextDueAt as any)?.toDate ? (data.nextDueAt as any).toDate() : (data.nextDueAt ? new Date(data.nextDueAt) : undefined),
                disbursementDate: toDateValue((data as any).disbursementDate),
                initialStartAt: toDateValue(data.initialStartAt),
                activatedAt: (data.activatedAt as any)?.toDate ? (data.activatedAt as any).toDate() : (data.activatedAt ? new Date(data.activatedAt) : undefined),
                fundsReleasedAt: (data.fundsReleasedAt as any)?.toDate ? (data.fundsReleasedAt as any).toDate() : (data.fundsReleasedAt ? new Date(data.fundsReleasedAt) : undefined),
                dischargedAt: (data.dischargedAt as any)?.toDate ? (data.dischargedAt as any).toDate() : (data.dischargedAt ? new Date(data.dischargedAt) : undefined),
                closedAt: (data.closedAt as any)?.toDate ? (data.closedAt as any).toDate() : (data.closedAt ? new Date(data.closedAt) : undefined),
                transformedAt: (data.transformedAt as any)?.toDate ? (data.transformedAt as any).toDate() : (data.transformedAt ? new Date(data.transformedAt) : undefined),
                takeoverAt: toDateValue((data as any).takeoverAt),
                fixedTransitionAt: toDateValue((data as any).fixedTransitionAt),
                extendedAt: (data.extendedAt as any)?.toDate ? (data.extendedAt as any).toDate() : (data.extendedAt ? new Date(data.extendedAt) : undefined),
                fixedTransitionMode: (data as any).fixedTransitionMode,
                fixedTransitionBy: (data as any).fixedTransitionBy,
                fixedTransitionReason: (data as any).fixedTransitionReason,
                fixedTransitionStartMonth: (data as any).fixedTransitionStartMonth,
                blockedAt: (data.blockedAt as any)?.toDate ? (data.blockedAt as any).toDate() : (data.blockedAt ? new Date(data.blockedAt) : undefined),
                scoreUpdatedAt: (data.scoreUpdatedAt as any)?.toDate ? (data.scoreUpdatedAt as any).toDate() : (data.scoreUpdatedAt ? new Date(data.scoreUpdatedAt) : undefined),
                finalRepaymentRepaidAt: (data.finalRepaymentRepaidAt as any)?.toDate ? (data.finalRepaymentRepaidAt as any).toDate() : (data.finalRepaymentRepaidAt ? new Date(data.finalRepaymentRepaidAt as string) : undefined),
                finalRepaymentModifiedAt: (data.finalRepaymentModifiedAt as any)?.toDate ? (data.finalRepaymentModifiedAt as any).toDate() : (data.finalRepaymentModifiedAt ? new Date(data.finalRepaymentModifiedAt as string) : undefined),
            } as CreditContract;
        } catch {
      if (this.strict) throw new Error('Échec du stockage des données financières.')

            return null;
        }
    }

    async getAllContracts(): Promise<CreditContract[]> {
        try {
            const { collection, db, getDocs, query, orderBy } = await this.firestore();

            const q = query(
                collection(db, firebaseCollectionNames.creditContracts || "creditContracts"),
                orderBy("createdAt", "desc")
            );

            const querySnapshot = await getDocs(q);
            const contracts: CreditContract[] = [];

            querySnapshot.forEach((doc) => {
                const data = doc.data();
                contracts.push(this.mapContractData(doc.id, data));
            });

            return contracts;
        } catch {
      if (this.strict) throw new Error('Échec du stockage des données financières.')

            return [];
        }
    }

    private mapContractData(id: string, data: any): CreditContract {
        const restMonthsRaw = (data as any).restMonths as Array<{ monthNumber: number; reason: string; recordedBy: string; recordedByName: string; recordedAt: unknown }> | undefined;
        const restMonths = mapRestMonths(restMonthsRaw);
        const creditCycles = mapCreditCycles((data as any).creditCycles);

        return {
            id,
            ...(data as any),
            creditCycles,
            restMonths,
            writeOff: mapWriteOff((data as any).writeOff),
            writeOffRecoveries: mapRecoveries((data as any).writeOffRecoveries),
            missedEarningsPayments: mapRecoveries((data as any).missedEarningsPayments),
            createdAt: (data.createdAt as any)?.toDate ? (data.createdAt as any).toDate() : new Date(),
            updatedAt: (data.updatedAt as any)?.toDate ? (data.updatedAt as any).toDate() : new Date(),
            firstPaymentDate: (data.firstPaymentDate as any)?.toDate ? (data.firstPaymentDate as any).toDate() : (data.firstPaymentDate ? new Date(data.firstPaymentDate) : undefined),
            nextDueAt: (data.nextDueAt as any)?.toDate ? (data.nextDueAt as any).toDate() : (data.nextDueAt ? new Date(data.nextDueAt) : undefined),
            disbursementDate: toDateValue((data as any).disbursementDate),
            initialStartAt: toDateValue(data.initialStartAt),
            activatedAt: (data.activatedAt as any)?.toDate ? (data.activatedAt as any).toDate() : (data.activatedAt ? new Date(data.activatedAt) : undefined),
            fundsReleasedAt: (data.fundsReleasedAt as any)?.toDate ? (data.fundsReleasedAt as any).toDate() : (data.fundsReleasedAt ? new Date(data.fundsReleasedAt) : undefined),
            dischargedAt: (data.dischargedAt as any)?.toDate ? (data.dischargedAt as any).toDate() : (data.dischargedAt ? new Date(data.dischargedAt) : undefined),
            closedAt: (data.closedAt as any)?.toDate ? (data.closedAt as any).toDate() : (data.closedAt ? new Date(data.closedAt) : undefined),
            transformedAt: (data.transformedAt as any)?.toDate ? (data.transformedAt as any).toDate() : (data.transformedAt ? new Date(data.transformedAt) : undefined),
            takeoverAt: toDateValue((data as any).takeoverAt),
            fixedTransitionAt: toDateValue((data as any).fixedTransitionAt),
            extendedAt: (data.extendedAt as any)?.toDate ? (data.extendedAt as any).toDate() : (data.extendedAt ? new Date(data.extendedAt) : undefined),
            fixedTransitionMode: (data as any).fixedTransitionMode,
            fixedTransitionBy: (data as any).fixedTransitionBy,
            fixedTransitionReason: (data as any).fixedTransitionReason,
            fixedTransitionStartMonth: (data as any).fixedTransitionStartMonth,
            blockedAt: (data.blockedAt as any)?.toDate ? (data.blockedAt as any).toDate() : (data.blockedAt ? new Date(data.blockedAt) : undefined),
            scoreUpdatedAt: (data.scoreUpdatedAt as any)?.toDate ? (data.scoreUpdatedAt as any).toDate() : (data.scoreUpdatedAt ? new Date(data.scoreUpdatedAt) : undefined),
            finalRepaymentRepaidAt: (data.finalRepaymentRepaidAt as any)?.toDate ? (data.finalRepaymentRepaidAt as any).toDate() : (data.finalRepaymentRepaidAt ? new Date(data.finalRepaymentRepaidAt as string) : undefined),
            finalRepaymentModifiedAt: (data.finalRepaymentModifiedAt as any)?.toDate ? (data.finalRepaymentModifiedAt as any).toDate() : (data.finalRepaymentModifiedAt ? new Date(data.finalRepaymentModifiedAt as string) : undefined),
        } as CreditContract;
    }

    async getContractsWithFilters(filters?: CreditContractFilters): Promise<CreditContract[]> {
        try {
            const { collection, db, getDocs, query, where, orderBy } = await this.firestore();

            const constraints: any[] = [];

            if (filters?.status && filters.status !== 'all') {
                constraints.push(where("status", "==", filters.status));
            }

            if (filters?.creditType && filters.creditType !== 'all') {
                constraints.push(where("creditType", "==", filters.creditType));
            }

            if (filters?.clientId) {
                constraints.push(where("clientId", "==", filters.clientId));
            }

            if (filters?.guarantorId) {
                constraints.push(where("guarantorId", "==", filters.guarantorId));
            }

            const orderByField = filters?.orderByField || "createdAt";
            const orderByDirection = filters?.orderByDirection || "desc";

            // Pour nextDueAt, on doit l'ajouter comme index composite ou utiliser une requête différente
            if (orderByField === "nextDueAt") {
                constraints.push(orderBy("nextDueAt", orderByDirection));
            } else {
                constraints.push(orderBy(orderByField, orderByDirection));
            }

            const q = query(
                collection(db, firebaseCollectionNames.creditContracts || "creditContracts"),
                ...constraints
            );

            const querySnapshot = await getDocs(q);
            let contracts: CreditContract[] = [];

            querySnapshot.forEach((doc) => {
                const data = doc.data();
                contracts.push(this.mapContractData(doc.id, data));
            });

            // Filtrage côté client
            if (filters?.search) {
                const searchLower = filters.search.toLowerCase();
                contracts = contracts.filter((c) =>
                    (c.id || '').toLowerCase().includes(searchLower) ||
                    (c.clientFirstName || '').toLowerCase().includes(searchLower) ||
                    (c.clientLastName || '').toLowerCase().includes(searchLower) ||
                    (c.clientContacts || []).some(contact => (contact || '').toLowerCase().includes(searchLower))
                );
            }

            if (filters?.overdueOnly) {
                const now = new Date();
                contracts = contracts.filter(contract => isCreditContractOverdue(contract, now));
            }

            if (filters?.dateFrom) {
                contracts = contracts.filter((c) => c.createdAt >= filters.dateFrom!);
            }

            if (filters?.dateTo) {
                contracts = contracts.filter((c) => c.createdAt <= filters.dateTo!);
            }

            // Pagination
            if (filters?.page && filters?.limit) {
                const start = (filters.page - 1) * filters.limit;
                const end = start + filters.limit;
                contracts = contracts.slice(start, end);
            }

            return contracts;
        } catch {
      if (this.strict) throw new Error('Échec du stockage des données financières.')

            return [];
        }
    }

    async getContractsStats(filters?: CreditContractFilters): Promise<CreditContractStats> {
        try {
            const contracts = await this.getContractsWithFilters(filters);

            const now = new Date();
            const stats: CreditContractStats = {
                total: contracts.length,
                active: contracts.filter(c => c.status === 'ACTIVE').length,
                inProgress: contracts.filter(c => !isCreditContractEnded(c.status)).length,
                overdue: contracts.filter(c => isCreditContractOverdue(c, now)).length,
                activeOverdue: contracts.filter(c => c.status === 'ACTIVE' && isCreditContractOverdue(c, now)).length,
                partialOverdue: contracts.filter(c => c.status === 'PARTIAL' && isCreditContractOverdue(c, now)).length,
                partial: contracts.filter(c => c.status === 'PARTIAL').length,
                transformed: contracts.filter(c => c.status === 'TRANSFORMED').length,
                blocked: contracts.filter(c => c.status === 'BLOCKED').length,
                discharged: contracts.filter(c => c.status === 'DISCHARGED').length,
                closed: contracts.filter(c => c.status === 'CLOSED').length,
                totalAmount: contracts.reduce((sum, c) => sum + c.amount, 0),
                totalPaid: contracts.reduce((sum, c) => sum + c.amountPaid, 0),
                totalRemaining: contracts.reduce((sum, c) => sum + c.amountRemaining, 0),
                // Complété par `CreditSpecialeService.getContractsStats`, qui a
                // accès à la collection `creditPenalties`. Ce dépôt ne l'a pas.
                totalPenalties: 0,
                // Complété par le service, qui a accès aux versements.
                fixedPhase: 0,
                byType: {
                    speciale: contracts.filter(c => c.creditType === 'SPECIALE').length,
                    fixe: contracts.filter(c => c.creditType === 'FIXE').length,
                    aide: contracts.filter(c => c.creditType === 'AIDE').length,
                },
            };

            return stats;
        } catch {
      if (this.strict) throw new Error('Échec du stockage des données financières.')

            return {
                total: 0,
                active: 0,
                overdue: 0,
                partial: 0,
                transformed: 0,
                blocked: 0,
                discharged: 0,
                closed: 0,
                totalAmount: 0,
                totalPaid: 0,
                totalRemaining: 0,
                totalPenalties: 0,
                fixedPhase: 0,
                byType: { speciale: 0, fixe: 0, aide: 0 },
            };
        }
    }

    async getContractsByClientId(clientId: string): Promise<CreditContract[]> {
        return this.getContractsWithFilters({ clientId });
    }

    async getContractsByGuarantorId(guarantorId: string): Promise<CreditContract[]> {
        return this.getContractsWithFilters({ guarantorId });
    }

    async getOverdueContracts(): Promise<CreditContract[]> {
        return this.getContractsWithFilters({ overdueOnly: true });
    }

    async updateContract(id: string, data: Partial<Omit<CreditContract, 'id' | 'createdAt'>>): Promise<CreditContract | null> {
        try {
            const { doc, updateDoc, db, serverTimestamp } = await this.firestore();

            const contractRef = doc(db, firebaseCollectionNames.creditContracts || "creditContracts", id);

            const cleanData = sanitizeFirestoreData(data);

            await updateDoc(contractRef, {
                ...cleanData,
                updatedAt: serverTimestamp(),
            });

            return await this.getContractById(id);
        } catch (error) {
      if (this.strict) throw error

            console.error("Erreur lors de la mise à jour du contrat:", error);
            throw error;
        }
    }

    async deleteContract(id: string): Promise<void> {
        try {
            const { doc, deleteDoc, db } = await this.firestore();

            const contractRef = doc(db, firebaseCollectionNames.creditContracts || "creditContracts", id);
            await deleteDoc(contractRef);
        } catch (error) {
      if (this.strict) throw error

            console.error("Erreur lors de la suppression du contrat:", error);
            throw error;
        }
    }
}
