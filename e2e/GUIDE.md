# Tests dans le navigateur (Playwright) — guide

Ces tests ouvrent Chrome, se connectent à l'admin web avec des comptes de test et
font les mêmes gestes qu'un administrateur : créer une demande, accepter,
enregistrer un versement, supprimer… Ils vérifient ensuite l'écran **et** ce qui
a été écrit dans la base.

Ils tournent **uniquement sur le projet Firebase de dev (`kara-gabon-dev`)**. Le
démarrage s'arrête tout seul si le site, le SDK Admin ou un compte de test vise
un autre projet.

## Règles de sécurité

- Un test ne touche **que les données qu'il a créées** : membres fictifs
  `9996.MK.010100` (caisses), `9997…` (crédits), `9998…` (placements), demandes
  d'adhésion `9991.MK.E2E-…`, et tout ce qui porte le marqueur `TEST-AUTO`.
- Un test n'ouvre que **la fiche de sa propre donnée**. Il ne clique jamais sur
  « le premier bouton » d'une liste de vraies données.
- Jamais de test sur **Réinitialisation**, ni sur les boutons de maintenance
  globale de l'import Caisse imprévue (rattacher à INCONNU, migrer l'UID admin,
  corriger les dates).
- Les données de test sont supprimées au début de chaque lancement, puis avant
  et après chaque fichier.

## Prérequis (une fois)

1. **`.env.local`** : la configuration de dev du site, avec les clés du SDK
   Admin (`FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`).
2. **`.env.test.local`** (ignoré par Git) : `E2E_FIREBASE_PROJECT_ID=kara-gabon-dev`
   et les identifiants du super administrateur (`E2E_SUPERADMIN_*`).
3. Le navigateur de Playwright : `npx playwright install chromium`.
4. Les comptes de test par rôle (super admin de test, admin, secrétaire,
   gestionnaire de relance, assurances). Le site doit tourner, puis :
   `pnpm test:accounts`. Le script est idempotent : un compte déjà présent n'est
   pas recréé.

## Lancer le site

Les tests utilisent le site local branché sur la base de dev :

```bash
pnpm dev                       # http://localhost:3000
```

Si le site tourne sur un autre port, précisez-le avant chaque commande (Playwright
réutilise alors ce site et ne démarre pas de second serveur) :

```bash
PLAYWRIGHT_TEST_BASE_URL=http://localhost:3001 pnpm e2e caisse-imprevue
```

## Les commandes

| Commande | Ce qu'elle fait |
|---|---|
| `pnpm e2e --liste` | Liste les sections et leurs actions |
| `pnpm e2e` | Lance tous les parcours |
| `pnpm e2e <section>` | Lance toute une section, par exemple `pnpm e2e caisse-imprevue` |
| `pnpm e2e <section> <action> [action…]` | Lance une ou plusieurs actions d'une section, par exemple `pnpm e2e caisse-imprevue refus suppression` |
| `pnpm e2e:voir <section> [action…]` | Les mêmes, dans un Chrome visible et ralenti (0,5 s par geste) |
| `pnpm test:purge` | Supprime toutes les données de test restées sur la base de dev |
| `pnpm test:e2e:ui` | Interface Playwright : choisir, relancer, rejouer pas à pas |
| `pnpm test:e2e:report` | Ouvre le rapport du dernier lancement (captures, vidéos des échecs) |

Le ralenti se règle : `PLAYWRIGHT_SLOWMO=1000 pnpm e2e:voir caisse-imprevue facture`.

Toute option Playwright passe derrière : `pnpm e2e caisse-imprevue --repeat-each=3`.

## Sections et actions

Une section correspond à un dossier de `e2e/`. Une action est une étiquette
(`@refus`, `@facture`…) posée sur un test. Un test peut porter plusieurs
actions : `pnpm e2e caisse-imprevue reouverture` lance le test « refus puis
réouverture ».

### Caisse imprévue — `pnpm e2e caisse-imprevue`

Chaque test prépare son propre contrat ou sa propre demande au nom de l'épargnant
fictif `9996.MK.010100`.

| Action | Ce qui est vérifié | Fichier |
|---|---|---|
| `parcours-complet` | Nouvelle demande (contact inconnu) → acceptation → contrat → PDF signé → versement de M1 | `lifecycle.spec.ts` |
| `creation`, `contact-complet` | Demande avec un contact d'urgence complet et la photo de sa pièce | `demandes.spec.ts` |
| `refus`, `reouverture` | Refus motivé, réouverture, puis acceptation de la demande réouverte | `demandes.spec.ts` |
| `modification` | Modifier le motif d'une demande en attente | `demandes.spec.ts` |
| `suppression` | Supprimer une demande en recopiant son identifiant | `demandes.spec.ts` |
| `liste` | Liste des demandes : compteur total, recherche, filtres par statut, vue tableau | `demandes.spec.ts` |
| `versement`, `historique` | Versement d'un mois en espèces, puis page « Historique des versements » | `contrat-mensuel.spec.ts` |
| `facture` | « Voir la facture » d'un mois payé et téléchargement du PDF | `contrat-mensuel.spec.ts` |
| `modification-versement`, `suppression-versement` | Modifier l'heure d'un versement (motif obligatoire), puis le supprimer | `contrat-mensuel.spec.ts` |
| `categorie` | Changer le forfait du contrat | `contrat-mensuel.spec.ts` |
| `contact-urgence` | Modifier le contact d'urgence du contrat | `contrat-mensuel.spec.ts` |
| `infos-membre` | Corriger les informations du membre sur le contrat (la fiche membre ne change pas) | `contrat-mensuel.spec.ts` |
| `contrat-quotidien`, `versement-quotidien` | Contrat quotidien : versement libre du jour depuis le calendrier | `contrat-quotidien.spec.ts` |
| `liste-contrats` | Liste des contrats : compteur, recherche, onglets, « Voir les informations », « Ouvrir » | `contrats.spec.ts` |
| `telecharger-contrat`, `remplacer-contrat` | Voir le contrat signé, puis le remplacer par un nouveau PDF | `contrats.spec.ts` |
| `suppression-contrat` | Supprimer un contrat en recopiant son identifiant | `contrats.spec.ts` |
| `aide`, `remboursement-aide`, `historique-aides` | Aide accordée après 3 mois payés, remboursée au mois suivant, page « Historique des aides » | `aides.spec.ts` |
| `retrait-anticipe`, `remise` | Retrait anticipé : préparation, PDF signé, approbation (contrat résilié), remise finalisée | `remboursements.spec.ts` |
| `remboursement-final` | Remboursement final d'un contrat entièrement payé (contrat terminé) | `remboursements.spec.ts` |
| `proces-verbal` | Procès-verbal de liquidation en PDF | `remboursements.spec.ts` |
| `validation-declaration` | Valider un versement déclaré par le membre | `versements-declares.spec.ts` |
| `refus-declaration` | Refuser un versement déclaré, avec un motif | `versements-declares.spec.ts` |
| `forfaits` | Créer (inactif), modifier puis supprimer un forfait `TEST-AUTO` | `forfaits.spec.ts` |
| `import` | Import Excel : analyse, vérification des écarts, import, « Supprimer cet import » | `import.spec.ts` |

Durée de la section complète : environ 10 minutes (24 tests).

### Caisse spéciale — `pnpm e2e caisse-speciale`

Chaque test prépare sa propre demande ou son propre contrat (Standard,
10 000 FCFA sur 12 mois, contrat signé) au nom de l'épargnant fictif
`9996.MK.010100`, et n'ouvre que sa fiche ou une liste filtrée sur son
matricule. Les boutons « Outils de Test - Paiements » de la fiche et la page
des paramètres de la caisse ne sont jamais utilisés.

| Action | Ce qui est vérifié | Fichier |
|---|---|---|
| `parcours-complet` | Nouvelle demande → acceptation → contrat signé → premier versement | `lifecycle.spec.ts` |
| `creation` | Demande créée depuis « Nouvelle demande », avec un contact inconnu (enregistré sans téléphone) | `demandes.spec.ts` |
| `acceptation` | Acceptation motivée : le contrat est créé (brouillon) et la demande convertie | `demandes.spec.ts` |
| `refus`, `reouverture` | Refus motivé, puis réouverture (la demande revient en attente) | `demandes.spec.ts` |
| `modification` | Modifier le montant, la durée et le motif d'une demande | `demandes.spec.ts` |
| `suppression` | Supprimer une demande en recopiant son identifiant | `demandes.spec.ts` |
| `liste` | Liste des demandes : recherche, onglets par statut, vues tableau et cartes | `demandes.spec.ts` |
| `export-pdf` | Export PDF des demandes | `demandes.spec.ts` |
| `versement` | Versement du premier mois en espèces, avec sa preuve | `contrat.spec.ts` |
| `facture` | « Voir la facture » d'un mois payé et téléchargement du PDF | `contrat.spec.ts` |
| `modification-versement` | Modifier l'heure d'un versement de 00:30 (motif obligatoire) : la date ne recule pas d'un jour | `contrat.spec.ts` |
| `suppression-versement` | Supprimer le dernier versement (le mois redevient à payer) | `contrat.spec.ts` |
| `contact-urgence` | Modifier le contact d'urgence du contrat | `contrat.spec.ts` |
| `historique` | Page « Historique des versements » et ses exports PDF et Excel | `contrat.spec.ts` |
| `retrait-anticipe`, `approbation`, `remise` | Retrait anticipé : demande à signer, PDF signé, approbation, remise finalisée par le super admin ; le contrat reste clos | `remboursements.spec.ts` |
| `remboursement-final` | Contrat soldé : remboursement final préparé, approuvé, remise confirmée depuis la fiche du contrat (la page « Remboursements » la propose aussi) | `remboursements.spec.ts` |
| `proces-verbal` | Procès-verbal de liquidation en PDF, sans rien écrire sur le contrat | `remboursements.spec.ts` |
| `liste-contrats` | Liste des contrats : compteur total, recherche, onglets, vue tableau, « Ouvrir » | `contrats.spec.ts` |
| `voir-contrat`, `remplacer-contrat`, `contrat-pdf` | Badge « Contrat signé », « Voir le contrat signé », le remplacer par un nouveau PDF (l'ancien fichier disparaît), « Générer le contrat à remplir » | `contrats.spec.ts` |
| `suppression-contrat` | Supprimer un contrat en recopiant son identifiant (son PDF disparaît aussi) | `contrats.spec.ts` |
| `simulation` | Page de simulation : échéancier, montant final (versements + bonus de la dernière échéance), exports. Rien n'est écrit en base | `simulation.spec.ts` |

Durée de la section complète : environ 9 minutes (21 tests).

### Crédit spécial — `pnpm e2e credit-speciale`

Chaque test prépare sa propre demande ou son propre contrat (100 000 FCFA à 10 %,
40 000 FCFA par mois) au nom du client fictif `9997.MK.010100`, et n'ouvre que
sa fiche ou une liste filtrée sur son identifiant.

| Action | Ce qui est vérifié | Fichier |
|---|---|---|
| `parcours-complet` | Nouvelle demande → approbation → simulation → contrat (contact d'urgence, remise des fonds) → contrat signé → contrat actif | `lifecycle.spec.ts` |
| `creation`, `approbation` | Demande créée depuis la liste, puis approuvée au montant demandé | `demandes.spec.ts` |
| `rejet`, `reouverture` | Rejet motivé, puis réouverture (la demande revient en attente) | `demandes.spec.ts` |
| `modification` | Modifier le montant, la mensualité et le motif d'une demande | `demandes.spec.ts` |
| `suppression` | Supprimer une demande en recopiant son identifiant | `demandes.spec.ts` |
| `liste` | Liste des demandes : recherche et filtre par statut | `demandes.spec.ts` |
| `versement`, `facture` | Versement de l'échéance 1 en espèces, puis sa facture en PDF | `versements.spec.ts` |
| `modification-versement`, `suppression-versement` | Modifier l'heure d'un versement (motif obligatoire), puis le supprimer | `versements.spec.ts` |
| `mois-de-repos` | Déclarer un mois de repos motivé sur la prochaine échéance | `versements.spec.ts` |
| `penalite` | Pénalité d'une échéance versée 15 jours en retard : paiement en espèces, puis sa facture | `penalites.spec.ts` |
| `augmentation` | Augmenter le crédit : montant, simulation, contact, confirmation (nouveau cycle dans le même contrat) | `evolution.spec.ts` |
| `bascule-fixe` | Basculer le crédit en partie fixe, avec un motif | `evolution.spec.ts` |
| `proces-verbal`, `quittance`, `cloture` | Contrat soldé : procès-verbal de liquidation en PDF, quittance signée, clôture | `fin-de-contrat.spec.ts` |
| `perte`, `recuperation` | Clôturer en perte un contrat non remboursé, puis enregistrer une récupération | `fin-de-contrat.spec.ts` |
| `liste-contrats` | Liste des contrats filtrée sur le contrat, menu d'actions, « Voir les informations » | `contrats.spec.ts` |
| `remplacer-contrat` | Remplacer le contrat signé depuis la liste | `contrats.spec.ts` |
| `suppression-contrat` | Supprimer un contrat en recopiant son identifiant (sa demande disparaît aussi) | `contrats.spec.ts` |
| `simulation` | Page des simulations : standard (échéancier et PDF) et proposée. Rien n'est écrit en base | `simulations.spec.ts` |

Durée de la section complète : environ 6 minutes (19 tests).

### Les autres sections

Leurs parcours n'ont pas encore d'actions séparées : `pnpm e2e <section>` lance
tout.

| Section | Contenu actuel |
|---|---|
| `abonnements` | Montant proposé au renouvellement : tarif réduit après un don à une œuvre de charité pendant l'abonnement (y compris un don daté comme les imports de prod), tarif plein sinon ; tarifs et textes de {{tarif}} affichés au super admin (rien n'est enregistré) |
| `acces` | Pages et menus permis ou refusés selon le rôle (gestionnaire de relance, secrétaire et ses permissions) ; un membre désactivé ne peut plus se connecter, réactivé il le peut |
| `adhesions` | Demande d'adhésion payée puis approuvée ; refusée puis réouverte |
| `admins` | Créer un administrateur (PDF d'identifiants), le modifier, le désactiver (sa connexion est alors refusée), le réactiver, le supprimer |
| `calendrier` | Relances : compte rendu de promesse, appel suivant planifié, droits du gestionnaire de relance |
| `credit-fixe-aide` | Parcours complets du crédit fixe et de l'aide |
| `messages` | Modèles de messages : personnaliser puis rétablir |
| `placements` | Parcours complet d'un placement |

Les tests rapides de connexion de chaque rôle (`e2e/smoke`) tournent avec
`pnpm e2e` (tout).

## Données de test et nettoyage

- Au début de chaque lancement, `e2e/global-setup.ts` supprime les données de
  test restées d'un lancement interrompu et affiche ce qu'il a supprimé.
- `pnpm test:purge` fait le même nettoyage à la demande.
- Ce qui est supprimé : tout ce qui est au nom des membres fictifs (contrats,
  demandes, mois, aides, retraits, documents, fichiers), les demandes
  d'adhésion `9991.MK.E2E-…`, les appels `TEST-AUTO:…`, les textes de modèles
  `TEST-AUTO`, les administrateurs `e2e-admin-…`, les forfaits Caisse imprévue
  `TEST-AUTO`. Le code est dans `e2e/helpers/purge-all.ts`.

## Dépannage

| Message | Que faire |
|---|---|
| « Le site local ne répond pas sur … » | Lancez `pnpm dev`, ou précisez `PLAYWRIGHT_TEST_BASE_URL` |
| « … vise un autre projet que kara-gabon-dev » | Vérifiez `.env.local` et `.env.test.local` : le test refuse de tourner hors dev |
| « SDK Admin indisponible » | Clés `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY` absentes de `.env.local` |
| Échec de connexion d'un rôle au démarrage | Compte de test supprimé ou mot de passe changé : `pnpm test:accounts` |
| Recherche des demandes d'adhésion vide | L'index de recherche (Algolia) se met à jour avec un délai ; le test recharge déjà plusieurs fois, relancez |
| Délai dépassé alors que tout semblait aller (« Test timeout », `auth/network-request-failed`) | Le Mac s'est mis en veille pendant le lancement : gardez-le éveillé, par exemple `caffeinate -i pnpm e2e credit-speciale` |
| Un test échoue | `pnpm test:e2e:report` : capture et vidéo de l'échec ; `pnpm e2e:voir …` pour le regarder |

## Ajouter un test

- Un dossier par section, un fichier par groupe d'actions.
- Une étiquette par action : `test('…', { tag: ['@mon-action'] }, async ({ page }) => …)`.
  Elle apparaît alors dans `pnpm e2e --liste`. Ajoutez-la au tableau de ce guide.
- Commencer le fichier par `import '../helpers/dev-env'` (garde anti-prod).
- Le test crée ses propres données (noms avec `testName()`, marqueur `TEST-AUTO`),
  n'ouvre que leur fiche, et les supprime avant et après.
- Une nouvelle sorte de donnée de test s'ajoute au nettoyage global dans
  `e2e/helpers/purge-all.ts`.
- Préparer vite les données : les outils de `e2e/helpers/` passent par le code de
  l'application, connecté comme administrateur de test (vraies règles Firestore).
  Par exemple `createSignedCIContract()` ou `payCIMonths()` dans
  `e2e/helpers/caisse-imprevue.ts`.
