import type { VehicleLocation } from '@/domains/vehicles/location'
// ================== TYPES CENTRALISÉS ==================

import { EmergencyContact } from '@/schemas/emergency-contact.schema'
import type { PaymentType as MembershipPaymentType } from '@/constantes/membership-requests'

export interface INavigation {
  push(path: string): void;
  replace(path: string): void;
  back(): void;
  forward(): void;
  refresh(): void;
  getSearchParam(key: string): string | null;
  getPathname(): string;
}

// Type pour les données du formulaire d'inscription
export interface RegisterFormData {
  identity: {
    civility: string;
    lastName: string;
    firstName?: string; // Optionnel selon le schéma Zod
    birthDate: string;
    birthPlace: string;
    birthCertificateNumber: string;
    prayerPlace: string;
    religion: string;
    contacts: string[];
    email?: string;
    gender: string;
    nationality: string;
    maritalStatus: string;
    spouseLastName?: string;
    spouseFirstName?: string;
    spousePhone?: string;
    intermediaryCode?: string;
    /** Numéro WhatsApp (facultatif). Si vide, on utilise le 1er numéro de `contacts`. */
    whatsappNumber?: string;
    hasCar: boolean;
    /**
     * Bénéficiaire désigné (ayant-droit) en cas de décès — section 3 de
     * l'engagement d'adhésion. Optionnel : les dossiers créés avant
     * l'introduction de ce champ n'en ont pas.
     */
    beneficiary?: {
      /** Matricule du membre ayant droit (ou du membre INCONNU). */
      matricule?: string;
      lastName?: string;
      firstName?: string;
      isUnknown?: boolean;
      // Anciennes déclarations (personne saisie à la main)
      relationship?: string;
      phone?: string;
      idNumber?: string;
    };
    photo?: string | File;
    // Champs ajoutés après upload (pour MembershipRequest)
    photoURL?: string | null;
    photoPath?: string | null;
  };
  address: {
    // IDs pour la persistence lors de la navigation entre étapes
    provinceId?: string;
    communeId?: string;
    districtId?: string;
    quarterId?: string;
    // Noms pour l'affichage et la validation
    province: string;
    city: string;
    district: string;
    arrondissement: string;
    additionalInfo?: string;
  };
  company: {
    isEmployed: boolean;
    companyName?: string;
    companyAddress?: {
      province?: string;
      city?: string;
      district?: string;
    };
    profession?: string;
    seniority?: string;
  };
  documents: {
    identityDocument: string;
    customDocumentType?: string;
    identityDocumentNumber: string;
    documentPhotoFront?: string | File;
    documentPhotoBack?: string | File;
    expirationDate: string;
    issuingPlace: string;
    issuingDate: string;
    termsAccepted: boolean;
    // Champs ajoutés après upload (pour MembershipRequest)
    documentPhotoFrontURL?: string | null;
    documentPhotoFrontPath?: string | null;
    documentPhotoBackURL?: string | null;
    documentPhotoBackPath?: string | null;
  };
}

/**
 * Statuts possibles pour une demande d'adhésion
 */
export type MembershipRequestStatus = 'pending' | 'approved' | 'rejected' | 'under_review'

/**
 * Statuts étendus incluant les demandes supprimées
 */
export type ExtendedMembershipRequestStatus = MembershipRequestStatus | 'deleted'

/**
 * Type principal pour une demande d'adhésion
 * Basé sur le RegisterFormData du schemas.ts avec des champs additionnels pour la gestion
 */
export interface MembershipRequest extends RegisterFormData {
  // Identifiant unique de la demande
  id: string

  // Matricule unique de la demande
  matricule: string

  // Statut de la demande
  status: MembershipRequestStatus

  // Dates de gestion
  createdAt: Date
  updatedAt: Date

  // Date de traitement (quand la demande a été approuvée/rejetée)
  processedAt?: Date

  // Administrateur qui a traité la demande
  processedBy?: string
  // Dernier admin ayant mis à jour le dossier (ex: réouverture)
  updatedBy?: string

  // Traçabilité spécifique pour l'approbation
  approvedBy?: string  // ID de l'admin qui a approuvé la demande
  approvedAt?: Date    // Date d'approbation (timestamp serveur)
  adhesionPdfURL?: string  // URL du PDF uploadé lors de l'approbation
  adhesionPdfUpdatedAt?: Date   // Date du dernier remplacement du PDF d'adhésion
  adhesionPdfUpdatedBy?: string // Admin ayant remplacé le PDF

  // Commentaires administratifs
  adminComments?: string

  // Numéro de membre attribué (si approuvé)
  memberNumber?: string
  reviewNote?: string;
  // Motif de rejet (raison fournie par l'admin)
  motifReject?: string;
  // Traçabilité de la réouverture (si rejetée puis réouverte)
  reopenedAt?: Date; // Date de la réouverture
  reopenedBy?: string; // ID de l'admin qui a réouvert
  reopenReason?: string; // Motif de la réouverture
  // Paiements
  isPaid?: boolean
  payments?: Payment[]
  // Code de sécurité pour accéder aux corrections
  securityCode?: string;
  // Date d'expiration du code de sécurité
  securityCodeExpiry?: Date;
  // Indique si le code de sécurité a été utilisé (pour éviter la réutilisation)
  securityCodeUsed?: boolean;
  // Score de priorité (pour le tri)
  priorityScore?: number

  // Doublons (détection automatique)
  normalizedEmail?: string | null
  normalizedIdentityDocNumber?: string | null
  isDuplicate?: boolean
  duplicateGroupIds?: string[]
}

export type PaymentMode = 'airtel_money' | 'mobicash' | 'cash' | 'bank_transfer' | 'other'
export interface Payment {
  date: Date // Date de versement (quand le client a payé)
  time: string // Heure de versement (HH:mm)
  mode: PaymentMode
  amount: number
  acceptedBy: string // ID de l'admin qui a enregistré
  paymentType: TypePayment
  withFees?: boolean
  paymentMethodOther?: string // Si mode = 'other'
  proofUrl?: string // URL de la preuve de paiement
  proofPath?: string // Chemin Firebase Storage de la preuve
  proofJustification?: string // Justification si pas de preuve
  recordedBy: string // ID de l'admin qui a enregistré le paiement
  recordedByName: string // Nom complet de l'admin (prénom + nom)
  recordedAt: Date // Date d'enregistrement (quand l'admin a enregistré)
}

export type TypePayment = MembershipPaymentType

/**
 * Type pour la liste des demandes avec pagination
 */
export interface MembershipRequestsList {
  requests: MembershipRequest[]
  total: number
  page: number
  limit: number
  hasNextPage: boolean
  hasPrevPage: boolean
}

/**
 * Interface pour les résultats paginés avec curseurs Firestore
 */
export interface PaginatedMembershipRequests {
  data: MembershipRequest[]
  pagination: {
    currentPage: number
    totalPages: number
    totalItems: number
    itemsPerPage: number
    hasNextPage: boolean
    hasPrevPage: boolean
    nextCursor: any // Firestore DocumentSnapshot
    prevCursor: any // Firestore DocumentSnapshot
  }
}

/**
 * Type pour les filtres de recherche des demandes
 */
export interface MembershipRequestFilters {
  status?: MembershipRequestStatus | 'all'
  dateFrom?: Date
  dateTo?: Date
  nationality?: string
  hasCar?: boolean
  searchQuery?: string // Recherche dans nom, prénom, email
  page?: number
  limit?: number
  orderByField?: string
  orderByDirection?: 'asc' | 'desc'
}

/**
 * Type pour les statistiques des demandes
 */
export interface MembershipRequestStats {
  total: number
  pending: number
  approved: number
  rejected: number
  under_review: number
  deleted: number
  todayCount: number
  weekCount: number
  monthCount: number
}

/**
 * Type pour l'action sur une demande
 */
export interface MembershipRequestAction {
  requestId: string
  action: 'approve' | 'reject' | 'under_review' | 'delete'
  adminId: string
  comments?: string
  memberNumber?: string // Pour l'approbation
}

// ================== TYPES POUR LES NOTIFICATIONS ==================

/**
 * Module d'origine de la notification
 */
export type NotificationModule = 'memberships' | 'vehicule' | 'caisse_speciale' | 'caisse_imprevue' | 'bienfaiteur' | 'placement' | 'credit_speciale' | 'boutique' | 'recouvrement' | 'rapports_activite'

/**
 * Type de notification
 */
export type NotificationType =
  | 'birthday_reminder' // Anniversaire (J-2, J, J+1)
  | 'call_report_submitted' // Ancien rapport du jour d'un chargé de relance (super admin)
  | 'activity_report_submitted' // Rapport d'activité d'un administrateur (super admin)
  | 'new_request' // Nouvelle demande d'adhésion
  | 'status_update' // Changement de statut
  | 'reminder' // Rappel générique
  | 'contract_expiring' // Contrat qui expire
  | 'payment_due' // Paiement dû
  | 'contract_created' // Contrat créé
  | 'contract_finished' // Contrat terminé
  | 'contract_canceled' // Contrat résilié
  | 'commission_due_reminder' // Rappel avant échéance de commission (module placement)
  | 'commission_overdue' // Commission en retard (module placement)
  | 'placement_activated' // Placement activé (module placement)
  | 'early_exit_request' // Demande de retrait anticipé (module placement)
  | 'placement_completed' // Placement terminé (module placement)
  | 'demand_created' // Nouvelle demande créée (Caisse Spéciale)
  | 'demand_approved' // Demande acceptée (Caisse Spéciale)
  | 'demand_rejected' // Demande refusée (Caisse Spéciale)
  | 'demand_converted' // Demande convertie en contrat (Caisse Spéciale)
  | 'demand_pending_reminder' // Rappel demande en attente (Caisse Spéciale)
  | 'demand_approved_not_converted' // Rappel demande acceptée non convertie (Caisse Spéciale)
  | 'placement_demand_created' // Nouvelle demande de placement créée
  | 'placement_demand_approved' // Demande de placement acceptée
  | 'placement_demand_rejected' // Demande de placement refusée
  | 'placement_demand_reopened' // Demande de placement réouverte
  | 'placement_demand_converted' // Demande de placement convertie en placement
  | 'placement_demand_pending_reminder' // Rappel demande de placement en attente
  | 'placement_demand_approved_not_converted' // Rappel demande de placement acceptée non convertie
  | 'caisse_imprevue_demand_created' // Nouvelle demande Caisse Imprévue créée
  | 'caisse_imprevue_demand_approved' // Demande Caisse Imprévue acceptée
  | 'caisse_imprevue_demand_rejected' // Demande Caisse Imprévue refusée
  | 'caisse_imprevue_demand_reopened' // Demande Caisse Imprévue réouverte
  | 'caisse_imprevue_demand_converted' // Demande Caisse Imprévue convertie en contrat
  | 'caisse_imprevue_demand_pending_reminder' // Rappel demande Caisse Imprévue en attente
  | 'caisse_imprevue_demand_approved_not_converted' // Rappel demande Caisse Imprévue acceptée non convertie
  | 'corrections_requested' // Corrections demandées (Membership Requests)
  | 'corrections_submitted' // Corrections soumises (Membership Requests)
  | 'security_code_expired' // Code de sécurité expiré (Membership Requests)
  | 'security_code_expiring_soon' // Code de sécurité bientôt expiré (Membership Requests)
  | 'security_code_renewed' // Code de sécurité régénéré (Membership Requests)
  | 'membership_approved' // Demande d'adhésion approuvée (Membership Requests)
  | 'membership_rejected' // Demande d'adhésion rejetée (Membership Requests)
  | 'membership_reopened' // Dossier rejeté réouvert (Membership Requests)
  | 'membership_deleted' // Dossier rejeté supprimé définitivement (Membership Requests)
  | 'credit_demand_created' // Nouvelle demande de crédit créée (depuis kara-members-front)
  | 'charity_contribution_created' // Nouvelle contribution charité (bienfaiteur, depuis kara-members-front)
  | 'vehicle_declared' // Nouvelle déclaration de véhicule (depuis kara-members-front)
  | 'shop_submitted' // Boutique soumise par un membre (depuis kara-members-front)
  | 'shop_change_proposed' // Modification d'une boutique publiée proposée par son propriétaire
  | 'shop_article_submitted' // Article de boutique ajouté ou modifié, à valider

/**
 * Filtres pour les requêtes de notifications
 */
export interface NotificationFilters {
  module?: NotificationModule
  type?: NotificationType
  isRead?: boolean
  dateFrom?: Date
  dateTo?: Date
}

/**
 * Résultat paginé des notifications
 */
export interface PaginatedNotifications {
  data: Notification[]
  pagination: {
    currentPage: number
    totalPages: number
    totalItems: number
    itemsPerPage: number
    hasNextPage: boolean
    hasPrevPage: boolean
  }
}

/**
 * Type unifié pour les notifications
 */
export interface Notification {
  id: string
  module: NotificationModule
  entityId: string // ID de la ressource (memberId, requestId, etc.)
  type: NotificationType
  title: string
  message: string
  isRead: boolean
  recipientId?: string // matricule ou uid du membre destinataire (absent = notification admin uniquement)
  createdAt: Date
  scheduledAt?: Date
  sentAt?: Date
  metadata?: {
    // Métadonnées communes
    [key: string]: any
    
    // Métadonnées spécifiques aux anniversaires (si type === 'birthday_reminder')
    memberId?: string
    memberFirstName?: string
    memberLastName?: string
    birthDate?: string // ISO string
    daysUntil?: number // -1, 0, ou 2
    age?: number
    notificationDate?: string // YYYY-MM-DD pour éviter les doublons
  }
  
  // Champs spécifiques selon le module (optionnels, pour compatibilité)
  requestId?: string
  memberId?: string
  contractId?: string
}

/**
 * Type pour les notifications liées aux demandes (ancien format, à migrer progressivement)
 * @deprecated Utiliser Notification à la place
 */
export interface MembershipNotification {
  id: string
  requestId: string
  type: 'new_request' | 'status_update' | 'reminder'
  title: string
  message: string
  isRead: boolean
  createdAt: Date
}

// ================== TYPES POUR L'ASSURANCE ==================

/**
 * Type pour une police d'assurance automobile
 */
export interface InsurancePolicy {
  id: string

  // Informations du titulaire
  policyholder: {
    firstName: string
    lastName: string
    email?: string
    phone: string
    memberNumber?: string // Si c'est un membre LE KARA
  }

  // Informations de la police
  policyNumber: string
  status: 'Active' | 'Expirée' | 'Suspendue' | 'En attente' | 'Annulée'

  // Informations du véhicule
  vehicle: {
    make: string // Marque (Peugeot, Citroën, etc.)
    model: string // Modèle (308, C3, etc.)
    year: number
    plateNumber?: string
    vinNumber?: string
    engineNumber?: string
  }

  // Informations financières
  premium: {
    amount: number
    currency: string
    frequency: 'monthly' | 'quarterly' | 'yearly'
    displayText: string // "€245/mois"
  }

  // Dates importantes
  startDate: Date
  expiryDate: Date
  lastPaymentDate?: Date
  nextPaymentDate?: Date

  // Couverture
  coverage: {
    type: 'third_party' | 'comprehensive' | 'collision'
    description: string
    deductible?: number
  }

  // Historique
  createdAt: Date
  updatedAt: Date
  createdBy: string // ID de l'administrateur
}

/**
 * Type pour les statistiques d'assurance
 */
export interface InsuranceStats {
  totalPolicies: number
  activePolicies: number
  expiredPolicies: number
  pendingPolicies: number
  suspendedPolicies: number
  totalPremiumsMonthly: number
  expiringThisMonth: number
  expiringNextMonth: number
}

/**
 * Type pour les filtres d'assurance
 */
export interface InsurancePolicyFilters {
  status?: InsurancePolicy['status'][]
  vehicleMake?: string[]
  expiryDateFrom?: Date
  expiryDateTo?: Date
  premiumMin?: number
  premiumMax?: number
  searchQuery?: string // Recherche dans nom, prénom, numéro de police
}

// ================== TYPES POUR LE DASHBOARD ==================

/**
 * Type pour les statistiques générales du dashboard
 */
export interface DashboardStats {
  members: {
    total: number
    active: number
    newThisMonth: number
    changePercentage: number
  }

  membershipRequests: {
    pending: number
    newToday: number
    changePercentage: number
  }

  insurance: {
    activePolicies: number
    newThisMonth: number
    changePercentage: number
    totalPremiumsMonthly: number
  }

  content: {
    publishedArticles: number
    newThisYear: number
    changePercentage: number
  }
}

/**
 * Type pour les éléments récents du dashboard
 */
export interface DashboardRecentItems {
  membershipRequests: MembershipRequest[]
  insurancePolicies: InsurancePolicy[]
  activities: DashboardActivity[]
}

/**
 * Type pour les activités du dashboard
 */
export interface DashboardActivity {
  id: string
  type: 'membership_approved' | 'membership_rejected' | 'insurance_created' | 'insurance_expired' | 'article_published'
  title: string
  description: string
  timestamp: Date
  userId?: string
  relatedId?: string // ID de la demande, police, etc.
}

// ================== TYPES POUR LES UTILISATEURS ==================

/**
 * Types de membres possibles
 */
export type MembershipType = 'adherant' | 'bienfaiteur' | 'sympathisant'

/**
 * Types de rôles possibles pour un utilisateur
 */
export type UserRole = 'Adherant' | 'Bienfaiteur' | 'Sympathisant' | 'Admin' | 'SuperAdmin' | 'Secretary' | 'AgentRecouvrement' | 'GestionnaireVehicules' | 'AgentProspection'

/**
 * Type pour un utilisateur dans la collection users
 */
export interface User {
  // Identifiant unique (même que l'UID Firebase et matricule)
  id: string

  // Matricule au format nombreUser.MK.dateCréation (ex: 0004.MK.040825)
  matricule: string

  // Informations personnelles (tirées de RegisterFormData.identity)
  lastName: string
  firstName: string
  birthDate: string
  birthPlace?: string
  contacts: string[]
  /** Numéro WhatsApp (facultatif). Si vide, on utilise le 1er numéro de `contacts`. */
  whatsappNumber?: string
  gender: string
  email?: string
  nationality: string
  hasCar: boolean

  // Adresse (tirée de RegisterFormData.address)
  address?: {
    province: string
    city: string
    district: string
    arrondissement: string
    additionalInfo?: string
  }

  // Informations personnelles complémentaires (présentes sur le document membre,
  // notamment via l'import / l'édition de fiche)
  birthCertificateNumber?: string
  prayerPlace?: string
  religion?: string
  maritalStatus?: string
  partnerName?: string
  partnerPhone?: string
  intermediaryCode?: string

  // Informations professionnelles (tirées de RegisterFormData.company)
  companyName?: string
  /** Adresse de l'entreprise (texte libre côté document membre). */
  companyAddress?: string
  profession?: string
  seniority?: string

  // Photos
  photoURL?: string | null
  photoPath?: string | null

  // Documents
  identityDocument?: string
  identityDocumentNumber?: string
  identityDocumentIssuingPlace?: string
  identityDocumentExpiration?: string
  /** Image ou PDF de la pièce d'identité (recto / verso), téléversés par l'admin. */
  identityDocumentFrontURL?: string
  identityDocumentBackURL?: string
  /** PDF d'adhésion téléversé (fiche scannée/signée) — fallback si pas d'abonnement. */
  adhesionPdfURL?: string

  // Références
  subscriptions: string[] // Liste d'IDs de subscriptions
  dossier: string // Référence vers la demande membership-request

  // Type de membre (maintenu pour compatibilité)
  membershipType: MembershipType

  // Rôles de l'utilisateur (peut avoir plusieurs rôles)
  roles: UserRole[]

  // Métadonnées
  createdAt: Date
  updatedAt: Date
  isActive: boolean
  /**
   * Mot de passe initial (généré par l'admin) à changer : tant que `true`, une
   * modale bloquante force le membre à définir son propre mot de passe à la
   * connexion (espace membre). Levé après le changement.
   */
  mustChangePassword?: boolean
  // Groupes d'appartenance (peut appartenir à plusieurs groupes)
  groupIds?: string[]
  // Caisse Spéciale
  caisseContractIds?: string[]
  // Position GPS exacte du domicile, capturée par un admin depuis la fiche membre
  gpsLocation?: {
    latitude: number
    longitude: number
    accuracy?: number
    capturedAt?: Date | string
    capturedBy?: string
  }
}

// ================== TYPES CAISSE IMPREVUE ==================

export type CaisseImprevuePaymentFrequency = 'DAILY' | 'MONTHLY'
export type ContractCIStatus = 'ACTIVE' | 'FINISHED' | 'CANCELED'
export type PaymentCIStatus = 'DUE' | 'PAID' | 'PARTIAL'

/**
 * Type pour le contact d'urgence d'un contrat CI
 */
export interface EmergencyContactCI {
  memberId?: string // ID du membre si le contact d'urgence est un membre
  lastName: string
  firstName?: string
  phone1: string
  phone2?: string
  relationship: string
  idNumber: string // Numéro CNI/PASS/CS (obligatoire)
  typeId: string // Type de document (CNI, PASS, Carte Étudiant, Carte Étranger, Carte Consulaire) (obligatoire)
  documentPhotoUrl: string // URL de la photo du document (obligatoire)
}

/**
 * Type pour un versement individuel
 */
export interface VersementCI {
  id: string // Ex: "v_20250119_1430"
  date: string // Format: "2025-01-19"
  time: string // Format: "14:30"
  amount: number // Montant du versement
  mode: PaymentMode // airtel_money | mobicash | cash | bank_transfer | other
  withFees?: boolean // Airtel/Mobicash: true=avec frais, false=sans frais
  paymentMethodOther?: string // Libellé quand mode = other
  
  // Preuves
  proofUrl: string // URL Firebase Storage
  proofPath: string // Chemin Firebase Storage
  
  // Métadonnées
  createdAt: Date
  createdBy: string
  
  // Optionnel : Agent de recouvrement ayant collecté le versement
  agentRecouvrementId?: string
  
  // Optionnel : Pénalités (si versement en retard)
  penalty?: number
  daysLate?: number
  
  // Remboursement de support (si applicable)
  supportRepaymentAmount?: number // Montant déduit pour rembourser le support
  supportRepaymentId?: string // ID du remboursement de support lié

  /**
   * Versement unique réparti sur plusieurs mois : identifiant commun à toutes
   * les tranches issues d'une même saisie. Absent quand le versement tient
   * entièrement dans un seul mois.
   */
  splitGroupId?: string
}

/**
 * Type pour un paiement mensuel (document dans la sous-collection payments)
 */
export interface PaymentCI {
  id: string // Ex: "month-0", "month-1", etc.
  contractId: string
  monthIndex: number // 0, 1, 2, ..., 11
  status: PaymentCIStatus // 'DUE' | 'PAID' | 'PARTIAL'
  
  // Objectifs et cumuls
  targetAmount: number // Montant objectif du mois
  accumulatedAmount: number // Total versé ce mois
  
  // Versements du mois
  versements: VersementCI[]
  
  // Remboursement de support
  supportRepaymentAmount?: number // Montant total déduit pour rembourser le support dans ce mois
  
  // Métadonnées
  createdAt: Date
  updatedAt: Date
  createdBy: string
  updatedBy: string
  modificationReason?: string
}

/**
 * Statut d'un support
 */
export type SupportCIStatus = 'PENDING_ADMIN' | 'ACTIVE' | 'REPAID' | 'REJECTED'

/**
 * Type pour un remboursement de support
 */
export interface SupportRepaymentCI {
  id: string // ID unique du remboursement
  amount: number // Montant remboursé
  date: string // Date du remboursement (format: "2025-01-19")
  time: string // Heure du remboursement (format: "14:30")
  monthIndex: number // Mois dans lequel le remboursement a été fait
  versementId: string // ID du versement lié (pour traçabilité)
  createdAt: Date
  createdBy: string
}

/**
 * Type pour un support/aide financière
 * Stocké dans Firestore dans la sous-collection 'supports' de 'contractsCI'
 */
export interface SupportCI {
  id: string // ID unique du support
  contractId: string // Référence au contrat
  
  // Montant et statut
  amount: number // Montant du support accordé
  motif?: string // Motif de la demande (soumis par le membre)
  status: SupportCIStatus // Statut du remboursement

  // Document de demande signé (soumis par le membre)
  documentId?: string // ID du document dans la collection 'documents'
  documentUrl?: string // URL du document dans Firebase Storage
  documentPath?: string // Chemin du document dans Firebase Storage

  // Document doublement signé (uploadé par l'admin lors de la validation)
  adminDocumentUrl?: string

  // Remboursement
  amountRepaid: number // Montant déjà remboursé
  amountRemaining: number // Montant restant à rembourser

  // Déduction des 3 derniers mois
  deductions: {
    monthIndex: number
    amount: number
  }[] // Déductions appliquées aux 3 derniers mois

  // Historique des remboursements
  repayments: SupportRepaymentCI[]

  // Métadonnées
  requestedAt: Date // Date de la demande
  approvedAt?: Date // Date d'approbation
  approvedBy?: string // ID de l'admin qui a approuvé
  rejectedAt?: Date
  rejectedBy?: string
  rejectionReason?: string
  repaidAt?: Date // Date de remboursement complet

  createdAt: Date
  createdBy: string
  updatedAt?: Date
  updatedBy?: string
}

/**
 * Type pour un contrat de Caisse Imprévue
 * Stocké dans Firestore dans la collection 'contractsCI'
 */
/**
 * Résumé de retard attaché à un contrat au moment de la lecture.
 * Calculé côté client, jamais enregistré en base.
 */
export interface ContractCIOverdueSummary {
  count: number
  totalDue: number
  maxDaysLate: number
}

export interface ContractCI {
  // Identifiant unique
  id: string

  // Informations du membre (Step 1)
  memberId: string
  memberFirstName: string
  memberLastName: string
  memberContacts: string[]
  memberEmail?: string
  memberGender?: string
  memberBirthDate?: string
  memberNationality?: string
  memberAddress?: string
  memberProfession?: string
  memberPhotoUrl?: string

  // Informations du forfait (Step 2)
  subscriptionCIID: string
  subscriptionCICode: string
  subscriptionCILabel?: string
  subscriptionCIAmountPerMonth: number
  subscriptionCINominal: number
  subscriptionCIDuration: number
  subscriptionCISupportMin: number
  subscriptionCISupportMax: number
  paymentFrequency: CaisseImprevuePaymentFrequency
  firstPaymentDate: string

  // Contact d'urgence (Step 3)
  emergencyContact: EmergencyContactCI

  // Statut du contrat
  status: ContractCIStatus

  // Lien vers la demande (si créé via createContractFromDemand)
  demandId?: string

  // Documents du contrat
  contractStartId?: string
  /** Document téléversé par le membre (PDF signé, en attente de validation admin). */
  memberSignedDocumentId?: string
  memberSignedStatus?: "PENDING_ADMIN" | "VALIDATED" | "REJECTED"
  memberSignedAt?: Date
  contractCanceledId?: string
  contractFinishedId?: string

  // Retrait anticipé
  earlyRefundDocumentId?: string // ID du document PDF de retrait anticipé dans la collection 'documents'

  // Remboursement final
  finalRefundDocumentId?: string // ID du document PDF de remboursement final dans la collection 'documents'

  // Support/Aide
  currentSupportId?: string // ID du support actif (null si aucun ou remboursé)
  supportHistory: string[] // Liste des IDs de tous les supports (historique)
  totalMonthsPaid: number // Nombre de mois complètement payés
  isEligibleForSupport: boolean // Calculé : totalMonthsPaid >= 3 && !currentSupportId

  // Métadonnées
  createdAt: Date
  updatedAt: Date
  createdBy: string
  updatedBy: string

  /**
   * Retard calculé à la lecture (onglet Retard) : nombre d'échéances impayées,
   * montant dû, jours depuis la plus ancienne. Absent si le contrat est à jour
   * ou si le calcul n'a pas été demandé. Jamais persisté.
   */
  overdueSummary?: ContractCIOverdueSummary
}

/**
 * Statut d'un retrait anticipé CI
 */
export type EarlyRefundCIStatus = 'PENDING' | 'APPROVED' | 'PAID' | 'ARCHIVED' | 'REJECTED'

/**
 * Statut d'un remboursement final CI (même structure que EarlyRefundCIStatus)
 */
export type FinalRefundCIStatus = 'PENDING' | 'APPROVED' | 'PAID' | 'ARCHIVED' | 'REJECTED'

/**
 * Type pour une demande de retrait anticipé CI
 * Stocké dans Firestore dans la sous-collection 'earlyRefunds' de 'contractsCI'
 */
export interface EarlyRefundCI {
  // Identifiant unique
  id: string

  // Référence au contrat
  contractId: string

  // Type de remboursement (toujours 'EARLY' pour ce type)
  type: 'EARLY'

  // Informations du retrait
  reason: string // Motif du retrait
  withdrawalDate?: Date // Date de remise réelle (renseignée au paiement)
  withdrawalTime?: string // Heure de remise réelle (HH:mm)
  requestedWithdrawalDate?: Date // Date saisie lors de l'enregistrement de la demande
  requestedWithdrawalTime?: string // Heure saisie lors de l'enregistrement de la demande
  withdrawalAmount: number // Montant retiré
  withdrawalMode: 'cash' | 'bank_transfer' | 'airtel_money' | 'mobicash' | 'other' // Mode de retrait
  withFees?: boolean // Airtel/Mobicash: true=avec frais, false=sans frais
  paymentMethodOther?: string // Libellé exact si withdrawalMode = 'other'

  // Preuve du retrait
  proofUrl: string // URL Firebase Storage
  proofPath: string // Chemin Firebase Storage

  // Document PDF signé
  documentId: string // ID du document dans la collection 'documents'

  // Montants calculés
  amountNominal: number // Montant nominal (somme des versements)
  amountBonus: number // Montant bonus (si applicable)

  // Statut
  status: EarlyRefundCIStatus

  // Échéance de remise (30 jours après approbation)
  deadlineAt: Date

  // Métadonnées
  createdAt: Date
  updatedAt: Date
  createdBy: string // ID de l'admin qui a créé
  updatedBy: string // ID de l'admin qui a mis à jour
  createdByName?: string // Nom lisible de l'admin créateur
  updatedByName?: string // Nom lisible du dernier admin ayant mis à jour

  // Approbation (optionnel)
  approvedBy?: string // ID de l'admin qui a approuvé
  approvedByName?: string // Nom lisible de l'admin qui a approuvé
  payoutDueAt?: Date
  approvedAt?: Date // Date d'approbation

  // Paiement (optionnel)
  paidBy?: string // ID de l'admin qui a marqué payé
  paidByName?: string // Nom lisible de l'admin qui a marqué payé
  paidAt?: Date // Date de paiement
  paidAtTime?: string // Heure de paiement (HH:mm)
  paymentProofUrl?: string // URL de la preuve de paiement
  paymentProofPath?: string // Chemin storage de la preuve de paiement

  // Document membre (soumis par le membre via portail)
  documentUrl?: string
  adminDocumentUrl?: string

  // Rejet (optionnel)
  rejectedBy?: string
  rejectedAt?: Date
  rejectionReason?: string

  _submittedByMember?: boolean
}

/**
 * Type pour une demande de remboursement final CI
 * Stocké dans Firestore dans la sous-collection 'earlyRefunds' de 'contractsCI'
 * (réutilise la même sous-collection mais avec type: 'FINAL')
 */
export interface FinalRefundCI {
  // Identifiant unique
  id: string

  // Référence au contrat
  contractId: string

  // Type de remboursement (toujours 'FINAL' pour ce type)
  type: 'FINAL'

  // Informations du retrait
  reason: string // Motif du retrait
  withdrawalDate: Date // Date du retrait
  withdrawalTime: string // Heure du retrait (HH:mm)
  withdrawalAmount: number // Montant retiré (égal au montant total versé)
  withdrawalMode: 'cash' | 'bank_transfer' | 'airtel_money' | 'mobicash' | 'other' // Mode de retrait
  withFees?: boolean // Airtel/Mobicash: true=avec frais, false=sans frais
  paymentMethodOther?: string // Libellé exact si withdrawalMode = 'other'

  // Preuve du retrait
  proofUrl: string // URL Firebase Storage
  proofPath: string // Chemin Firebase Storage

  // Document PDF signé
  documentId: string // ID du document dans la collection 'documents'

  // Montants calculés
  amountNominal: number // Montant nominal (somme des versements)
  amountBonus: number // Montant bonus (si applicable)

  // Statut
  status: FinalRefundCIStatus

  // Échéance (45 jours après création)
  deadlineAt: Date

  // Métadonnées
  createdAt: Date
  updatedAt: Date
  createdBy: string // ID de l'admin qui a créé
  updatedBy: string // ID de l'admin qui a mis à jour
  createdByName?: string // Nom lisible de l'admin créateur
  updatedByName?: string // Nom lisible du dernier admin ayant mis à jour

  // Approbation (optionnel)
  approvedBy?: string // ID de l'admin qui a approuvé
  approvedByName?: string // Nom lisible de l'admin qui a approuvé
  approvedAt?: Date // Date d'approbation

  // Paiement (optionnel)
  paidBy?: string // ID de l'admin qui a marqué payé
  paidByName?: string // Nom lisible de l'admin qui a marqué payé
  paidAt?: Date // Date de paiement
  paidAtTime?: string // Heure de paiement (HH:mm)
  paymentProofUrl?: string // URL de la preuve de paiement
  paymentProofPath?: string // Chemin storage de la preuve de paiement

  // Document membre (soumis par le membre via portail)
  documentUrl?: string
  adminDocumentUrl?: string

  // Rejet (optionnel)
  rejectedBy?: string
  rejectedAt?: Date
  rejectionReason?: string

  _submittedByMember?: boolean
}

/**
 * Type pour un contrat de Caisse Imprévue (souscription)
 * Stocké dans Firestore dans la collection 'caisse-imprevue-contracts'
 */
export interface SubscriptionCI {
  // Identifiant unique du forfait
  id: string

  // label du forfait
  label?: string

  // Code du forfait sélectionné (A à E)
  code: string

  // Montant mensuel à cotiser (en FCFA)
  amountPerMonth: number

  // Somme nominale à atteindre en 12 mois (en FCFA)
  nominal: number

  // Durée du forfait en mois (généralement 12)
  durationInMonths: number

  // Taux de pénalité en pourcentage (ex: 0.5 pour 0.5%)
  penaltyRate: number

  // Nombre de jours de délai avant application des pénalités (ex: 3 jours)
  penaltyDelayDays: number

  // Montant minimum d'appui/aide possible (en FCFA)
  supportMin: number

  // Montant maximum d'appui/aide possible (en FCFA)
  supportMax: number

  // Statut du forfait
  status: 'ACTIVE' | 'INACTIVE'

  // Métadonnées
  createdAt: Date
  updatedAt: Date
  createdBy: string
  updatedBy?: string
}

// ================== TYPES POUR LES GROUPES ==================

export type GroupProjectKind = 'TONTINE' | 'PURCHASE' | 'OTHER'
export type GroupProjectStatus = 'PLANNED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED'

export interface GroupPayoutDraw {
  id: string
  participantIds: string[]
  participantNames: Record<string, string>
  drawnAt: Date
  drawnBy: string
  drawnByName: string
}

export interface GroupProject {
  id: string
  name: string
  kind: GroupProjectKind
  status: GroupProjectStatus
  description: string
  estimatedBudget?: number
  contributionPlan?: import('@/domains/groups/contribution-model').ContributionPlan
  payoutFee?: import('@/domains/groups/payout-model').PayoutFee
  targetDate?: string
  participantIds: string[]
  participantNames: Record<string, string>
  payoutDraws?: GroupPayoutDraw[]
  payoutOrderDrawId?: string | null
  createdAt: Date
  updatedAt: Date
  createdBy: string
}

export interface GroupActivity {
  id: string
  description: string
  at: Date
  byId: string
  byName: string
}

export interface Group {
  id: string
  name: string
  label?: string
  description?: string
  coordinatorId?: string
  coordinatorName?: string
  guarantorId?: string
  guarantorName?: string
  projects?: GroupProject[]
  activity?: GroupActivity[]
  // L'appartenance reste stockée dans users.groupIds.
  // Audit
  createdAt: Date
  createdBy: string
  updatedAt: Date
  updatedBy?: string
}

export interface GroupFilters {
  searchQuery?: string
  createdBy?: string
  label?: string
}

/**
 * Type pour une souscription dans la collection subscriptions
 */
export interface Subscription {
  // Identifiant unique
  id: string

  // Référence vers l'utilisateur
  userId: string

  // Dates de validité
  dateStart: Date
  dateEnd: Date

  // Montant
  montant: number
  currency: string // 'EUR', 'XOF', etc.

  // Type de souscription
  type: MembershipType

  // Statut (peut être calculé ou stocké)
  isValid?: boolean

  // Métadonnées
  createdAt: Date
  updatedAt: Date
  createdBy: string // ID de l'administrateur qui a créé
  // Lien vers la fiche d'adhésion PDF (renouvellement)
  adhesionPdfURL?: string
}

/**
 * Type pour les statistiques des utilisateurs
 */
export interface UserStats {
  total: number
  active: number
  inactive: number
  byMembershipType: {
    adherant: number
    bienfaiteur: number
    sympathisant: number
  }
  withCar: number
  withoutCar: number
  newThisMonth: number
  newThisYear: number
}

/**
 * Type pour les filtres des utilisateurs
 */
export interface UserFilters {
  membershipType?: MembershipType[]
  roles?: UserRole[]
  nationality?: string[]
  hasCar?: boolean
  isActive?: boolean
  searchQuery?: string // Recherche dans nom, prénom, email, matricule

  // Filtres par adresse
  province?: string
  city?: string
  arrondissement?: string
  district?: string

  // Filtres professionnels
  companyName?: string
  profession?: string

  page?: number
  limit?: number
  orderByField?: string
  orderByDirection?: 'asc' | 'desc'
}

// ================== TYPES POUR LES ENTREPRISES ET PROFESSIONS ==================

/**
 * Type pour une entreprise dans la collection companies
 */
export interface CompanyAddress {
  province?: string
  city?: string
  district?: string
}

export interface Company {
  id: string
  name: string
  normalizedName: string // Nom normalisé pour la recherche
  address?: CompanyAddress & {
    arrondissement?: string
    additionalInfo?: string
  }
  industry?: string
  employeeCount?: number
  createdAt: Date
  updatedAt: Date
  createdBy: string // ID de l'administrateur qui a créé
}

/**
 * Type pour une profession dans la collection professions
 */
export interface Profession {
  id: string
  name: string
  normalizedName: string // Nom normalisé pour la recherche
  category?: string
  description?: string
  createdAt: Date
  updatedAt: Date
  createdBy: string // ID de l'administrateur qui a créé
}

/**
 * Type pour la recherche d'entreprise
 */
export interface CompanySearchResult {
  found: boolean
  company?: Company
  suggestions?: string[] // Suggestions si pas trouvé
}

/**
 * Type pour la recherche de profession
 */
export interface ProfessionSearchResult {
  found: boolean
  profession?: Profession
  suggestions?: string[] // Suggestions si pas trouvé
}

// ================== TYPES POUR LA CRÉATION DE CONTRATS ==================

/**
 * Type pour le formulaire de création de contrat
 */
export interface ContractFormData {
  // Étape 1: Sélection du type de contrat
  contractType: 'INDIVIDUAL' | 'GROUP'
  memberId?: string
  groupeId?: string

  // Étape 2: Configuration de la caisse
  caisseType:
    | 'STANDARD'
    | 'JOURNALIERE'
    | 'LIBRE'
    | 'STANDARD_CHARITABLE'
    | 'JOURNALIERE_CHARITABLE'
    | 'LIBRE_CHARITABLE'
  monthlyAmount: number
  monthsPlanned: number

  // Étape 3: Planification des versements
  firstPaymentDate: string

  // Étape 3: Document PDF du contrat signé
  contractPdf?: File

  // Étape 3: Contact d'urgence
  emergencyContact?: EmergencyContact

  // Métadonnées
  isValid: boolean
  currentStep: number
}

/**
 * Type pour les résultats de recherche d'entités (membres/groupes)
 */
export interface EntitySearchResult {
  id: string
  displayName: string
  type: 'member' | 'group'
  additionalInfo: string // matricule, nom du groupe, etc.
  photoURL?: string
  contacts?: string[]
}

/**
 * Type pour les filtres de recherche d'entités
 */
export interface EntitySearchFilters {
  type: 'member' | 'group' | 'both'
  searchQuery: string
  limit: number
}

/**
 * Type pour la validation des paramètres de caisse
 */
export interface CaisseValidationResult {
  isValid: boolean
  isLoading: boolean
  error?: string
  settings?: any
}

/**
 * Type pour les étapes du formulaire
 */
export interface ContractFormStep {
  id: number
  title: string
  description: string
  isCompleted: boolean
  isActive: boolean
  isValid: boolean
}

/**
 * Type pour la navigation entre les étapes
 */
export interface ContractFormNavigation {
  currentStep: number
  totalSteps: number
  canGoNext: boolean
  canGoPrev: boolean
  canSubmit: boolean
}

// ================== TYPES POUR LES CONTRATS CAISSE ==================

/**
 * Interface pour les documents PDF des remboursements
 */
export interface RefundDocument {
  id: string
  url: string
  path: string
  uploadedAt: Date
  uploadedBy: string
  originalFileName: string
  fileSize: number
  status: 'active' | 'archived' | 'replaced'
}

/**
 * Interface pour les remboursements avec documents
 */
export interface RefundWithDocument {
  id: string
  preparedRevision?: string
  type: 'FINAL' | 'EARLY' | 'DEFAULT'
  status: 'PENDING' | 'APPROVED' | 'PAID' | 'ARCHIVED'
  amountNominal: number
  amountBonus: number
  deadlineAt?: Date
  reason?: string
  withdrawalDate?: Date
  withdrawalTime?: string
  withdrawalAmount?: number
  withdrawalMode?: 'cash' | 'bank_transfer' | 'airtel_money' | 'mobicash' | 'other'
  withFees?: boolean
  paymentMethodOther?: string
  withdrawalProofUrl?: string
  withdrawalProofPath?: string
  document?: RefundDocument
  createdAt: Date
  updatedAt: Date
}

/**
 * Interface pour les contrats de caisse avec documents
 */
export interface CaisseContract {
  id?: string
  earlyWithdrawalDraft?: import('@/services/caisse/early-withdrawal-draft').EarlyWithdrawalDraft
  memberId: string
  groupeId?: string
  contractType: 'INDIVIDUAL' | 'GROUP'
  caisseType:
    | 'STANDARD'
    | 'JOURNALIERE'
    | 'LIBRE'
    | 'STANDARD_CHARITABLE'
    | 'JOURNALIERE_CHARITABLE'
    | 'LIBRE_CHARITABLE'
  monthlyAmount: number
  monthsPlanned: number
  status: string
  nominalPaid: number
  bonusAccrued: number
  penaltiesTotal: number
  currentMonthIndex: number
  withdrawLockedUntilM: number
  contractStartAt?: Date
  contractEndAt?: Date
  nextDueAt?: Date
  payments: any[]
  refunds: RefundWithDocument[]
  contractPdf?: {
    url: string
    path: string
    uploadedAt: Date
    originalFileName: string
    fileSize: number
  }
  memberSignedDocumentId?: string
  memberSignedStatus?: 'PENDING_ADMIN' | 'VALIDATED' | 'REJECTED'
  memberSignedAt?: Date
  searchableText?: string
  searchableTextFirstNameFirst?: string
  searchableTextMatriculeFirst?: string
  /** Mots normalisés pour recherche "contient" (ex. MEYE trouve ONDO MEYE) */
  searchableWords?: string[]
  emergencyContact?: EmergencyContact
  createdAt: Date
  updatedAt: Date
}

/**
 * Statuts possibles pour une demande de contrat Caisse Spéciale
 */
export type CaisseSpecialeDemandStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CONVERTED'

/**
 * Interface pour une demande de contrat Caisse Spéciale
 */
export interface CaisseSpecialeDemand {
  id: string // Format: MK_DEMANDE_CS_{matricule}_{date}_{heure}
  
  // Informations du demandeur
  memberId?: string // Pour demande individuelle
  groupeId?: string // Pour demande de groupe
  contractType: 'INDIVIDUAL' | 'GROUP'
  
  // Informations de la demande
  caisseType:
    | 'STANDARD'
    | 'JOURNALIERE'
    | 'LIBRE'
    | 'STANDARD_CHARITABLE'
    | 'JOURNALIERE_CHARITABLE'
    | 'LIBRE_CHARITABLE'
  monthlyAmount: number // Montant mensuel souhaité
  monthsPlanned: number // Durée souhaitée (en mois)
  memberGender?: string // Sexe du demandeur (dénormalisé pour filtres)
  desiredDate: string // Date souhaitée pour le début du contrat (format: YYYY-MM-DD)
  cause?: string // Raison de la demande (optionnel)
  
  // Statut et décision
  status: CaisseSpecialeDemandStatus
  
  // Traçabilité de l'acceptation (5.1)
  approvedBy?: string
  approvedAt?: Date
  approvedByName?: string
  approveReason?: string
  
  // Traçabilité du refus (5.5)
  rejectedBy?: string
  rejectedAt?: Date
  rejectedByName?: string
  rejectReason?: string
  
  // Traçabilité de la conversion (5.12)
  convertedBy?: string
  convertedAt?: Date
  convertedByName?: string
  
  // Traçabilité générique (rétrocompatibilité)
  decisionMadeAt?: Date
  decisionMadeBy?: string
  decisionMadeByName?: string
  decisionReason?: string
  
  // Traçabilité de la réouverture (5.9)
  reopenedAt?: Date
  reopenedBy?: string
  reopenedByName?: string
  reopenReason?: string
  
  // Lien vers le contrat créé (si convertie)
  contractId?: string // ID du contrat créé depuis cette demande
  
  // Contact d'urgence (C.0 - V2)
  emergencyContact?: EmergencyContact
  
  // Champs de recherche dénormalisés (C.8 - V2)
  searchableText?: string
  searchableTextFirstNameFirst?: string
  searchableTextMatriculeFirst?: string
  
  // Métadonnées
  createdAt: Date
  updatedAt: Date
  createdBy: string // ID de l'agent qui a créé la demande
  updatedBy?: string // ID de l'agent qui a modifié la demande
}

/**
 * Filtres pour la recherche de demandes Caisse Spéciale
 */
export interface CaisseSpecialeDemandFilters {
  status?: CaisseSpecialeDemandStatus | 'all'
  contractType?: 'INDIVIDUAL' | 'GROUP' | 'all'
  caisseType?:
    | 'STANDARD'
    | 'JOURNALIERE'
    | 'LIBRE'
    | 'STANDARD_CHARITABLE'
    | 'JOURNALIERE_CHARITABLE'
    | 'LIBRE_CHARITABLE'
    | 'all'
  memberId?: string
  groupeId?: string
  decisionMadeBy?: string // Filtrer par agent qui a pris la décision
  createdAtFrom?: Date // Filtre par date de création (début)
  createdAtTo?: Date // Filtre par date de création (fin)
  desiredDateFrom?: Date // Filtre par date souhaitée (début)
  desiredDateTo?: Date // Filtre par date souhaitée (fin)
  search?: string // Recherche textuelle (nom, prénom, matricule via searchableText*)
  requestedAmountMin?: number // Montant demandé total min (mensualité * mois)
  requestedAmountMax?: number // Montant demandé total max (mensualité * mois)
  monthsPlannedMin?: number // Nombre de mois min
  monthsPlannedMax?: number // Nombre de mois max
  monthlyAmountMin?: number // Mensualité min
  monthlyAmountMax?: number // Mensualité max
  memberGender?: 'Homme' | 'Femme' | 'all'
  sortBy?: 'date' | 'alphabetical' | 'requestedAmount'
  sortOrder?: 'asc' | 'desc'
  page?: number
  limit?: number | null
}

/**
 * Résultat paginé des demandes Caisse Spéciale
 */
export interface CaisseSpecialeDemandsPaginated {
  items: CaisseSpecialeDemand[]
  total: number
}

/**
 * Statistiques des demandes Caisse Spéciale
 */
export interface CaisseSpecialeDemandStats {
  total: number // Total de toutes les demandes
  pending: number // Demandes en attente
  approved: number // Demandes acceptées
  rejected: number // Demandes refusées
  converted: number // Demandes converties en contrats
}

// ================== TYPES POUR LES DOCUMENTS ==================

/**
 * Types de documents possibles
 */
export type DocumentType = 
  | 'ADHESION_CS'      // Contrat d'adhésion Caisse Spéciale
  | 'ADHESION_CI'      // Contrat d'adhésion Caisse Imprévue
  | 'ADHESION'         // Contrat d'adhésion général
  | 'CANCELED_CS'      // Contrat d'annulation Caisse Spéciale
  | 'CANCELED_CI'      // Contrat d'annulation Caisse Imprévue
  | 'FINISHED_CS'      // Contrat de fin Caisse Spéciale
  | 'FINISHED_CI'      // Contrat de fin Caisse Imprévue
  | 'SUPPORT_CI'       // Document de demande de support Caisse Imprévue
  | 'EARLY_REFUND_CI'  // Document de retrait anticipé Caisse Imprévue
  | 'FINAL_REFUND_CI'  // Document de remboursement final Caisse Imprévue
  | 'EARLY_REFUND_CS'  // Document de retrait anticipé Caisse Spéciale
  | 'FINAL_REFUND_CS'  // Document de remboursement final Caisse Spéciale
  | 'CHARITY_EVENT_MEDIA'         // Média d'évènement Bienfaiteur
  | 'CHARITY_CONTRIBUTION_RECEIPT' // Reçu de contribution Bienfaiteur
  | 'CHARITY_EVENT_REPORT'         // Rapport d'évènement Bienfaiteur
  | 'PLACEMENT_CONTRACT'           // Contrat de placement
  | 'PLACEMENT_COMMISSION_PROOF'   // Preuve de commission placement
  | 'PLACEMENT_EARLY_EXIT_PROOF'   // Preuve image retrait anticipé placement
  | 'PLACEMENT_EARLY_EXIT_QUITTANCE' // Quittance de retrait anticipé placement
  | 'PLACEMENT_FINAL_QUITTANCE'      // Quittance finale placement
  | 'PLACEMENT_EARLY_EXIT_ADDENDUM'   // Avenant retrait anticipé placement
  | 'PLACEMENT_EARLY_EXIT_DOCUMENT'   // Document PDF signé de retrait anticipé
  | 'CREDIT_SPECIALE_CONTRACT'     // Contrat crédit spéciale
  | 'CREDIT_SPECIALE_CONTRACT_SIGNED' // Contrat crédit spéciale signé
  | 'CREDIT_SPECIALE_RECEIPT'      // Reçu de paiement crédit spéciale
  | 'CREDIT_SPECIALE_DISCHARGE'    // Décharge crédit spéciale
  | 'CREDIT_SPECIALE_QUITTANCE'    // Quittance remplie (template + infos contrat)
  | 'CREDIT_SPECIALE_QUITTANCE_SIGNED' // Quittance signée par le membre

/**
 * Formats de documents possibles
 */
export type DocumentFormat = 
  | 'pdf'
  | 'word'
  | 'excel'
  | 'image'
  | 'text'

// ================== TYPES POUR CRÉDIT SPÉCIALE / FIXE / AIDE ==================

/**
 * Types de crédit possibles
 */
export type CreditType = 'SPECIALE' | 'FIXE' | 'AIDE'

/**
 * Statut d'une demande de crédit
 */
export type CreditDemandStatus = 'PENDING' | 'APPROVED' | 'REJECTED'

/**
 * Statut d'un contrat de crédit
 */
export type CreditContractStatus = 
  | 'DRAFT'           // Brouillon (demande créée, pas encore validée)
  | 'PENDING'          // En attente de validation
  | 'APPROVED'         // Approuvé, en attente de simulation
  | 'SIMULATED'        // Simulation effectuée, en attente de contrat
  | 'ACTIVE'           // Contrat signé et actif
  | 'OVERDUE'          // En retard de paiement
  | 'PARTIAL'          // Partiellement remboursé
  | 'TRANSFORMED'      // Transformé en crédit fixe après 7 mois
  | 'BLOCKED'          // Bloqué (pénalités impayées)
  | 'DISCHARGED'       // Déchargé (remboursement complet)
  | 'CLOSED'           // Clos
  | 'WRITTEN_OFF'      // Clôturé en perte : défaut de paiement, le reste dû est abandonné
  | 'EXTENDED'         // Étendu (remplacé par une augmentation de crédit)

/**
 * Moyen de paiement pour crédit spéciale (aligné sur caisse spéciale / caisse imprévue)
 */
export type CreditPaymentMode = 'airtel_money' | 'mobicash' | 'cash' | 'bank_transfer'

/**
 * Données du remboursement final (lors du téléversement de la quittance signée)
 */
export interface SignedQuittanceUploadData {
  paymentMode: 'airtel_money' | 'mobicash' | 'cash' | 'bank_transfer' | 'other'
  withFees?: boolean
  methodOther?: string
  repaidAtDate: string
  repaidAtTime: string
  comment?: string
}

/**
 * Type pour une demande de crédit
 */
export interface GroupCreditProjectLink {
  groupId: string
  projectId: string
  collectiveRequestId?: string
  contributionId?: string
  contributionPeriod?: string
  groupName?: string
  projectName?: string
  linkedAt?: Date
  linkedBy?: string
  linkedByName?: string
}

export interface CreditDemand {
  id: string
  clientId: string
  groupProject?: GroupCreditProjectLink | null
  clientFirstName: string
  clientLastName: string
  clientContacts: string[]
  creditType: CreditType
  amount?: number
  monthlyPaymentAmount?: number
  desiredDate: string // Date souhaitée pour le crédit
  cause: string
  status: CreditDemandStatus
  approvedAt?: Date
  guarantorId?: string
  guarantorFirstName?: string
  guarantorLastName?: string
  guarantorRelation?: string
  guarantorIsMember: boolean
  eligibilityOverride?: {
    justification: string
    adminId: string
    adminName: string
    createdAt: Date
  }
  adminComments?: string // Commentaires/motif d'approbation ou de rejet
  score?: number // Score de fiabilité (0-10, admin-only)
  scoreUpdatedAt?: Date
  contractId?: string // Relation 1:1 avec le contrat (une demande = un seul contrat)
  /** Achat à crédit en boutique partenaire (crédit spécial remboursé en 2 ou 3 mensualités). */
  shopPurchase?: CreditShopPurchase
  /** Reprise en crédit spécial du reste dû d'un crédit aide transformé : pas de décaissement. */
  takeover?: CreditTakeover
  createdAt: Date
  updatedAt: Date
  createdBy: string
  updatedBy?: string
}

/** Bascule d'un crédit aide « Transformé » vers un crédit spécial. */
export interface CreditTakeover {
  sourceContractId: string
  sourceCreditType: 'AIDE'
  /** Capital restant repris : montant imposé du crédit spécial. */
  amount: number
}

/**
 * Mois de repos (report d'échéance sans paiement ni pénalité)
 */
export interface RestMonth {
  monthNumber: number // Mois calendaire (1, 2, …)
  reason: string
  recordedBy: string
  recordedByName: string
  recordedAt: Date
}

export interface CreditContractCycle {
  cycleNumber: number
  type: 'INITIAL' | 'AUGMENTATION'
  amount: number
  interestRate: number
  monthlyPaymentAmount: number
  totalAmount: number
  duration: number
  firstPaymentDate: Date
  startedAt: Date
  /** Date de saisie du cycle, distincte de son départ effectif. */
  recordedAt?: Date
  customSchedule?: Array<{ month: number; amount: number }>
  restMonths?: RestMonth[]
  additionalAmount?: number
  carriedCapital?: number
  cause?: string
  desiredDate?: string
  createdBy?: string
  fixedTransitionMode?: 'AUTOMATIC' | 'MANUAL'
  fixedTransitionAt?: Date
  fixedTransitionBy?: string
  fixedTransitionReason?: string
  fixedTransitionStartMonth?: number
  /** PDF contrat généré pour ce cycle. */
  contractUrl?: string
  /** PDF contrat signé téléversé pour ce cycle. */
  signedContractUrl?: string
  /** Chemin Storage du contrat signé (pour remplacement/nettoyage). */
  signedContractPath?: string
  /** ID document lié au contrat signé de ce cycle. */
  signedContractDocumentId?: string
}

/**
 * Unité de durée d'un crédit : mois (défaut, crédits existants) ou semaines
 * (crédit spécial court terme de 1 à 3 semaines, remboursé en une seule fois).
 */
export type CreditDurationUnit = 'MONTHS' | 'WEEKS'

/**
 * Mode de remboursement d'un crédit spécial :
 * - absent / 'DEGRESSIVE' : intérêts mensuels sur le capital restant (crédit spécial classique) ;
 * - 'FLAT' : intérêts appliqués une seule fois, remboursés en N mensualités égales
 *   (achat à crédit en boutique partenaire, 2 ou 3 mois).
 */
export type CreditRepaymentModel = 'DEGRESSIVE' | 'FLAT'

/** Statut du règlement du vendeur (boutique partenaire) par l'association. */
export type ShopPurchaseVendorStatus = 'PENDING' | 'PAID' | 'DELIVERED'

export const SHOP_PURCHASE_VENDOR_STATUS_LABELS: Record<ShopPurchaseVendorStatus, string> = {
  PENDING: 'Vendeur à régler',
  PAID: 'Vendeur réglé',
  DELIVERED: 'Article livré',
}

/**
 * Achat à crédit dans la boutique d'un membre partenaire. L'association règle
 * le vendeur (prix moins la remise négociée), le membre rembourse l'association.
 */
export interface CreditShopPurchase {
  shopId: string
  shopName: string
  shopOwnerMemberId?: string
  shopOwnerName?: string
  /** Article(s) acheté(s). */
  article: string
  /** Article du catalogue de la boutique (absent pour les achats saisis à la main par l'admin). */
  articleId?: string
  quantity?: number
  /** Prix unitaire de l'article au moment de la demande. */
  unitPrice?: number
  /** Prix public payé par le membre (montant financé) : prix unitaire × quantité. */
  price: number
  /** Nombre de mensualités choisi par le membre dans sa demande. */
  desiredInstallments?: 2 | 3
  /** Motif, montré au membre, quand l'admin retient un autre nombre de mensualités. */
  installmentsChangeReason?: string
  /** Remise accordée par la boutique à l'association, en % (copiée de la boutique). */
  discountPercent: number
  /** Montant versé au vendeur : prix − remise. */
  vendorAmount: number
  /** Devis / facture pro forma du vendeur. */
  quoteUrl?: string
  quotePath?: string
  vendorStatus: ShopPurchaseVendorStatus
  vendorPayment?: {
    paidAt: Date
    mode: PaymentMode
    reference?: string
    proofUrl?: string
    proofPath?: string
    paidBy: string
    paidByName?: string
  }
  delivery?: {
    deliveredAt: Date
    confirmedBy: string
    confirmedByName?: string
    comment?: string
  }
}

/**
 * Type pour un contrat de crédit
 */
/** Clôture d'un contrat de crédit en perte (défaut de paiement, décision SuperAdmin). */
export interface CreditWriteOff {
  writtenOffAt: Date
  writtenOffBy: string
  writtenOffByName?: string
  motif: string
  /** Reste dû (capital + intérêts) au moment de la clôture. */
  amountRemaining: number
  /** Pénalités impayées au moment de la clôture. */
  unpaidPenalties: number
  /** Commission du garant gagnée mais non versée, annulée par la clôture. */
  guarantorCommissionCancelled: number
}

/** Somme récupérée auprès du membre après une clôture en perte : elle réduit la perte. */
export interface CreditRecovery {
  id: string
  amount: number
  date: Date
  mode: CreditPaymentMode
  comment?: string
  recordedBy: string
  recordedByName?: string
  recordedAt: Date
}

/** Versement de manque à gagner sur un contrat terminé (même saisie qu'un versement). */
export interface CreditMissedEarningsPayment extends CreditRecovery {
  /** Heure du versement (HH:mm). */
  paymentTime?: string
  withFees?: boolean
  agentRecouvrementId?: string
  proofUrl?: string
  proofPath?: string
}

export interface CreditContract {
  id: string
  demandId: string
  parentContractId?: string // Référence au contrat parent (ancienne augmentation, ou crédit aide repris)
  clientId: string
  groupProject?: GroupCreditProjectLink | null
  /** Cycles de crédit conservés dans le même contrat (augmentation = nouveau cycle). */
  creditCycles?: CreditContractCycle[]
  /** Départ initial du calendrier, distinct de la remise des fonds et de la saisie. */
  initialStartAt?: Date
  /** Mois de repos enregistrés (échéances reportées sans pénalité) */
  restMonths?: RestMonth[]
  clientFirstName: string
  clientLastName: string
  clientContacts: string[]
  creditType: CreditType
  amount: number
  interestRate: number
  monthlyPaymentAmount: number
  totalAmount: number // Montant + intérêts
  duration: number // Durée en mois, ou en semaines si `durationUnit` vaut 'WEEKS'
  /** Absent = 'MONTHS'. 'WEEKS' : forfait initial de 1 à 3 semaines, puis échéances hebdomadaires. */
  durationUnit?: CreditDurationUnit
  /** Absent = 'DEGRESSIVE'. 'FLAT' : intérêts une fois, N mensualités égales. */
  repaymentModel?: CreditRepaymentModel
  /** Achat à crédit en boutique partenaire. */
  shopPurchase?: CreditShopPurchase
  /** Échéancier personnalisé (simulation personnalisée) : montant par mois. Si présent, le PDF utilise ces montants au lieu de recalculer. */
  customSchedule?: Array<{ month: number; amount: number }>
  firstPaymentDate: Date
  nextDueAt?: Date
  status: CreditContractStatus
  amountPaid: number
  amountRemaining: number
  guarantorId?: string
  guarantorFirstName?: string
  guarantorLastName?: string
  guarantorRelation?: string
  guarantorIsMember: boolean
  guarantorIsParrain: boolean // Si le garant a parrainé le client
  guarantorRemunerationPercentage: number // % du montant global (capital + intérêts) pour le parrain (0-5%, 2% par défaut, calculé sur max 7 mois)
  emergencyContact?: EmergencyContact // Contact d'urgence
  disbursementPaymentMode?: PaymentMode
  disbursementWithFees?: boolean
  disbursementLocation?: string
  disbursementDate?: Date
  disbursementPaymentMethodOther?: string
  contractUrl?: string // URL du contrat PDF généré
  signedContractUrl?: string // URL du contrat signé téléversé
  signedContractPath?: string // Chemin Storage du contrat signé (pour cleanup remplacement)
  signedContractDocumentId?: string // ID document (collection documents) du contrat signé
  dischargeUrl?: string // URL de la décharge
  dischargeMotif?: string // Motif de la décharge (remboursement final)
  dischargedBy?: string // Admin UID ayant validé la décharge
  signedQuittanceUrl?: string // URL de la quittance signée par le membre
  signedQuittanceDocumentId?: string // ID du document quittance signée
  /** Moyen de paiement du remboursement final (lors du téléversement quittance signée) */
  finalRepaymentPaymentMode?: 'airtel_money' | 'mobicash' | 'cash' | 'bank_transfer' | 'other'
  /** Remboursement avec frais (true) ou sans frais (false) — pour Airtel Money / Mobicash uniquement */
  finalRepaymentWithFees?: boolean
  /** Libellé du moyen de remboursement lorsque finalRepaymentPaymentMode === 'other' */
  finalRepaymentMethodOther?: string
  /** Date et heure du remboursement final */
  finalRepaymentRepaidAt?: Date
  /** Commentaire admin lors de l'enregistrement du remboursement final */
  finalRepaymentComment?: string
  /** Dernière modification de la quittance signée : UID de l'admin */
  finalRepaymentModifiedBy?: string
  /** Nom et prénom de l'admin ayant modifié la quittance signée */
  finalRepaymentModifiedByName?: string
  /** Date de la dernière modification de la quittance signée */
  finalRepaymentModifiedAt?: Date
  /** Motif de modification saisi par l'admin */
  finalRepaymentModificationMotif?: string
  closedAt?: Date // Date de clôture du contrat
  closedBy?: string // Admin UID ayant clôturé le contrat
  motifCloture?: string // Motif de clôture
  /** Clôture en perte (statut WRITTEN_OFF). */
  writeOff?: CreditWriteOff
  /** Sommes récupérées après la clôture en perte. */
  writeOffRecoveries?: CreditRecovery[]
  /** Manque à gagner encaissé après la fin du contrat (le contrat reste clôturé). */
  missedEarningsPayments?: CreditMissedEarningsPayment[]
  activatedAt?: Date
  fundsReleasedAt?: Date
  dischargedAt?: Date
  transformedAt?: Date
  /** Crédit aide transformé : demande de reprise en crédit spécial. */
  takeoverDemandId?: string
  /** Crédit aide transformé : crédit spécial qui reprend le reste dû. */
  takeoverContractId?: string
  /** Date de la bascule effective : les pénalités après terme s'arrêtent là. */
  takeoverAt?: Date
  fixedTransitionMode?: 'AUTOMATIC' | 'MANUAL'
  fixedTransitionAt?: Date
  fixedTransitionBy?: string
  fixedTransitionReason?: string
  fixedTransitionStartMonth?: number
  extendedAt?: Date // Date de saisie du rajout ; son départ effectif est porté par le cycle.
  /** Montant initial du crédit (avant rajout). Égal à amount si aucun rajout. */
  initialAmount?: number
  /** Montant du rajout (une seule augmentation autorisée par contrat). */
  rajoutAmount?: number
  /** True si un rajout a déjà été effectué (bouton "Augmenter le crédit" désactivé). */
  rajoutEffectue?: boolean
  blockedAt?: Date
  blockedReason?: string // Peut contenir le motif ou l'ID du nouveau contrat
  score?: number // Score de fiabilité (0-10, admin-only)
  scoreUpdatedAt?: Date
  createdAt: Date
  updatedAt: Date
  createdBy: string
  updatedBy?: string
}

/**
 * Type pour une échéance de crédit (installment)
 */
export interface CreditInstallment {
  id: string
  creditId: string
  installmentNumber: number // Numéro de l'échéance (1, 2, 3, ...)
  dueDate: Date // Date d'échéance
  principalAmount: number // Montant du capital pour cette échéance
  interestAmount: number // Montant des intérêts pour cette échéance
  totalAmount: number // Montant total à payer (principal + intérêts)
  paidAmount: number // Montant payé pour cette échéance
  remainingAmount: number // Montant restant à payer
  status: 'PENDING' | 'DUE' | 'PARTIAL' | 'PAID' | 'OVERDUE' // Statut de l'échéance
  paidAt?: Date // Date de paiement complet
  paymentId?: string // ID du paiement qui a complété cette échéance
  createdAt: Date
  updatedAt: Date
  createdBy: string
  updatedBy?: string
}

/**
 * Type pour un versement de crédit
 */
export interface CreditPayment {
  id: string
  creditId: string
  installmentId?: string // ID de l'échéance à laquelle ce paiement est lié
  amount: number // Montant total du paiement
  principalAmount: number // Montant du capital payé
  interestAmount: number // Montant des intérêts payés
  penaltyAmount: number // Montant des pénalités payées (si applicable)
  paymentDate: Date
  paymentTime: string
  mode: CreditPaymentMode
  /** Airtel Money / Mobicash : true = avec frais, false = sans frais (undefined si autre mode) */
  withFees?: boolean
  proofUrl?: string
  comment?: string
  note?: number // Note sur 10
  reference?: string // Référence unique du paiement
  receiptUrl?: string // URL du reçu PDF
  agentRecouvrementId?: string // ID de l'agent ayant collecté le paiement
  createdAt: Date
  updatedAt: Date
  createdBy: string
  updatedBy?: string
  modificationReason?: string
}

/**
 * Type pour une pénalité
 */
export interface CreditPenalty {
  id: string
  creditId: string
  installmentId: string // ID de l'échéance concernée
  amount: number
  daysLate: number
  dueDate: Date // Date d'échéance de l'installment
  paid: boolean
  paidAt?: Date
  paymentTime?: string
  paymentMode?: CreditPaymentMode
  withFees?: boolean
  proofUrl?: string
  proofPath?: string
  agentRecouvrementId?: string
  paymentComment?: string
  paymentRecordedBy?: string
  paymentRecordedAt?: Date
  paymentUpdatedBy?: string
  paymentUpdatedAt?: Date
  paymentId?: string // ID du paiement qui a payé cette pénalité
  reported: boolean // Si le client a choisi de reporter
  createdAt: Date
  updatedAt: Date
  createdBy: string
  updatedBy?: string
}

/**
 * Type pour la rémunération du garant
 */
export interface GuarantorRemuneration {
  id: string
  creditId: string
  guarantorId: string
  paymentId: string
  amount: number // Taux du contrat × capital restant au début du mois
  month: number // Mois concerné, relatif au cycle
  /** Cycle du contrat (1 = initial, 2+ = après rajout). Absent sur les documents antérieurs. */
  cycleNumber?: number
  createdAt: Date
  updatedAt: Date
  createdBy: string
  updatedBy?: string
}

/**
 * Moyen de paiement pour le versement au garant (aligné caisse / crédit spéciale)
 */
export type GuarantorPaymentMode = 'airtel_money' | 'mobicash' | 'cash' | 'bank_transfer'

/**
 * Enregistrement du paiement effectué par l'association au garant (preuve de versement de la commission)
 */
export interface GuarantorPayment {
  id: string
  creditId: string
  guarantorId: string
  paymentDate: Date
  paymentTime: string
  amount: number
  mode: GuarantorPaymentMode
  proofUrl?: string
  proofPath?: string
  reference?: string
  comment?: string
  createdBy: string
  createdAt: Date
  updatedAt: Date
}

/**
 * Type pour une simulation standard
 */
export interface StandardSimulation {
  remainingAtMaxDuration?: number // Solde restant au 7ème mois pour crédit spéciale
  suggestedMonthlyPayment?: number // Mensualité suggérée pour rembourser en 7 mois
  amount: number
  interestRate: number
  monthlyPayment: number
  firstPaymentDate: Date
  duration: number // Calculé
  /** Absent = 'MONTHS'. */
  durationUnit?: CreditDurationUnit
  /** Achat en boutique : motif si le nombre de mensualités diffère du choix du membre. */
  installmentsChangeReason?: string
  totalAmount: number // Montant + intérêts
  isValid: boolean // Si respecte les limites (7 mois spéciale, 3 mois aide)
  suggestedMinimumAmount?: number // Si dépasse les limites
}

/**
 * Type pour une simulation personnalisée
 */
export interface CustomSimulation {
  amount: number
  interestRate: number
  monthlyPayments: Array<{
    month: number
    amount: number
  }>
  firstPaymentDate: Date
  duration: number // Calculé
  totalAmount: number // Montant + intérêts
  isValid: boolean
  suggestedMinimumAmount?: number
}

/**
 * Interface pour un document
 */
export interface Document {
  id?: string
  type: DocumentType
  format: DocumentFormat
  libelle: string
  /** Nom original du fichier uploadé (optionnel pour anciens documents) */
  originalFileName?: string
  path: string
  url: string
  size: number
  memberId: string
  contractId?: string
  createdBy: string
  updatedBy: string
  createdAt: Date
  updatedAt: Date
}

// ================== TYPES POUR LE MODULE BIENFAITEUR ==================

/**
 * Statuts possibles pour un évènement de charité
 */
export type CharityEventStatus = 'draft' | 'upcoming' | 'ongoing' | 'closed' | 'archived'

/**
 * Type pour un évènement de charité (récollection)
 */
export interface CharityEvent {
  id: string
  title: string
  slug?: string
  description: string
  location: string
  startDate: Date
  endDate: Date
  minContributionAmount?: number
  targetAmount?: number
  currency: string
  coverPhotoUrl?: string | null
  coverPhotoPath?: string | null
  status: CharityEventStatus
  isPublic?: boolean
  totalCollectedAmount: number
  totalContributionsCount: number
  totalParticipantsCount: number
  totalGroupsCount: number
  createdAt: Date
  updatedAt: Date
  createdBy: string
  updatedBy?: string
}

/**
 * Type de participant à un évènement de charité
 */
export type CharityParticipantType = 'member' | 'group'

/**
 * Participant à un évènement de charité
 */
export interface CharityParticipant {
  id: string
  eventId: string
  participantType: CharityParticipantType
  memberId?: string // User.id
  groupId?: string  // Group.id
  totalAmount: number
  contributionsCount: number
  lastContributionAt?: Date
  createdAt: Date
  updatedAt: Date
  createdBy: string
  updatedBy?: string
}

/**
 * Type de contribution à un évènement de charité
 */
export type CharityContributionType = 'money' | 'in_kind'

/**
 * Statut d'une contribution
 */
export type CharityContributionStatus = 'pending' | 'confirmed' | 'canceled'

/**
 * Contribution à un évènement de charité
 */
export interface CharityContribution {
  id: string
  eventId: string
  participantId: string
  contributionType: CharityContributionType
  contributionDate?: Date
  payment?: Payment & { paymentType: 'Charity' }
  inKindDescription?: string
  estimatedValue?: number
  notes?: string
  proofUrl?: string
  proofPath?: string
  proofType?: 'image' | 'pdf' | 'other'
  receiptUrl?: string // PDF généré style CaisseImprevuePDF
  receiptPath?: string
  status: CharityContributionStatus
  createdAt: Date
  updatedAt: Date
  createdBy: string
  updatedBy?: string
}

export type CharityContributionInput = Omit<
  CharityContribution,
  'id' | 'participantId' | 'eventId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'
>

/**
 * Contribution enrichie avec les données du participant
 */
export interface EnrichedCharityContribution extends CharityContribution {
  participant?: {
    type: CharityParticipantType
    name: string
    groupName?: string
    photoURL?: string
  }
}

/**
 * Type de média pour un évènement de charité
 */
export type CharityMediaType = 'photo' | 'video'

/**
 * Média lié à un évènement de charité
 */
export interface CharityMedia {
  id: string
  eventId: string
  type: CharityMediaType
  url: string
  path: string
  thumbnailUrl?: string
  thumbnailPath?: string
  title?: string
  description?: string
  takenAt?: Date
  createdAt: Date
  createdBy: string
}

/**
 * Filtres pour la recherche d'évènements de charité
 */
export interface CharityEventFilters {
  status?: CharityEventStatus | 'all'
  dateFrom?: Date
  dateTo?: Date
  searchQuery?: string
  page?: number
  limit?: number
  orderByField?: string
  orderByDirection?: 'asc' | 'desc'
  lastDoc?: any // Document Firestore pour pagination
}

/**
 * Statistiques globales des évènements de charité
 */
export interface CharityGlobalStats {
  totalEventsThisYear: number
  totalCollectedAmount: number
  totalParticipants: number
  nextUpcomingEvent?: CharityEvent
}

// Labels français pour les statuts d'évènements de charité
export const CHARITY_EVENT_STATUS_LABELS: Record<CharityEventStatus, string> = {
  draft: 'Brouillon',
  upcoming: 'À venir',
  ongoing: 'En cours',
  closed: 'Terminé',
  archived: 'Archivé'
}

// ================== TYPES POUR LE MODULE VÉHICULE ==================

export type VehicleInsuranceStatus = 'active' | 'expires_soon' | 'expired'

export type VehicleType = string

export type VehicleEnergySource = 'essence' | 'diesel' | 'electrique' | 'hybride' | 'gaz' | 'autre'

export type VehicleInsuranceHolderType = 'member' | 'non-member'

export interface VehicleInsurance extends VehicleLocation {
  /** Prospect converti, rattaché après validation de l’assurance. */
  prospectId?: string
  id: string
  holderType: VehicleInsuranceHolderType
  city?: string
  primaryPhone?: string
  
  // Champs pour membre (si holderType === 'member')
  memberId?: string
  memberFirstName?: string
  memberLastName?: string
  memberMatricule?: string
  memberContacts?: string[]
  memberPhotoUrl?: string | null
  
  // Champs pour non-membre (si holderType === 'non-member')
  nonMemberFirstName?: string
  nonMemberLastName?: string
  nonMemberPhone1?: string
  nonMemberPhone2?: string | null
  
  sponsorMemberId?: string | null
  sponsorName?: string | null
  sponsorMatricule?: string | null
  sponsorContacts?: string[]
  vehicleType: VehicleType
  vehicleDescription?: string | null
  vehicleBrand?: string
  vehicleModel?: string
  vehicleYear?: number
  plateNumber?: string
  energySource?: VehicleEnergySource
  fiscalPower?: string
  insuranceCompany: string
  policyNumber: string
  warrantyMonths?: number
  premiumAmount: number
  currency: string
  startDate: Date
  endDate: Date
  status: VehicleInsuranceStatus
  notes?: string
  attachments?: {
    policyUrl?: string
    policyPath?: string
    receiptUrl?: string
    receiptPath?: string
  }
  renewalCount?: number
  lastRenewedAt?: Date
  createdAt: Date
  createdBy: string
  updatedAt: Date
  updatedBy?: string
  /**
   * Déclaration faite par le membre depuis son espace : brouillon, envoyée à
   * l'administration (en attente), refusée, ou validée après vérification chez
   * l'assureur partenaire. Absent = saisie par l'admin, donc validée.
   */
  declarationStatus?: VehicleDeclarationStatus
  submittedAt?: Date
  validatedAt?: Date
  validatedBy?: string
  rejectedAt?: Date
  rejectedBy?: string
  rejectionReason?: string
  /** Champs corrigés par l'admin à la validation (comparaison avec l'assureur partenaire). */
  declarationCorrections?: VehicleDeclarationCorrection[]
  /** Copie de la saisie du membre au moment de l'envoi (référence des corrections). */
  declaredValues?: Partial<Pick<VehicleInsurance, 'plateNumber' | 'vehicleType' | 'vehicleBrand' | 'vehicleModel' | 'vehicleYear' | 'energySource' | 'city' | 'fiscalPower' | 'insuranceCompany' | 'policyNumber' | 'warrantyMonths' | 'premiumAmount' | 'startDate' | 'endDate'>>
}

/**
 * Assureur partenaire (collection `vehicleInsurancePartners`, admins seulement) :
 * il verse à LE KARA une commission sur la prime de chaque véhicule assuré, et
 * LE KARA en reverse une part au parrain du dossier. Le titulaire membre peut
 * être son propre parrain.
 */
export interface VehicleInsurancePartner {
  id: string
  /** Nom tel qu'il est saisi sur les assurances (comparaison sans accents ni casse). */
  name: string
  /** Commission versée par l'assureur à LE KARA, en % de la prime. */
  commissionRate: number
  /** Part de cette commission reversée au parrain, en %. */
  memberSharePercent: number
  updatedAt?: Date
  updatedBy?: string
}

export type VehicleRewardStatus = 'AWAITING_PARTNER' | 'TO_PAY' | 'PAID'

export const VEHICLE_REWARD_STATUS_LABELS: Record<VehicleRewardStatus, string> = {
  AWAITING_PARTNER: 'Commission à recevoir',
  TO_PAY: 'À verser au membre',
  PAID: 'Versé au membre',
}

/**
 * Reversement d'une période d'assurance (collection `vehicleInsuranceRewards`,
 * admins seulement : le membre ne doit pas voir la commission de l'assureur).
 * Une ligne à la validation, puis une par renouvellement.
 */
export interface VehicleInsuranceReward {
  id: string
  insuranceId: string
  /** 0 à la validation, puis numéro du renouvellement. */
  periodIndex: number
  plateNumber?: string
  vehicleLabel?: string
  insuranceCompany: string
  startDate: Date
  endDate: Date
  premiumAmount: number
  /** Parrain du dossier ; il peut être le titulaire lui-même. */
  beneficiaryId: string
  beneficiaryMatricule?: string
  beneficiaryName: string
  commissionRate: number
  memberSharePercent: number
  /** Commission attendue de l'assureur (prime × taux). */
  expectedCommission: number
  /** Montant que le membre peut réclamer (commission × part ; recalculé à réception). */
  memberAmount: number
  status: VehicleRewardStatus
  partnerReceipt?: {
    amount: number
    receivedAt: Date
    reference?: string
    recordedBy: string
    recordedByName?: string
  }
  memberPayment?: {
    paidAt: Date
    mode: PaymentMode
    reference?: string
    proofUrl?: string
    proofPath?: string
    paidBy: string
    paidByName?: string
  }
  createdAt?: Date
  createdBy?: string
}

/** Correction d'un champ saisi par le membre : valeur déclarée et valeur retenue, affichables. */
export interface VehicleDeclarationCorrection {
  field: string
  label: string
  declared: string
  retained: string
}

export type VehicleDeclarationStatus = 'draft' | 'pending' | 'rejected' | 'validated'

/** Une assurance compte dans le suivi seulement une fois validée. */
export const isValidatedVehicleInsurance = (insurance: Pick<VehicleInsurance, 'declarationStatus'>) =>
  !insurance.declarationStatus || insurance.declarationStatus === 'validated'

export interface VehicleInsuranceFilters {
  quarterId?: string
  communeId?: string
  locationMissing?: boolean
  status?: VehicleInsuranceStatus | 'all'
  insuranceCompany?: string
  vehicleType?: VehicleType | 'all'
  searchQuery?: string
  sponsorMemberId?: string
  /** Assurances sans parrain enregistré (anciennes fiches surtout). */
  sponsorMissing?: boolean
  alphabeticalOrder?: 'asc' | 'desc'
  holderType?: VehicleInsuranceHolderType | 'all' // Filtrer par type de titulaire
  page?: number
  limit?: number
  orderByField?: string
  orderByDirection?: 'asc' | 'desc'
  /** Assurances validées (défaut), déclarations en attente de validation, ou tout. */
  declaration?: 'validated' | 'pending' | 'all'
}

export interface VehicleInsuranceListResult {
  items: VehicleInsurance[]
  total: number
  page: number
  limit: number
  hasNextPage: boolean
  hasPrevPage: boolean
  nextCursor?: any
}

export interface VehicleInsuranceStats {
  locations?: ReturnType<typeof import('@/domains/vehicles/location').vehicleLocationStats>
  totalInsured: number
  active: number
  expiresSoon: number
  expired: number
  membersCount: number // Nombre d'assurances pour membres
  nonMembersCount: number // Nombre d'assurances pour non-membres
  byCompany: Array<{ company: string; count: number }>
  byVehicleType: Array<{ type: VehicleType; count: number }>
  expiringSoonList: VehicleInsurance[]
  /** Déclarations de membres en attente de validation. */
  pendingDeclarations: number
}

export const VEHICLE_INSURANCE_STATUS_LABELS: Record<VehicleInsuranceStatus, string> = {
  active: 'Active',
  expires_soon: 'Expire bientôt',
  expired: 'Expirée'
}

// ================== TYPES PLACEMENT ==================

/**
 * Convention d'échéancier du placement.
 *
 * - `advance` : 1re commission le jour même du début, fin = début + (durée - 1).
 *   Comportement historique, conservé sur les placements créés avant le
 *   passage à terme échu.
 * - `arrears` : 1re commission un mois après le début, fin = début + durée.
 *   Convention des nouveaux placements, cohérente avec la règle de sortie
 *   anticipée (aucune commission tant qu'un mois complet n'est pas écoulé).
 *
 * Champ absent = `advance` : les documents antérieurs ne portent pas la clé.
 */
export type PlacementCommissionConvention = 'advance' | 'arrears'

export type PlacementStatus = 'Draft' | 'Active' | 'Closed' | 'EarlyExit' | 'Canceled'
export type CommissionStatus = 'Due' | 'Paid' | 'Partial' | 'Canceled'
export type PayoutMode = 'MonthlyCommission_CapitalEnd' | 'CapitalPlusCommission_End'
export type PlacementDemandStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CONVERTED'

// Types de documents placement : on réutilise DocumentType existant en ajoutant si besoin des variantes placement
export type PlacementDocumentType = DocumentType | 'PLACEMENT_CONTRACT' | 'PLACEMENT_COMMISSION_PROOF' | 'PLACEMENT_EARLY_EXIT_QUITTANCE' | 'PLACEMENT_FINAL_QUITTANCE' | 'PLACEMENT_EARLY_EXIT_ADDENDUM' | 'PLACEMENT_EARLY_EXIT_DOCUMENT'

export interface Placement {
  id: string
  benefactorId: string // User.id avec rôle Bienfaiteur
  benefactorName?: string
  benefactorPhone?: string
  urgentContact?: {
    name: string
    firstName?: string
    phone: string
    phone2?: string
    relationship?: string
    idNumber?: string
    typeId?: string
    documentPhotoUrl?: string
  }
  amount: number
  rate: number // taux de commission
  periodMonths: number // 1..7
  payoutMode: PayoutMode
  status: PlacementStatus
  /** Convention d'échéancier figée à la création. Absent = 'advance' (legacy). */
  commissionConvention?: PlacementCommissionConvention
  /** Début du placement, convenu à la demande. Distinct de `handoverDate`. */
  startDate?: Date
  endDate?: Date
  /**
   * Versements mensuels : date de la 1re commission choisie à la création. Le
   * même jour revient chaque mois. Absent : un mois après le début.
   */
  firstCommissionDate?: Date
  nextCommissionDate?: Date
  hasOverdueCommission?: boolean
  // Informations de remise initiale (création depuis demande)
  paymentMode?: PaymentMode
  withFees?: boolean // Airtel/Mobicash: true=avec frais, false=sans frais
  paymentMethodOther?: string // Libellé quand paymentMode = 'other'
  handoverLocation?: string // Lieu de remise des fonds
  handoverDate?: Date // Date de remise des fonds
  handoverTime?: string // Heure de remise (HH:mm)
  contractDocumentId?: string // Référence Document.id
  finalQuittanceDocumentId?: string
  earlyExitQuittanceDocumentId?: string
  earlyExitAddendumDocumentId?: string
  closingReason?: string // Motif de clôture du placement
  capitalRepaidAmount?: number // Capital intégral restitué à la clôture (FCFA)
  capitalRepaidAt?: Date // Date d'enregistrement de la restitution du capital
  createdAt: Date
  updatedAt: Date
  createdBy: string // User.id (Admin)
  updatedBy?: string // User.id (Admin)
}

export interface CommissionPaymentPlacement {
  id: string
  placementId: string
  dueDate: Date
  amount: number
  status: CommissionStatus
  paymentMode?: PaymentMode // Moyen de paiement utilisé pour la commission
  withFees?: boolean // Airtel/Mobicash: true=avec frais, false=sans frais
  paymentMethodOther?: string // Libellé quand paymentMode = 'other'
  paymentRecordedBy?: string // Admin qui a enregistré le paiement
  paymentRecordedAt?: Date // Date/heure d'enregistrement du paiement
  proofDocumentId?: string // Document.id
  receiptDocumentId?: string // Reçu / quittance payée
  paidAmount?: number // Montant réellement soumis et contrôlé lors du paiement (FCFA)
  paidAt?: Date
  /** Commission échue réglée avec le capital lors d'une sortie anticipée (comptée dans la sortie). */
  settledByEarlyExit?: boolean
  createdAt: Date
  updatedAt: Date
  createdBy: string // User.id (Admin)
  updatedBy?: string // User.id (Admin)
}

export interface EarlyExitPlacement {
  id: string
  placementId: string
  requestedAt: Date
  validatedAt?: Date
  commissionDue: number
  payoutAmount: number
  withdrawalDate?: Date // Date réelle du retrait demandé
  withdrawalTime?: string // Heure réelle du retrait demandé (HH:mm)
  withdrawalAmount?: number // Montant demandé au retrait
  paymentMode?: PaymentMode // Moyen de versement du retrait anticipé
  withFees?: boolean // Airtel/Mobicash: true=avec frais, false=sans frais
  paymentMethodOther?: string // Libellé quand paymentMode = 'other'
  paymentDate?: Date // Date effective du versement
  reason?: string // Motif du retrait anticipé
  withdrawalProofDocumentId?: string // Document.id de la preuve image du retrait
  documentPdfId?: string // Document.id du PDF de retrait anticipé signé
  quittanceDocumentId?: string // Document.id
  createdAt: Date
  updatedAt: Date
  createdBy: string // User.id (Admin)
  updatedBy?: string // User.id (Admin)
}

/**
 * Interface pour une demande de placement
 */
export interface PlacementDemand {
  id: string // Format: MK_DEMANDE_PL_{matriculeBienfaiteur}_{date}_{heure}
  
  // Informations du bienfaiteur
  benefactorId: string // User.id avec rôle Bienfaiteur (obligatoire)
  benefactorName?: string // Nom complet du bienfaiteur (prérempli)
  benefactorPhone?: string // Téléphone du bienfaiteur (prérempli)
  
  // Informations de la demande
  amount: number // Montant du placement souhaité (FCFA)
  rate: number // Taux de commission souhaité (0-100)
  periodMonths: number // Durée souhaitée (1-7 mois)
  payoutMode: 'MonthlyCommission_CapitalEnd' | 'CapitalPlusCommission_End' // Moyen de paiement souhaité
  desiredDate: string // Date souhaitée pour le début du placement (format: YYYY-MM-DD)
  cause?: string // Raison de la demande (optionnel)
  
  // Contact d'urgence (optionnel)
  urgentContact?: {
    name: string
    firstName?: string
    phone: string
    phone2?: string
    relationship?: string
    idNumber?: string
    typeId?: string
    documentPhotoUrl?: string
    memberId?: string
  }
  
  // Statut et décision
  status: PlacementDemandStatus
  
  // Traçabilité de l'acceptation/refus
  decisionMadeAt?: Date // Date de la décision
  decisionMadeBy?: string // ID de l'agent qui a pris la décision
  decisionMadeByName?: string // Nom complet de l'agent (prénom + nom)
  decisionReason?: string // Raison de l'acceptation ou du refus
  
  // Traçabilité de la réouverture (si refusée puis réouverte)
  reopenedAt?: Date // Date de la réouverture
  reopenedBy?: string // ID de l'agent qui a réouvert la demande
  reopenedByName?: string // Nom complet de l'agent qui a réouvert (prénom + nom)
  reopenReason?: string // Motif de la réouverture
  
  // Lien vers le placement créé (si convertie)
  placementId?: string // ID du placement créé depuis cette demande
  
  // Métadonnées
  createdAt: Date
  updatedAt: Date
  createdBy: string // ID de l'agent qui a créé la demande
  updatedBy?: string // ID de l'agent qui a modifié la demande
}

/**
 * Filtres pour la recherche de demandes de placement
 */
export interface PlacementDemandFilters {
  status?: PlacementDemandStatus | 'all'
  benefactorId?: string // Filtrer par bienfaiteur
  payoutMode?: 'MonthlyCommission_CapitalEnd' | 'CapitalPlusCommission_End' | 'all'
  decisionMadeBy?: string // Filtrer par agent qui a pris la décision
  createdAtFrom?: Date // Filtre par date de création (début)
  createdAtTo?: Date // Filtre par date de création (fin)
  desiredDateFrom?: Date // Filtre par date souhaitée (début)
  desiredDateTo?: Date // Filtre par date souhaitée (fin)
  search?: string // Recherche textuelle (nom du bienfaiteur, ID de la demande, etc.)
  page?: number
  limit?: number
}

/**
 * Statistiques des demandes de placement
 */
export interface PlacementDemandStats {
  total: number // Total de toutes les demandes
  pending: number // Demandes en attente
  approved: number // Demandes acceptées
  rejected: number // Demandes refusées
  converted: number // Demandes converties en placements
  totalAmount: number // Montant total des demandes (toutes statuts confondus)
  pendingAmount: number // Montant total des demandes en attente
}

// ================== TYPES POUR LES DEMANDES CAISSE IMPREVUE ==================

export type CaisseImprevueDemandStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CONVERTED' | 'REOPENED'

/**
 * Interface pour une demande de contrat Caisse Imprévue
 */
export interface CaisseImprevueDemand {
  id: string // Format: MK_DEMANDE_CI_{matricule}_{date}_{heure}
  
  // Informations du demandeur
  memberId: string // ID du membre (obligatoire)
  memberFirstName?: string // Prénom du membre (prérempli)
  memberLastName?: string // Nom du membre (prérempli)
  memberContacts?: string[] // Contacts du membre (prérempli)
  memberEmail?: string // Email du membre (prérempli)
  
  // Informations du forfait souhaité (Step 2)
  subscriptionCIID: string // ID du forfait Caisse Imprévue
  subscriptionCICode: string // Code du forfait (ex: "CI_DAILY_1000")
  subscriptionCILabel?: string // Libellé du forfait (prérempli)
  subscriptionCIAmountPerMonth: number // Montant mensuel du forfait
  subscriptionCINominal: number // Montant nominal du forfait
  subscriptionCIDuration: number // Durée du forfait (en mois)
  subscriptionCISupportMin?: number // Montant minimum de support
  subscriptionCISupportMax?: number // Montant maximum de support
  
  // Fréquence de paiement souhaitée
  paymentFrequency: 'DAILY' | 'MONTHLY' // Fréquence de paiement souhaitée
  
  // Date souhaitée pour le début du contrat
  desiredDate: string // Date souhaitée pour le début du contrat (format: YYYY-MM-DD)
  firstPaymentDate?: string // Date du premier paiement (calculée ou définie)
  
  // Contact d'urgence (Step 3)
  emergencyContact?: EmergencyContactCI
  
  // Motif de la demande (obligatoire)
  cause: string // Motif de la demande (obligatoire, 10-500 caractères)
  
  // Statut et décision
  status: CaisseImprevueDemandStatus
  
  // Traçabilité de l'acceptation/refus
  decisionMadeAt?: Date // Date de la décision
  decisionMadeBy?: string // ID de l'agent qui a pris la décision
  decisionMadeByName?: string // Nom complet de l'agent (prénom + nom)
  decisionReason?: string // Raison de l'acceptation ou du refus
  
  // Traçabilité de la réouverture (si refusée puis réouverte)
  reopenedAt?: Date // Date de la réouverture
  reopenedBy?: string // ID de l'agent qui a réouvert la demande
  reopenedByName?: string // Nom complet de l'agent qui a réouvert (prénom + nom)
  reopenReason?: string // Motif de la réouverture
  
  // Lien vers le contrat créé (si convertie)
  contractId?: string // ID du contrat créé depuis cette demande
  
  // Métadonnées
  createdAt: Date
  updatedAt: Date
  createdBy: string // ID de l'agent qui a créé la demande
  updatedBy?: string // ID de l'agent qui a modifié la demande
}

/**
 * Filtres pour la recherche de demandes Caisse Imprévue
 */
export interface CaisseImprevueDemandFilters {
  status?: CaisseImprevueDemandStatus | 'all'
  paymentFrequency?: 'DAILY' | 'MONTHLY' | 'all' // Filtrer par fréquence de paiement
  subscriptionCIID?: string // Filtrer par forfait
  memberId?: string // Filtrer par membre
  decisionMadeBy?: string // Filtrer par agent qui a pris la décision
  createdAtFrom?: Date // Filtre par date de création (début)
  createdAtTo?: Date // Filtre par date de création (fin)
  desiredDateFrom?: Date // Filtre par date souhaitée (début)
  desiredDateTo?: Date // Filtre par date souhaitée (fin)
  search?: string // Recherche textuelle (nom du membre, ID de la demande, etc.)
  page?: number
  limit?: number
}

/**
 * Statistiques des demandes Caisse Imprévue
 */
export interface CaisseImprevueDemandStats {
  total: number // Total de toutes les demandes
  pending: number // Demandes en attente
  approved: number // Demandes acceptées
  rejected: number // Demandes refusées
  converted: number // Demandes converties en contrats
  reopened: number // Demandes réouvertes
  daily: number // Demandes avec fréquence DAILY
  monthly: number // Demandes avec fréquence MONTHLY
  totalAmount: number // Montant total des forfaits demandés (toutes statuts confondus)
  pendingAmount: number // Montant total des forfaits en attente
}

// ================== TYPES POUR LES FILLEULS ==================

/**
 * Interface pour les filleuls (membres parrainés)
 */
export interface Filleul {
  lastName: string
  firstName: string
  matricule: string
  photoURL?: string | null
  photoPath?: string | null
  createdAt: Date
}

// ================== EXPORTS ==================
// Pas besoin d'exporter depuis schemas.ts car tout est défini ici

// Labels français pour l'affichage des statuts
export const MEMBERSHIP_STATUS_LABELS: Record<MembershipRequestStatus, string> = {
  pending: 'En attente',
  approved: 'Approuvée',
  rejected: 'Rejetée',
  under_review: 'En cours de traitement'
}

// Labels étendus incluant les demandes supprimées
export const EXTENDED_MEMBERSHIP_STATUS_LABELS: Record<ExtendedMembershipRequestStatus, string> = {
  ...MEMBERSHIP_STATUS_LABELS,
  deleted: 'Supprimée'
}

// Labels pour les types de membres
export const MEMBERSHIP_TYPE_LABELS: Record<MembershipType, string> = {
  adherant: 'Adhérant',
  bienfaiteur: 'Bienfaiteur',
  sympathisant: 'Sympathisant'
}

// Labels pour les rôles utilisateur
export const USER_ROLE_LABELS: Record<UserRole, string> = {
  Adherant: 'Adhérant',
  Bienfaiteur: 'Bienfaiteur',
  Sympathisant: 'Sympathisant',
  Admin: 'Administrateur',
  SuperAdmin: 'Super Administrateur',
  Secretary: 'Secrétaire',
  AgentRecouvrement: 'Chargé de relance',
  GestionnaireVehicules: 'Gestionnaire assurances et prospections',
  AgentProspection: 'Agent de prospection (espace membre)',
}

// Rôles considérés comme administrateurs
// Les rôles restreints (chargé de relance, gestionnaire des véhicules) accèdent à
// l'espace admin, limités par les cases cochées sur leur fiche (voir RESTRICTED_ROLE_TEMPLATES).
export const ADMIN_ROLES: UserRole[] = ['Admin', 'SuperAdmin', 'Secretary', 'AgentRecouvrement', 'GestionnaireVehicules']
export const STAFF_ROLES: UserRole[] = [...ADMIN_ROLES, 'AgentProspection']

// Labels pour les statuts de contrats Caisse Imprévue
export const CONTRACT_CI_STATUS_LABELS: Record<ContractCIStatus, string> = {
  ACTIVE: 'En cours',
  FINISHED: 'Terminé',
  CANCELED: 'Résilié'
}

export type Admin = {
  id?: string
  firstName: string
  lastName: string
  birthDate: string
  civility: 'Monsieur' | 'Madame' | 'Mademoiselle'
  gender: 'Homme' | 'Femme'
  email?: string
  contacts: string[] 
  roles: UserRole[] 
  photoURL?: string | null
  photoPath?: string | null
  isActive?: boolean
  createdBy?: string
  updatedBy?: string
  createdAt?: Date
  updatedAt?: Date
}
export interface PhotonResult {
  properties: {
    name: string
    city?: string
    county?: string
    state: string
    country: string
    postcode?: string
    housenumber?: string
    street?: string
    district?: string
    suburb?: string
    neighbourhood?: string
    osm_key?: string
    osm_value?: string
    type?: string
  }
  geometry: {
    coordinates: [number, number]
  }
}

// ================== TYPES GÉOGRAPHIE ==================

/**
 * Province - Entité géographique de niveau 1
 */
export interface Province {
  id: string
  code: string // Code unique (ex: "ESTuaire", "OGOUE_MARITIME")
  name: string
  createdAt: Date
  updatedAt: Date
  createdBy: string
  updatedBy?: string
}

/**
 * Département - Entité géographique de niveau 2 (appartient à une Province)
 */
export interface Department {
  id: string
  provinceId: string
  name: string
  code?: string
  createdAt: Date
  updatedAt: Date
  createdBy: string
  updatedBy?: string
}

/**
 * Commune (ou Ville) - Entité géographique de niveau 3 (appartient à un Département)
 */
export interface Commune {
  id: string
  departmentId: string
  name: string
  postalCode?: string
  alias?: string // "Ville" si applicable
  createdAt: Date
  updatedAt: Date
  createdBy: string
  updatedBy?: string
}

/**
 * Arrondissement - Entité géographique de niveau 4 (appartient à une Commune)
 */
export interface District {
  id: string
  communeId: string
  name: string
  createdAt: Date
  updatedAt: Date
  createdBy: string
  updatedBy?: string
}

/**
 * Quartier - Entité géographique de niveau 5 (appartient à un Arrondissement)
 */
export interface Quarter {
  id: string
  districtId: string
  name: string
  createdAt: Date
  updatedAt: Date
  createdBy: string
  updatedBy?: string
}

// ================== TYPES AGENTS DE RECOUVREMENT ==================

/**
 * Type de pièce d'identité
 */
export type PieceIdentiteType = 'CNI' | 'Passport' | 'Carte scolaire' | 'Carte étrangère' | 'Carte consulaire'

/**
 * Pièce d'identité d'un agent de recouvrement
 */
export interface PieceIdentite {
  type: PieceIdentiteType
  numero: string
  dateDelivrance: Date
  dateExpiration: Date
}

/**
 * Sexe de l'agent
 */
export type AgentRecouvrementSexe = 'M' | 'F'

/**
 * Agent de recouvrement - personne chargée de collecter les paiements terrain
 */
export interface AgentRecouvrement {
  id: string
  nom: string
  prenom: string
  sexe: AgentRecouvrementSexe
  pieceIdentite: PieceIdentite
  dateNaissance: Date
  birthMonth?: number // 1-12, dérivé de dateNaissance (tab Anniversaires)
  birthDay?: number // 1-31, dérivé de dateNaissance (tab Anniversaires)
  lieuNaissance: string
  tel1: string
  tel2?: string
  photoUrl?: string | null
  photoPath?: string | null
  actif: boolean
  searchableTextLastNameFirst: string
  searchableTextFirstNameFirst: string
  searchableTextNumeroFirst: string
  createdBy: string
  createdAt: Date
  updatedBy?: string
  updatedAt: Date
}

/**
 * Filtres pour la liste des agents
 */
export type AgentRecouvrementFilterTab = 'actifs' | 'tous' | 'inactifs' | 'anniversaires'

export interface AgentsFilters {
  tab?: AgentRecouvrementFilterTab
  searchQuery?: string
  orderByField?: 'nom' | 'prenom' | 'createdAt'
  orderByDirection?: 'asc' | 'desc'
  page?: number
  limit?: number
}

/**
 * Statistiques des agents
 */
export interface AgentsStats {
  total: number
  actifs: number
  inactifs: number
  hommes: number
  femmes: number
  anniversairesMois: number
}

/** Horaires d'un jour pour une boutique. */
export interface ShopDayHours {
  /** Libellé du jour (Lundi…Dimanche). */
  day: string
  /** Fermé ce jour-là. */
  closed: boolean
  /** Heure d'ouverture (HH:MM). */
  open: string
  /** Heure de fermeture (HH:MM). */
  close: string
}

/**
 * Photo de la galerie d'une boutique (contenu proposé : produits, vitrine…).
 * `path` est conservé pour pouvoir supprimer le fichier dans Storage.
 */
export interface ShopPhoto {
  url: string
  path: string
}

/**
 * Cycle de validation d'une boutique.
 *
 * Une boutique créée par un admin est publiée directement (`approved`). Une
 * boutique soumise par un membre depuis son portail arrive en `pending` et
 * n'apparaît dans l'annuaire qu'une fois validée. Les fiches créées avant ce
 * circuit n'ont pas le champ : elles sont lues comme `approved`.
 */
export type ShopStatus = 'pending' | 'approved' | 'rejected'

export const SHOP_STATUS_LABELS: Record<ShopStatus, string> = {
  pending: 'À valider',
  approved: 'Validée',
  rejected: 'Refusée',
}

/**
 * Boutique / commerce d'un membre (annuaire « Boutiques »).
 * Créée par l'admin ou soumise par le membre, puis validée par l'admin.
 */
export interface Shop {
  id: string
  name: string
  /** Spécialité / catégorie (ex. Restauration, Couture, Électronique…). */
  category: string
  description?: string
  // Propriétaire (membre lié) — dénormalisé pour l'affichage
  ownerMemberId?: string
  ownerName?: string
  ownerMatricule?: string
  // Contact
  phone?: string
  whatsapp?: string
  email?: string
  // Localisation (système géographique de l'app)
  province?: string
  city?: string
  district?: string
  address?: string
  // Médias & horaires
  photoURL?: string
  photoPath?: string
  /** Photos du contenu de la boutique, en complément de la photo principale. */
  gallery?: ShopPhoto[]
  /** Horaires structurés par jour (7 entrées Lundi→Dimanche). */
  openingHours?: ShopDayHours[]
  /** Visible dans l'annuaire membre si true. */
  isActive: boolean
  // Circuit de validation
  /** Absent sur les fiches antérieures au circuit : lu comme `approved`. */
  status?: ShopStatus
  /** UID du membre qui a soumis la fiche depuis son portail. */
  submittedBy?: string
  submittedAt?: Date
  /** Identifiant de l'admin qui a tranché. */
  reviewedBy?: string
  reviewedAt?: Date
  /** Motif communiqué au membre en cas de refus. */
  rejectionReason?: string
  /**
   * Modification proposée par le membre sur sa fiche publiée. La fiche publiée
   * ne change qu'à la validation par l'admin.
   */
  pendingChanges?: ShopChangeProposal | null
  pendingChangesSubmittedAt?: Date
  pendingChangesSubmittedBy?: string
  /** Motif du refus de la dernière modification proposée. */
  pendingChangesRejectionReason?: string
  /**
   * Boutique partenaire de l'achat à crédit (visible des membres). Les
   * conditions négociées sont dans `shopCreditPartners`, réservée aux admins.
   */
  acceptsCredit?: boolean
  createdAt: Date
  createdBy: string
  updatedAt: Date
  updatedBy?: string
}

/**
 * Article d'une boutique (collection `shopArticles`). Ajouté par le
 * propriétaire, publié après validation de l'admin ; c'est ce qu'un autre
 * membre peut payer en 2 ou 3 fois.
 */
export interface ShopArticle {
  id: string
  shopId: string
  shopName: string
  ownerMatricule?: string
  submittedBy: string
  submittedByName?: string
  name: string
  description?: string
  price: number
  /** Photo principale (= première de `photos`). */
  photoURL?: string
  photoPath?: string
  /** Toutes les photos de l'article, la première étant la principale. */
  photos: ShopPhoto[]
  /** En stock : le propriétaire le bascule sans validation. */
  isAvailable: boolean
  status: ShopStatus
  rejectionReason?: string
  submittedAt?: Date
  reviewedBy?: string
  reviewedAt?: Date
  createdAt?: Date
  updatedAt?: Date
}

/** Champs qu'un membre peut proposer de modifier sur sa boutique publiée. */
export const SHOP_PROPOSABLE_FIELDS = [
  'name',
  'category',
  'description',
  'phone',
  'whatsapp',
  'email',
  'province',
  'city',
  'district',
  'address',
  'openingHours',
  'photoURL',
  'photoPath',
  'gallery',
] as const

export type ShopChangeProposal = Partial<Pick<Shop, (typeof SHOP_PROPOSABLE_FIELDS)[number]>>

/**
 * Conditions négociées avec une boutique partenaire de l'achat à crédit
 * (collection `shopCreditPartners`, id = id de la boutique, admins seulement).
 */
export interface ShopCreditPartner {
  shopId: string
  enabled: boolean
  /** Remise consentie à l'association sur chaque vente à crédit, en %. */
  discountPercent: number
  /** Moyen de règlement du vendeur. */
  payoutMode?: PaymentMode
  /** Numéro Airtel Money / Mobicash ou RIB du vendeur. */
  payoutAccount?: string
  /** Le vendeur rembourse l'association si l'article est défectueux (convention signée). */
  agreementSigned?: boolean
  agreementUrl?: string
  agreementPath?: string
  updatedAt?: Date
  updatedBy?: string
}

export interface ShopFilters {
  search?: string
  category?: string
  city?: string
  isActive?: boolean
}
