/**
 * `pnpm test:purge` : supprime de kara-gabon-dev toutes les données créées par
 * les tests (données marquées comme fictives uniquement). Refuse de tourner si
 * la configuration vise un autre projet que dev.
 */
import '../../e2e/helpers/dev-env'
import { purgeAllTestData } from '../../e2e/helpers/purge-all'

purgeAllTestData()
  .then((removed) => {
    console.log('Données de test supprimées :', removed)
    process.exit(0)
  })
  .catch((error) => {
    console.error('Nettoyage impossible :', error)
    process.exit(1)
  })
