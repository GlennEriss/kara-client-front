import type { HelpTopic } from '../entities/help.types'
import { CAISSE_SPECIALE_LIST_GUIDE, LIST_EXPLANATIONS_FAQ } from './list-guide'

export const caisseSpecialeHelp: HelpTopic = {
  key: 'caisse-speciale',
  title: 'Caisse spéciale',
  category: 'Épargne',
  summary:
    'L’épargne des membres : des versements réguliers sur une durée choisie, rendus à la fin avec un bonus, ou plus tôt en retrait anticipé.',
  pages: [
    { path: '/caisse-speciale/simulation', label: 'Simulation', summary: 'Estimer l’épargne et le bonus d’un contrat avant de le proposer au membre.' },
    { path: '/caisse-speciale/demandes', label: 'Demandes', summary: 'Recevoir les demandes de contrat, les accepter ou les refuser, puis les convertir en contrat.' },
    { path: '/caisse-speciale/settings', label: 'Paramètres', summary: 'Régler, pour chaque type de caisse, le barème des bonus et le taux des pénalités.' },
    { path: '/caisse-speciale', label: 'Contrats', summary: 'Suivre les contrats d’épargne : versements, retards, remboursements.' },
  ],
  sections: [
    {
      kind: 'purpose',
      blocks: [
        {
          type: 'text',
          text: 'La caisse spéciale permet à un membre (ou à un groupe) d’épargner chaque mois. L’association garde cet argent et le lui rend à la fin du contrat, avec un bonus qui récompense la régularité.',
        },
        {
          type: 'definitions',
          items: [
            { term: 'Standard', text: 'Un montant fixe chaque mois.' },
            { term: 'Journalière', text: 'Des versements au jour le jour, par périodes de 30 jours, pour atteindre le montant du mois.' },
            { term: 'Libre', text: 'Des versements de montant libre.' },
            {
              term: 'Types « charitables »',
              text: 'Les mêmes formules, réservées aux membres qui ont contribué à une œuvre de charité (section Charités).',
            },
            { term: 'Fiche d’un contrat', text: 'Ses versements mois par mois, ses remboursements et ses documents.' },
          ],
        },
      ],
    },
    {
      kind: 'howto',
      blocks: [
        ...CAISSE_SPECIALE_LIST_GUIDE,
        {
          type: 'steps',
          title: 'De la demande au contrat',
          items: [
            'Dans Demandes, enregistrez la demande (« Nouvelle demande ») : membre ou groupe, type de caisse, montant mensuel, durée.',
            'Acceptez ou refusez la demande.',
            'Convertissez la demande acceptée en contrat. Un contrat peut aussi être créé directement depuis la liste des contrats.',
            'Faites signer le contrat et téléversez le document signé.',
          ],
        },
        {
          type: 'steps',
          title: 'Enregistrer un versement',
          items: [
            'Ouvrez le contrat, puis ses versements.',
            'Sur l’échéance du mois, saisissez le montant, la date, l’heure, le moyen de paiement et la preuve.',
            'Une pénalité est calculée automatiquement si le versement arrive après le 3e jour de retard.',
          ],
        },
        {
          type: 'steps',
          title: 'Rendre l’épargne',
          items: [
            'Remboursement final : dès le terme du contrat, même si les cotisations sont incomplètes, ou dès que toutes les échéances sont soldées. Le montant reprend les sommes réellement versées et le bonus applicable. Faites valider la demande, puis confirmez la remise avec sa date, son moyen et sa preuve.',
            'Retrait anticipé : cliquez sur « Préparer un retrait anticipé », renseignez les informations et enregistrez pour signature. Téléchargez le PDF et faites-le signer par le membre et l’administration. Tant que la préparation attend la signature, les versements restent ouverts.',
            'Revenez sur le contrat et cliquez sur « Reprendre · En attente de signature ». Joignez le PDF signé de la version affichée et le justificatif de la demande, puis soumettez pour validation. Toute modification des informations exige une nouvelle version du PDF à signer.',
            'Après approbation, le délai de 30 jours commence. Le compte à rebours reste visible jusqu’à la remise des fonds.',
            'À l’échéance, un admin peut confirmer la remise. Le superadmin peut la confirmer avant la fin des 30 jours. Le contrat n’est clôturé qu’après saisie de la remise effective et téléversement de la preuve.',
            'Dans la liste des contrats, le filtre « Retrait anticipé » distingue les dossiers en cours (argent non remis) des retraits finalisés (remise effectuée).',
            'Cliquez sur « Générer le procès-verbal de liquidation » : l’aperçu PDF s’ouvre immédiatement. Complétez les informations manquantes, contrôlez le montant, puis téléchargez le document pour signature.',
            'Une demande de remboursement en attente ou approuvée peut être annulée : le motif est obligatoire, la demande est conservée et le statut du contrat est rétabli.',
            'Une demande enregistrée depuis l’application mobile suit le même parcours : PDF signé et justificatif obligatoires, puis validation. Le délai de 30 jours ne démarre qu’à l’approbation.',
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
            {
              term: 'Retard et pénalités',
              text: 'Jusqu’à 3 jours de retard : aucune pénalité. Du 4e au 12e jour : pénalité = taux journalier des paramètres × montant mensuel × jours de retard. Au-delà de 12 jours, le contrat est considéré en défaut.',
            },
            {
              term: 'Bonus',
              text: 'À partir de 4 mois complets, le taux retenu selon le barème actif s’applique au total versé. Il dépend des mois complets écoulés et réellement payés, et reste figé au dernier mois payé à l’heure après un impayé. Le bonus est calculé globalement pour le contrat : les anciens bonus mensuels enregistrés ne doivent pas être additionnés pour déterminer la remise. La fiche, les versements et le calendrier utilisent ce même calcul.',
            },
            { term: 'Pénalités et bonus', text: 'Les pénalités sont retirées du bonus, jamais de l’épargne elle-même.' },
            { term: 'Remboursement final', text: 'Disponible au terme du contrat même si des cotisations restent impayées, ou lorsque toutes les échéances sont soldées. Seules les sommes versées et le bonus applicable sont remboursés ; une seule demande à la fois.' },
            { term: 'Retrait anticipé', text: 'Possible après au moins un versement si les échéances ne sont pas toutes soldées. Le montant retiré ne peut pas dépasser le total versé. Le contrat est clôturé à la confirmation de la remise des fonds.' },
            {
              term: 'Procès-verbal de liquidation',
              text: 'Il peut être préparé avant la demande. Sans remboursement enregistré, la date et le mode de règlement restent à compléter ; si une demande existe, ses informations sont reprises automatiquement.',
            },
          ],
        },
        {
          type: 'note',
          tone: 'info',
          text: 'Les versements sont une épargne à rendre : dans les bilans financiers, ils entrent en trésorerie mais ne sont pas un gain. Seules les pénalités sont un produit, et les bonus versés une charge.',
        },
      ],
    },
    {
      kind: 'statuses',
      blocks: [
        {
          type: 'definitions',
          items: [
            { term: 'Brouillon', text: 'Contrat préparé mais pas encore démarré : il n’est pas compté dans Actifs.' },
            { term: 'Actif', text: 'Contrat à jour.' },
            { term: 'Retard (J+0..3)', text: 'Échéance dépassée depuis 3 jours au plus : pas encore de pénalité.' },
            { term: 'Retard (J+4..12)', text: 'Échéance dépassée de 4 à 12 jours : des pénalités s’appliquent.' },
            { term: 'Résilié (>J+12)', text: 'Retard de plus de 12 jours.' },
            { term: 'Remboursement final en attente', text: 'Le remboursement final est demandé et doit être traité.' },
            { term: 'Clos', text: 'Contrat terminé, épargne rendue.' },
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
              question: 'Pourquoi le bonus est-il plus faible que prévu ?',
              answer: 'Parce qu’il ne compte que les mois payés, qu’il s’arrête au dernier mois payé à l’heure en cas d’impayé, et que les pénalités en sont retirées.',
            },
            {
              question: 'Où changer le taux des pénalités ou le barème des bonus ?',
              answer: 'Dans Caisse spéciale › Paramètres. Chaque type de caisse a ses propres réglages.',
            },
            {
              question: 'Pourquoi la liste indique-t-elle « Aucune demande de remboursement » alors que le procès-verbal s’ouvre ?',
              answer: 'Ce message concerne uniquement l’historique des demandes. Le procès-verbal peut être préparé avant la demande ; vérifiez et complétez alors les champs de règlement avant de le faire signer.',
            },
          ],
        },
      ],
    },
  ],
}
