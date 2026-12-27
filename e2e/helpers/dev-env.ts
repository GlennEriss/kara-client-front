/**
 * À importer en premier dans un parcours qui lit ou nettoie la base : charge la
 * configuration de dev et refuse de continuer si un réglage vise un autre
 * projet, avant toute initialisation de Firebase.
 */
import { assertDevProject, loadTestEnv } from '../../tests/support/env'

loadTestEnv()
assertDevProject()
