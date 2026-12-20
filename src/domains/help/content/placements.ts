import type { HelpTopic } from '../entities/help.types'
import { LIST_EXPLANATIONS_FAQ, PLACEMENT_LIST_GUIDE } from './list-guide'

export const placementsHelp: HelpTopic = {
  key: 'placements',
  title: 'Placements',
  category: 'Placements',
  summary:
    'Les bienfaiteurs confient un capital à l’association pour 1 à 7 mois ; ils touchent des commissions, puis récupèrent leur capital.',
  pages: [
    { path: '/placements/demandes', label: 'Demandes', summary: 'Enregistrer les demandes de placement des bienfaiteurs, les accepter et les convertir en placement.' },
    { path: '/placements', label: 'Placements', summary: 'Suivre les placements : commissions à verser, sorties anticipées, restitution du capital.' },
  ],
  sections: [
    {
      kind: 'purpose',
      blocks: [
        {
          type: 'text',
          text: 'Un placement est un capital confié par un bienfaiteur. L’association le rémunère par une commission mensuelle et lui rend le capital au terme convenu.',
        },
        {
          type: 'definitions',
          items: [
            { term: 'Commission mensuelle + capital à la fin', text: 'Une commission est versée chaque mois ; le capital est rendu au terme.' },
            { term: 'Capital + commissions à la fin', text: 'Tout est versé en une fois, au terme : le capital et les commissions.' },
          ],
        },
      ],
    },
    {
      kind: 'howto',
      blocks: [
        ...PLACEMENT_LIST_GUIDE,
        {
          type: 'steps',
          title: 'De la demande au placement',
          items: [
            'Enregistrez la demande du bienfaiteur : montant, taux, durée (1 à 7 mois), mode de versement, date de début.',
            'Acceptez ou refusez la demande, puis convertissez-la en placement en indiquant la remise des fonds (moyen, lieu, date, heure).',
            'Pour les versements mensuels, choisissez la date de la 1re commission (n’importe quel jour après le début) : les échéances partent de cette date, le même jour revient chaque mois, et le capital est rendu avec la dernière commission.',
            'Joignez le contrat signé.',
          ],
        },
        {
          type: 'steps',
          title: 'Verser une commission',
          items: [
            'Dans le placement, ouvrez la commission due.',
            'Saisissez le montant versé, le moyen de paiement et la preuve : la commission passe à « Payée ».',
            'Le calendrier (vue Placements) liste aussi les commissions à verser jour par jour.',
          ],
        },
        {
          type: 'steps',
          title: 'Sortie anticipée',
          items: [
            'À la demande du bienfaiteur, avant la date de fin, enregistrez la sortie anticipée : date et montant du retrait, moyen de versement, motif, preuve et document signé.',
            'L’application calcule ce qui est dû. Versements mensuels : le capital et les commissions déjà échues mais pas encore payées ; elles passent à « Payée » avec la sortie, les suivantes sont annulées. Tout à la fin : le capital, plus une commission mensuelle si au moins un mois complet s’est écoulé depuis le début.',
          ],
        },
        {
          type: 'steps',
          title: 'Clôturer au terme',
          items: [
            'À partir de la date de fin, une fois toutes les commissions payées, enregistrez la restitution du capital avec la quittance finale.',
            'Le placement passe à « Clos ». Avant la date de fin, seule une sortie anticipée est possible.',
          ],
        },
      ],
    },
    {
      kind: 'rules',
      blocks: [
        {
          type: 'definitions',
          items: [
            { term: 'Commission', text: 'Montant placé × taux du placement, chaque mois.' },
            {
              term: 'Échéancier',
              text: 'Nouveaux placements : 1re commission un mois après le début (terme échu), ou à la date choisie à la création pour les versements mensuels (n’importe quel jour après le début) ; le même jour revient chaque mois et la fin tombe avec la dernière commission. Placements plus anciens : 1re commission le jour du début.',
            },
            { term: 'Sortie anticipée', text: 'Avant la date de fin seulement. Versements mensuels : capital + commissions échues non payées. Tout à la fin : capital + une commission mensuelle si un mois complet s’est écoulé.' },
            { term: 'Clôture', text: 'À partir de la date de fin, toutes les commissions payées.' },
            { term: 'Suppression', text: 'Supprimer un placement efface aussi ses commissions, ses documents et la demande dont il est issu ; supprimer une demande efface aussi son placement. Impossible dès qu’une commission a été versée ou si le placement est clos : l’argent sorti doit garder sa trace.' },
          ],
        },
        {
          type: 'note',
          tone: 'info',
          text: 'Le capital reçu n’est pas un gain : il doit être rendu. Dans les bilans, seules les commissions comptent, comme une charge pour l’association.',
        },
      ],
    },
    {
      kind: 'statuses',
      blocks: [
        {
          type: 'definitions',
          items: [
            { term: 'Brouillon', text: 'Placement en préparation.' },
            { term: 'Actif', text: 'Fonds reçus, commissions en cours.' },
            { term: 'Clos', text: 'Capital rendu au terme.' },
            { term: 'Sortie anticipée', text: 'Le bienfaiteur a récupéré son capital avant le terme.' },
            { term: 'Annulé', text: 'Placement abandonné.' },
            { term: 'Commission due / payée / partielle', text: 'L’état de chaque commission mensuelle.' },
          ],
        },
      ],
    },
    {
      kind: 'faq',
      blocks: [
        {
          type: 'faq',
          items: [
            LIST_EXPLANATIONS_FAQ,
            {
              question: 'Le bienfaiteur sort après trois semaines : touche-t-il une commission ?',
              answer: 'Non. Aucune commission n’est encore échue (versements mensuels) et aucun mois complet ne s’est écoulé (tout à la fin) : la sortie anticipée rend le capital seul.',
            },
            {
              question: 'Des commissions n’ont pas été versées avant la sortie anticipée : sont-elles perdues ?',
              answer: 'Non. Les commissions déjà échues et non payées sont ajoutées au montant versé avec le capital.',
            },
            {
              question: 'Pourquoi le bouton « Clôturer le placement » est-il grisé alors que tout est payé ?',
              answer: 'La date de fin n’est pas encore atteinte. Attendez le terme, ou enregistrez une sortie anticipée si le bienfaiteur récupère son capital plus tôt.',
            },
            {
              question: 'Pourquoi le capital reçu n’apparaît-il pas comme un bénéfice ?',
              answer: 'Parce qu’il appartient au bienfaiteur et doit lui être rendu. Il entre en trésorerie et dans les fonds à restituer, mais pas dans le résultat.',
            },
            {
              question: 'Une demande indique que son placement n’existe plus : que faire ?',
              answer: 'Le placement a été supprimé sans sa demande. Si la demande ne doit pas être reprise, supprimez-la depuis sa fiche avec le bouton « Supprimer ».',
            },
            {
              question: 'Comment remettre au bienfaiteur l’échéancier de ses versements ?',
              answer: 'Sur la fiche du placement, cliquez sur « Récapitulatif PDF » (sur l’app mobile : onglet Documents, « Récapitulatif et échéancier »). Le PDF reprend les conditions du placement, chaque commission et le remboursement du capital avec leur date, leur montant et ce qui est déjà versé. Pour un brouillon, les dates sont prévisionnelles.',
            },
            {
              question: 'Une commission est en retard : où la traiter ?',
              answer: 'Ouvrez le placement depuis la liste ou depuis l’échéance correspondante du calendrier, puis enregistrez le versement et sa preuve.',
            },
          ],
        },
      ],
    },
  ],
}
