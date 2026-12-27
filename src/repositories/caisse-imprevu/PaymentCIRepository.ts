import { IPaymentCIRepository } from "./IPaymentCIRepository";
import { PaymentCI, VersementCI } from "@/types/types";
import { firebaseCollectionNames } from "@/constantes/firebase-collection-names";
import { createIfMissing } from "../shared/createWithFreeId";

const getFirestore = () => import("@/firebase/firestore");

export class PaymentCIRepository implements IPaymentCIRepository {
    constructor(private readonly firestore: typeof getFirestore = getFirestore, private readonly strict = false) {}

    readonly name = "PaymentCIRepository";

    /**
     * Récupère un paiement par contractId et monthIndex
     */
    async getPaymentByMonth(contractId: string, monthIndex: number): Promise<PaymentCI | null> {
        try {
            const { doc, getDoc, db } = await this.firestore();

            const paymentId = `month-${monthIndex}`;
            const paymentRef = doc(
                db,
                firebaseCollectionNames.contractsCI || "contractsCI",
                contractId,
                "payments",
                paymentId
            );

            const docSnap = await getDoc(paymentRef);

            if (!docSnap.exists()) {
                return null;
            }

            const data = docSnap.data();

            return {
                id: docSnap.id,
                contractId,
                monthIndex: data.monthIndex,
                status: data.status,
                targetAmount: data.targetAmount,
                accumulatedAmount: data.accumulatedAmount,
                versements: data.versements?.map((v: any) => ({
                    ...v,
                    createdAt: v.createdAt?.toDate ? v.createdAt.toDate() : new Date(v.createdAt)
                })) || [],
                createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : new Date(),
                updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate() : new Date(),
                createdBy: data.createdBy,
                updatedBy: data.updatedBy,
                modificationReason: data.modificationReason,
            } as PaymentCI;
        } catch (error) {
      if (this.strict) throw error

            console.error(`Erreur lors de la récupération du paiement mois ${monthIndex}:`, error);
            return null;
        }
    }

    /**
     * Récupère tous les paiements d'un contrat
     */
    async getPaymentsByContractId(contractId: string, monthIndexes?: number[]): Promise<PaymentCI[]> {
        if (monthIndexes?.length === 0) return [];
        try {
            const { collection, getDocs, db, query, where } = await this.firestore();

            const paymentsCollectionRef = collection(
                db,
                firebaseCollectionNames.contractsCI || "contractsCI",
                contractId,
                "payments"
            );

            // Une plage numérique reste valable au-delà de la limite des requêtes « in ».
            // Les périodes intermédiaires éventuelles sont ignorées par le calendrier.
            const source = monthIndexes
                ? query(paymentsCollectionRef,
                    where('monthIndex', '>=', Math.min(...monthIndexes)),
                    where('monthIndex', '<=', Math.max(...monthIndexes)))
                : paymentsCollectionRef;
            const snapshot = await getDocs(source);

            return snapshot.docs.map(doc => {
                const data = doc.data();
                return {
                    id: doc.id,
                    contractId,
                    monthIndex: data.monthIndex,
                    status: data.status,
                    targetAmount: data.targetAmount,
                    accumulatedAmount: data.accumulatedAmount,
                    versements: data.versements?.map((v: any) => ({
                        ...v,
                        createdAt: v.createdAt?.toDate ? v.createdAt.toDate() : new Date(v.createdAt)
                    })) || [],
                    createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : new Date(),
                    updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate() : new Date(),
                    createdBy: data.createdBy,
                    updatedBy: data.updatedBy,
                    modificationReason: data.modificationReason,
                } as PaymentCI;
            });
        } catch (error) {
      if (this.strict) throw error

            console.error("Erreur lors de la récupération des paiements:", error);
            return [];
        }
    }

    /**
     * Crée le document du mois s'il n'existe pas encore, puis le renvoie. Deux
     * versements saisis en même temps sur un mois neuf le créeraient chacun : le
     * second ne doit pas remplacer le mois (et le versement) du premier.
     */
    async createPayment(contractId: string, data: Omit<PaymentCI, 'id' | 'createdAt' | 'updatedAt'>): Promise<PaymentCI> {
        try {
            const sdk = await this.firestore();
            const { db, serverTimestamp } = sdk;

            await createIfMissing(
                sdk,
                db,
                `${firebaseCollectionNames.contractsCI || "contractsCI"}/${contractId}/payments`,
                `month-${data.monthIndex}`,
                { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
            );

            // Récupérer le paiement créé
            const createdPayment = await this.getPaymentByMonth(contractId, data.monthIndex);

            if (!createdPayment) {
                throw new Error("Erreur lors de la récupération du paiement créé");
            }

            return createdPayment;
        } catch (error) {
      if (this.strict) throw error

            console.error("Erreur lors de la création du paiement:", error);
            throw error;
        }
    }

    /**
     * Ajoute un versement à un paiement existant
     */
    async addVersement(contractId: string, monthIndex: number, versement: VersementCI, userId: string): Promise<PaymentCI> {
        try {
            const { doc, updateDoc, arrayUnion, db, serverTimestamp, increment } = await this.firestore();

            const paymentId = `month-${monthIndex}`;
            const paymentRef = doc(
                db,
                firebaseCollectionNames.contractsCI || "contractsCI",
                contractId,
                "payments",
                paymentId
            );

            // Convertir la date createdAt en timestamp Firestore pour le stockage
            // Filtrer les valeurs undefined (Firestore n'accepte pas undefined dans arrayUnion)
            const versementToStore: any = {
                ...versement,
                createdAt: new Date(versement.createdAt)
            };

            // Supprimer les champs undefined
            Object.keys(versementToStore).forEach(key => {
                if (versementToStore[key] === undefined) {
                    delete versementToStore[key];
                }
            });

            await updateDoc(paymentRef, {
                versements: arrayUnion(versementToStore),
                accumulatedAmount: increment(versement.amount),
                updatedAt: serverTimestamp(),
                updatedBy: userId,
            });

            // Récupérer le paiement mis à jour
            const updatedPayment = await this.getPaymentByMonth(contractId, monthIndex);

            if (!updatedPayment) {
                throw new Error("Erreur lors de la récupération du paiement mis à jour");
            }

            // Calculer et mettre à jour le statut
            const newStatus = updatedPayment.accumulatedAmount >= updatedPayment.targetAmount ? 'PAID' : 'PARTIAL';
            const oldStatus = updatedPayment.status;

            if (newStatus !== oldStatus) {
                await this.updatePaymentStatus(contractId, monthIndex, updatedPayment.accumulatedAmount, newStatus, userId);
                updatedPayment.status = newStatus;

                // Sync totalMonthsPaid sur le contrat
                if (newStatus === 'PAID') {
                    const contractRef = doc(db, firebaseCollectionNames.contractsCI || "contractsCI", contractId);
                    await updateDoc(contractRef, { totalMonthsPaid: increment(1), updatedAt: serverTimestamp() });
                }
            }

            return updatedPayment;
        } catch (error) {
      if (this.strict) throw error

            console.error("Erreur lors de l'ajout du versement:", error);
            throw error;
        }
    }

    /**
     * Met à jour le statut et le montant accumulé d'un paiement
     */
    async updatePaymentStatus(contractId: string, monthIndex: number, accumulatedAmount: number, status: 'DUE' | 'PAID' | 'PARTIAL', userId: string): Promise<PaymentCI | null> {
        try {
            const { doc, updateDoc, db, serverTimestamp } = await this.firestore();

            const paymentId = `month-${monthIndex}`;
            const paymentRef = doc(
                db,
                firebaseCollectionNames.contractsCI || "contractsCI",
                contractId,
                "payments",
                paymentId
            );

            await updateDoc(paymentRef, {
                accumulatedAmount,
                status,
                updatedAt: serverTimestamp(),
                updatedBy: userId,
            });

            return await this.getPaymentByMonth(contractId, monthIndex);
        } catch (error) {
      if (this.strict) throw error

            console.error("Erreur lors de la mise à jour du statut du paiement:", error);
            return null;
        }
    }

    /**
     * Met à jour un versement existant et enregistre la modification (motif, admin)
     */
    async updateVersement(
        contractId: string,
        monthIndex: number,
        versementId: string,
        updatedVersement: VersementCI,
        paymentMeta: { modificationReason: string; updatedBy: string }
    ): Promise<PaymentCI | null> {
        try {
            const { doc, getDoc, updateDoc, db, serverTimestamp, Timestamp, increment } = await this.firestore() as any;
            const paymentId = `month-${monthIndex}`;
            const paymentRef = doc(
                db,
                firebaseCollectionNames.contractsCI || "contractsCI",
                contractId,
                "payments",
                paymentId
            );
            const docSnap = await getDoc(paymentRef);
            if (!docSnap.exists()) return null;
            const data = docSnap.data();
            const versements: any[] = Array.isArray(data.versements) ? [...data.versements] : [];
            const index = versements.findIndex((v: any) => v.id === versementId);
            if (index === -1) return null;

            const toStore = {
                ...updatedVersement,
                createdAt: updatedVersement.createdAt instanceof Date
                    ? Timestamp.fromDate(updatedVersement.createdAt)
                    : updatedVersement.createdAt,
            };
            versements[index] = toStore;
            const accumulatedAmount = versements.reduce((sum: number, v: any) => sum + (Number(v.amount) || 0), 0);
            const targetAmount = data.targetAmount ?? 0;
            const oldStatus = data.status as string;
            const newStatus = accumulatedAmount >= targetAmount ? 'PAID' : versements.length > 0 ? 'PARTIAL' : 'DUE';

            await updateDoc(paymentRef, {
                versements,
                accumulatedAmount,
                status: newStatus,
                updatedAt: serverTimestamp(),
                updatedBy: paymentMeta.updatedBy,
                modificationReason: paymentMeta.modificationReason,
            });

            // Sync totalMonthsPaid sur le contrat
            if (newStatus !== oldStatus) {
                const contractRef = doc(db, firebaseCollectionNames.contractsCI || "contractsCI", contractId);
                if (newStatus === 'PAID' && oldStatus !== 'PAID') {
                    await updateDoc(contractRef, { totalMonthsPaid: increment(1), updatedAt: serverTimestamp() });
                } else if (newStatus !== 'PAID' && oldStatus === 'PAID') {
                    await updateDoc(contractRef, { totalMonthsPaid: increment(-1), updatedAt: serverTimestamp() });
                }
            }

            return await this.getPaymentByMonth(contractId, monthIndex);
        } catch (error) {
      if (this.strict) throw error

            console.error("Erreur lors de la mise à jour du versement:", error);
            throw error;
        }
    }

    /**
     * Supprime un versement d'un paiement. Recalcule accumulatedAmount et status (PAID / PARTIAL / DUE).
     */
    async deleteVersement(contractId: string, monthIndex: number, versementId: string, userId: string): Promise<PaymentCI | null> {
        try {
            const { doc, getDoc, updateDoc, db, serverTimestamp, increment } = await this.firestore() as any;
            const paymentId = `month-${monthIndex}`;
            const paymentRef = doc(
                db,
                firebaseCollectionNames.contractsCI || "contractsCI",
                contractId,
                "payments",
                paymentId
            );
            const docSnap = await getDoc(paymentRef);
            if (!docSnap.exists()) return null;
            const data = docSnap.data();
            const versements: any[] = Array.isArray(data.versements) ? [...data.versements] : [];
            const index = versements.findIndex((v: any) => v.id === versementId);
            if (index === -1) return null;

            versements.splice(index, 1);
            const accumulatedAmount = versements.reduce((sum: number, v: any) => sum + (Number(v.amount) || 0), 0);
            const targetAmount = data.targetAmount ?? 0;
            const oldStatus = data.status as string;
            const newStatus = accumulatedAmount >= targetAmount ? 'PAID' : versements.length > 0 ? 'PARTIAL' : 'DUE';

            await updateDoc(paymentRef, {
                versements,
                accumulatedAmount,
                status: newStatus,
                updatedAt: serverTimestamp(),
                updatedBy: userId,
            });

            // Sync totalMonthsPaid sur le contrat
            if (newStatus !== oldStatus && oldStatus === 'PAID') {
                const contractRef = doc(db, firebaseCollectionNames.contractsCI || "contractsCI", contractId);
                await updateDoc(contractRef, { totalMonthsPaid: increment(-1), updatedAt: serverTimestamp() });
            }

            return await this.getPaymentByMonth(contractId, monthIndex);
        } catch (error) {
      if (this.strict) throw error

            console.error("Erreur lors de la suppression du versement:", error);
            throw error;
        }
    }
}

