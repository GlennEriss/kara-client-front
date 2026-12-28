import { gabonDateISO } from '@/utils/gabon-date'
import { z } from 'zod'

// ================== SCHÉMA DEMANDE DE CRÉDIT ==================

export const creditTypeEnum = z.enum(['SPECIALE', 'FIXE', 'AIDE'])

export const creditDemandStatusEnum = z.enum(['PENDING', 'APPROVED', 'REJECTED'])

export const creditDemandSchema = z.object({
  clientId: z.string().min(1, 'L\'ID du client est requis'),
  clientFirstName: z.string().max(50, 'Le prénom ne peut pas dépasser 50 caractères'), // Optionnel (membre peut ne pas avoir de prénom)
  clientLastName: z.string()
    .min(2, 'Le nom doit contenir au moins 2 caractères')
    .max(50, 'Le nom ne peut pas dépasser 50 caractères'),
  clientContacts: z.array(z.string())
    .min(1, 'Au moins un contact est requis')
    .refine((contacts) => contacts.every(c => c.length > 0), 'Tous les contacts doivent être valides'),
  
  creditType: creditTypeEnum,
  amount: z.number()
    .min(1000, 'Le montant minimum est de 1 000 FCFA')
    .max(10000000, 'Le montant maximum est de 10 000 000 FCFA')
    .optional(),
  monthlyPaymentAmount: z.number()
    .min(100, 'La mensualité minimum est de 100 FCFA')
    .optional(),
  desiredDate: z.string().min(1, 'La date souhaitée est requise'),
  cause: z.string()
    .min(10, 'La cause doit contenir au moins 10 caractères')
    .max(500, 'La cause ne peut pas dépasser 500 caractères'),
  
  status: creditDemandStatusEnum,
  
  // Garant (obligatoire)
  guarantorId: z.string().min(1, 'Le garant est requis'),
  guarantorFirstName: z.string(), // Optionnel (garant peut ne pas avoir de prénom)
  guarantorLastName: z.string().min(1, 'Le nom du garant est requis'),
  guarantorRelation: z.string().min(1, 'Le lien de parenté est requis'),
  guarantorIsMember: z.boolean().optional(),
  
  // Dérogation (optionnel)
  eligibilityOverride: z.object({
    justification: z.string().min(10, 'La justification doit contenir au moins 10 caractères'),
    adminId: z.string().min(1, 'L\'ID de l\'admin est requis'),
    adminName: z.string().min(1, 'Le nom de l\'admin est requis'),
    createdAt: z.date(),
  }).optional(),
  
  // Score (optionnel, admin-only)
  score: z.number()
    .min(0, 'Le score minimum est 0')
    .max(10, 'Le score maximum est 10')
    .optional(),
  
  createdBy: z.string().min(1, 'L\'ID du créateur est requis'),
  updatedBy: z.string().optional(),
}).superRefine((data, ctx) => {
  // Validation : garant obligatoire (prénom optionnel)
  if (!data.guarantorId || !data.guarantorLastName || !data.guarantorRelation) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Le garant et toutes ses informations sont requis',
      path: ['guarantorId'],
    })
  }
  
  // Validation : limites selon le type de crédit
  if (data.creditType === 'SPECIALE' && data.amount != null && data.monthlyPaymentAmount) {
    const maxDuration = Math.ceil(data.amount / data.monthlyPaymentAmount)
    if (maxDuration > 7) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Le crédit spéciale ne peut pas dépasser 7 mois. Augmentez la mensualité ou réduisez le montant.',
        path: ['monthlyPaymentAmount'],
      })
    }
  }
  
})

export type CreditDemandFormData = z.infer<typeof creditDemandSchema>

// Schéma pour le formulaire (sans createdBy/updatedBy qui sont ajoutés lors de la soumission)
export const creditDemandFormSchema = z.object({
  clientId: z.string().min(1, 'L\'ID du client est requis'),
  clientFirstName: z.string().max(50, 'Le prénom ne peut pas dépasser 50 caractères'), // Optionnel (membre peut ne pas avoir de prénom)
  clientLastName: z.string()
    .min(2, 'Le nom doit contenir au moins 2 caractères')
    .max(50, 'Le nom ne peut pas dépasser 50 caractères'),
  clientContacts: z.array(z.string())
    .min(1, 'Au moins un contact est requis')
    .refine((contacts) => contacts.every(c => c.length > 0), 'Tous les contacts doivent être valides'),
  
  creditType: creditTypeEnum,
  amount: z.number()
    .min(1000, 'Le montant minimum est de 1 000 FCFA')
    .max(10000000, 'Le montant maximum est de 10 000 000 FCFA')
    .optional(),
  monthlyPaymentAmount: z.number()
    .min(100, 'La mensualité minimum est de 100 FCFA')
    .optional(),
  desiredDate: z.string().min(1, 'La date souhaitée est requise'),
  cause: z.string()
    .min(10, 'La cause doit contenir au moins 10 caractères')
    .max(500, 'La cause ne peut pas dépasser 500 caractères'),
  
  status: creditDemandStatusEnum,
  
  // Garant (obligatoire)
  guarantorId: z.string().min(1, 'Le garant est requis'),
  guarantorFirstName: z.string(), // Optionnel (garant peut ne pas avoir de prénom)
  guarantorLastName: z.string().min(1, 'Le nom du garant est requis'),
  guarantorRelation: z.string().min(1, 'Le lien de parenté est requis'),
  guarantorIsMember: z.boolean().optional(),
  
  // Dérogation (optionnel)
  eligibilityOverride: z.object({
    justification: z.string().min(10, 'La justification doit contenir au moins 10 caractères'),
    adminId: z.string().min(1, 'L\'ID de l\'admin est requis'),
    adminName: z.string().min(1, 'Le nom de l\'admin est requis'),
    createdAt: z.date(),
  }).optional(),
  
  // Score (optionnel, admin-only)
  score: z.number()
    .min(0, 'Le score minimum est 0')
    .max(10, 'Le score maximum est 10')
    .optional(),

  // Achat à crédit en boutique partenaire (crédit spécial en 2 ou 3 mensualités)
  shopPurchase: z.object({
    shopId: z.string().min(1, 'Choisissez la boutique'),
    shopName: z.string(),
    shopOwnerMemberId: z.string().optional(),
    shopOwnerName: z.string().optional(),
    article: z.string().trim().min(2, "Décrivez l'article acheté").max(200),
    price: z.number().min(1000, 'Le prix minimum est de 1 000 FCFA'),
    discountPercent: z.number().min(0).max(99),
    vendorAmount: z.number().min(0),
    vendorStatus: z.enum(['PENDING', 'PAID', 'DELIVERED']),
  }).optional(),
}).superRefine((data, ctx) => {
  if (data.shopPurchase) {
    if (data.creditType !== 'SPECIALE') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "L'achat en boutique se fait en crédit spécial",
        path: ['creditType'],
      })
    }
    if (data.shopPurchase.shopOwnerMemberId && data.shopPurchase.shopOwnerMemberId === data.clientId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Le membre ne peut pas acheter à crédit dans sa propre boutique',
        path: ['shopPurchase', 'shopId'],
      })
    }
  }

  // Validation : garant obligatoire (prénom optionnel)
  if (!data.guarantorId || !data.guarantorLastName || !data.guarantorRelation) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Le garant et toutes ses informations sont requis',
      path: ['guarantorId'],
    })
  }
  
  // Validation : limites selon le type de crédit
  if (data.creditType === 'SPECIALE' && data.amount != null && data.monthlyPaymentAmount) {
    const maxDuration = Math.ceil(data.amount / data.monthlyPaymentAmount)
    if (maxDuration > 7) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Le crédit spéciale ne peut pas dépasser 7 mois. Augmentez la mensualité ou réduisez le montant.',
        path: ['monthlyPaymentAmount'],
      })
    }
  }
  
})

export type CreditDemandFormInput = z.infer<typeof creditDemandFormSchema>

// ================== SCHÉMA PAIEMENT ==================

// Aligné sur caisse spéciale / caisse imprévue : Airtel Money, Mobicash, Espèce, Virement bancaire
export const creditPaymentModeEnum = z.enum(['airtel_money', 'mobicash', 'cash', 'bank_transfer'])

export const creditPaymentSchema = z.object({
  creditId: z.string().min(1, 'L\'ID du crédit est requis'),
  amount: z.number()
    .min(0, 'Le montant ne peut pas être négatif')
    .max(10000000, 'Le montant maximum est de 10 000 000 FCFA'),
  paymentDate: z.date(),
  paymentTime: z.string()
    .regex(/^([0-1][0-9]|2[0-3]):[0-5][0-9]$/, 'Format d\'heure invalide (HH:mm)'),
  mode: creditPaymentModeEnum,
  withFees: z.boolean().optional(), // Airtel Money / Mobicash : true = avec frais, false = sans frais
  proofUrl: z.string().url('L\'URL de la preuve doit être valide').optional(),
  comment: z.string().max(500, 'Le commentaire ne peut pas dépasser 500 caractères').optional(),
  note: z.number()
    .min(0, 'La note minimum est 0')
    .max(10, 'La note maximum est 10')
    .optional(),
  reference: z.string().max(100, 'La référence ne peut pas dépasser 100 caractères').optional(),
  receiptUrl: z.string().url('L\'URL du reçu doit être valide').optional(),
  agentRecouvrementId: z.string().optional(),
  createdBy: z.string().min(1, 'L\'ID du créateur est requis'),
  updatedBy: z.string().optional(),
})

export type CreditPaymentFormData = z.infer<typeof creditPaymentSchema>

// Schéma pour le formulaire (sans createdBy/updatedBy qui sont ajoutés lors de la soumission)
export const creditPaymentFormSchema = creditPaymentSchema.omit({ createdBy: true, updatedBy: true })

export type CreditPaymentFormInput = z.infer<typeof creditPaymentFormSchema>

// ================== SCHÉMA SIMULATION STANDARD ==================

export const standardSimulationSchema = z.object({
  amount: z.number()
    .min(1000, 'Le montant minimum est de 1 000 FCFA')
    .max(10000000, 'Le montant maximum est de 10 000 000 FCFA'),
  interestRate: z.number()
    .min(0, 'Le taux d\'intérêt ne peut pas être négatif')
    .max(100, 'Le taux d\'intérêt ne peut pas dépasser 100%'),
  monthlyPayment: z.number()
    .min(100, 'La mensualité minimum est de 100 FCFA'),
  firstPaymentDate: z.date(),
  creditType: creditTypeEnum,
}).superRefine((data, ctx) => {
  // Validation : limites selon le type (si mensualité >= montant, durée = 1 mois, donc OK)
  const estimatedDuration = Math.ceil(data.amount / data.monthlyPayment)
  if (data.creditType === 'SPECIALE' && estimatedDuration > 7) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Le crédit spéciale ne peut pas dépasser 7 mois',
      path: ['monthlyPayment'],
    })
  }
  
  if (data.creditType === 'AIDE' && estimatedDuration > 3) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Le crédit aide ne peut pas dépasser 3 mois',
      path: ['monthlyPayment'],
    })
  }

  if (data.creditType === 'FIXE' && data.interestRate > 50) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Le taux du crédit fixe ne peut pas dépasser 50%',
      path: ['interestRate'],
    })
  }

  if (data.creditType === 'AIDE' && data.interestRate > 5) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Le taux du crédit aide ne peut pas dépasser 5%',
      path: ['interestRate'],
    })
  }
})

export type StandardSimulationFormData = z.infer<typeof standardSimulationSchema>

// ================== SCHÉMA SIMULATION PERSONNALISÉE ==================

export const customSimulationSchema = z.object({
  amount: z.number()
    .min(1000, 'Le montant minimum est de 1 000 FCFA')
    .max(10000000, 'Le montant maximum est de 10 000 000 FCFA'),
  interestRate: z.number()
    .min(0, 'Le taux d\'intérêt ne peut pas être négatif')
    .max(100, 'Le taux d\'intérêt ne peut pas dépasser 100%'),
  monthlyPayments: z.array(z.object({
    month: z.number().min(1, 'Le numéro de mois doit être au moins 1'),
    amount: z.number().min(0, 'Le montant ne peut pas être négatif'),
  }))
    .min(1, 'Au moins un paiement mensuel est requis')
    .max(120, 'La durée maximum est de 120 mois'),
  firstPaymentDate: z.date(),
  creditType: creditTypeEnum,
}).superRefine((data, ctx) => {
  // Validation : la somme des paiements doit être au moins égale au montant
  const totalPayments = data.monthlyPayments.reduce((sum, p) => sum + p.amount, 0)
  if (data.creditType === 'SPECIALE' && totalPayments < data.amount) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'La somme des paiements mensuels doit être au moins égale au montant emprunté',
      path: ['monthlyPayments'],
    })
  }
  
  // Validation : limites selon le type
  const duration = data.monthlyPayments.length
  if (data.creditType === 'SPECIALE' && duration > 7) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Le crédit spéciale ne peut pas dépasser 7 mois',
      path: ['monthlyPayments'],
    })
  }
  
  if (data.creditType === 'AIDE' && duration > 3) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Le crédit aide ne peut pas dépasser 3 mois',
      path: ['monthlyPayments'],
    })
  }

  if (data.creditType === 'FIXE' && duration > 14) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Le crédit fixe ne peut pas dépasser 14 mois',
      path: ['monthlyPayments'],
    })
  }

  if (data.creditType === 'FIXE' && data.interestRate > 50) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Le taux du crédit fixe ne peut pas dépasser 50%',
      path: ['interestRate'],
    })
  }

  if (data.creditType === 'AIDE' && data.interestRate > 5) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Le taux du crédit aide ne peut pas dépasser 5%',
      path: ['interestRate'],
    })
  }
  
  // Validation : les mois doivent être consécutifs et commencer à 1
  const months = data.monthlyPayments.map(p => p.month).sort((a, b) => a - b)
  for (let i = 0; i < months.length; i++) {
    if (months[i] !== i + 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Les mois doivent être consécutifs et commencer à 1',
        path: ['monthlyPayments'],
      })
      break
    }
  }
})

export type CustomSimulationFormData = z.infer<typeof customSimulationSchema>

// ================== SCHÉMA SIMULATION PROPOSÉE ==================

export const proposedSimulationSchema = z.object({
  totalAmount: z.number()
    .min(1000, 'Le montant minimum est de 1 000 FCFA')
    .max(10000000, 'Le montant maximum est de 10 000 000 FCFA'),
  duration: z.number()
    .min(1, 'La durée minimum est de 1 mois')
    .max(14, 'La durée maximum est de 14 mois'),
  interestRate: z.number()
    .min(0, 'Le taux d\'intérêt ne peut pas être négatif')
    .max(100, 'Le taux d\'intérêt ne peut pas dépasser 100%'),
  firstPaymentDate: z.date(),
  creditType: creditTypeEnum,
}).superRefine((data, ctx) => {
  // Validation : limites selon le type
  if (data.creditType === 'SPECIALE' && data.duration > 7) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Le crédit spéciale ne peut pas dépasser 7 mois',
      path: ['duration'],
    })
  }
  
  if (data.creditType === 'AIDE' && data.duration > 3) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Le crédit aide ne peut pas dépasser 3 mois',
      path: ['duration'],
    })
  }

  if (data.creditType === 'FIXE' && data.duration > 14) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Le crédit fixe ne peut pas dépasser 14 mois',
      path: ['duration'],
    })
  }

  if (data.creditType === 'FIXE' && data.interestRate > 50) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Le taux du crédit fixe ne peut pas dépasser 50%',
      path: ['interestRate'],
    })
  }

  if (data.creditType === 'AIDE' && data.interestRate > 5) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Le taux du crédit aide ne peut pas dépasser 5%',
      path: ['interestRate'],
    })
  }
})

export type ProposedSimulationFormData = z.infer<typeof proposedSimulationSchema>

// ================== VALEURS PAR DÉFAUT ==================

export const creditDemandDefaultValues: Partial<CreditDemandFormInput> = {
  status: 'PENDING',
  guarantorIsMember: false,
  clientContacts: [],
  desiredDate: gabonDateISO(), // Date du jour par défaut
}

export const creditPaymentDefaultValues: Partial<CreditPaymentFormData> = {
  paymentDate: new Date(),
  paymentTime: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
  mode: 'airtel_money',
}

// ================== SCHÉMAS CLÔTURE DE CONTRAT ==================

/** Schéma pour la validation du remboursement final (Phase 1) */
export const finalRepaymentSchema = z.object({
  motif: z
    .string()
    .min(10, 'Le motif doit contenir au moins 10 caractères')
    .max(500, 'Le motif ne peut pas dépasser 500 caractères'),
})

export type FinalRepaymentFormData = z.infer<typeof finalRepaymentSchema>

/** Valeurs possibles pour le moyen de paiement du remboursement final (inclut "other") */
const finalRepaymentPaymentModeEnum = z.enum(['airtel_money', 'mobicash', 'cash', 'bank_transfer', 'other'])

/** Schéma pour le formulaire téléversement quittance signée (données remboursement final) */
export const signedQuittanceUploadSchema = z
  .object({
    paymentMode: finalRepaymentPaymentModeEnum,
    withFees: z.boolean().optional(),
    methodOther: z.string().max(200).optional(),
    repaidAtDate: z.string().min(1, 'La date du remboursement est requise'),
    repaidAtTime: z
      .string()
      .regex(/^([0-1][0-9]|2[0-3]):[0-5][0-9]$/, "Format d'heure invalide (HH:mm)"),
    comment: z.string().max(1000).optional(),
  })
  .refine(
    (data) => {
      if (data.paymentMode === 'airtel_money' || data.paymentMode === 'mobicash') {
        return data.withFees === true || data.withFees === false
      }
      return true
    },
    { message: 'Indiquez si le remboursement est avec ou sans frais', path: ['withFees'] }
  )
  .refine(
    (data) => {
      if (data.paymentMode === 'other') {
        return typeof data.methodOther === 'string' && data.methodOther.trim().length >= 2
      }
      return true
    },
    { message: 'Précisez le moyen de remboursement (au moins 2 caractères)', path: ['methodOther'] }
  )

export type SignedQuittanceUploadFormData = z.infer<typeof signedQuittanceUploadSchema>

/** Schéma pour la clôture du contrat (Phase 4) */
export const closeContractSchema = z.object({
  closedAtDate: z.string().min(1, 'La date de clôture est requise'),
  closedAtTime: z
    .string()
    .regex(/^([0-1][0-9]|2[0-3]):[0-5][0-9]$/, "Format d'heure invalide (HH:mm)"),
  motifCloture: z
    .string()
    .min(10, 'Le motif de clôture doit contenir au moins 10 caractères')
    .max(500, 'Le motif ne peut pas dépasser 500 caractères'),
})

export type CloseContractFormData = z.infer<typeof closeContractSchema>

export const fixedTransitionSchema = z.object({
  reason: z
    .string()
    .min(10, 'La raison du basculement doit contenir au moins 10 caractères')
    .max(500, 'La raison du basculement ne peut pas dépasser 500 caractères'),
})

export type FixedTransitionFormData = z.infer<typeof fixedTransitionSchema>
