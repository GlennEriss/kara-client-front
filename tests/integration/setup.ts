/**
 * Avant chaque fichier de test d'intégration : charge la configuration de dev
 * et refuse de continuer si un seul réglage vise un autre projet.
 * Ce fichier s'exécute avant les imports des tests, donc avant toute
 * initialisation de Firebase.
 */
import { assertDevProject, loadTestEnv } from '../support/env'

loadTestEnv()
assertDevProject()
