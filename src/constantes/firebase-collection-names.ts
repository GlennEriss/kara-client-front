/**
 * Noms de collections Firestore
 * 
 * Note: Chaque environnement (dev, preprod, prod) utilise sa propre base de données Firebase,
 * donc les noms de collections sont identiques dans tous les environnements.
 * Pas besoin de suffixes -dev, -preprod, etc.
 */

export const firebaseCollectionNames = {
    membershipRequests: "membership-requests",
    members: "members",
    users: "users",
    admins: "admins",
    groups: "groups",
    events: "events",
    news: "news",
    notifications: "notifications",
    settings: "settings",
    categories: "categories",
    subscriptions: "subscriptions",
    addresses: "addresses",
    companies: "companies",
    professions: "professions",
    // Caisse Spéciale
    caisseContracts: "caisseContracts",
    caisseSettings: "caisseSettings",
    memberCharitySummary: "member-charity-summary",
    caisseAdminNotes: "caisseAdminNotes",
    caisseSpecialeDemands: "caisseSpecialeDemands",
    // Caisse Imprévue
    subscriptionsCI: "subscriptionsCI",
    contractsCI: "contractsCI",
    caisseImprevueDemands: "caisseImprevueDemands",
    // Documents
    documents: "documents",
    placements: "placements",
    placementDemands: "placementDemands",
    // Géographie
    provinces: "provinces",
    departments: "departments",
    communes: "communes",
    districts: "districts",
    quarters: "quarters",
    // Crédit spéciale
    creditDemands: "creditDemands",
    creditContracts: "creditContracts",
    creditInstallments: "creditInstallments",
    creditPayments: "creditPayments",
    creditPenalties: "creditPenalties",
    guarantorRemunerations: "guarantorRemunerations",
    guarantorPayments: "guarantorPayments",
    // Collection centralisée pour tous les versements
    payments: "payments",
    // Agents de recouvrement
    agentsRecouvrement: "agentsRecouvrement",
    // Boutiques des membres (annuaire)
    shops: "shops",
    // Conditions des boutiques partenaires de l'achat à crédit (admins seulement)
    shopCreditPartners: "shopCreditPartners",
    // Articles des boutiques, validés par l'admin
    shopArticles: "shopArticles",
    // Assureurs partenaires (taux de commission) et reversements aux membres
    vehicleInsurancePartners: "vehicleInsurancePartners",
    vehicleInsuranceRewards: "vehicleInsuranceRewards",
    // Journalisation des actions administrateurs (audit)
    auditLogs: "auditLogs",
    // Comptes rendus d'appels / relances des retardataires
    callLogs: "callLogs",
    // Planning hebdomadaire des appels de recouvrement
    callPlans: "callPlans",
    // Rapport du jour des chargés de relance (un par compte et par jour)
    callReports: "callReports",
    activityReports: "activityReports",
    // Relances WhatsApp des abonnements (qui, quand, pour quelle échéance)
    subscriptionReminders: "subscriptionReminders",
}

// Export également en majuscules pour compatibilité
export const FIREBASE_COLLECTION_NAMES = {
    MEMBERSHIP_REQUESTS: firebaseCollectionNames.membershipRequests,
    MEMBERS: firebaseCollectionNames.members,
    USERS: firebaseCollectionNames.users,
    ADMINS: firebaseCollectionNames.admins,
    GROUPS: firebaseCollectionNames.groups,
    EVENTS: firebaseCollectionNames.events,
    NEWS: firebaseCollectionNames.news,
    NOTIFICATIONS: firebaseCollectionNames.notifications,
    SETTINGS: firebaseCollectionNames.settings,
    CATEGORIES: firebaseCollectionNames.categories,
    SUBSCRIPTIONS: firebaseCollectionNames.subscriptions,
    ADDRESSES: firebaseCollectionNames.addresses,
    COMPANIES: firebaseCollectionNames.companies,
    PROFESSIONS: firebaseCollectionNames.professions,
    PLACEMENTS: firebaseCollectionNames.placements,
    // Caisse Spéciale
    CAISSE_CONTRACTS: firebaseCollectionNames.caisseContracts,
    CAISSE_SETTINGS: firebaseCollectionNames.caisseSettings,
    MEMBER_CHARITY_SUMMARY: firebaseCollectionNames.memberCharitySummary,
    CAISSE_ADMIN_NOTES: firebaseCollectionNames.caisseAdminNotes,
    CAISSE_SPECIALE_DEMANDS: firebaseCollectionNames.caisseSpecialeDemands,
    // Caisse Imprévue
    SUBSCRIPTIONS_CI: firebaseCollectionNames.subscriptionsCI,
    CONTRACTS_CI: firebaseCollectionNames.contractsCI,
    CAISSE_IMPREVUE_DEMANDS: firebaseCollectionNames.caisseImprevueDemands,
    // Documents
    DOCUMENTS: firebaseCollectionNames.documents,
    PLACEMENT_DEMANDS: firebaseCollectionNames.placementDemands,
    // Géographie
    PROVINCES: firebaseCollectionNames.provinces,
    DEPARTMENTS: firebaseCollectionNames.departments,
    COMMUNES: firebaseCollectionNames.communes,
    DISTRICTS: firebaseCollectionNames.districts,
    QUARTERS: firebaseCollectionNames.quarters,
    // Crédit spéciale
    CREDIT_DEMANDS: firebaseCollectionNames.creditDemands,
    CREDIT_CONTRACTS: firebaseCollectionNames.creditContracts,
    CREDIT_INSTALLMENTS: firebaseCollectionNames.creditInstallments,
    CREDIT_PAYMENTS: firebaseCollectionNames.creditPayments,
    CREDIT_PENALTIES: firebaseCollectionNames.creditPenalties,
    GUARANTOR_REMUNERATIONS: firebaseCollectionNames.guarantorRemunerations,
    GUARANTOR_PAYMENTS: firebaseCollectionNames.guarantorPayments,
    // Collection centralisée pour tous les versements
    PAYMENTS: firebaseCollectionNames.payments,
    // Agents de recouvrement
    AGENTS_RECOUVREMENT: firebaseCollectionNames.agentsRecouvrement,
    // Comptes rendus d'appels / relances
    CALL_LOGS: firebaseCollectionNames.callLogs,
    CALL_PLANS: firebaseCollectionNames.callPlans,
    CALL_REPORTS: firebaseCollectionNames.callReports,
}
