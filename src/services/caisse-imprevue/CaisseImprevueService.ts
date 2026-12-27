import { caisseImprevueFinalRefundEligibility, sumCINominalPaid } from '@/services/refunds/final-refund-policy'
import { summarizeCIPayments } from './paymentStats'
import { User, Admin, ContractCI, PaymentCI, VersementCI, SupportCI, SupportRepaymentCI, EarlyRefundCI, FinalRefundCI, CaisseImprevueDemand, CaisseImprevueDemandFilters, CaisseImprevueDemandStats } from "@/types/types";
import { getCaisseImprevueVersementDeletionBlocker } from '@/utils/payment-deletion-order'
import { assertContractUnlocked, isCaisseImprevueContractLocked } from '@/utils/contract-lock'
import { isOpenRefund } from '@/utils/refund-payout'
import { Document } from "@/domains/infrastructure/documents/entities/document.types";
import { ICaisseImprevueService, VersementFormData } from "./ICaisseImprevueService";
import { planVersementSpread } from "./versementSpread";
import { IMemberRepository } from "@/repositories/members/IMemberRepository";
import { SubscriptionCI } from "@/types/types";
import { ISubscriptionCIRepository } from "@/repositories/caisse-imprevu/ISubscriptionCIRepository";
import { IContractCIRepository, ContractsCIFilters, ContractsCIStats } from "@/repositories/caisse-imprevu/IContractCIRepository";
import { IAdminRepository } from "@/repositories/admins/IAdminRepository";
import { IDocumentRepository } from "@/domains/infrastructure/documents/repositories/IDocumentRepository";
import { IPaymentCIRepository } from "@/repositories/caisse-imprevu/IPaymentCIRepository";
import { ISupportCIRepository } from "@/repositories/caisse-imprevu/ISupportCIRepository";
import { IEarlyRefundCIRepository } from "@/repositories/caisse-imprevu/IEarlyRefundCIRepository";
import { ICaisseImprevueDemandRepository } from "@/repositories/caisse-imprevue/ICaisseImprevueDemandRepository";
import { ServiceFactory } from "@/factories/ServiceFactory";
import { NotificationService } from "@/services/notifications/NotificationService";
import { RepositoryFactory } from "@/factories/RepositoryFactory";

export class CaisseImprevueService implements ICaisseImprevueService {
    readonly name = "CaisseImprevueService"
    private notificationService: NotificationService

    private caisseImprevueDemandRepository: ICaisseImprevueDemandRepository

    constructor(
        private memberRepository: IMemberRepository,
        private subscriptionCIRepository: ISubscriptionCIRepository,
        private contractCIRepository: IContractCIRepository,
        private adminRepository: IAdminRepository,
        private documentRepository: IDocumentRepository,
        private paymentCIRepository: IPaymentCIRepository,
        private supportCIRepository: ISupportCIRepository,
        private earlyRefundCIRepository: IEarlyRefundCIRepository,
        caisseImprevueDemandRepository?: ICaisseImprevueDemandRepository,
        notificationService?: NotificationService,
        private readonly newVersementId?: () => string
    ) {
        this.memberRepository = memberRepository
        this.subscriptionCIRepository = subscriptionCIRepository
        this.contractCIRepository = contractCIRepository
        this.adminRepository = adminRepository
        this.documentRepository = documentRepository
        this.paymentCIRepository = paymentCIRepository
        this.supportCIRepository = supportCIRepository
        this.earlyRefundCIRepository = earlyRefundCIRepository
        this.caisseImprevueDemandRepository = caisseImprevueDemandRepository || RepositoryFactory.getCaisseImprevueDemandRepository()
        this.notificationService = notificationService ?? ServiceFactory.getNotificationService()
    }

    async searchMembers(searchQuery: string): Promise<User[]> {
        return await this.memberRepository.searchMembers(searchQuery)
    }

    async getAllSubscriptions(): Promise<SubscriptionCI[]> {
        return await this.subscriptionCIRepository.getAllSubscriptions()
    }

    async getActiveSubscriptions(): Promise<SubscriptionCI[]> {
        return await this.subscriptionCIRepository.getActiveSubscriptions()
    }

    async getSubscriptionById(id: string): Promise<SubscriptionCI | null> {
        return await this.subscriptionCIRepository.getSubscriptionById(id)
    }

    async createSubscription(data: Omit<SubscriptionCI, 'createdAt' | 'updatedAt'>): Promise<SubscriptionCI> {
        return await this.subscriptionCIRepository.createSubscription(data)
    }

    async updateSubscription(id: string, data: Partial<SubscriptionCI>): Promise<SubscriptionCI> {
        const result = await this.subscriptionCIRepository.updateSubscription(id, data)
        if (!result) {
            throw new Error(`Forfait avec l'ID ${id} introuvable`)
        }
        return result
    }

    async deleteSubscription(id: string): Promise<void> {
        return await this.subscriptionCIRepository.deleteSubscription(id)
    }

    async createContractCI(data: Omit<ContractCI, 'createdAt' | 'updatedAt'>): Promise<ContractCI> {
        const contract = await this.contractCIRepository.createContract(data)

        // Créer une notification de création de contrat
        try {
            const frequencyLabel = data.paymentFrequency === 'DAILY' ? 'journalier' : 'mensuel'
            await this.notificationService.createNotification({
                module: 'caisse_imprevue',
                entityId: contract.id,
                type: 'contract_created',
                title: 'Nouveau contrat créé',
                message: `Un nouveau contrat ${frequencyLabel} a été créé pour ${data.memberFirstName} ${data.memberLastName}`,
                metadata: {
                    contractId: contract.id,
                    paymentFrequency: data.paymentFrequency,
                    memberId: data.memberId,
                    memberFirstName: data.memberFirstName,
                    memberLastName: data.memberLastName,
                },
            })
        } catch {
            // Ne pas faire échouer la création du contrat si la notification échoue
        }

        return contract
    }

    async getContractCIById(id: string): Promise<ContractCI | null> {
        return await this.contractCIRepository.getContractById(id)
    }

    async getContractsCIByMemberId(memberId: string): Promise<ContractCI[]> {
        return await this.contractCIRepository.getContractsByMemberId(memberId)
    }

    async getAdminById(id: string): Promise<Admin | null> {
        return await this.adminRepository.getAdminById(id)
    }

    async getContractsCIPaginated(filters?: ContractsCIFilters): Promise<ContractCI[]> {
        return await this.contractCIRepository.getContractsWithFilters(filters)
    }

    async getContractsCIStats(filters?: ContractsCIFilters): Promise<ContractsCIStats> {
        return await this.contractCIRepository.getContractsStats(filters)
    }

    async uploadContractDocument(file: File, contractId: string, memberId: string, userId: string, onProgress?: (percent: number) => void): Promise<{ documentId: string; contract: ContractCI }> {
        const lockedContract = await this.contractCIRepository.getContractById(contractId)
        assertContractUnlocked(isCaisseImprevueContractLocked(lockedContract?.status))
        // 1. Upload du fichier vers Firebase Storage
        const { url, path, size } = await this.documentRepository.uploadDocumentFile(file, memberId, 'ADHESION_CI', onProgress)

        // 2. Créer l'enregistrement du document dans Firestore
        const documentData: Omit<Document, 'id' | 'createdAt' | 'updatedAt'> = {
            type: 'ADHESION_CI',
            format: 'pdf',
            libelle: `Contrat CI - ${memberId}`,
            path: path,
            url: url,
            size: size,
            memberId: memberId,
            contractId: contractId,
            createdBy: userId,
            updatedBy: userId,
        }

        const document = await this.documentRepository.createDocument(documentData)

        if (!document || !document.id) {
            throw new Error('Erreur lors de la création du document')
        }

        // 3. Mettre à jour le contrat avec l'ID du document
        const updatedContract = await this.contractCIRepository.updateContract(contractId, {
            contractStartId: document.id,
            updatedBy: userId,
        })

        if (!updatedContract) {
            throw new Error(`Contrat ${contractId} introuvable`)
        }

        return {
            documentId: document.id,
            contract: updatedContract
        }
    }

    async validateMemberSignedContract(contractId: string, adminId: string, file: File): Promise<ContractCI> {
        const contract = await this.contractCIRepository.getContractById(contractId)
        if (!contract) throw new Error('Contrat introuvable')
        if (!contract.memberSignedDocumentId) throw new Error('Aucun document membre à valider')

        const { url, path, size } = await this.documentRepository.uploadDocumentFile(file, contract.memberId, 'ADHESION_CI')

        const documentData: Omit<Document, 'id' | 'createdAt' | 'updatedAt'> = {
            type: 'ADHESION_CI' as const,
            format: 'pdf',
            libelle: `Contrat CI signé - ${contract.memberId}`,
            path,
            url,
            size,
            memberId: contract.memberId,
            contractId: contract.id,
            createdBy: adminId,
            updatedBy: adminId,
        }
        const document = await this.documentRepository.createDocument(documentData)
        if (!document?.id) throw new Error('Erreur lors de la création du document')

        const updated = await this.contractCIRepository.updateContract(contractId, {
            contractStartId: document.id,
            memberSignedStatus: 'VALIDATED',
            updatedBy: adminId,
        })
        if (!updated) throw new Error('Erreur mise à jour contrat')
        return updated
    }

    async rejectMemberSignedContract(contractId: string, adminId: string): Promise<ContractCI> {
        const updated = await this.contractCIRepository.updateContract(contractId, {
            memberSignedStatus: 'REJECTED',
            updatedBy: adminId,
        })
        if (!updated) throw new Error('Contrat introuvable')
        return updated
    }

    async uploadEmergencyContactImage(imageUrl: string, memberId: string, contractId: string): Promise<{ url: string; path: string }> {
        return await this.documentRepository.uploadImage(imageUrl, memberId, contractId, 'emergency-contact-document')
    }

    async getDocumentById(documentId: string): Promise<Document | null> {
        return await this.documentRepository.getDocumentById(documentId)
    }

    // ================== MÉTHODES DE PAIEMENT ==================

    async getPaymentsByContractId(contractId: string, monthIndexes?: number[]): Promise<PaymentCI[]> {
        return await this.paymentCIRepository.getPaymentsByContractId(contractId, monthIndexes)
    }

    async createVersement(
        contractId: string,
        monthIndex: number,
        versementData: VersementFormData,
        proofFile: File,
        userId: string
    ): Promise<PaymentCI> {
        try {
            // 1. Récupérer le contrat pour avoir les informations du membre
            const contract = await this.contractCIRepository.getContractById(contractId)
            if (!contract) {
                throw new Error(`Contrat ${contractId} introuvable`)
            }
            assertContractUnlocked(isCaisseImprevueContractLocked(contract.status))

            const idDate = new Date()
            const baseVersementId = this.newVersementId?.() ?? `v_${String(idDate.getDate()).padStart(2, '0')}${String(idDate.getMonth() + 1).padStart(2, '0')}${String(idDate.getFullYear()).slice(-2)}_${String(idDate.getHours()).padStart(2, '0')}${String(idDate.getMinutes()).padStart(2, '0')}`

            // 2. Vérifier s'il y a un support actif
            const activeSupport = await this.getActiveSupport(contractId)
            let supportRepaymentAmount = 0
            let supportRepaymentId: string | undefined = undefined

            // 2.a Contrôler que le contrat peut absorber le versement AVANT toute
            // écriture : le remboursement de support et l'upload de la preuve
            // sont irréversibles, il ne faut pas les déclencher pour échouer
            // ensuite sur un montant trop élevé.
            const existingPayments = await this.paymentCIRepository.getPaymentsByContractId(contractId)
            // L'identifiant (date à la minute) se répète pour deux versements saisis
            // la même minute : modifier ou supprimer l'un toucherait alors l'autre.
            const usedVersementIds = new Set(existingPayments.flatMap((p) => (p.versements ?? []).map((v) => v.id)))
            const isTaken = (id: string) => [...usedVersementIds].some((used) => used === id || used.startsWith(`${id}_`))
            let versementId = baseVersementId
            for (let suffix = 2; isTaken(versementId); suffix++) versementId = `${baseVersementId}-${suffix}`
            const supportDeduction =
                activeSupport && activeSupport.status === 'ACTIVE' && versementData.amount >= activeSupport.amountRemaining
                    ? activeSupport.amountRemaining
                    : 0
            const amountForMonths = versementData.amount - supportDeduction
            const plan = planVersementSpread({
                duration: contract.subscriptionCIDuration || 0,
                monthlyTarget: contract.subscriptionCIAmountPerMonth || 0,
                months: existingPayments.map((p) => ({
                    monthIndex: p.monthIndex,
                    targetAmount: p.targetAmount,
                    accumulatedAmount: p.accumulatedAmount,
                })),
                startMonthIndex: monthIndex,
                amount: amountForMonths,
            })

            if (plan.overflow > 0) {
                const maximum = plan.capacity + supportDeduction
                throw new Error(
                    `Montant trop élevé : ce contrat ne peut plus recevoir que ${maximum.toLocaleString('fr-FR')} FCFA ` +
                    `(${plan.overflow.toLocaleString('fr-FR')} FCFA en trop). Réduisez le montant du versement.`
                )
            }

            if (activeSupport && activeSupport.status === 'ACTIVE') {
                // BLOQUER LE VERSEMENT : Le support doit être remboursé intégralement AVANT tout nouveau versement
                if (versementData.amount < activeSupport.amountRemaining) {
                    throw new Error(
                        `Impossible d'effectuer un versement. Vous devez d'abord rembourser intégralement le support actif. ` +
                        `Montant restant à rembourser : ${activeSupport.amountRemaining.toLocaleString('fr-FR')} FCFA. ` +
                        `Veuillez verser au minimum ce montant pour rembourser le support.`
                    )
                }

                // Si le montant couvre ou dépasse le support restant
                supportRepaymentAmount = activeSupport.amountRemaining

                // Générer un ID pour le remboursement
                const now = new Date()
                const repaymentId = `rep_${now.getTime()}`
                supportRepaymentId = repaymentId

                // Créer l'objet de remboursement
                const repayment: Omit<SupportRepaymentCI, 'createdAt'> = {
                    id: repaymentId,
                    amount: supportRepaymentAmount,
                    date: versementData.date,
                    time: versementData.time,
                    monthIndex,
                    versementId,
                    createdBy: userId,
                }

                // Enregistrer le remboursement (cela marque aussi le support comme REPAID)
                await this.recordRepayment(contractId, activeSupport.id, monthIndex, repayment)

                // Déduire le montant du support du versement
                // Le montant restant après remboursement du support ira au versement mensuel
                versementData.amount = versementData.amount - supportRepaymentAmount
            }

            // 3. Upload de la preuve de paiement dans Firebase Storage
            const { url: proofUrl, path: proofPath } = await this.documentRepository.uploadDocumentFile(
                proofFile,
                contract.memberId,
                'PROOF_PAYMENT_CI'
            )

            // 4. Générer l'ID du versement
            const now = new Date()


            // 5. Écrire une tranche par mois concerné. Un versement qui tient dans
            // un seul mois produit une tranche unique, identique au comportement
            // d'avant ; au-delà, les tranches partagent `splitGroupId` pour qu'on
            // sache qu'elles proviennent d'une même saisie.
            const isSplit = plan.slices.length > 1
            const splitGroupId = isSplit ? `split_${versementId}` : undefined
            let firstPayment: PaymentCI | null = null

            for (const [index, slice] of plan.slices.entries()) {
                const versement: VersementCI = {
                    id: isSplit ? `${versementId}_${index + 1}` : versementId,
                    ...versementData,
                    amount: slice.amount,
                    proofUrl,
                    proofPath,
                    // Le remboursement de support est porté par la première
                    // tranche seulement : le répéter le compterait plusieurs fois.
                    supportRepaymentAmount: index === 0 ? supportRepaymentAmount : 0,
                    supportRepaymentId: index === 0 ? supportRepaymentId : undefined,
                    createdAt: now,
                    createdBy: userId,
                    ...(versementData.agentRecouvrementId && { agentRecouvrementId: versementData.agentRecouvrementId }),
                    ...(splitGroupId && { splitGroupId }),
                }

                // Créer le document du mois s'il n'existe pas encore : les mois
                // futurs n'en ont pas tant qu'aucun versement ne les touche.
                const existing = await this.paymentCIRepository.getPaymentByMonth(contractId, slice.monthIndex)
                if (!existing) {
                    const paymentData: Omit<PaymentCI, 'id' | 'createdAt' | 'updatedAt'> = {
                        contractId,
                        monthIndex: slice.monthIndex,
                        status: 'DUE',
                        targetAmount: contract.subscriptionCIAmountPerMonth,
                        accumulatedAmount: 0,
                        supportRepaymentAmount: 0,
                        versements: [],
                        createdBy: userId,
                        updatedBy: userId,
                    }
                    await this.paymentCIRepository.createPayment(contractId, paymentData)
                }

                const updated = await this.paymentCIRepository.addVersement(
                    contractId,
                    slice.monthIndex,
                    versement,
                    userId
                )
                if (index === 0) firstPayment = updated
            }

            if (!firstPayment) {
                throw new Error('Aucun mois à créditer pour ce versement')
            }

            // On renvoie le mois de saisie : c'est celui que l'écran affiche.
            return firstPayment
        } catch (error) {
            console.error('Erreur lors de la création du versement:', error)
            throw error
        }
    }

    /**
     * Met à jour un versement existant (date, heure, montant, mode, preuve optionnelle) avec motif de modification.
     */
    async updateVersement(
        contractId: string,
        monthIndex: number,
        versementId: string,
        versementData: VersementFormData,
        proofFile: File | undefined,
        modificationReason: string,
        userId: string
    ): Promise<PaymentCI> {
        const lockedContract = await this.contractCIRepository.getContractById(contractId)
        assertContractUnlocked(isCaisseImprevueContractLocked(lockedContract?.status))
        const payment = await this.paymentCIRepository.getPaymentByMonth(contractId, monthIndex)
        if (!payment) throw new Error('Paiement du mois non trouvé')
        const existing = payment.versements.find((v) => v.id === versementId)
        if (!existing) throw new Error('Versement non trouvé')

        let proofUrl = existing.proofUrl
        let proofPath = existing.proofPath
        if (proofFile) {
            const contract = await this.contractCIRepository.getContractById(contractId)
            if (!contract) throw new Error('Contrat non trouvé')
            const result = await this.documentRepository.uploadDocumentFile(
                proofFile,
                contract.memberId,
                'PROOF_PAYMENT_CI'
            )
            proofUrl = result.url
            proofPath = result.path
        }

        const updatedVersement: VersementCI = {
            id: existing.id,
            date: versementData.date,
            time: versementData.time,
            // Montant volontairement repris de l'existant : il engage la
            // comptabilité du contrat (cumul du mois, statut, totalMonthsPaid,
            // éligibilité au secours) et n'est donc pas rectifiable. Corriger
            // une erreur de saisie passe par la suppression puis la ressaisie du
            // versement. Le champ reçu est ignoré, y compris s'il est forcé.
            amount: existing.amount,
            mode: versementData.mode,
            ...(versementData.mode === 'airtel_money' || versementData.mode === 'mobicash'
                ? { withFees: versementData.withFees }
                : {}),
            ...(versementData.mode === 'other' && versementData.paymentMethodOther
                ? { paymentMethodOther: versementData.paymentMethodOther }
                : {}),
            proofUrl,
            proofPath,
            createdAt: existing.createdAt,
            createdBy: existing.createdBy,
            ...(existing.supportRepaymentAmount != null && { supportRepaymentAmount: existing.supportRepaymentAmount }),
            ...(existing.supportRepaymentId && { supportRepaymentId: existing.supportRepaymentId }),
            ...(versementData.agentRecouvrementId && { agentRecouvrementId: versementData.agentRecouvrementId }),
            ...(versementData.penalty != null && { penalty: versementData.penalty }),
            ...(versementData.daysLate != null && { daysLate: versementData.daysLate }),
        }

        const updatedPayment = await this.paymentCIRepository.updateVersement(
            contractId,
            monthIndex,
            versementId,
            updatedVersement,
            { modificationReason, updatedBy: userId }
        )
        if (!updatedPayment) throw new Error('Échec de la mise à jour du versement')
        return updatedPayment
    }

    /**
     * Supprime un versement (mauvaise date, erreur de saisie).
     * Autorisé uniquement si le contrat est ACTIVE. Interdit si FINISHED ou CANCELED.
     */
    async deleteVersement(contractId: string, monthIndex: number, versementId: string, userId: string): Promise<PaymentCI> {
        const contract = await this.contractCIRepository.getContractById(contractId)
        if (!contract) throw new Error('Contrat introuvable')
        if (contract.status !== 'ACTIVE') {
            throw new Error(
                'Impossible de supprimer un versement : le contrat est terminé ou résilié. ' +
                'Seuls les contrats actifs permettent de supprimer un versement.'
            )
        }

        const payment = await this.paymentCIRepository.getPaymentByMonth(contractId, monthIndex)
        if (!payment) throw new Error('Paiement du mois non trouvé')
        const versement = payment.versements?.find((v) => v.id === versementId)
        if (!versement) throw new Error('Versement non trouvé')
        // Comme au crédit spécial : le dernier versement d'abord, puis le précédent.
        const allPayments = await this.paymentCIRepository.getPaymentsByContractId(contractId)
        const orderBlocker = getCaisseImprevueVersementDeletionBlocker(allPayments, monthIndex, versementId)
        if (orderBlocker) throw new Error(orderBlocker)

        const updatedPayment = await this.paymentCIRepository.deleteVersement(contractId, monthIndex, versementId, userId)
        if (!updatedPayment) throw new Error('Échec de la suppression du versement')
        return updatedPayment
    }

    // ================== MÉTHODES DE GESTION DES SUPPORTS ==================

    /**
     * Demande un support financier pour un contrat
     */
    async requestSupport(contractId: string, amount: number, adminId: string, documentFile: File): Promise<SupportCI> {
        try {
            // 1. Récupérer le contrat et les paiements
            const contract = await this.contractCIRepository.getContractById(contractId)
            if (!contract) {
                throw new Error('Contrat non trouvé')
            }
            assertContractUnlocked(isCaisseImprevueContractLocked(contract.status))

            // 2. Vérifier l'éligibilité
            const isEligible = await this.checkEligibilityForSupport(contractId)
            if (!isEligible) {
                throw new Error('Ce contrat n\'est pas éligible pour un support')
            }

            // 3. Valider le montant
            if (amount < contract.subscriptionCISupportMin || amount > contract.subscriptionCISupportMax) {
                throw new Error(`Le montant doit être entre ${contract.subscriptionCISupportMin} et ${contract.subscriptionCISupportMax} FCFA`)
            }

            // 4. Téléverser le document PDF dans Firebase Storage
            const { url: documentUrl, path: documentPath, size } = await this.documentRepository.uploadDocumentFile(
                documentFile,
                contract.memberId,
                'SUPPORT_CI'
            )

            // 5. Créer l'enregistrement du document dans Firestore
            const documentData: Omit<Document, 'id' | 'createdAt' | 'updatedAt'> = {
                type: 'SUPPORT_CI',
                format: 'pdf',
                libelle: `Demande de support - ${contract.memberFirstName} ${contract.memberLastName} - Contrat ${contractId}`,
                path: documentPath,
                url: documentUrl,
                size: size,
                memberId: contract.memberId,
                contractId: contractId,
                createdBy: adminId,
                updatedBy: adminId,
            }

            const document = await this.documentRepository.createDocument(documentData)
            if (!document || !document.id) {
                throw new Error('Erreur lors de la création du document')
            }

            // 6. Récupérer les 3 derniers mois payés
            const payments = await this.paymentCIRepository.getPaymentsByContractId(contractId)
            const paidPayments = payments
                .filter(p => p.status === 'PAID')
                .sort((a, b) => a.monthIndex - b.monthIndex)
                .slice(-3)

            // 7. Calculer les déductions des 3 derniers mois
            const deductions: { monthIndex: number; amount: number }[] = []
            let remainingToDeduct = amount

            for (const payment of paidPayments.reverse()) {
                const amountPaid = payment.accumulatedAmount
                const deduction = Math.min(remainingToDeduct, amountPaid)

                deductions.push({
                    monthIndex: payment.monthIndex,
                    amount: deduction,
                })

                remainingToDeduct -= deduction

                if (remainingToDeduct <= 0) break
            }

            // 8. Créer le support avec les informations du document
            const now = new Date()
            const supportData: Omit<SupportCI, 'id' | 'createdAt' | 'updatedAt'> = {
                contractId,
                amount,
                status: 'ACTIVE',
                documentId: document.id,
                documentUrl: documentUrl,
                documentPath: documentPath,
                amountRepaid: 0,
                amountRemaining: amount,
                deductions,
                repayments: [],
                requestedAt: now,
                approvedAt: now,
                approvedBy: adminId,
                createdBy: adminId,
                updatedBy: adminId,
            }

            const support = await this.supportCIRepository.createSupport(contractId, supportData)

            // Notification pour les admins : demande de support créée
            try {
                await this.notificationService.createNotification({
                    module: 'caisse_imprevue',
                    entityId: contractId,
                    type: 'reminder',
                    title: 'Demande de support créée',
                    message: `Une demande de support de ${amount.toLocaleString('fr-FR')} FCFA a été créée pour le contrat de ${contract.memberFirstName} ${contract.memberLastName}.`,
                    metadata: {
                        contractId,
                        supportId: support.id,
                        memberId: contract.memberId,
                        amount,
                        documentId: document.id,
                    },
                });
            } catch {
                // Erreur lors de la création de la notification de support - continue sans
            }

            return support
        } catch (error) {
            console.error('Erreur lors de la demande de support:', error)
            throw error
        }
    }

    /**
     * Valide le document signé soumis par le membre → status ACTIVE
     */
    async validateMemberSupport(contractId: string, supportId: string, adminId: string, file: File): Promise<void> {
        const { url } = await this.documentRepository.uploadDocumentFile(file, contractId, 'SUPPORT_CI_ADMIN')
        await this.supportCIRepository.validateMemberSupport(contractId, supportId, adminId, url)
    }

    /**
     * Rejette le document signé soumis par le membre → status REJECTED
     */
    async rejectMemberSupport(contractId: string, supportId: string, adminId: string, rejectionReason: string): Promise<void> {
        await this.supportCIRepository.rejectMemberSupport(contractId, supportId, adminId, rejectionReason)
    }

    /**
     * Récupère le support actif d'un contrat
     */
    async getActiveSupport(contractId: string): Promise<SupportCI | null> {
        return await this.supportCIRepository.getActiveSupportByContractId(contractId)
    }

    /**
     * Récupère le support actif OU en attente de validation admin
     */
    async getActiveSupportOrPending(contractId: string): Promise<SupportCI | null> {
        const supports = await this.supportCIRepository.getSupportHistory(contractId)
        return supports.find(s => s.status === 'ACTIVE' || s.status === 'PENDING_ADMIN') ?? null
    }

    /**
     * Récupère l'historique complet des supports d'un contrat
     */
    async getSupportHistory(contractId: string): Promise<SupportCI[]> {
        return await this.supportCIRepository.getSupportHistory(contractId)
    }

    /**
     * Calcule la répartition d'un paiement entre remboursement de support et versement mensuel
     */
    async calculateRepayment(
        contractId: string,
        paymentAmount: number
    ): Promise<{ supportRepayment: number; remainingForMonth: number }> {
        const activeSupport = await this.getActiveSupport(contractId)

        if (!activeSupport || activeSupport.status !== 'ACTIVE') {
            return {
                supportRepayment: 0,
                remainingForMonth: paymentAmount,
            }
        }

        // Le remboursement du support est prioritaire
        const supportRepayment = Math.min(paymentAmount, activeSupport.amountRemaining)
        const remainingForMonth = paymentAmount - supportRepayment

        return {
            supportRepayment,
            remainingForMonth,
        }
    }

    /**
     * Enregistre un remboursement de support
     */
    async recordRepayment(
        contractId: string,
        supportId: string,
        monthIndex: number,
        repayment: Omit<SupportRepaymentCI, 'createdAt' | 'createdBy'>
    ): Promise<void> {
        try {
            // 1. Récupérer le support
            const support = await this.supportCIRepository.getSupportById(contractId, supportId)
            if (!support) {
                throw new Error('Support non trouvé')
            }

            // 2. Ajouter le remboursement
            const repaymentWithCreatedBy: Omit<SupportRepaymentCI, 'createdAt'> = {
                ...repayment,
                createdBy: repayment.id, // Temporaire, sera remplacé par l'ID de l'admin
            }

            await this.supportCIRepository.addRepayment(contractId, supportId, repaymentWithCreatedBy)

            // 3. Mettre à jour les montants
            const newAmountRepaid = support.amountRepaid + repayment.amount
            const newAmountRemaining = support.amountRemaining - repayment.amount

            await this.supportCIRepository.updateSupportAmounts(
                contractId,
                supportId,
                newAmountRepaid,
                newAmountRemaining
            )

            // 4. Si entièrement remboursé, mettre à jour le statut
            if (newAmountRemaining <= 0) {
                await this.supportCIRepository.updateSupportStatus(contractId, supportId, 'REPAID', new Date())

                // Notification si le support est entièrement remboursé
                try {
                    const contract = await this.contractCIRepository.getContractById(contractId);
                    if (contract) {
                        await this.notificationService.createNotification({
                            module: 'caisse_imprevue',
                            entityId: contractId,
                            type: 'reminder',
                            title: 'Support entièrement remboursé',
                            message: `Le support de ${support.amount.toLocaleString('fr-FR')} FCFA pour le contrat de ${contract.memberFirstName} ${contract.memberLastName} a été entièrement remboursé.`,
                            metadata: {
                                contractId,
                                supportId,
                                memberId: contract.memberId,
                                totalAmount: support.amount,
                            },
                        });
                    }
                } catch {
                    // Erreur lors de la création de la notification de remboursement complet - continue sans
                }
            }
        } catch (error) {
            console.error('Erreur lors de l\'enregistrement du remboursement:', error)
            throw error
        }
    }

    /**
     * Vérifie si un contrat est éligible pour un support
     */
    async checkEligibilityForSupport(contractId: string): Promise<boolean> {
        try {
            // 1. Récupérer le contrat
            const contract = await this.contractCIRepository.getContractById(contractId)
            if (!contract) {
                return false
            }

            // 2. Vérifier qu'il n'y a pas de support actif
            const activeSupport = await this.getActiveSupport(contractId)
            if (activeSupport && activeSupport.status === 'ACTIVE') {
                return false
            }

            // 3. Vérifier qu'au moins 3 mois sont payés
            const payments = await this.paymentCIRepository.getPaymentsByContractId(contractId)
            const paidMonths = payments.filter(p => p.status === 'PAID').length

            return paidMonths >= 3
        } catch (error) {
            console.error('Erreur lors de la vérification de l\'éligibilité:', error)
            return false
        }
    }

    /**
     * Calcule les statistiques de paiement d'un contrat
     * - totalAmountPaid: somme des accumulatedAmount des paiements (montant total versé)
     * - paymentCount: nombre de documents dans la collection payments
     * - supportCount: nombre total d'aides reçues
     */
    async getContractPaymentStats(contractId: string): Promise<{ totalAmountPaid: number; paymentCount: number; paidMonthsCount: number; supportCount: number }> {
        try {
            const [payments, supports] = await Promise.all([
                this.paymentCIRepository.getPaymentsByContractId(contractId),
                this.getSupportHistory(contractId),
            ])
            return summarizeCIPayments(payments, supports.length)
        } catch (error) {
            console.error('Erreur lors du calcul des statistiques de paiement:', error)
            return { totalAmountPaid: 0, paymentCount: 0, paidMonthsCount: 0, supportCount: 0 }
        }
    }

    // ================== MÉTHODES DE RETRAIT ANTICIPÉ ==================

    /**
     * Demande un retrait anticipé CI
     * Cette méthode gère tout le processus en une seule étape :
     * - Validation du contrat et des paiements
     * - Upload de la preuve du retrait
     * - Upload du document PDF signé
     * - Création du document dans la collection documents
     * - Création de la demande de retrait anticipé
     */
    async requestEarlyRefundCI(
        contractId: string,
        data: {
            reason: string
            withdrawalDate: string
            withdrawalTime: string
            withdrawalAmount: number
            withdrawalMode: 'cash' | 'bank_transfer' | 'airtel_money' | 'mobicash' | 'other'
            withFees?: boolean
            paymentMethodOther?: string
            withdrawalProof: File
            documentPdf: File
            userId: string
        }
    ): Promise<EarlyRefundCI> {
        try {
            // 1. Validation du contrat
            const contract = await this.contractCIRepository.getContractById(contractId)
            if (!contract) {
                throw new Error('Contrat introuvable')
            }
            if (contract.status !== 'ACTIVE') {
                throw new Error('Le contrat doit être actif pour effectuer un retrait anticipé')
            }

            // 2. Vérifier les paiements (au moins 1 versement effectué)
            const payments = await this.paymentCIRepository.getPaymentsByContractId(contractId)
            const paidCount = payments.filter(p => p.status === 'PAID').length
            if (paidCount < 1) {
                throw new Error('Retrait anticipé indisponible : aucun versement effectué')
            }

            // 3. Vérifier qu'aucune demande active n'existe
            const existingRefunds = await this.earlyRefundCIRepository.getEarlyRefundsByContractId(contractId)
            // Une demande refusée ou archivée ne bloque plus une nouvelle demande.
            const hasActiveEarly = existingRefunds.some(isOpenRefund)
            if (hasActiveEarly) {
                throw new Error('Une demande de retrait anticipé est déjà en cours pour ce contrat')
            }

            // 4. Calculer le montant nominal (somme des accumulatedAmount des paiements)
            const totalAmountPaid = sumCINominalPaid(payments)
            const withdrawalAmount = Math.round(Number(data.withdrawalAmount))
            if (!Number.isFinite(withdrawalAmount) || withdrawalAmount <= 0 || withdrawalAmount > totalAmountPaid) {
                throw new Error(`Le montant du retrait doit être compris entre 1 et ${totalAmountPaid.toLocaleString('fr-FR')} FCFA (total versé).`)
            }

            // 5. Calculer le montant bonus (pour l'instant à 0, peut être implémenté selon les règles métier)
            const amountBonus = 0

            // 5.b Récupérer le nom lisible de l'administrateur
            let adminName = data.userId
            try {
                const admin = await this.adminRepository.getAdminById(data.userId)
                if (admin) {
                    const fullName = `${admin.firstName || ''} ${admin.lastName || ''}`.trim()
                    adminName = fullName || data.userId
                }
            } catch {
                // Garder l'ID si le profil admin est introuvable
            }

            // 6. Upload de la preuve du retrait (image ou PDF)
            const { url: proofUrl, path: proofPath } = await this.documentRepository.uploadDocumentFile(
                data.withdrawalProof,
                contract.memberId,
                'PROOF_EARLY_REFUND_CI'
            )

            // 7. Upload du document PDF signé et création dans la collection documents
            const { url: documentUrl, path: documentPath, size } = await this.documentRepository.uploadDocumentFile(
                data.documentPdf,
                contract.memberId,
                'EARLY_REFUND_DOCUMENT_CI'
            )

            // 8. Créer l'enregistrement du document dans Firestore
            const documentData: Omit<Document, 'id' | 'createdAt' | 'updatedAt'> = {
                type: 'EARLY_REFUND_CI',
                format: 'pdf',
                libelle: `Document de retrait anticipé - ${contract.memberFirstName} ${contract.memberLastName} - Contrat ${contractId}`,
                path: documentPath,
                url: documentUrl,
                size: size,
                memberId: contract.memberId,
                contractId: contractId,
                createdBy: data.userId,
                updatedBy: data.userId,
            }

            const document = await this.documentRepository.createDocument(documentData)
            if (!document || !document.id) {
                throw new Error('Erreur lors de la création du document')
            }

            // 9. Créer la demande de retrait anticipé
            const requestedWithdrawalDate = new Date(data.withdrawalDate)
            const approvedAt = new Date()
            const payoutDueAt = new Date(approvedAt.getTime() + 30 * 24 * 60 * 60 * 1000)

            const earlyRefundData: Omit<EarlyRefundCI, 'id' | 'createdAt' | 'updatedAt'> = {
                contractId,
                type: 'EARLY',
                reason: data.reason,
                // Ces deux champs décrivent la demande enregistrée. Les champs
                // withdrawalDate/withdrawalTime sont réservés à la remise réelle.
                requestedWithdrawalDate,
                requestedWithdrawalTime: data.withdrawalTime,
                withdrawalAmount,
                withdrawalMode: data.withdrawalMode,
                ...(data.withdrawalMode === 'airtel_money' || data.withdrawalMode === 'mobicash'
                    ? { withFees: data.withFees }
                    : {}),
                ...(data.withdrawalMode === 'other' && data.paymentMethodOther?.trim()
                    ? { paymentMethodOther: data.paymentMethodOther.trim() }
                    : {}),
                proofUrl,
                proofPath,
                documentId: document.id,
                amountNominal: totalAmountPaid,
                amountBonus,
                status: 'APPROVED',
                approvedAt,
                approvedBy: data.userId,
                approvedByName: adminName,
                payoutDueAt,
                deadlineAt: payoutDueAt,
                createdBy: data.userId,
                updatedBy: data.userId,
                createdByName: adminName,
                updatedByName: adminName,
            }

            const earlyRefund = await this.earlyRefundCIRepository.createEarlyRefund(contractId, earlyRefundData)

            // 10. L'approbation arrête les versements. Le remboursement reste
            // non payé jusqu'à la confirmation séparée de la remise d'argent.
            const updatedContract = await this.contractCIRepository.updateContract(contractId, {
                earlyRefundDocumentId: document.id,
                status: 'CANCELED', // Résilier le contrat lors d'un retrait anticipé
                updatedBy: data.userId,
            })

            // Créer une notification de résiliation de contrat
            if (updatedContract) {
                try {
                    const frequencyLabel = updatedContract.paymentFrequency === 'DAILY' ? 'journalier' : 'mensuel'
                    await this.notificationService.createNotification({
                        module: 'caisse_imprevue',
                        entityId: contractId,
                        type: 'contract_canceled',
                        title: 'Contrat résilié',
                        message: `Le contrat ${contractId} de ${updatedContract.memberFirstName} ${updatedContract.memberLastName} (${frequencyLabel}) a été résilié`,
                        metadata: {
                            contractId,
                            paymentFrequency: updatedContract.paymentFrequency,
                            memberId: updatedContract.memberId,
                            memberFirstName: updatedContract.memberFirstName,
                            memberLastName: updatedContract.memberLastName,
                            reason: 'Retrait anticipé',
                        },
                    })
                } catch {
                    // Erreur lors de la création de la notification - continue sans
                }
            }

            return earlyRefund
        } catch (error) {
            console.error('Erreur lors de la demande de retrait anticipé:', error)
            throw error
        }
    }

    /**
     * Refuse une demande de remboursement CI tant que les fonds n'ont pas été
     * remis. Un retrait anticipé enregistré par l'administration avait résilié
     * le contrat : le refus le remet en cours, sinon le contrat resterait
     * résilié sans remboursement et sans nouvelle demande possible.
     */
    async rejectRefundCI(
        contractId: string,
        refundId: string,
        data: { reason: string; userId: string }
    ): Promise<void> {
        const reason = data.reason?.trim()
        if (!reason) throw new Error('Le motif est obligatoire')
        const [contract, refund] = await Promise.all([
            this.contractCIRepository.getContractById(contractId),
            this.earlyRefundCIRepository.getEarlyRefundById(contractId, refundId),
        ])
        if (!contract) throw new Error('Contrat introuvable')
        if (!refund) throw new Error('Demande introuvable')
        if (refund.status !== 'PENDING' && refund.status !== 'APPROVED') {
            throw new Error('Seules les demandes en attente ou approuvées peuvent être refusées')
        }
        let adminName = data.userId
        try {
            const admin = await this.adminRepository.getAdminById(data.userId)
            if (admin) adminName = `${admin.firstName || ''} ${admin.lastName || ''}`.trim() || data.userId
        } catch {
            // Garder l'identifiant si le profil admin est introuvable
        }
        const updated = await this.earlyRefundCIRepository.updateEarlyRefund(contractId, refundId, {
            status: 'REJECTED',
            rejectedAt: new Date(),
            rejectedBy: data.userId,
            rejectedByName: adminName,
            rejectionReason: reason,
            updatedBy: data.userId,
        } as Partial<EarlyRefundCI>)
        if (!updated) throw new Error('Le refus n’a pas pu être enregistré')

        const resiliatedByThisRefund =
            (refund as { type?: string }).type !== 'FINAL' &&
            contract.status === 'CANCELED' &&
            (!contract.earlyRefundDocumentId || contract.earlyRefundDocumentId === refund.documentId)
        if (resiliatedByThisRefund) {
            const restored = await this.contractCIRepository.updateContract(contractId, {
                status: 'ACTIVE',
                earlyRefundDocumentId: null as unknown as undefined,
                updatedBy: data.userId,
            })
            if (!restored) throw new Error('Le contrat n’a pas pu être remis en cours')
        }
    }

    /**
     * Crée une demande de remboursement final CI
     */
    async requestFinalRefundCI(
        contractId: string,
        data: {
            reason: string
            withdrawalDate: string
            withdrawalTime: string
            withdrawalMode: 'cash' | 'bank_transfer' | 'airtel_money' | 'mobicash'
            withdrawalProof: File
            documentPdf: File
            userId: string
        }
    ): Promise<FinalRefundCI> {
        try {
            // 1. Validation du contrat
            const contract = await this.contractCIRepository.getContractById(contractId)
            if (!contract) {
                throw new Error('Contrat introuvable')
            }
            if (contract.status !== 'ACTIVE') {
                throw new Error('Le contrat doit être actif pour effectuer un remboursement final')
            }

            const payments = await this.paymentCIRepository.getPaymentsByContractId(contractId)
            const eligibility = caisseImprevueFinalRefundEligibility(contract, payments)
            if (!eligibility.eligible) {
                throw new Error(eligibility.totalPaid <= 0 ? 'Aucune cotisation à rembourser pour ce contrat' : 'Le remboursement final est disponible au terme du contrat ou lorsque toutes les échéances sont payées')
            }

            // 3. Vérifier qu'aucune demande de remboursement final n'existe déjà
            const existingRefunds = await this.earlyRefundCIRepository.getEarlyRefundsByContractId(contractId)
            const hasActiveFinal = existingRefunds.some(
                (r: any) => r.type === 'FINAL' && isOpenRefund(r)
            )
            if (hasActiveFinal || existingRefunds.some(refund => ['PENDING', 'APPROVED', 'PAID'].includes(refund.status))) {
                throw new Error('Une demande de remboursement final est déjà en cours pour ce contrat')
            }

            const admin = await this.adminRepository.getAdminById(data.userId)
            const adminName = admin ? `${admin.firstName} ${admin.lastName}` : data.userId

            // 4. Calculer le montant total versé (non modifiable)
            const totalAmountPaid = sumCINominalPaid(payments)

            // 5. Calculer le montant bonus (pour l'instant à 0, peut être implémenté selon les règles métier)
            const amountBonus = 0

            // 6. Upload de la preuve du retrait (image uniquement)
            const { url: proofUrl, path: proofPath } = await this.documentRepository.uploadDocumentFile(
                data.withdrawalProof,
                contract.memberId,
                'PROOF_FINAL_REFUND_CI'
            )

            // 7. Upload du document PDF signé et création dans la collection documents
            const { url: documentUrl, path: documentPath, size } = await this.documentRepository.uploadDocumentFile(
                data.documentPdf,
                contract.memberId,
                'FINAL_REFUND_DOCUMENT_CI'
            )

            // 8. Créer l'enregistrement du document dans Firestore
            const documentData: Omit<Document, 'id' | 'createdAt' | 'updatedAt'> = {
                type: 'FINAL_REFUND_CI',
                format: 'pdf',
                libelle: `Document de remboursement final - ${contract.memberFirstName} ${contract.memberLastName} - Contrat ${contractId}`,
                path: documentPath,
                url: documentUrl,
                size: size,
                memberId: contract.memberId,
                contractId: contractId,
                createdBy: data.userId,
                updatedBy: data.userId,
            }

            const document = await this.documentRepository.createDocument(documentData)
            if (!document || !document.id) {
                throw new Error('Erreur lors de la création du document')
            }

            // 9. Créer la demande de remboursement final
            const withdrawalDate = new Date(data.withdrawalDate)
            const withdrawalRecordedAt = new Date(`${data.withdrawalDate}T${data.withdrawalTime}:00`)
            const deadlineAt = eligibility.endAt ?? new Date()

            const finalRefundData: Omit<FinalRefundCI, 'id' | 'createdAt' | 'updatedAt'> = {
                contractId,
                type: 'FINAL',
                reason: data.reason,
                withdrawalDate,
                withdrawalTime: data.withdrawalTime,
                withdrawalAmount: totalAmountPaid, // Montant non modifiable, égal au total versé
                withdrawalMode: data.withdrawalMode,
                proofUrl,
                proofPath,
                documentId: document.id,
                amountNominal: totalAmountPaid,
                amountBonus,
                status: 'PAID',
                deadlineAt,
                createdBy: data.userId,
                updatedBy: data.userId,
                createdByName: adminName,
                updatedByName: adminName,
                paidBy: data.userId,
                paidByName: adminName,
                paidAt: Number.isNaN(withdrawalRecordedAt.getTime()) ? withdrawalDate : withdrawalRecordedAt,
                paidAtTime: data.withdrawalTime,
                paymentProofUrl: proofUrl,
                paymentProofPath: proofPath,
            }

            // Utiliser le repository pour créer le remboursement final (il accepte le type dans les données)
            const createdRefund = await this.earlyRefundCIRepository.createEarlyRefund(contractId, finalRefundData as any)

            // 10. Mettre à jour le contrat pour référencer le document et terminer le contrat
            const updatedContract = await this.contractCIRepository.updateContract(contractId, {
                finalRefundDocumentId: document.id,
                status: 'FINISHED', // Terminer le contrat lors d'un remboursement final
                updatedBy: data.userId,
            })

            // Créer une notification de terminaison de contrat
            if (updatedContract) {
                try {
                    const frequencyLabel = updatedContract.paymentFrequency === 'DAILY' ? 'journalier' : 'mensuel'
                    await this.notificationService.createNotification({
                        module: 'caisse_imprevue',
                        entityId: contractId,
                        type: 'contract_finished',
                        title: 'Contrat terminé',
                        message: `Le contrat ${contractId} de ${updatedContract.memberFirstName} ${updatedContract.memberLastName} (${frequencyLabel}) est terminé`,
                        metadata: {
                            contractId,
                            paymentFrequency: updatedContract.paymentFrequency,
                            memberId: updatedContract.memberId,
                            memberFirstName: updatedContract.memberFirstName,
                            memberLastName: updatedContract.memberLastName,
                            reason: 'Remboursement final',
                        },
                    })
                } catch {
                    // Erreur lors de la création de la notification - continue sans
                }
            }

            // Convertir le résultat en FinalRefundCI
            return {
                ...createdRefund,
                type: 'FINAL' as const,
            } as FinalRefundCI
        } catch (error) {
            console.error('Erreur lors de la demande de remboursement final:', error)
            throw error
        }
    }

    // ==================== DEMANDES ====================

    async createDemand(data: Omit<CaisseImprevueDemand, 'id' | 'createdAt' | 'updatedAt'>, adminId: string): Promise<CaisseImprevueDemand> {
        // Générer l'ID au format: MK_DEMANDE_CI_{matricule}_{date}_{heure}
        let matriculeFormatted = "0000";
        let memberName = "Membre inconnu";

        if (data.memberId) {
            const member = await this.memberRepository.getMemberById(data.memberId);
            if (member && member.matricule) {
                const matriculePart = member.matricule.split('.')[0] || member.matricule.replace(/[^0-9]/g, '').slice(0, 4);
                matriculeFormatted = matriculePart.padStart(4, '0');
                memberName = `${member.firstName || ''} ${member.lastName || ''}`.trim();
            }
        }

        const now = new Date();
        const day = String(now.getDate()).padStart(2, '0');
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const year = String(now.getFullYear()).slice(-2);
        const dateFormatted = `${day}${month}${year}`;

        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        const timeFormatted = `${hours}${minutes}`;

        const customId = `MK_DEMANDE_CI_${matriculeFormatted}_${dateFormatted}_${timeFormatted}`;

        const demandData = {
            ...data,
            status: 'PENDING' as const,
            createdBy: adminId,
        };

        const demand = await this.caisseImprevueDemandRepository.createDemand(demandData, customId);

        // Notification pour tous les admins
        try {
            await this.notificationService.createNotification({
                module: 'caisse_imprevue',
                entityId: demand.id,
                type: 'caisse_imprevue_demand_created',
                title: 'Nouvelle demande de contrat Caisse Imprévue',
                message: `Une nouvelle demande a été créée par ${adminId} pour ${memberName}`,
                metadata: {
                    demandId: demand.id,
                    memberId: data.memberId,
                    subscriptionCIID: data.subscriptionCIID,
                    paymentFrequency: data.paymentFrequency,
                    desiredDate: data.desiredDate,
                    createdBy: adminId,
                },
            });
        } catch {
            // Erreur lors de la création de la notification - continue sans
        }

        return demand;
    }

    async getDemandById(id: string): Promise<CaisseImprevueDemand | null> {
        return await this.caisseImprevueDemandRepository.getDemandById(id);
    }

    async getDemandsWithFilters(filters?: CaisseImprevueDemandFilters): Promise<CaisseImprevueDemand[]> {
        return await this.caisseImprevueDemandRepository.getDemandsWithFilters(filters);
    }

    async getDemandsStats(filters?: CaisseImprevueDemandFilters): Promise<CaisseImprevueDemandStats> {
        return await this.caisseImprevueDemandRepository.getDemandsStats(filters);
    }

    async approveDemand(demandId: string, adminId: string, reason: string): Promise<CaisseImprevueDemand | null> {
        // Récupérer le nom de l'admin
        const admin = await this.adminRepository.getAdminById(adminId);
        const adminName = admin ? `${admin.firstName || ''} ${admin.lastName || ''}`.trim() : adminId;

        const demand = await this.caisseImprevueDemandRepository.updateDemandStatus(
            demandId,
            'APPROVED',
            { adminId, adminName, reason, decisionMadeAt: new Date() },
            undefined
        );

        if (demand) {
            // Récupérer le nom du membre
            let memberName = "Membre inconnu";
            if (demand.memberId) {
                const member = await this.memberRepository.getMemberById(demand.memberId);
                if (member) {
                    memberName = `${member.firstName || ''} ${member.lastName || ''}`.trim();
                }
            }

            // Notification
            try {
                await this.notificationService.createNotification({
                    module: 'caisse_imprevue',
                    entityId: demand.id,
                    type: 'caisse_imprevue_demand_approved',
                    title: 'Demande Caisse Imprévue acceptée',
                    message: `La demande ${demand.id} de ${memberName} a été acceptée par ${adminName}.`,
                    metadata: {
                        demandId: demand.id,
                        decisionMadeBy: adminId,
                        decisionMadeByName: adminName,
                        decisionReason: reason,
                        decisionMadeAt: demand.decisionMadeAt?.toISOString(),
                        memberId: demand.memberId,
                    },
                });

                // Notification membre
                if (demand.memberId) {
                    void this.notificationService.notifyMember({
                        recipientId: demand.memberId,
                        module: 'caisse_imprevue',
                        entityId: demand.id,
                        type: 'caisse_imprevue_demand_approved',
                        title: 'Demande de Caisse Imprévue acceptée',
                        message: `Votre demande de contrat Caisse Imprévue a été acceptée. Raison : ${reason}`,
                        metadata: { demandId: demand.id, decisionReason: reason },
                    });
                }
            } catch (error) {
                console.error('Erreur lors de la création de la notification:', error);
            }
        }

        return demand;
    }

    async rejectDemand(demandId: string, adminId: string, reason: string): Promise<CaisseImprevueDemand | null> {
        // Récupérer le nom de l'admin
        // Une demande acceptée ou déjà convertie en contrat ne se refuse plus.
        const current = await this.getDemandById(demandId);
        if (!current) {
            throw new Error('Demande introuvable');
        }
        if (current.status !== 'PENDING') {
            throw new Error('Seules les demandes en attente peuvent être refusées');
        }
        const admin = await this.adminRepository.getAdminById(adminId);
        const adminName = admin ? `${admin.firstName || ''} ${admin.lastName || ''}`.trim() : adminId;

        const demand = await this.caisseImprevueDemandRepository.updateDemandStatus(
            demandId,
            'REJECTED',
            { adminId, adminName, reason, decisionMadeAt: new Date() },
            undefined
        );

        if (demand) {
            // Récupérer le nom du membre
            let memberName = "Membre inconnu";
            if (demand.memberId) {
                const member = await this.memberRepository.getMemberById(demand.memberId);
                if (member) {
                    memberName = `${member.firstName || ''} ${member.lastName || ''}`.trim();
                }
            }

            // Notification
            try {
                await this.notificationService.createNotification({
                    module: 'caisse_imprevue',
                    entityId: demand.id,
                    type: 'caisse_imprevue_demand_rejected',
                    title: 'Demande Caisse Imprévue refusée',
                    message: `La demande ${demand.id} de ${memberName} a été refusée par ${adminName}. Raison : ${reason}`,
                    metadata: {
                        demandId: demand.id,
                        decisionMadeBy: adminId,
                        decisionMadeByName: adminName,
                        decisionReason: reason,
                        decisionMadeAt: demand.decisionMadeAt?.toISOString(),
                        memberId: demand.memberId,
                    },
                });

                // Notification membre
                if (demand.memberId) {
                    void this.notificationService.notifyMember({
                        recipientId: demand.memberId,
                        module: 'caisse_imprevue',
                        entityId: demand.id,
                        type: 'caisse_imprevue_demand_rejected',
                        title: 'Demande de Caisse Imprévue refusée',
                        message: `Votre demande de contrat Caisse Imprévue a été refusée. Raison : ${reason}`,
                        metadata: { demandId: demand.id, decisionReason: reason },
                    });
                }
            } catch (error) {
                console.error('Erreur lors de la création de la notification:', error);
            }
        }

        return demand;
    }

    async reopenDemand(demandId: string, adminId: string, reason: string): Promise<CaisseImprevueDemand | null> {
        // Récupérer le nom de l'admin
        const admin = await this.adminRepository.getAdminById(adminId);
        const adminName = admin ? `${admin.firstName || ''} ${admin.lastName || ''}`.trim() : adminId;

        const demand = await this.caisseImprevueDemandRepository.updateDemandStatus(
            demandId,
            'PENDING',
            undefined,
            { adminId, adminName, reason, reopenedAt: new Date() }
        );

        if (demand) {
            // Notification
            try {
                await this.notificationService.createNotification({
                    module: 'caisse_imprevue',
                    entityId: demand.id,
                    type: 'caisse_imprevue_demand_reopened',
                    title: 'Demande réouverte',
                    message: `La demande de contrat Caisse Imprévue a été réouverte. Motif : ${reason}`,
                    metadata: {
                        demandId: demand.id,
                        reopenedBy: adminId,
                        reopenedByName: adminName,
                        reopenReason: reason,
                        reopenedAt: demand.reopenedAt?.toISOString(),
                        memberId: demand.memberId,
                    },
                });
            } catch (error) {
                console.error('Erreur lors de la création de la notification:', error);
            }
        }

        return demand;
    }

    async convertDemandToContract(demandId: string, adminId: string, contractData?: Partial<ContractCI>): Promise<{ demand: CaisseImprevueDemand; contract: ContractCI } | null> {
        const demand = await this.getDemandById(demandId);
        if (!demand || demand.status !== 'APPROVED') {
            throw new Error('La demande doit être acceptée pour être convertie en contrat');
        }

        if (demand.contractId) {
            throw new Error('Cette demande a déjà été convertie en contrat');
        }

        // Générer l'ID du contrat au format: MK_CI_CONTRACT_{MEMBERID}_{DATE}_{HEURE}
        const now = new Date();
        const day = String(now.getDate()).padStart(2, '0');
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const year = String(now.getFullYear()).slice(-2);
        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        const contractId = `MK_CI_CONTRACT_${demand.memberId}_${day}${month}${year}_${hours}${minutes}`;

        // Exclure id de contractData s'il est présent pour éviter les conflits
        const { id: _, ...contractDataWithoutId } = contractData || {};

        // Le PDF contractuel doit être autonome : on mémorise les informations
        // du membre sur le contrat au moment de sa création. Cela évite que les
        // coordonnées disparaissent si la fiche membre n'est pas résolue par
        // son matricule par la suite.
        const member = await this.memberRepository.getMemberById(demand.memberId);
        const memberAddress = member?.address
            ? [
                member.address.district,
                member.address.arrondissement,
                member.address.city,
                member.address.additionalInfo,
              ].filter(Boolean).join(', ')
            : undefined;

        // Créer le contrat à partir de la demande
        const contract = await this.createContractCI({
            id: contractId,
            memberId: demand.memberId,
            memberFirstName: demand.memberFirstName || member?.firstName || '',
            memberLastName: demand.memberLastName || member?.lastName || '',
            memberContacts: demand.memberContacts?.length ? demand.memberContacts : member?.contacts || [],
            memberEmail: demand.memberEmail || member?.email,
            memberGender: member?.gender,
            memberBirthDate: member?.birthDate,
            memberNationality: member?.nationality,
            memberAddress,
            memberProfession: member?.profession || member?.companyName,
            memberPhotoUrl: member?.photoURL || undefined,
            subscriptionCIID: demand.subscriptionCIID,
            subscriptionCICode: demand.subscriptionCICode,
            subscriptionCILabel: demand.subscriptionCILabel,
            subscriptionCIAmountPerMonth: demand.subscriptionCIAmountPerMonth,
            subscriptionCINominal: demand.subscriptionCINominal,
            subscriptionCIDuration: demand.subscriptionCIDuration,
            subscriptionCISupportMin: demand.subscriptionCISupportMin ?? 0,
            subscriptionCISupportMax: demand.subscriptionCISupportMax ?? 0,
            paymentFrequency: demand.paymentFrequency,
            firstPaymentDate: contractData?.firstPaymentDate || demand.firstPaymentDate || demand.desiredDate,
            emergencyContact: demand.emergencyContact || {
                lastName: '',
                phone1: '',
                relationship: '',
                idNumber: '',
                typeId: '',
                documentPhotoUrl: '',
            },
            status: 'ACTIVE',
            totalMonthsPaid: 0,
            isEligibleForSupport: false,
            supportHistory: [],
            createdBy: adminId,
            updatedBy: adminId,
            ...contractDataWithoutId,
        });

        // Mettre à jour la demande pour indiquer qu'elle a été convertie
        const updatedDemand = await this.caisseImprevueDemandRepository.updateDemand(demandId, {
            status: 'CONVERTED',
            contractId: contract.id,
        });

        if (updatedDemand && contract) {
            // Récupérer le nom du membre
            let memberName = "Membre inconnu";
            if (demand.memberId) {
                const member = await this.memberRepository.getMemberById(demand.memberId);
                if (member) {
                    memberName = `${member.firstName || ''} ${member.lastName || ''}`.trim();
                }
            }

            // Notification
            try {
                await this.notificationService.createNotification({
                    module: 'caisse_imprevue',
                    entityId: contract.id,
                    type: 'caisse_imprevue_demand_converted',
                    title: 'Demande convertie en contrat',
                    message: `Votre demande a été convertie en contrat. Le contrat ${contract.id} est maintenant actif.`,
                    metadata: {
                        demandId: demand.id,
                        contractId: contract.id,
                        memberId: demand.memberId,
                        convertedBy: adminId,
                    },
                });
            } catch (error) {
                console.error('Erreur lors de la création de la notification:', error);
            }
        }

        return updatedDemand && contract ? {
            demand: updatedDemand,
            contract: contract,
        } : null;
    }
}
