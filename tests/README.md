# Structure des Tests — KARA

## Organisation

```
tests/
├── README.md                    # Ce fichier
├── __mocks__/                   # Mocks partagés
│   ├── firebase/                # Mocks Firebase
│   │   ├── firestore.ts         # Mock Firestore
│   │   ├── auth.ts              # Mock Auth
│   │   └── storage.ts           # Mock Storage
│   ├── repositories/            # Mocks des repositories
│   │   └── geography/           # Mocks géographie
│   │       ├── province.mock.ts
│   │       ├── department.mock.ts
│   │       ├── commune.mock.ts
│   │       ├── district.mock.ts
│   │       └── quarter.mock.ts
│   └── services/                # Mocks des services
│       └── geography.mock.ts
│
├── fixtures/                    # Données de test
│   ├── geography/               # Fixtures géographie
│   │   ├── provinces.json
│   │   ├── departments.json
│   │   ├── communes.json
│   │   ├── districts.json
│   │   └── quarters.json
│   ├── users/                   # Fixtures utilisateurs
│   │   └── admin-user.json
│   └── index.ts                 # Export des fixtures
│
├── helpers/                     # Utilitaires de test
│   ├── render-with-providers.tsx   # Wrapper pour tests React
│   ├── mock-query-client.ts        # QueryClient de test
│   ├── test-utils.ts               # Utilitaires généraux
│   └── e2e/                        # Helpers E2E
│       ├── auth.helper.ts          # Authentification E2E
│       └── navigation.helper.ts    # Navigation E2E
│
├── coverage-reports/            # Rapports de couverture (gitignored)
│   └── .gitkeep
│
└── results/                     # Résultats des tests (gitignored)
    ├── .gitkeep
    ├── unit-tests.json          # Résultats tests unitaires
    ├── e2e-tests.json           # Résultats tests E2E
    └── coverage-summary.json    # Résumé de couverture
```

## Types de Tests

### 1. Tests Unitaires (Vitest)
- **Localisation** : `src/**/__tests__/*.test.ts(x)`
- **Couverture cible** : ≥ 80% par module
- **Commande** : `pnpm test --run`

### 2. Tests d'Intégration (Vitest)
- **Localisation** : `src/**/__tests__/integration/*.test.ts(x)`
- **Couverture cible** : Flows critiques
- **Commande** : `pnpm test --run`

### 3. Tests E2E (Playwright)
- **Localisation** : `e2e/*.spec.ts`
- **Environnement** : Firebase Cloud (dev)
- **Commande** : `pnpm test:e2e`

## Utilisation des Mocks

### Import des mocks
```typescript
import { mockProvinceRepository } from '@/tests/__mocks__/repositories/geography/province.mock'
import { mockFirestore } from '@/tests/__mocks__/firebase/firestore'
```

### Import des fixtures
```typescript
import { provinceFixtures, departmentFixtures } from '@/tests/fixtures'
```

### Utilisation avec Vitest
```typescript
import { vi, describe, it, expect, beforeEach } from 'vitest'
import { mockProvinceRepository } from '@/tests/__mocks__/repositories/geography/province.mock'

vi.mock('@/domains/infrastructure/geography/repositories/ProvinceRepositoryV2', () => ({
  ProvinceRepositoryV2: {
    getInstance: () => mockProvinceRepository
  }
}))
```

## Génération des Rapports

### Couverture
```bash
# Générer le rapport de couverture
pnpm test --run --coverage

# Rapport JSON
pnpm test --run --coverage --reporter=json --outputFile=tests/results/coverage-summary.json
```

### Résultats E2E
```bash
# Exécuter E2E avec rapport JSON
pnpm test:e2e --reporter=json --output=tests/results/e2e-tests.json
```

## Seuils de Couverture

| Module | Minimum | Cible |
|--------|---------|-------|
| Geography V2 | 80% | 90% |
| Auth | 80% | 85% |
| Membership | 70% | 80% |
| Services | 80% | 90% |
| Repositories | 80% | 90% |

## Bonnes Pratiques

1. **Isolation** : Chaque test doit être indépendant
2. **Mocks** : Utiliser les mocks partagés, ne pas dupliquer
3. **Fixtures** : Utiliser les fixtures JSON pour les données de test
4. **Nommage** : `should [action] when [condition]`
5. **Couverture** : Viser les branches, pas seulement les lignes

## Tests contre le projet de dev (intégration et E2E)

Trois commandes séparées :

| Commande | Contenu | Base |
|---|---|---|
| `pnpm test:unit` | Tests unitaires et de composants (`src/**`), lancés par le CI à chaque push | Aucune, Firebase simulé |
| `pnpm test:integration` | Services et règles réelles (`tests/integration/**`) | kara-gabon-dev |
| `pnpm test:e2e` | Parcours dans le navigateur (`e2e/**`) | kara-gabon-dev, site local |

### Prérequis

1. `.env.local` configuré sur **kara-gabon-dev** (site et SDK Admin).
2. `.env.test.local` (ignoré par Git) avec `E2E_FIREBASE_PROJECT_ID=kara-gabon-dev` et les identifiants `E2E_SUPERADMIN_*`.
3. Le site lancé en local : `pnpm dev`.
4. Les comptes de test par rôle : `pnpm test:accounts`. Le script passe par le vrai formulaire « Nouvel Admin » en super admin, puis choisit le mot de passe de chaque compte ; il ajoute leurs identifiants à `.env.test.local`. Il ne recrée pas un compte existant.

Rôles disponibles (`tests/support/accounts.ts`) : `superadmin`, `admin`, `secretary`, `relance`, `assurances`.

### Garde anti-prod

`tests/support/env.ts` arrête les tests si le site, le SDK Admin ou les comptes de test visent un autre projet que kara-gabon-dev. Les parcours E2E refusent aussi toute adresse autre que le site local.

### Données de test

La base de dev est partagée :
- tout ce qu'un test crée porte le marqueur `TEST-AUTO` (`tests/support/test-data.ts`) ;
- un test ne modifie jamais une donnée qu'il n'a pas créée ;
- chaque test supprime ce qu'il a créé (`deleteTestDocs`, qui vérifie qu'il ne reste rien).

### Écrire un test

- Intégration : `signInAs('relance')` connecte un compte avec le SDK client, comme le site ; les règles Firestore s'appliquent.
- E2E : `test.use(asRole('relance'))` réutilise la session du rôle préparée par `e2e/global-setup.ts`.

### Anciens scénarios E2E

Les scénarios écrits entre janvier et mars 2026 (adhésions, géographie, références, inscription) écrivent dans la base avec un ancien compte fictif. Ils sont mis de côté (`testIgnore` dans `playwright.config.ts`) et seront repris section par section. `E2E_LEGACY=1 pnpm test:e2e` les relance.
