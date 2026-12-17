import type { HelpSection, HelpTopic } from '../entities/help.types'
import { LIST_EXPLANATIONS_FAQ, creditListGuide } from './list-guide'

/** Parcours commun aux crédits à intérêt unique (fixe et aide). */
const commonHowTo = (base: string, canExtend: boolean): HelpSection => ({
  kind: 'howto',
  blocks: [
    {
      type: 'steps',
      title: 'Simuler un crédit',
      items: [
        `Dans ${base} › Simulation, choisissez « Simulation standard » (mensualités égales sur une durée) ou « Simulation personnalisée » (montant libre pour chaque mois).`,
        'Saisissez le montant, le taux et la durée : l’échéancier, le total à rembourser et l’intérêt s’affichent.',
        'Exportez la simulation en PDF ou partagez-la par WhatsApp si besoin.',
      ],
    },
    {
      type: 'steps',
      title: 'De la demande au contrat',
      items: [
        'Dans Demandes, enregistrez la demande du membre (montant, mensualité souhaitée, garant, motif).',
        'Approuvez ou rejetez la demande, avec un motif obligatoire.',
        'Sur une demande approuvée, « Créer le contrat » ouvre la simulation, puis les étapes : récapitulatif, contact d’urgence, moyen de paiement (lieu et date de remise), confirmation.',
        'Téléversez le contrat signé : le contrat devient « Actif ».',
      ],
    },
    {
      type: 'steps',
      title: 'Suivre et clôturer le contrat',
      items: [
        'Enregistrez chaque versement depuis l’échéancier de la fiche du contrat (« Payer »).',
        'Quand tout est remboursé : « Remboursement final » (le contrat devient « Déchargé »), puis la quittance signée, puis « Clôturer le contrat ».',
        ...(canExtend ? ['« Augmenter le crédit » ajoute un montant au contrat ; un seul rajout est autorisé.'] : []),
      ],
    },
    ...creditListGuide(false),
  ],
})

const COMMON_STATUSES = [
  { term: 'En attente', text: 'Contrat créé, en attente du contrat signé.' },
  { term: 'Actif / Partiel', text: 'Contrat signé ; « Partiel » dès le premier versement.' },
  { term: 'Déchargé', text: 'Tout est remboursé, en attente de la quittance signée et de la clôture.' },
  { term: 'Clos', text: 'Contrat terminé.' },
  { term: 'Clôturé en perte', text: 'Le reste dû a été abandonné par le super admin.' },
]

const statusesSection = (extra: Array<{ term: string; text: string }> = []): HelpSection => ({
  kind: 'statuses',
  blocks: [{ type: 'definitions', items: [...COMMON_STATUSES, ...extra] }],
})

export const creditFixeHelp: HelpTopic = {
  key: 'credit-fixe',
  title: 'Crédit fixe',
  category: 'Crédits',
  summary: 'Prêts à intérêt unique, remboursés en mensualités sur 14 mois au plus.',
  pages: [
    { path: '/credit-fixe', label: 'Accès au crédit fixe', summary: 'Redirection vers la liste des contrats de crédit fixe.' },
    { path: '/credit-fixe/simulation', label: 'Simulation', summary: 'Calculer l’échéancier d’un crédit fixe : intérêt unique, mensualités et total à rembourser.' },
    { path: '/credit-fixe/demandes', label: 'Demandes', summary: 'Enregistrer, approuver ou rejeter les demandes, puis créer le contrat.' },
    { path: '/credit-fixe/contrats', label: 'Contrats', summary: 'Suivre les contrats de crédit fixe : versements, retards, clôture.' },
  ],
  sections: [
    {
      kind: 'purpose',
      blocks: [
        {
          type: 'text',
          text: 'Le crédit fixe est un prêt dont l’intérêt est calculé une seule fois, au départ : le membre rembourse le montant plus cet intérêt, en mensualités, sur la durée convenue.',
        },
      ],
    },
    commonHowTo('Crédit Fixe', true),
    {
      kind: 'rules',
      blocks: [
        {
          type: 'definitions',
          items: [
            { term: 'Projet de groupe', text: 'Dans Groupes, ouvrez un projet en préparation ou en cours, sélectionnez un participant puis le type de financement. Le crédit fixe est présélectionné et recommandé pour un achat au budget défini. « Demande collective de crédit fixe » répartit le montant de l’achat à parts égales, modifiables, et crée une demande en attente par participant après récapitulatif. Le garant du groupe, membre Kara, est repris sur chaque demande ; un autre garant est exigé pour sa propre part s’il emprunte. Vous pouvez aussi créer une demande individuelle préremplie ou rattacher un contrat fixe existant après confirmation. Le contrat reste individuel ; le lien au projet est conservé de la demande au contrat. Le projet rassemble les fonds remis, remboursements et intérêts encaissés. Dans son espace, le membre suit uniquement sa participation et ses versements directement dans le groupe, avec le vocabulaire associatif du portail et sans lien vers une fiche de crédit.' },
            { term: 'Intérêt unique', text: 'Montant × taux (jusqu’à 50 %), appliqué une fois. Total à rembourser = montant + intérêt.' },
            { term: 'Durée', text: 'De 1 à 14 mois ; montant de 1 000 à 10 000 000 FCFA.' },
            { term: 'Montant non remboursé / manque à gagner', text: 'Somme du prêt qui reste impayée après le terme, séparée des pénalités. Les remboursements du prêt réduisent ce solde.' },
            { term: 'Pénalités après terme', text: '10 % du montant non remboursé, à chaque échéance mensuelle après la dernière échéance prévue. Le premier calcul intervient un mois après le terme. Les pénalités ne produisent pas de nouvelles pénalités ; les mois futurs ne sont pas facturés. Leur paiement ne réduit pas le solde du prêt.' },
            { term: 'Rajout', text: 'Un seul rajout par contrat, sur un contrat actif ou partiel sans pénalité impayée.' },
          ],
        },
        {
          type: 'note',
          tone: 'info',
          text: 'Le crédit fixe n’a ni intérêts mensuels, ni partie fixe, ni mois de repos, ni commission de garant. Les pénalités mensuelles commencent après la durée contractuelle et se consultent dans Pénalité. Le montant non remboursé reste distinct.',
        },
      ],
    },
    statusesSection(),
    {
      kind: 'faq',
      blocks: [
        {
          type: 'faq',
          items: [
            LIST_EXPLANATIONS_FAQ,
            {
              question: 'Quelle différence avec le crédit spécial ?',
              answer: 'Au crédit spécial, les intérêts sont recalculés chaque mois sur ce qui reste dû. Au crédit fixe, l’intérêt est calculé une fois, au départ, et ne change plus.',
            },
            {
              question: 'Le membre paie après la fin prévue : que se passe-t-il ?',
              answer: 'Le contrat reste ouvert jusqu’au remboursement complet, et une pénalité de 10 % du montant non remboursé est générée à chaque échéance mensuelle après le terme.',
            },
          ],
        },
      ],
    },
  ],
}

export const creditAideHelp: HelpTopic = {
  key: 'credit-aide',
  title: 'Crédit aide (Caisse aide)',
  category: 'Crédits',
  summary: 'Petits prêts d’aide à intérêt unique (5 % au plus), remboursés en 3 mois au plus.',
  pages: [
    { path: '/credit-aide', label: 'Accès au crédit aide', summary: 'Redirection vers la liste des contrats de crédit aide.' },
    { path: '/credit-aide/simulation', label: 'Simulation', summary: 'Calculer l’échéancier d’un crédit aide sur 3 mois au plus.' },
    { path: '/credit-aide/demandes', label: 'Demandes', summary: 'Enregistrer, approuver ou rejeter les demandes de crédit aide, puis créer le contrat.' },
    { path: '/credit-aide/contrats', label: 'Contrats', summary: 'Suivre les contrats de crédit aide jusqu’au remboursement ou à la transformation.' },
  ],
  sections: [
    {
      kind: 'purpose',
      blocks: [
        {
          type: 'text',
          text: 'Le crédit aide (menu « Caisse Aide ») dépanne un membre sur une courte durée : un intérêt unique et faible, et un remboursement en 3 mois au plus.',
        },
      ],
    },
    commonHowTo('Caisse Aide', false),
    {
      kind: 'rules',
      blocks: [
        {
          type: 'definitions',
          items: [
            { term: 'Intérêt unique', text: 'Montant × taux (5 % au plus), appliqué une fois au départ.' },
            { term: 'Durée', text: '3 mois au plus.' },
            {
              term: 'Transformation',
              text: 'Si, à la dernière échéance prévue (la 1re, la 2e ou la 3e selon la durée du contrat), il reste une somme à payer, le contrat passe au statut « Transformé » : le solde restant est à reprendre en crédit spécial.',
            },
            { term: 'Bascule en crédit spécial', text: 'Sur un contrat « Transformé », Actions › « Basculer en crédit spécial » crée une demande de crédit spécial préremplie : même membre, même garant, montant égal au capital restant (non modifiable). Elle suit le circuit habituel (approbation, création du contrat, contrat signé), sans décaissement ni contrôle des pénalités de la caisse aide. À la création du contrat, les deux fiches sont reliées et les pénalités après terme s’arrêtent ; celles déjà générées restent à payer sur la caisse aide. Le bouton existe aussi dans l’app mobile.' },
            { term: 'Manque à gagner (contrat transformé)', text: 'Dès la transformation, la fiche et la liste affichent un tag « Manque à gagner » : les pénalités après terme non payées, c’est-à-dire les intérêts perdus, sans le capital restant. Il vaut 0 FCFA jusqu’à la première pénalité, puis augmente chaque mois tant que le contrat reste dans la caisse aide.' },
            { term: 'Montant non remboursé', text: 'Somme du prêt qui n’a pas été remboursée après le terme, hors pénalités.' },
            { term: 'Pénalités après terme', text: '10 % du montant non remboursé à chaque échéance mensuelle après le terme, sans capitalisation. Elles continuent après la transformation automatique et s’arrêtent à la bascule en crédit spécial (création du contrat de reprise), au remboursement complet, à la clôture ou au passage en perte ; les anciennes pénalités restent consultables et payables.' },
          ],
        },
        {
          type: 'note',
          tone: 'info',
          text: 'Pas de rajout, pas de mois de repos, pas de commission de garant, et pénalités mensuelles uniquement après le terme si le prêt n’est pas remboursé.',
        },
      ],
    },
    statusesSection([
      { term: 'Transformé', text: 'Le crédit n’était pas soldé à sa dernière échéance prévue : le reste est à transformer en crédit spécial. Les versements ne sont plus modifiables ; le manque à gagner et les pénalités après terme restent suivis sur le contrat.' },
    ]),
    {
      kind: 'faq',
      blocks: [
        {
          type: 'faq',
          items: [
            LIST_EXPLANATIONS_FAQ,
            {
              question: 'Un contrat transformé est-il repris automatiquement en crédit spécial ?',
              answer: 'Non. Le statut « Transformé » signale le solde à reprendre. Utilisez Actions › « Basculer en crédit spécial » sur la fiche : la demande est préremplie, puis approuvée et transformée en contrat comme les autres.',
            },
          ],
        },
      ],
    },
  ],
}
