import type { HelpBlock } from '../entities/help.types'
import {
  CAISSE_IMPREVUE_CONTRACT_CARDS,
  CAISSE_IMPREVUE_CONTRACT_SUBFILTERS,
  CAISSE_IMPREVUE_CONTRACT_TABS,
  CAISSE_IMPREVUE_DEMAND_TERMS,
  CAISSE_SPECIALE_CONTRACT_CARDS,
  CAISSE_SPECIALE_CONTRACT_SUBFILTERS,
  CAISSE_SPECIALE_CONTRACT_TABS,
  CREDIT_CONTRACT_CARDS,
  CREDIT_CONTRACT_TABS,
  CREDIT_DEMAND_TERMS,
  DEMAND_TERMS,
  PLACEMENT_CARDS,
  PLACEMENT_DEMAND_TERMS,
  PLACEMENT_TABS,
} from '../../../lib/explanations/finance-terms'

/**
 * Lecture des listes financières (cartes, onglets, sous-filtres).
 *
 * Les définitions reprennent les textes affichés sous les cartes et les
 * onglets quand « Afficher les explications » est activé : l'aide et l'écran
 * disent la même chose.
 */

type Terms = Record<string, string>

/** Associe à chaque libellé affiché le texte de son explication. */
function definitions(entries: Array<[label: string, text: string]>): HelpBlock {
  return { type: 'definitions', items: entries.map(([term, text]) => ({ term, text })) }
}

function prefixed(prefix: string, labels: Record<string, string>, terms: Terms): Array<[string, string]> {
  return Object.entries(labels).map(([key, label]) => [`${prefix} « ${label} »`, terms[key]])
}

const SELECTABLE_CARDS =
  'Comme dans les demandes d’adhésion, un clic sur une carte de statistiques remet les filtres à zéro et affiche la liste qu’elle compte : la carte choisie est encadrée. Les montants (capital, reste à recouvrer, sommes versées…) sont dans les totaux de la sélection, juste sous les cartes ; seule la carte « Pénalités » des crédits, absente des totaux, reste et n’est pas cliquable.'

const EXPLANATIONS_TOGGLE =
  'L’interrupteur « Afficher les explications », au-dessus des statistiques, montre ou masque ce que compte chaque carte, onglet et total. Le choix est mémorisé sur ce navigateur et vaut pour toutes les listes financières.'

export const LIST_EXPLANATIONS_FAQ = {
  question: 'Comment masquer les explications sous les cartes et les onglets ?',
  answer:
    'Désactivez « Afficher les explications » au-dessus des statistiques. Le réglage vaut pour toutes les listes financières de ce navigateur et se réactive à tout moment.',
}

const DEMAND_TAB_LABELS = {
  all: 'Toutes',
  pending: 'En attente',
  approved: 'Acceptées',
  rejected: 'Refusées',
  converted: 'Converties',
}

/* ------------------------------------------------------------------ */
/* Caisse spéciale                                                      */
/* ------------------------------------------------------------------ */

export const CAISSE_SPECIALE_LIST_GUIDE: HelpBlock[] = [
  {
    type: 'steps',
    title: 'Lire et filtrer la liste des contrats',
    items: [
      'Le statut se choisit uniquement par les onglets : Tous, Actifs, Standard, Journalier, Libre, Mois en cours, Retard, Clos. Le panneau Filtres ne propose plus de statut, pour que la liste corresponde toujours à l’onglet.',
      'L’onglet Retard se précise en « J+0 à 3 » (pas encore de pénalité) ou « J+4 et plus » (pénalités). L’onglet Clos se précise en Clôturés ou Résiliés, puis par type de caisse.',
      'Actifs compte les contrats en cours (à jour, en retard ou en attente de remboursement), sans les brouillons.',
      SELECTABLE_CARDS,
      EXPLANATIONS_TOGGLE,
      'Les exports PDF et Excel, sur le site comme dans l’application mobile, contiennent : ID contrat, nom, prénom, date de début, date de fin, type de caisse, mensualité, nombre de versements, montant total versé, restant et durée.',
      'Dans Demandes, les cartes Total, En attente, Acceptées, Refusées et Converties ouvrent l’onglet correspondant.',
    ],
  },
  definitions([
    ...prefixed('Carte', {
      total: 'Total',
      active: 'Actifs',
      closed: 'Clos',
      individual: 'Individuel',
      group: 'Groupe',
      closedStandard: 'Standard Clos',
      closedJournaliere: 'Journalier Clos',
      closedLibre: 'Libre Clos',
    }, CAISSE_SPECIALE_CONTRACT_CARDS),
    ...prefixed('Onglet', {
      all: 'Tous',
      active: 'Actifs',
      STANDARD_GROUP: 'Standard',
      JOURNALIERE_GROUP: 'Journalier',
      LIBRE_GROUP: 'Libre',
      currentMonth: 'Mois en cours',
      overdue: 'Retard',
      rescinded: 'Clos',
    }, CAISSE_SPECIALE_CONTRACT_TABS),
    ...prefixed('Sous-filtre', {
      J0_3: 'J+0 à 3',
      J4_PLUS: 'J+4 et plus',
      CLOSED: 'Clôturés',
      RESCINDED: 'Résiliés',
    }, CAISSE_SPECIALE_CONTRACT_SUBFILTERS),
    ...prefixed('Demandes', DEMAND_TAB_LABELS, DEMAND_TERMS),
  ]),
]

/* ------------------------------------------------------------------ */
/* Caisse imprévue                                                      */
/* ------------------------------------------------------------------ */

export const CAISSE_IMPREVUE_LIST_GUIDE: HelpBlock[] = [
  {
    type: 'steps',
    title: 'Lire et filtrer la liste des contrats',
    items: [
      'Le statut se choisit uniquement par les onglets : Tous, Actifs, Journalier, Mensuel, Mois en cours, Retard, Clos. Le panneau Filtres ne propose plus de statut.',
      'L’onglet Clos se précise en Terminés ou Résiliés.',
      SELECTABLE_CARDS,
      EXPLANATIONS_TOGGLE,
      'Les exports PDF et Excel, sur le site comme dans l’application mobile, contiennent : ID contrat, nom, prénom, date de début, date de fin, catégorie, mensualité, nombre de versements, montant total versé, restant et durée.',
      'Dans Demandes, les cartes de statut ouvrent l’onglet correspondant ; les cartes Quotidiennes et Mensuelles ouvrent toutes les demandes de cette fréquence.',
    ],
  },
  definitions([
    ...prefixed('Carte', {
      total: 'Total',
      active: 'En cours',
      finished: 'Terminés',
      canceled: 'Résiliés',
    }, CAISSE_IMPREVUE_CONTRACT_CARDS),
    ...prefixed('Onglet', {
      all: 'Tous',
      active: 'Actifs',
      DAILY: 'Journalier',
      MONTHLY: 'Mensuel',
      currentMonth: 'Mois en cours',
      overdue: 'Retard',
      rescinded: 'Clos',
    }, CAISSE_IMPREVUE_CONTRACT_TABS),
    ...prefixed('Sous-filtre', { FINISHED: 'Terminés', CANCELED: 'Résiliés' }, CAISSE_IMPREVUE_CONTRACT_SUBFILTERS),
    ...prefixed('Demandes', {
      all: 'Toutes',
      PENDING: 'En attente',
      APPROVED: 'Acceptées',
      REJECTED: 'Refusées',
      REOPENED: 'Réouvertes',
      DAILY: 'Quotidiennes',
      MONTHLY: 'Mensuelles',
    }, CAISSE_IMPREVUE_DEMAND_TERMS),
  ]),
]

/* ------------------------------------------------------------------ */
/* Crédits (spécial, fixe, aide)                                        */
/* ------------------------------------------------------------------ */

/** La partie fixe n'existe que pour le crédit spécial. */
export function creditListGuide(withFixedPhase: boolean): HelpBlock[] {
  return [
    {
      type: 'steps',
      title: 'Lire et filtrer les listes',
      items: [
        `Dans Contrats, les onglets Tous, Actif, Mois en cours${withFixedPhase ? ', Partie fixe, Hors partie fixe' : ''}, Clos, En perte et Retard choisissent la liste.`,
        `Les cartes Total, Actifs, En retard${withFixedPhase ? ', Partie fixe et Non clos hors partie fixe' : ''} sont cliquables et ouvrent l’onglet qu’elles comptent. Montant restant et Pénalités sont des montants, non cliquables.`,
        'Dans Demandes, les cartes Total, En attente, Approuvées et Rejetées ouvrent l’onglet correspondant. Sur la page de tous les crédits, les cartes Spéciale, Fixe et Aide filtrent par type.',
        SELECTABLE_CARDS,
        EXPLANATIONS_TOGGLE,
      ],
    },
    definitions([
      ...prefixed('Carte', {
        total: 'Total',
        active: 'Actifs',
        overdue: 'En retard',
        penalties: 'Pénalités',
        ...(withFixedPhase ? { fixedPhase: 'Partie fixe', nonFixedPhase: 'Non clos hors partie fixe' } : {}),
      }, CREDIT_CONTRACT_CARDS),
      ...prefixed('Onglet', {
        all: 'Tous',
        active: 'Actif',
        currentMonth: 'Mois en cours',
        ...(withFixedPhase ? { fixedPhase: 'Partie fixe', nonFixedPhase: 'Hors partie fixe' } : {}),
        closed: 'Clos',
        writtenOff: 'En perte',
        overdue: 'Retard',
      }, CREDIT_CONTRACT_TABS),
      ...prefixed('Demandes', {
        all: 'Toutes',
        pending: 'En attente',
        approved: 'Approuvées',
        rejected: 'Rejetées',
      }, CREDIT_DEMAND_TERMS),
    ]),
  ]
}

/* ------------------------------------------------------------------ */
/* Placements                                                           */
/* ------------------------------------------------------------------ */

export const PLACEMENT_LIST_GUIDE: HelpBlock[] = [
  {
    type: 'steps',
    title: 'Lire et filtrer la liste des placements',
    items: [
      'Les onglets Tous, Mensuel, Final, Commissions du mois, En retard, Actifs, Brouillons, Clos et Sortie anticipée choisissent la liste.',
      'Les cartes Total, Actifs, Retrait anticipé, Mode mensuel et Mode final ouvrent l’onglet qu’elles comptent. Capital et commissions sont des montants, non cliquables.',
      'Dans Demandes, les cartes Total, En attente, Acceptées, Refusées et Converties ouvrent l’onglet correspondant.',
      SELECTABLE_CARDS,
      EXPLANATIONS_TOGGLE,
    ],
  },
  definitions([
    ...prefixed('Carte', {
      total: 'Total',
      active: 'Actifs',
      commissionsDue: 'Commissions dues',
      commissionsPaid: 'Commissions payées',
      earlyExit: 'Retrait anticipé',
      monthly: 'Mode mensuel',
      final: 'Mode final',
    }, PLACEMENT_CARDS),
    ...prefixed('Onglet', {
      all: 'Tous',
      mensuel: 'Mensuel',
      final: 'Final',
      month: 'Commissions du mois',
      late: 'En retard',
      actifs: 'Actifs',
      brouillons: 'Brouillons',
      clos: 'Clos',
      early: 'Sortie anticipée',
    }, PLACEMENT_TABS),
    ...prefixed('Demandes', DEMAND_TAB_LABELS, PLACEMENT_DEMAND_TERMS),
  ]),
]
