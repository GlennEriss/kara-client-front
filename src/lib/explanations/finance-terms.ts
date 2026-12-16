/**
 * Explications des termes des listes financières : cartes de statistiques,
 * onglets et sous-filtres.
 *
 * Une seule source pour l'écran (affichée quand « Afficher les explications »
 * est activé) et pour le centre d'aide, afin qu'ils disent la même chose.
 * Chaque texte décrit exactement ce que compte ou affiche l'élément.
 */

export type TermExplanations = Record<string, string>

/* ------------------------------------------------------------------ */
/* Caisse spéciale                                                      */
/* ------------------------------------------------------------------ */

export const CAISSE_SPECIALE_CONTRACT_CARDS = {
  total: 'Tous les contrats de caisse spéciale, clos compris.',
  amount: 'Épargne réellement versée sur tous les contrats, tous statuts confondus.',
  active: 'Contrats en cours : à jour, en retard ou en attente de remboursement. Sans les brouillons ni les clos.',
  closed: 'Contrats terminés : clôturés (épargne rendue, au terme ou après un retrait anticipé) ou résiliés.',
  individual: 'Contrats d’un membre seul, tous statuts confondus.',
  group: 'Contrats d’un groupe, tous statuts confondus.',
  closedStandard: 'Contrats Standard clos, Standard charitable compris.',
  closedJournaliere: 'Contrats Journalier clos, Journalier charitable compris.',
  closedLibre: 'Contrats Libre clos, Libre charitable compris.',
} satisfies TermExplanations

export const CAISSE_SPECIALE_CONTRACT_TABS = {
  all: 'Tous les contrats, clos compris.',
  active: 'Contrats en cours, sans les brouillons ni les clos.',
  STANDARD_GROUP: 'Contrats Standard non clos (charitables compris), brouillons inclus.',
  JOURNALIERE_GROUP: 'Contrats Journalier non clos (charitables compris), brouillons inclus.',
  LIBRE_GROUP: 'Contrats Libre non clos (charitables compris), brouillons inclus.',
  currentMonth: 'Contrats non clos dont la prochaine échéance tombe ce mois-ci.',
  overdue: 'Contrats en cours dont l’échéance est dépassée, ou déjà marqués en retard.',
  rescinded: 'Contrats clôturés ou résiliés.',
} satisfies TermExplanations

export const CAISSE_SPECIALE_CONTRACT_SUBFILTERS = {
  J0_3: 'Échéance dépassée de 3 jours au plus : pas encore de pénalité.',
  J4_PLUS: 'Échéance dépassée de 4 jours ou plus : des pénalités s’appliquent.',
  CLOSED: 'Épargne rendue, au terme du contrat ou après un retrait anticipé.',
  RESCINDED: 'Contrats résiliés.',
  STANDARD_GROUP: 'Caisse Standard, charitable compris.',
  JOURNALIERE_GROUP: 'Caisse Journalière, charitable compris.',
  LIBRE_GROUP: 'Caisse Libre, charitable compris.',
  STANDARD_CHARITABLE: 'Variante charitable, réservée aux membres qui ont contribué à une œuvre de charité.',
  JOURNALIERE_CHARITABLE: 'Variante charitable, réservée aux membres qui ont contribué à une œuvre de charité.',
  LIBRE_CHARITABLE: 'Variante charitable, réservée aux membres qui ont contribué à une œuvre de charité.',
} satisfies TermExplanations

/* ------------------------------------------------------------------ */
/* Caisse imprévue                                                      */
/* ------------------------------------------------------------------ */

export const CAISSE_IMPREVUE_CONTRACT_CARDS = {
  total: 'Tous les contrats de caisse imprévue, clos compris.',
  amount: 'Cotisations versées : mois payés × cotisation mensuelle, tous contrats confondus.',
  active: 'Contrats en cours (statut Actif).',
  finished: 'Contrats arrivés à leur terme, épargne rendue.',
  canceled: 'Contrats arrêtés avant leur terme, notamment après un retrait anticipé.',
  support: 'Contrats dont une aide (support) n’est pas encore entièrement remboursée. Cliquer ouvre la liste.',
} satisfies TermExplanations

export const CAISSE_IMPREVUE_CONTRACT_TABS = {
  all: 'Tous les contrats, clos compris.',
  active: 'Contrats en cours, sans les terminés ni les résiliés.',
  DAILY: 'Contrats en cours à versements journaliers.',
  MONTHLY: 'Contrats en cours à versements mensuels.',
  currentMonth: 'Contrats en cours dont la prochaine échéance tombe ce mois-ci.',
  overdue: 'Contrats en cours avec au moins une échéance passée et pas entièrement payée.',
  support: 'Contrats dont une aide (support) n’est pas encore entièrement remboursée, en attente de validation comprise.',
  rescinded: 'Contrats terminés ou résiliés.',
} satisfies TermExplanations

export const CAISSE_IMPREVUE_CONTRACT_SUBFILTERS = {
  FINISHED: CAISSE_IMPREVUE_CONTRACT_CARDS.finished,
  CANCELED: CAISSE_IMPREVUE_CONTRACT_CARDS.canceled,
} satisfies TermExplanations

/* ------------------------------------------------------------------ */
/* Demandes (caisses, crédits, placements)                              */
/* ------------------------------------------------------------------ */

export const DEMAND_TERMS = {
  all: 'Toutes les demandes, quel que soit leur statut.',
  pending: 'Demandes qui attendent une décision.',
  approved: 'Demandes acceptées, pas encore transformées en contrat.',
  rejected: 'Demandes refusées.',
  converted: 'Demandes acceptées puis transformées en contrat.',
  reopened: 'Demandes refusées puis rouvertes pour un nouvel examen.',
} satisfies TermExplanations

/** Clés des onglets et cartes de demandes CI (statuts en majuscules). */
export const CAISSE_IMPREVUE_DEMAND_TERMS = {
  all: DEMAND_TERMS.all,
  PENDING: DEMAND_TERMS.pending,
  APPROVED: DEMAND_TERMS.approved,
  REJECTED: DEMAND_TERMS.rejected,
  CONVERTED: DEMAND_TERMS.converted,
  REOPENED: DEMAND_TERMS.reopened,
  DAILY: 'Demandes de forfait à versements journaliers, tous statuts.',
  MONTHLY: 'Demandes de forfait à versements mensuels, tous statuts.',
} satisfies TermExplanations

export const CREDIT_DEMAND_TERMS = {
  ...DEMAND_TERMS,
  approved: 'Demandes approuvées, en attente de leur contrat.',
  SPECIALE: 'Demandes de crédit spécial, tous statuts.',
  FIXE: 'Demandes de crédit fixe, tous statuts.',
  AIDE: 'Demandes de caisse aide, tous statuts.',
} satisfies TermExplanations

export const PLACEMENT_DEMAND_TERMS = {
  ...DEMAND_TERMS,
  amount: 'Somme des capitaux proposés dans toutes les demandes.',
} satisfies TermExplanations

/* ------------------------------------------------------------------ */
/* Crédits (spécial, fixe, aide)                                        */
/* ------------------------------------------------------------------ */

export const CREDIT_CONTRACT_CARDS = {
  total: 'Tous les contrats de crédit, clos compris.',
  active: 'Contrats non terminés, remboursement commencé ou non : sans les déchargés, les clos ni les clôturés en perte. Cliquer ouvre l’onglet Actif.',
  overdue: 'Contrats non clos dont une échéance est dépassée sans être payée.',
  remaining: 'Somme restant à rembourser sur tous les contrats.',
  penalties: 'Total des pénalités de retard enregistrées.',
  fixedPhase: 'Crédits spéciaux non clos dont les intérêts ne courent plus : seul le reste fixe est dû.',
  nonFixedPhase: 'Crédits spéciaux non clos dont les intérêts courent encore. Cliquer ouvre l’onglet Hors partie fixe.',
} satisfies TermExplanations

/** Statut exact choisi dans le panneau de filtres. */
export const CREDIT_CONTRACT_STATUS_TERMS = {
  ACTIVE: 'Contrats en cours dont aucun remboursement n’a encore été reçu (statut Actif).',
  PARTIAL: 'Contrats en cours dont le remboursement a commencé (statut Partiel).',
} satisfies TermExplanations

export const CREDIT_CONTRACT_TABS = {
  all: 'Tous les contrats, clos compris.',
  active: 'Contrats non terminés : sans les déchargés, les clos ni les clôturés en perte.',
  currentMonth: 'Contrats dont la prochaine échéance tombe ce mois-ci.',
  fixedPhase: CREDIT_CONTRACT_CARDS.fixedPhase,
  nonFixedPhase: 'Crédits spéciaux non clos dont les intérêts courent encore.',
  closed: 'Contrats au statut Clos.',
  writtenOff: 'Contrats terminés avec des pénalités impayées ou un manque à gagner, et contrats clôturés en perte.',
  overdue: CREDIT_CONTRACT_CARDS.overdue,
} satisfies TermExplanations

/* ------------------------------------------------------------------ */
/* Placements                                                           */
/* ------------------------------------------------------------------ */

export const PLACEMENT_CARDS = {
  total: 'Tous les placements, tous statuts confondus.',
  capital: 'Capital nominal des placements affichés par l’onglet et les filtres en cours.',
  active: 'Placements en cours (statut Actif).',
  commissionsDue: 'Nombre de commissions à verser aux bienfaiteurs.',
  commissionsPaid: 'Nombre de commissions déjà versées.',
  earlyExit: 'Placements terminés par une sortie anticipée.',
  monthly: 'Placements dont la commission est versée chaque mois, le capital à la fin.',
  final: 'Placements dont le capital et toutes les commissions sont versés à la fin.',
} satisfies TermExplanations

export const PLACEMENT_TABS = {
  all: 'Tous les placements.',
  mensuel: PLACEMENT_CARDS.monthly,
  final: PLACEMENT_CARDS.final,
  month: 'Placements actifs dont la prochaine commission tombe ce mois-ci.',
  late: 'Placements actifs dont une commission est en retard.',
  actifs: PLACEMENT_CARDS.active,
  brouillons: 'Placements enregistrés mais pas encore démarrés.',
  clos: 'Placements arrivés à leur terme, capital rendu.',
  early: PLACEMENT_CARDS.earlyExit,
} satisfies TermExplanations
