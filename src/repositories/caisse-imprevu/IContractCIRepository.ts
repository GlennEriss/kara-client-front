import { ContractCI, ContractCIStatus, CaisseImprevuePaymentFrequency } from "@/types/types";
import { IRepository } from "../IRepository";
import type { EarlyWithdrawalFilter } from '@/domains/financial/refunds/earlyWithdrawalFilter'

export interface ContractsCIFilters {
    search?: string;
    status?: ContractCIStatus | 'all';
    paymentFrequency?: CaisseImprevuePaymentFrequency | 'all';
    subscriptionCIID?: string;
    createdAtFrom?: Date;
    createdAtTo?: Date;
    nextDueAtFrom?: Date;
    nextDueAtTo?: Date;
    overdueOnly?: boolean; // Nouveau : filtrer uniquement les contrats en retard
    supportInProgress?: boolean; // Contrats avec une aide pas encore remboursée
    earlyWithdrawal?: EarlyWithdrawalFilter;
    monthlyAmountMin?: number;
    monthlyAmountMax?: number;
    contractAmountMin?: number;
    contractAmountMax?: number;
    paidAmountMin?: number;
    paidAmountMax?: number;
    durationMonthsMin?: number;
    durationMonthsMax?: number;
    supportRemainingAmountMin?: number;
    supportRemainingAmountMax?: number;
    supportRepaidAmountMin?: number;
    supportRepaidAmountMax?: number;
    supportCountMin?: number;
    supportCountMax?: number;
    paymentCountMin?: number;
    paymentCountMax?: number;
}

export interface ContractsCIStats {
    paymentFrequencyCounts?: { DAILY: number; MONTHLY: number };
    total: number;
    active: number;
    finished: number;
    canceled: number;
    /** Contrats avec une aide pas encore remboursée. */
    withSupport?: number;
    totalAmount: number;
    activePercentage: number;
    finishedPercentage: number;
    canceledPercentage: number;
}

export interface IContractCIRepository extends IRepository {
    createContract(data: Omit<ContractCI, 'createdAt' | 'updatedAt'>): Promise<ContractCI>;
    getContractById(id: string): Promise<ContractCI | null>;
    getAllContracts(): Promise<ContractCI[]>;
    getContractsByMemberId(memberId: string): Promise<ContractCI[]>;
    getContractsWithFilters(filters?: ContractsCIFilters, options?: { throwOnError?: boolean }): Promise<ContractCI[]>;
    getContractsStats(filters?: ContractsCIFilters): Promise<ContractsCIStats>;
    updateContract(id: string, data: Partial<Omit<ContractCI, 'id' | 'createdAt'>>): Promise<ContractCI | null>;
    deleteContract(id: string): Promise<void>;
}
