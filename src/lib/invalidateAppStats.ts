import type { QueryClient } from '@tanstack/react-query'

/**
 * Clés de cache des stats/listes **transverses** (tableau de bord + sections).
 * Une opération dans une section (créer un contrat, approuver une demande,
 * enregistrer un paiement…) impacte souvent d'autres sections (ex. le tableau
 * de bord agrège tout). On invalide donc cet ensemble pour garder l'app cohérente.
 */
export const APP_STATS_QUERY_KEYS: readonly (readonly string[])[] = [
  ['dashboard'],
  ['members'],
  ['allMembers'],
  ['memberships-list-v2'],
  ['membership-details'],
  ['memberships'], // couvre ['memberships','stats','global'] (préfixe)
  ['membership-requests'],
  ['membership-requests-stats'],
  ['filleuls'],
  // Caisse Imprévue
  ['contractsCI'],
  ['contractsCIStats'],
  ['caisse-imprevue-demands'],
  ['caisse-imprevue-demands-stats'],
  ['caisseImprevueDemands'],
  ['caisseImprevueDemandsStats'],
  ['memberContractsCI'],
  // Caisse Spéciale
  ['caisse-contracts'],
  ['caisse-contracts-stats'],
  ['all-contracts'],
  ['contracts-by-member'],
  ['caisseSpecialeDemands'],
  ['caisseSpecialeDemandsStats'],
  ['subscriptions'],
  // Crédit spécial / fixe / aide
  ['creditDemands'],
  ['creditDemandsStats'],
  ['creditContracts'],
  ['creditContractsStats'],
  ['creditContractsLosses'],
  // Placement
  ['placementDemands'],
  ['placementDemandsStats'],
  ['placements'],
  ['placementStats'],
  // Vues transverses : historique d'activité du membre, calendrier, retards,
  // remises à venir. Un contrat ou une demande créé ailleurs doit y apparaître.
  ['member-form'],
  ['calendar-caisse-speciale'],
  ['calendar-caisse-imprevue'],
  ['calendar-placements'],
  ['calendar-credit-speciale'],
  ['overdue-payments'],
  ['upcoming-payouts'],
  ['upcoming-payments'],
  ['member-activity-summary'],
  ['financialReport'],
  ['financialReportDetails'],
  ['memberFinancialReport'],
  // Fiches détail et leurs sous-listes (versements, remboursements, aides…).
  // Seules les requêtes affichées sont relancées ; les autres sont marquées
  // périmées et se rechargent à leur prochain affichage. Sans elles, un
  // versement saisi depuis le calendrier n'apparaissait sur la fiche qu'après
  // actualisation de la page.
  ['caisse-contract'],
  ['caisse-contract-payments'],
  ['contract-payment-stats'],
  ['refundsCS'],
  ['declaredVersementsCS'],
  ['contractCI'],
  ['paymentsCI'],
  ['refundsCI'],
  ['declaredVersementsCI'],
  ['support-ci-active'],
  ['support-ci-history'],
  ['support-ci-eligibility'],
  ['creditContract'],
  ['creditContractsFixedPhase'],
  ['creditPayments'],
  ['creditInstallments'],
  ['creditPenalties'],
  ['creditHistory'],
  ['guarantorRemunerations'],
  ['guarantorPayments'],
  ['placement'],
]

/**
 * Invalide les stats transverses afin que TOUTES les sections (tableau de bord,
 * membres, demandes, caisses…) reflètent une opération effectuée dans l'app.
 * À appeler dans le `onSuccess` des mutations qui modifient des données
 * comptabilisées (contrats, paiements, demandes, membres, abonnements).
 */
export function invalidateAppStats(queryClient: QueryClient): void {
  for (const queryKey of APP_STATS_QUERY_KEYS) {
    queryClient.invalidateQueries({ queryKey: queryKey as string[] })
  }
}
