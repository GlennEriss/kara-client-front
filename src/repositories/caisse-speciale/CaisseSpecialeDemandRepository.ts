import { ICaisseSpecialeDemandRepository } from "./ICaisseSpecialeDemandRepository";
import { CaisseSpecialeDemand, CaisseSpecialeDemandFilters, CaisseSpecialeDemandStats, CaisseSpecialeDemandsPaginated } from "@/types/types";
import { firebaseCollectionNames } from "@/constantes/firebase-collection-names";
import { createWithFreeId } from "../shared/createWithFreeId";

const getFirestore = () => import("@/firebase/firestore");

export class CaisseSpecialeDemandRepository implements ICaisseSpecialeDemandRepository {
    constructor(private readonly firestore: typeof getFirestore = getFirestore, private readonly strict = false) {}

    readonly name = "CaisseSpecialeDemandRepository";

    private toDemand(docSnap: any): CaisseSpecialeDemand {
        const data = docSnap.data();
        const toDate = (v: unknown) => (v as any)?.toDate ? (v as any).toDate() : undefined;
        return {
            id: docSnap.id,
            ...(data as any),
            createdAt: (data.createdAt as any)?.toDate ? (data.createdAt as any).toDate() : new Date(),
            updatedAt: (data.updatedAt as any)?.toDate ? (data.updatedAt as any).toDate() : new Date(),
            decisionMadeAt: toDate(data.decisionMadeAt),
            reopenedAt: toDate(data.reopenedAt),
            approvedAt: toDate(data.approvedAt),
            rejectedAt: toDate(data.rejectedAt),
            convertedAt: toDate(data.convertedAt),
        } as CaisseSpecialeDemand;
    }

    private hasExtendedDemandFilters(filters?: CaisseSpecialeDemandFilters): boolean {
        if (!filters) return false;
        return (
            typeof filters.requestedAmountMin === 'number' ||
            typeof filters.requestedAmountMax === 'number' ||
            typeof filters.monthsPlannedMin === 'number' ||
            typeof filters.monthsPlannedMax === 'number' ||
            typeof filters.monthlyAmountMin === 'number' ||
            typeof filters.monthlyAmountMax === 'number' ||
            filters.sortBy === 'requestedAmount' ||
            (filters.memberGender !== undefined && filters.memberGender !== 'all')
        );
    }

    private applyExtendedDemandFilters(items: CaisseSpecialeDemand[], filters?: CaisseSpecialeDemandFilters): CaisseSpecialeDemand[] {
        if (!this.hasExtendedDemandFilters(filters)) return items;

        const inRange = (value: number, min?: number, max?: number) => {
            if (typeof min === 'number' && value < min) return false;
            if (typeof max === 'number' && value > max) return false;
            return true;
        };

        return items.filter((d) => {
            const monthlyAmount = Number(d.monthlyAmount || 0);
            const monthsPlanned = Number(d.monthsPlanned || 0);
            const requestedAmount = monthlyAmount * monthsPlanned;

            const rawGender = String((d as any).memberGender || '').trim().toLowerCase();
            const normalizedGender =
                rawGender === 'homme' || rawGender === 'male' || rawGender === 'masculin'
                    ? 'Homme'
                    : rawGender === 'femme' || rawGender === 'female' || rawGender === 'feminin' || rawGender === 'féminin'
                        ? 'Femme'
                        : '';

            const genderOk =
                !filters?.memberGender ||
                filters.memberGender === 'all' ||
                normalizedGender === filters.memberGender;

            return (
                inRange(requestedAmount, filters?.requestedAmountMin, filters?.requestedAmountMax) &&
                inRange(monthsPlanned, filters?.monthsPlannedMin, filters?.monthsPlannedMax) &&
                inRange(monthlyAmount, filters?.monthlyAmountMin, filters?.monthlyAmountMax) &&
                genderOk
            );
        });
    }

    private async getDemandsWithClientSideFilters(filters: CaisseSpecialeDemandFilters): Promise<CaisseSpecialeDemandsPaginated> {
        const { collection, db, getDocs, query, where, orderBy } = await this.firestore();
        const colRef = collection(db, firebaseCollectionNames.caisseSpecialeDemands || "caisseSpecialeDemands");
        const constraints: any[] = [];

        if (filters?.status && filters.status !== 'all') constraints.push(where("status", "==", filters.status));
        if (filters?.contractType && filters.contractType !== 'all') constraints.push(where("contractType", "==", filters.contractType));
        if (filters?.caisseType && filters.caisseType !== 'all') constraints.push(where("caisseType", "==", filters.caisseType));
        if (filters?.memberId) constraints.push(where("memberId", "==", filters.memberId));
        if (filters?.groupeId) constraints.push(where("groupeId", "==", filters.groupeId));
        if (filters?.decisionMadeBy) constraints.push(where("decisionMadeBy", "==", filters.decisionMadeBy));
        if (filters?.createdAtFrom) constraints.push(where("createdAt", ">=", filters.createdAtFrom));
        if (filters?.createdAtTo) constraints.push(where("createdAt", "<=", filters.createdAtTo));

        constraints.push(orderBy("createdAt", "desc"));

        const snap = await getDocs(query(colRef, ...constraints));
        let filtered = snap.docs.map((docSnap) => this.toDemand(docSnap));

        if (filters?.search && filters.search.trim().length >= 2) {
            const normalizedQuery = filters.search.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            filtered = filtered.filter((d) => {
                const haystack = `${d.searchableText || ''} ${d.searchableTextFirstNameFirst || ''} ${d.searchableTextMatriculeFirst || ''}`
                    .toLowerCase()
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '');
                return haystack.includes(normalizedQuery);
            });
        }

        if (filters?.desiredDateFrom) filtered = filtered.filter((d) => new Date(d.desiredDate) >= filters.desiredDateFrom!);
        if (filters?.desiredDateTo) filtered = filtered.filter((d) => new Date(d.desiredDate) <= filters.desiredDateTo!);

        filtered = this.applyExtendedDemandFilters(filtered, filters);
        filtered = this.sortDemands(filtered, filters);

        const total = filtered.length;
        const pageSize = filters.limit || 12;
        const currentPage = filters.page || 1;
        const start = (currentPage - 1) * pageSize;
        const items = filters.limit === null ? filtered : filtered.slice(start, start + pageSize);
        return { items, total };
    }

    private sortDemands(items: CaisseSpecialeDemand[], filters?: CaisseSpecialeDemandFilters): CaisseSpecialeDemand[] {
        const sortBy = filters?.sortBy ?? 'date';
        const sortOrder = filters?.sortOrder ?? 'desc';
        const direction = sortOrder === 'asc' ? 1 : -1;

        return [...items].sort((a, b) => {
            if (sortBy === 'alphabetical') {
                const nameA = (a.searchableTextFirstNameFirst || a.searchableText || '').trim().toLowerCase();
                const nameB = (b.searchableTextFirstNameFirst || b.searchableText || '').trim().toLowerCase();
                const nameCompare = nameA.localeCompare(nameB, 'fr');
                if (nameCompare !== 0) return nameCompare * direction;
                return (a.createdAt.getTime() - b.createdAt.getTime()) * direction;
            }

            if (sortBy === 'requestedAmount') {
                const requestedAmountA = Number(a.monthlyAmount || 0) * Number(a.monthsPlanned || 0);
                const requestedAmountB = Number(b.monthlyAmount || 0) * Number(b.monthsPlanned || 0);
                const amountCompare = requestedAmountA - requestedAmountB;
                if (amountCompare !== 0) return amountCompare * direction;
                return (a.createdAt.getTime() - b.createdAt.getTime()) * direction;
            }

            return (a.createdAt.getTime() - b.createdAt.getTime()) * direction;
        });
    }

    async createDemand(data: Omit<CaisseSpecialeDemand, 'id' | 'createdAt' | 'updatedAt'>, customId?: string): Promise<CaisseSpecialeDemand> {
        try {
            const sdk = await this.firestore();
            const { collection, doc, setDoc, db, serverTimestamp } = sdk;
            const collectionName = firebaseCollectionNames.caisseSpecialeDemands || "caisseSpecialeDemands";

            const cleanData: any = { ...data };
            Object.keys(cleanData).forEach((key) => {
                if (cleanData[key] === undefined) {
                    delete cleanData[key];
                }
            });
            const payload = { ...cleanData, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };

            // Identifiant lisible (matricule, minute) : deux demandes du même membre
            // la même minute prennent un identifiant libre au lieu de s'écraser.
            let demandId = customId || doc(collection(db, collectionName)).id;
            if (customId) demandId = await createWithFreeId(sdk, db, collectionName, customId, payload);
            else await setDoc(doc(db, collectionName, demandId), payload);

            const created = await this.getDemandById(demandId);
            if (!created) {
                throw new Error("Erreur lors de la récupération de la demande créée");
            }

            return created;
        } catch (error) {
      if (this.strict) throw error

            console.error("Erreur lors de la création de la demande:", error);
            throw error;
        }
    }

    async getDemandById(id: string): Promise<CaisseSpecialeDemand | null> {
        try {
            const { doc, getDoc, db } = await this.firestore();

            const demandRef = doc(db, firebaseCollectionNames.caisseSpecialeDemands || "caisseSpecialeDemands", id);
            const docSnap = await getDoc(demandRef);

            if (!docSnap.exists()) {
                return null;
            }

            const data = docSnap.data();
            const toDate = (v: unknown) => (v as any)?.toDate ? (v as any).toDate() : undefined;
            return {
                id: docSnap.id,
                ...(data as any),
                createdAt: (data.createdAt as any)?.toDate ? (data.createdAt as any).toDate() : new Date(),
                updatedAt: (data.updatedAt as any)?.toDate ? (data.updatedAt as any).toDate() : new Date(),
                decisionMadeAt: toDate(data.decisionMadeAt),
                reopenedAt: toDate(data.reopenedAt),
                approvedAt: toDate(data.approvedAt),
                rejectedAt: toDate(data.rejectedAt),
                convertedAt: toDate(data.convertedAt),
            } as CaisseSpecialeDemand;
        } catch (error) {
      if (this.strict) throw error

            console.error("Erreur lors de la récupération de la demande:", error);
            return null;
        }
    }

    async getByContractId(contractId: string): Promise<CaisseSpecialeDemand | null> {
        try {
            const { collection, db, getDocs, query, where, limit } = await this.firestore();
            const colRef = collection(db, firebaseCollectionNames.caisseSpecialeDemands || "caisseSpecialeDemands");
            const q = query(colRef, where("contractId", "==", contractId), limit(1));
            const snap = await getDocs(q);
            if (snap.empty) return null;
            const docSnap = snap.docs[0];
            const data = docSnap.data();
            const toDate = (v: unknown) => (v as any)?.toDate ? (v as any).toDate() : undefined;
            return {
                id: docSnap.id,
                ...(data as any),
                createdAt: (data.createdAt as any)?.toDate ? (data.createdAt as any).toDate() : new Date(),
                updatedAt: (data.updatedAt as any)?.toDate ? (data.updatedAt as any).toDate() : new Date(),
                decisionMadeAt: toDate(data.decisionMadeAt),
                reopenedAt: toDate(data.reopenedAt),
                approvedAt: toDate(data.approvedAt),
                rejectedAt: toDate(data.rejectedAt),
                convertedAt: toDate(data.convertedAt),
            } as CaisseSpecialeDemand;
        } catch (error) {
      if (this.strict) throw error

            console.error("Erreur getByContractId:", error);
            return null;
        }
    }

    async getDemandsWithFilters(filters?: CaisseSpecialeDemandFilters): Promise<CaisseSpecialeDemandsPaginated> {
        try {
            if (filters && this.hasExtendedDemandFilters(filters)) {
                return this.getDemandsWithClientSideFilters(filters);
            }

            const hasSearch = Boolean(filters?.search && filters.search.trim().length >= 2);
            const normalizedSearch = hasSearch
                ? filters!.search!.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
                : '';

            if (hasSearch) {
                return this.getPaginatedWithSearchMerge(filters!, normalizedSearch);
            }

            const { collection, db, getDocs, getCountFromServer, query, where, orderBy, limit, startAfter } = await this.firestore();

            const colRef = collection(db, firebaseCollectionNames.caisseSpecialeDemands || "caisseSpecialeDemands");
            const constraints: any[] = [];

            if (filters?.status && filters.status !== 'all') {
                constraints.push(where("status", "==", filters.status));
            }

            if (filters?.contractType && filters.contractType !== 'all') {
                constraints.push(where("contractType", "==", filters.contractType));
            }

            if (filters?.caisseType && filters.caisseType !== 'all') {
                constraints.push(where("caisseType", "==", filters.caisseType));
            }

            if (filters?.memberId) {
                constraints.push(where("memberId", "==", filters.memberId));
            }

            if (filters?.groupeId) {
                constraints.push(where("groupeId", "==", filters.groupeId));
            }

            if (filters?.decisionMadeBy) {
                constraints.push(where("decisionMadeBy", "==", filters.decisionMadeBy));
            }

            if (filters?.createdAtFrom) {
                constraints.push(where("createdAt", ">=", filters.createdAtFrom));
            }
            if (filters?.createdAtTo) {
                constraints.push(where("createdAt", "<=", filters.createdAtTo));
            }

            const shouldSortAlphabetical = (filters?.sortBy ?? 'date') === 'alphabetical';
            const shouldSortDateAsc = (filters?.sortBy ?? 'date') === 'date' && (filters?.sortOrder ?? 'desc') === 'asc';

            if (shouldSortAlphabetical) {
                constraints.push(orderBy("searchableTextFirstNameFirst", "asc"));
                constraints.push(orderBy("createdAt", "desc"));
            } else if (shouldSortDateAsc) {
                constraints.push(orderBy("createdAt", "asc"));
            } else {
                constraints.push(orderBy("createdAt", "desc"));
            }

            const baseQuery = query(colRef, ...constraints);

            let total = 0;
            if (filters?.limit !== null) {
                try {
                    const countSnapshot = await getCountFromServer(baseQuery);
                    total = countSnapshot.data().count;
                } catch (countError) {
                    if (this.strict) throw countError;
                    console.warn("getCountFromServer failed:", countError);
                }
            }

            const pageSize = filters?.limit || 12;
            const currentPage = filters?.page || 1;
            const offset = (currentPage - 1) * pageSize;

            let paginatedQuery = filters?.limit === null ? baseQuery : query(baseQuery, limit(pageSize));

            if (filters?.limit !== null && offset > 0) {
                const offsetQuery = query(baseQuery, limit(offset));
                const offsetSnapshot = await getDocs(offsetQuery);
                if (offsetSnapshot.docs.length > 0) {
                    const lastDoc = offsetSnapshot.docs[offsetSnapshot.docs.length - 1];
                    paginatedQuery = query(baseQuery, startAfter(lastDoc), limit(pageSize));
                }
            }

            const querySnapshot = await getDocs(paginatedQuery);
            const demands: CaisseSpecialeDemand[] = [];

            querySnapshot.forEach((docSnap) => {
                demands.push(this.toDemand(docSnap));
            });

            let filteredDemands = demands;
            if (filters?.desiredDateFrom) {
                filteredDemands = filteredDemands.filter((d) => new Date(d.desiredDate) >= filters.desiredDateFrom!);
            }
            if (filters?.desiredDateTo) {
                filteredDemands = filteredDemands.filter((d) => new Date(d.desiredDate) <= filters.desiredDateTo!);
            }

            const extendedFilteredDemands = this.applyExtendedDemandFilters(filteredDemands, filters);
            const sortedDemands = this.sortDemands(extendedFilteredDemands, filters);
            return { items: sortedDemands, total: filters?.limit === null ? sortedDemands.length : total };
        } catch (error) {
      if (this.strict) throw error

            console.error("Erreur lors de la récupération des demandes filtrées:", error);
            // Propager l'erreur pour afficher un message à l'utilisateur (ex: index Firestore manquant)
            throw error;
        }
    }

    private async getPaginatedWithSearchMerge(filters: CaisseSpecialeDemandFilters, normalizedQuery: string): Promise<CaisseSpecialeDemandsPaginated> {
        const { collection, db, getDocs, query, where, orderBy, limit } = await this.firestore();
        const colRef = collection(db, firebaseCollectionNames.caisseSpecialeDemands || "caisseSpecialeDemands");
        const searchFields = ['searchableText', 'searchableTextFirstNameFirst', 'searchableTextMatriculeFirst'] as const;
        const fetchLimit = Math.min(100, (filters.limit || 12) * 5);

        const buildConstraints = (searchField: string) => {
            const c: any[] = [];
            if (filters.status && filters.status !== 'all') {
                c.push(where('status', '==', filters.status));
            }
            if (filters.caisseType && filters.caisseType !== 'all') {
                c.push(where('caisseType', '==', filters.caisseType));
            }
            if (filters.memberId) {
                c.push(where('memberId', '==', filters.memberId));
            }
            c.push(where(searchField, '>=', normalizedQuery));
            c.push(where(searchField, '<=', normalizedQuery + '\uf8ff'));
            c.push(orderBy(searchField, 'asc'));
            c.push(orderBy('createdAt', 'desc'));
            return c;
        };

        const [snap1, snap2, snap3] = await Promise.all(
            searchFields.map((field) =>
                getDocs(query(colRef, ...buildConstraints(field), ...(filters.limit === null ? [] : [limit(fetchLimit)])))
            )
        );

        const seen = new Set<string>();
        const merged: CaisseSpecialeDemand[] = [];
        const addDoc = (docSnap: any) => {
            if (!seen.has(docSnap.id)) {
                seen.add(docSnap.id);
                merged.push(this.toDemand(docSnap));
            }
        };
        [snap1, snap2, snap3].forEach((snap) => snap.forEach(addDoc));

        let filtered = merged;
        if (filters.createdAtFrom) {
            filtered = filtered.filter((d) => d.createdAt >= filters.createdAtFrom!);
        }
        if (filters.createdAtTo) {
            filtered = filtered.filter((d) => d.createdAt <= filters.createdAtTo!);
        }
        if (filters.desiredDateFrom) {
            filtered = filtered.filter((d) => new Date(d.desiredDate) >= filters.desiredDateFrom!);
        }
        if (filters.desiredDateTo) {
            filtered = filtered.filter((d) => new Date(d.desiredDate) <= filters.desiredDateTo!);
        }

        filtered = this.applyExtendedDemandFilters(filtered, filters);
        filtered = this.sortDemands(filtered, filters);

        const total = filtered.length;
        const pageSize = filters.limit || 12;
        const currentPage = filters.page || 1;
        const start = (currentPage - 1) * pageSize;
        const items = filters.limit === null ? filtered : filtered.slice(start, start + pageSize);

        return { items, total };
    }

    async getDemandsStats(_filters?: CaisseSpecialeDemandFilters): Promise<CaisseSpecialeDemandStats> {
        try {
            const { collection, db, getCountFromServer, query, where } = await this.firestore();
            const colRef = collection(db, firebaseCollectionNames.caisseSpecialeDemands || "caisseSpecialeDemands");

            const statuses = ['PENDING', 'APPROVED', 'REJECTED', 'CONVERTED'] as const;
            const countPromises = statuses.map((status) => {
                const q = query(colRef, where("status", "==", status));
                return getCountFromServer(q);
            });

            const results = await Promise.all(countPromises);
            const [pending, approved, rejected, converted] = results.map((r) => r.data().count);
            const total = pending + approved + rejected + converted;

            return { total, pending, approved, rejected, converted };
        } catch (error) {
      if (this.strict) throw error

            console.error("Erreur lors du calcul des statistiques:", error);
            return {
                total: 0,
                pending: 0,
                approved: 0,
                rejected: 0,
                converted: 0,
            };
        }
    }

    async updateDemandStatus(
        id: string,
        status: CaisseSpecialeDemand['status'],
        adminId: string,
        reason: string,
        adminName: string
    ): Promise<CaisseSpecialeDemand | null> {
        try {
            const { doc, updateDoc, db, serverTimestamp } = await this.firestore();

            const demandRef = doc(db, firebaseCollectionNames.caisseSpecialeDemands || "caisseSpecialeDemands", id);

            const baseUpdate: Record<string, any> = {
                status,
                decisionMadeAt: serverTimestamp(),
                decisionMadeBy: adminId,
                decisionMadeByName: adminName,
                decisionReason: reason,
                updatedBy: adminId,
                updatedAt: serverTimestamp(),
            };

            if (status === 'APPROVED') {
                baseUpdate.approvedBy = adminId;
                baseUpdate.approvedAt = serverTimestamp();
                baseUpdate.approvedByName = adminName;
                baseUpdate.approveReason = reason;
            } else if (status === 'REJECTED') {
                baseUpdate.rejectedBy = adminId;
                baseUpdate.rejectedAt = serverTimestamp();
                baseUpdate.rejectedByName = adminName;
                baseUpdate.rejectReason = reason;
            }

            await updateDoc(demandRef, baseUpdate);

            return await this.getDemandById(id);
        } catch (error) {
      if (this.strict) throw error

            console.error("Erreur lors de la mise à jour du statut de la demande:", error);
            throw error;
        }
    }

    async updateDemand(id: string, data: Partial<CaisseSpecialeDemand>): Promise<CaisseSpecialeDemand | null> {
        try {
            const { doc, updateDoc, db, serverTimestamp } = await this.firestore();

            const demandRef = doc(db, firebaseCollectionNames.caisseSpecialeDemands || "caisseSpecialeDemands", id);

            const cleanData: any = { ...data };
            Object.keys(cleanData).forEach((key) => {
                if (cleanData[key] === undefined) {
                    delete cleanData[key];
                }
            });

            await updateDoc(demandRef, {
                ...cleanData,
                updatedAt: serverTimestamp(),
            });

            return await this.getDemandById(id);
        } catch (error) {
      if (this.strict) throw error

            console.error("Erreur lors de la mise à jour de la demande:", error);
            throw error;
        }
    }

    async deleteDemand(id: string): Promise<void> {
        try {
            const { doc, deleteDoc, db } = await this.firestore();
            const demandRef = doc(db, firebaseCollectionNames.caisseSpecialeDemands || "caisseSpecialeDemands", id);
            await deleteDoc(demandRef);
        } catch (error) {
      if (this.strict) throw error

            console.error("Erreur lors de la suppression de la demande:", error);
            throw error;
        }
    }
}
