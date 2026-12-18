import type { HelpTopic } from '../entities/help.types'

export const adhesionsHelp: HelpTopic = {
  key: 'adhesions',
  title: 'Demandes d’adhésion',
  category: 'Membres',
  summary: 'Les dossiers des personnes qui veulent rejoindre LE KARA : paiement de l’adhésion, corrections, approbation ou rejet.',
  pages: [
    { path: '/membership-requests', label: 'Demandes d’adhésion', summary: 'Traiter les dossiers : payer, demander des corrections, approuver ou rejeter.' },
    { path: '/memberships/add', label: 'Nouvelle demande', summary: 'Saisir le dossier d’adhésion d’une personne à sa place.' },
    { path: '/memberships/update', label: 'Modifier une demande', summary: 'Corriger les informations d’un dossier d’adhésion.' },
  ],
  sections: [
    {
      kind: 'purpose',
      blocks: [
        {
          type: 'text',
          text: 'Chaque personne qui veut devenir membre remplit un dossier : identité, contacts, adresse, profession, pièce d’identité et photo. Le dossier arrive ici. L’admin enregistre le paiement de l’adhésion, vérifie le dossier, puis l’approuve : la personne devient membre et reçoit ses identifiants de connexion.',
        },
        {
          type: 'list',
          items: [
            'Les cartes de statistiques sous le bandeau comptent les dossiers par statut et par paiement. Cliquez sur un statut ou sur « Payées » / « Non payées » pour filtrer les dossiers.',
            'La recherche trouve un dossier par nom, e-mail, téléphone, identifiant de la demande ou matricule.',
            'Deux affichages : en liste ou en grille. Sur chaque carte, « Voir détails » ouvre le dossier ; le menu à trois points en haut à droite regroupe les autres actions, les documents et les exports.',
            'L’onglet des doublons regroupe les dossiers qui partagent un téléphone, un e-mail ou un numéro de pièce d’identité.',
          ],
        },
      ],
    },
    {
      kind: 'howto',
      blocks: [
        {
          type: 'steps',
          title: 'Traiter un dossier',
          items: [
            'Ouvrez le dossier et vérifiez les informations, la photo et la pièce d’identité (recto et verso).',
            'Enregistrez le paiement : date, heure, montant (10 300 FCFA par défaut), moyen de paiement, avec ou sans frais, et la preuve.',
            'Cliquez sur « Approuver » : choisissez le type de membre (adhérent, bienfaiteur ou sympathisant) et joignez la fiche d’adhésion signée, en PDF.',
            'Le PDF des identifiants de connexion se télécharge : remettez-le au nouveau membre.',
          ],
        },
        {
          type: 'steps',
          title: 'Demander des corrections',
          items: [
            'Ouvrez le menu à trois points de la carte, choisissez « Demander corrections » et écrivez une correction par ligne.',
            'Le dossier passe « En cours d’examen ». Envoyez au demandeur, par WhatsApp, le lien et le code de sécurité à 6 chiffres.',
            'Le code est valable 48 heures. S’il a expiré, régénérez-le : l’ancien code ne fonctionne plus.',
          ],
        },
        {
          type: 'steps',
          title: 'Rejeter, réouvrir, supprimer',
          items: [
            'Rejeter : indiquez le motif ; il peut être envoyé au demandeur par WhatsApp.',
            'Un dossier rejeté peut être réouvert, avec une justification : il revient en attente.',
            'Un dossier rejeté peut aussi être supprimé définitivement, en recopiant son matricule pour confirmer.',
          ],
        },
        {
          type: 'steps',
          title: 'Traiter les doublons',
          items: [
            'Une alerte signale les dossiers en doublon. Ouvrez l’onglet des doublons.',
            'Comparez les dossiers du groupe, supprimez celui qui est en trop si besoin, puis confirmez la résolution.',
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
            { term: 'Payer avant d’approuver', text: 'Pour un dossier en attente, la carte propose « Payer » tant que le paiement n’est pas enregistré, puis « Approuver » une fois le dossier payé, selon vos droits.' },
            { term: 'Fiche d’adhésion', text: 'Le PDF signé est obligatoire à l’approbation. Il reste consultable et peut être remplacé ensuite.' },
            { term: 'Identifiants', text: 'À l’approbation, un compte de connexion (e-mail et mot de passe) est créé pour le membre. Si le membre les perd, « Générer les identifiants » réinitialise son mot de passe et produit un nouveau PDF.' },
            { term: 'Abonnement', text: 'L’approbation crée le premier abonnement du membre, valable un an.' },
          ],
        },
      ],
    },
    {
      kind: 'statuses',
      blocks: [
        {
          type: 'definitions',
          items: [
            { term: 'En attente', text: 'Dossier reçu, à payer puis à approuver.' },
            { term: 'En cours d’examen', text: 'Des corrections ont été demandées : on attend que le demandeur les fasse avec son code.' },
            { term: 'Approuvée', text: 'La personne est membre.' },
            { term: 'Rejetée', text: 'Dossier refusé, en lecture seule ; il peut être réouvert ou supprimé.' },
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
            {
              question: 'Pourquoi je ne peux pas approuver ce dossier ?',
              answer: 'Le paiement de l’adhésion n’est pas encore enregistré, ou le dossier n’est plus « En attente » (corrections demandées, déjà approuvé ou rejeté).',
            },
            {
              question: 'Le demandeur n’a pas reçu son code de correction.',
              answer: 'Ouvrez le dossier, copiez le lien de correction ou renvoyez-le par WhatsApp. Si le code a expiré, régénérez-le.',
            },
          ],
        },
      ],
    },
  ],
}

export const membresHelp: HelpTopic = {
  key: 'membres',
  title: 'Membres',
  category: 'Membres',
  summary: 'La liste des membres de LE KARA et la fiche de chacun : identité, abonnement, contrats, paiements, documents et filleuls ; les relances d’abonnement, l’export et la désactivation d’un compte.',
  pages: [
    { path: '/memberships', label: 'Membres', summary: 'Retrouver un membre, voir sa fiche, ses contrats, ses paiements et ses documents.' },
  ],
  sections: [
    {
      kind: 'purpose',
      blocks: [
        {
          type: 'text',
          text: 'Cette section regroupe toutes les personnes dont l’adhésion a été approuvée. Trois onglets : la liste des membres, les véhicules des membres et les anniversaires.',
        },
        {
          type: 'text',
          text: 'Chaque membre a un type, choisi à l’approbation de son adhésion : adhérent, bienfaiteur ou sympathisant. Ce type sert de filtre ici et dans le tableau de bord.',
        },
        {
          type: 'list',
          items: [
            'Au-dessus de la liste, une rangée d’onglets choisit le type : Tous, Adhérents, Bienfaiteurs, Sympathisants.',
            'En dessous, « Autres listes » propose : Abonnement valide, Expire bientôt, Abonnement expiré, Sans abonnement, Avec étoiles et Désactivés. Chaque choix affiche son nombre de membres.',
            'Un seul choix est actif à la fois : choisir une liste désélectionne l’onglet de type, et inversement. Une phrase sous les filtres dit en clair ce que la liste affiche.',
            'Un bandeau « Relances des abonnements » signale les abonnements qui expirent dans les 30 jours et ceux déjà expirés, avec le nombre de membres pas encore relancés.',
          ],
        },
      ],
    },
    {
      kind: 'howto',
      blocks: [
        {
          type: 'steps',
          title: 'Retrouver un membre',
          items: [
            'Cherchez par nom, matricule ou téléphone.',
            'Choisissez un type dans les onglets, ou une liste dans « Autres listes » (abonnement valide, expire bientôt, expiré, sans abonnement, avec étoiles, désactivés).',
            'Ouvrez sa fiche depuis la liste.',
          ],
        },
        {
          type: 'list',
          items: [
            'Fiche du membre : identité, contacts, adresse et position, profession, bénéficiaire, pièce d’identité.',
            'Contrats : ses contrats de caisse spéciale, caisse imprévue, crédits et placements, avec un lien vers chacun.',
            'Paiements, abonnements et documents (fiche d’adhésion, pièces, contrats PDF).',
            'Filleuls : les personnes qu’il a parrainées avec son code d’intermédiaire.',
            'Rémunérations : les commissions qu’il a gagnées comme garant de crédits spéciaux.',
          ],
        },
        {
          type: 'steps',
          title: 'Renouveler un abonnement',
          items: [
            'Ouvrez la fiche du membre, puis « Abonnements ».',
            'Cliquez sur « Renouveler l’abonnement » et renseignez le paiement, la date de début et la fiche signée.',
            'Vérifiez la période calculée avant d’enregistrer. L’ancien abonnement reste dans l’historique.',
            'En cas d’erreur de date, cliquez sur « Corriger la période » sur la carte de l’abonnement ; la correction est journalisée.',
          ],
        },
        {
          type: 'steps',
          title: 'Relancer les abonnements par WhatsApp',
          items: [
            'Dans le bandeau « Relances des abonnements », cliquez sur « Suivi des relances ».',
            'Choisissez « Expire bientôt » (fin dans les 30 jours) ou « Abonnement expiré », puis le suivi : À relancer, Déjà relancés ou Tous.',
            'Cliquez sur « Relancer » pour un membre, ou sur « Relancer le suivant » pour enchaîner : WhatsApp s’ouvre avec le message déjà rempli ; envoyez-le.',
            'La relance est notée avec sa date et son auteur. Vous pouvez aussi relancer depuis la carte du membre (« Relancer : expire bientôt » ou « Relancer : abonnement expiré »).',
            'Dans l’application mobile, le même suivi s’ouvre depuis le bandeau de la liste des membres, et le bouton « Relancer » figure sur la carte du membre.',
          ],
        },
        {
          type: 'steps',
          title: 'Exporter la liste des membres',
          items: [
            'Choisissez d’abord la liste à exporter avec les onglets et « Autres listes » : l’export suit la liste affichée.',
            'Cliquez sur « Exporter », puis choisissez le format (Excel, CSV ou PDF), le tri, le nombre de membres (« Tous » pour toute la liste) et le filtre véhicule.',
            'Par défaut, toutes les dates d’adhésion sont prises. Choisissez « Adhésion entre deux dates » pour limiter l’export à une période.',
            'Le fichier indique pour chaque membre la date de première adhésion, l’état de l’abonnement (Valide, Expire bientôt, Expiré ou Aucun) avec sa date de fin, et sa participation aux deux dernières œuvres de charité organisées (Charité 1 et Charité 2 : Oui ou Non).',
          ],
        },
        {
          type: 'steps',
          title: 'Désactiver ou réactiver le compte d’un membre',
          items: [
            'Réservé au super administrateur. Ouvrez la fiche du membre et cliquez sur « Désactiver le compte ».',
            'Indiquez le motif (obligatoire, 3 caractères minimum), puis confirmez.',
            'La fiche affiche alors un bandeau « Compte désactivé » avec la date, l’auteur et le motif. Pour annuler, cliquez sur « Réactiver le compte » dans ce bandeau.',
            'Dans l’application mobile, le super administrateur trouve les mêmes actions dans le menu « Actions du dossier » de la fiche du membre.',
          ],
        },
        {
          type: 'steps',
          title: 'Consulter les documents et les liens du membre',
          items: [
            'Depuis la fiche, ouvrez « Documents » pour retrouver les pièces, contrats, quittances et preuves rattachés au membre.',
            'Ouvrez « Filleuls » pour vérifier les adhésions issues de son code d’intermédiaire.',
            'Ouvrez « Rémunérations » pour suivre les commissions gagnées comme garant d’un crédit spécial.',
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
            { term: 'Matricule', text: 'Identifiant unique du membre, attribué à l’adhésion. Il sert à le retrouver partout.' },
            { term: 'Abonnement', text: 'Valable un an. Un membre dont l’abonnement a expiré apparaît dans « Abonnement expiré ».' },
            { term: 'Relance', text: 'Une relance vaut pour l’échéance en cours. Après un renouvellement, le membre redevient « À relancer » pour la fin de son nouvel abonnement. Le texte du message se modifie dans Système > Modèles de messages, catégorie « Abonnements des membres ».' },
            { term: 'Étoiles', text: 'Une étoile de charité dure six ans. « Avec étoiles » montre les membres qui en ont au moins une en cours, les plus étoilés d’abord.' },
            { term: 'Compte désactivé', text: 'Le membre ne peut plus se connecter à son espace ni à l’application membre et n’est plus proposé aux relances. Ses données, contrats et versements sont conservés. La désactivation et la réactivation sont inscrites dans le journal d’administration.' },
            { term: 'Position', text: 'La latitude et la longitude de son domicile, si elles ont été relevées.' },
            { term: 'Données liées', text: 'Un membre peut avoir plusieurs contrats, paiements et documents. La fiche les rassemble sans les fusionner : chaque opération reste dans son module d’origine.' },
            { term: 'Droits d’accès', text: 'Les boutons de modification, paiement, document ou export apparaissent selon les permissions du compte connecté.' },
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
            {
              question: 'Comment ajouter un membre ?',
              answer: 'Un membre s’ajoute par une demande d’adhésion : « Nouvelle demande » dans Demandes d’adhésion, puis paiement et approbation.',
            },
            {
              question: 'Un membre a perdu son mot de passe.',
              answer: 'Dans Demandes d’adhésion, ouvrez son dossier approuvé et utilisez « Générer les identifiants » : un nouveau mot de passe est créé dans un PDF à lui remettre.',
            },
            {
              question: 'Comment empêcher un membre de se connecter ?',
              answer: 'Le super administrateur désactive son compte depuis sa fiche, avec un motif. Le membre apparaît ensuite dans « Désactivés » ; son compte peut être réactivé à tout moment.',
            },
            {
              question: 'Pourquoi le bouton « Relancer » n’apparaît-il pas pour ce membre ?',
              answer: 'Son abonnement est encore valide pour plus de 30 jours, il n’a jamais eu d’abonnement, ou son compte est désactivé. Sans numéro de téléphone, le bouton est grisé.',
            },
            {
              question: 'Mon export ne contient pas tous les membres.',
              answer: 'L’export suit la liste affichée (onglet ou « Autres listes ») et le nombre choisi : choisissez « Tous » pour exporter toute la liste. Vérifiez aussi que la période d’adhésion est sur « Toutes les dates ».',
            },
            {
              question: 'Pourquoi un membre apparaît-il comme expiré ?',
              answer: 'Son dernier abonnement est arrivé à sa date de fin. Ouvrez sa fiche puis Abonnements pour vérifier les périodes et enregistrer le renouvellement.',
            },
            {
              question: 'Pourquoi un contrat ou un document manque-t-il sur la fiche ?',
              answer: 'Vérifiez d’abord le module et la période concernés. Un document n’apparaît que s’il a été téléversé et rattaché au bon membre ; un contrat importé sous le compte INCONNU doit être re-pointé.',
            },
          ],
        },
      ],
    },
  ],
}

export const anniversairesHelp: HelpTopic = {
  key: 'anniversaires',
  title: 'Anniversaires',
  category: 'Membres',
  summary: 'Les anniversaires des membres, du jour et à venir, avec l’envoi des vœux par WhatsApp.',
  pages: [
    { path: '/memberships/anniversaires', label: 'Anniversaires', summary: 'Voir qui fête son anniversaire et lui envoyer un message.' },
  ],
  sections: [
    {
      kind: 'purpose',
      blocks: [
        {
          type: 'list',
          items: [
            'Les anniversaires sont regroupés : aujourd’hui, cette semaine, à venir ce mois-ci, passés récemment.',
            'Une vue calendrier et une vue liste ; le filtre par mois affiche un ou plusieurs mois.',
            'Pour chaque membre : date de naissance, prochain anniversaire et nombre de jours restants.',
          ],
        },
      ],
    },
    {
      kind: 'howto',
      blocks: [
        {
          type: 'steps',
          title: 'Souhaiter un anniversaire',
          items: [
            'Cliquez sur le bouton WhatsApp du membre.',
            'Le message d’anniversaire s’ouvre dans WhatsApp, déjà rempli ; envoyez-le.',
          ],
        },
        {
          type: 'note',
          tone: 'info',
          text: 'Le texte du message se modifie dans Système > Modèles de messages. La liste s’exporte en Excel ou en PDF.',
        },
      ],
    },
    {
      kind: 'rules',
      blocks: [
        {
          type: 'definitions',
          items: [
            { term: 'Date inconnue', text: 'Un membre sans date de naissance complète ne peut pas être placé correctement dans le calendrier des anniversaires.' },
            { term: 'Message WhatsApp', text: 'La plateforme prépare le texte et ouvre WhatsApp ; l’envoi reste à confirmer dans WhatsApp.' },
            { term: 'Âge', text: 'Il est calculé à partir de la date de naissance enregistrée sur la fiche du membre.' },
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
            { question: 'Pourquoi un membre n’apparaît-il pas ?', answer: 'Vérifiez sa date de naissance dans sa fiche et le mois sélectionné. Une date absente ou incomplète empêche son classement.' },
            { question: 'Le message contient une mauvaise information.', answer: 'Corrigez d’abord la fiche du membre si le nom ou le téléphone est faux. Pour le texte commun, modifiez le modèle Anniversaire dans Système > Modèles de messages.' },
          ],
        },
      ],
    },
  ],
}

export const historiquesHelp: HelpTopic = {
  key: 'historiques',
  title: 'Historiques des paiements et des contrats',
  category: 'Membres',
  summary: 'Tous les paiements d’un membre ou d’une demande, et tous les contrats PDF signés, au même endroit.',
  pages: [
    { path: '/payments-history', label: 'Historique des paiements', summary: 'Les paiements d’un dossier, tous modules confondus.' },
    { path: '/contracts-history', label: 'Historique des contrats', summary: 'Les contrats PDF de chaque membre : adhésion, caisse spéciale, caisse imprévue.' },
  ],
  sections: [
    {
      kind: 'purpose',
      blocks: [
        {
          type: 'definitions',
          items: [
            { term: 'Historique des paiements', text: 'Pour un membre ou une demande : adhésion, abonnements, caisses, crédits, placements, dons. Il s’ouvre depuis la fiche du membre ou le dossier d’adhésion.' },
            { term: 'Historique des contrats', text: 'La liste des membres avec leurs documents PDF, classés par onglet : adhésions, caisse spéciale, caisse imprévue.' },
          ],
        },
      ],
    },
    {
      kind: 'howto',
      blocks: [
        {
          type: 'steps',
          title: 'Retrouver un contrat signé',
          items: [
            'Ouvrez l’historique des contrats et cherchez le membre par nom, matricule ou téléphone.',
            'Ouvrez sa fiche, choisissez l’onglet du module, puis affichez ou téléchargez le PDF.',
            'Les filtres limitent la liste par type de document, par format et par période.',
          ],
        },
        {
          type: 'steps',
          title: 'Contrôler l’historique des paiements',
          items: [
            'Ouvrez l’historique depuis la fiche du membre ou du dossier concerné.',
            'Filtrez par module et par période, puis ouvrez une ligne pour retrouver sa référence et son document justificatif.',
            'Comparez toujours un paiement avec le contrat d’origine avant de signaler un écart.',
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
            { term: 'Source', text: 'L’historique regroupe les opérations, mais leur modification reste dans le module d’origine.' },
            { term: 'Accès aux fichiers', text: 'L’affichage ou le téléchargement d’un PDF dépend de la permission Documents > Télécharger.' },
            { term: 'Document absent', text: 'Une ligne de contrat peut exister sans PDF si le document signé n’a jamais été téléversé.' },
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
            { question: 'Puis-je modifier un paiement depuis l’historique ?', answer: 'Non. L’historique sert au contrôle et à la consultation ; ouvrez le contrat ou le module d’origine pour utiliser une action autorisée.' },
            { question: 'Pourquoi le téléchargement est-il indisponible ?', answer: 'Le fichier peut être absent, ou votre compte ne possède pas la permission de téléchargement des documents.' },
          ],
        },
      ],
    },
  ],
}
