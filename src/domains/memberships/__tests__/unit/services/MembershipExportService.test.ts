/**
 * Tests unitaires pour MembershipExportService
 * 
 * Teste les méthodes d'export CSV, Excel, PDF et la construction des lignes
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { MembershipExportService } from '../../../services/MembershipExportService'
import { MembersRepositoryV2 } from '../../../repositories/MembersRepositoryV2'
import type { MemberWithSubscription } from '@/db/member.db'
import type { UserFilters } from '@/types/types'
import { getMembershipRequestById } from '@/db/membership.db'

// Mock des dépendances
vi.mock('../../../repositories/MembersRepositoryV2')
vi.mock('@/db/membership.db')
// Les œuvres soutenues sont lues dans Firestore : on simule le service.
const mockGetSupportedEventsMany = vi.fn(async (): Promise<Map<string, any[]>> => new Map())
const mockGetStarredMembers = vi.fn(async (): Promise<Map<string, number>> => new Map())
const mockGetLatestOrganizedEventIds = vi.fn(async (): Promise<string[]> => [])
vi.mock('@/domains/community/charity-stars/services/CharityStarsService', () => ({
  CharityStarsService: {
    getInstance: () => ({
      getSupportedEventsMany: mockGetSupportedEventsMany,
      getStarredMembers: mockGetStarredMembers,
      getLatestOrganizedEventIds: mockGetLatestOrganizedEventIds,
    }),
  },
}))
vi.mock('@/constantes/nationality', () => ({
  getNationalityName: (code: string) => code || '',
}))

// Mock xlsx (import dynamique - await import('xlsx') retourne le module directement)
vi.mock('xlsx', async () => {
  return {
    default: {
      utils: {
        json_to_sheet: vi.fn(() => ({})),
        book_new: vi.fn(() => ({})),
        book_append_sheet: vi.fn(),
      },
      writeFile: vi.fn(),
    },
  }
})

// Mock jsPDF (import dynamique)
const mockJsPDF = vi.fn(() => ({
  internal: {
    pageSize: {
      getWidth: vi.fn(() => 297),
      getHeight: vi.fn(() => 210),
    },
  },
  setFillColor: vi.fn(),
  rect: vi.fn(),
  setDrawColor: vi.fn(),
  setLineWidth: vi.fn(),
  line: vi.fn(),
  setTextColor: vi.fn(),
  setFont: vi.fn(),
  setFontSize: vi.fn(),
  text: vi.fn(),
  splitTextToSize: vi.fn((value: string) => [value]),
  roundedRect: vi.fn(),
  circle: vi.fn(),
  addImage: vi.fn(),
  getNumberOfPages: vi.fn(() => 1),
  setPage: vi.fn(),
  save: vi.fn(),
}))

vi.mock('jspdf', () => ({
  jsPDF: mockJsPDF,
}))

// Mock jspdf-autotable (import dynamique)
const mockAutoTable = vi.fn()

vi.mock('jspdf-autotable', () => ({
  default: mockAutoTable,
}))

describe('MembershipExportService', () => {
  let service: MembershipExportService
  let mockRepository: any

  // Fixture de membre de test
  const createMemberFixture = (overrides: any = {}): MemberWithSubscription => ({
    id: 'user-1',
    firstName: 'Jean',
    lastName: 'Dupont',
    matricule: '1234.MK.567890',
    email: 'jean.dupont@example.com',
    gender: 'Homme',
    membershipType: 'adherant',
    isSubscriptionValid: true,
    lastSubscription: {
      dateStart: new Date('2024-01-01'),
      dateEnd: new Date('2025-01-01'),
    },
    createdAt: new Date('2024-01-01'),
    contacts: ['+33612345678'],
    hasCar: false,
    ...overrides,
  })

  // Fixture de dossier de test
  const createDossierFixture = (overrides: any = {}) => ({
    identity: {
      civility: 'Monsieur',
      firstName: 'Jean',
      lastName: 'Dupont',
      email: 'jean.dupont@example.com',
      birthDate: '1990-01-01',
      birthPlace: 'Paris',
      contacts: ['+33612345678'],
      gender: 'male',
      nationality: 'French',
      hasCar: false,
    },
    address: {
      province: 'Province1',
      city: 'City1',
      arrondissement: 'Arrondissement1',
      district: 'District1',
    },
    company: {
      companyName: 'Company1',
      profession: 'Engineer',
    },
    documents: {
      identityDocument: 'CNI',
      identityDocumentNumber: '123456789',
    },
    payments: [],
    ...overrides,
  })

  // Options d'export de test
  const createExportOptions = (overrides: any = {}) => ({
    filters: {} as UserFilters,
    format: 'csv' as const,
    sortOrder: 'A-Z' as const,
    quantityMode: 'custom' as const,
    quantity: 10,
    dateStart: new Date('2024-01-01'),
    dateEnd: new Date('2024-12-31'),
    vehicleFilter: 'all' as const,
    ...overrides,
  })

  beforeEach(() => {
    vi.clearAllMocks()

    // Mock MembersRepositoryV2
    mockRepository = {
      getAll: vi.fn(),
    }
    vi.mocked(MembersRepositoryV2.getInstance).mockReturnValue(mockRepository as any)

    // Réinitialiser l'instance singleton
    ;(MembershipExportService as any).instance = undefined
    service = MembershipExportService.getInstance()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('getInstance', () => {
    it('devrait retourner une instance singleton', () => {
      const instance1 = MembershipExportService.getInstance()
      const instance2 = MembershipExportService.getInstance()
      expect(instance1).toBe(instance2)
    })
  })

  describe('fetchMembersForExport', () => {
    it('devrait récupérer les membres avec pagination', async () => {
      const member1 = createMemberFixture({ id: 'user-1', createdAt: new Date('2024-06-01') })
      const member2 = createMemberFixture({ id: 'user-2', createdAt: new Date('2024-07-01') })

      mockRepository.getAll
        .mockResolvedValueOnce({
          data: [member1, member2],
          pagination: {
            hasNextPage: false,
            totalItems: 2,
          },
        })

      const options = createExportOptions()
      const result = await service.fetchMembersForExport(options)

      expect(result).toHaveLength(2)
      expect(mockRepository.getAll).toHaveBeenCalledWith(
        expect.objectContaining({}),
        1,
        500,
      )
    })

    it('devrait filtrer par plage de dates', async () => {
      const memberInRange = createMemberFixture({ 
        id: 'user-1', 
        createdAt: new Date('2024-06-01') 
      })
      const memberOutOfRange = createMemberFixture({ 
        id: 'user-2', 
        createdAt: new Date('2023-12-01') 
      })

      mockRepository.getAll.mockResolvedValueOnce({
        data: [memberInRange, memberOutOfRange],
        pagination: {
          hasNextPage: false,
          totalItems: 2,
        },
      })

      const options = createExportOptions({
        dateStart: new Date('2024-01-01'),
        dateEnd: new Date('2024-12-31'),
      })

      const result = await service.fetchMembersForExport(options)

      expect(result).toHaveLength(1)
      expect(result[0].id).toBe('user-1')
    })

    it('filtre la période sur la date d’adhésion affichée, pas sur la date d’import', async () => {
      // Importés en décembre 2026 (createdAt), mais adhérents depuis 2023 et 2025.
      const imported2023 = createMemberFixture({
        id: 'importe-2023',
        migrationSource: 'excel',
        createdAt: new Date(2026, 11, 10),
        lastSubscription: { dateStart: new Date(2023, 4, 15), dateEnd: new Date(2024, 4, 15) },
      })
      const imported2025 = createMemberFixture({
        id: 'importe-2025',
        migrationSource: 'excel',
        createdAt: new Date(2026, 11, 10),
        lastSubscription: { dateStart: new Date(2025, 1, 1), dateEnd: new Date(2026, 1, 1) },
      })
      const importedNoSub = createMemberFixture({ id: 'importe-sans', migrationSource: 'excel', createdAt: new Date(2026, 11, 10), lastSubscription: null })
      const page = () => ({ data: [imported2023, imported2025, importedNoSub], pagination: { hasNextPage: false, totalItems: 3 } })

      mockRepository.getAll.mockResolvedValueOnce(page())
      const in2023 = await service.fetchMembersForExport(
        createExportOptions({ dateStart: new Date(2023, 0, 1), dateEnd: new Date(2023, 11, 31) }),
      )
      expect(in2023.map((m) => m.id)).toEqual(['importe-2023'])

      mockRepository.getAll.mockResolvedValueOnce(page())
      const allDates = await service.fetchMembersForExport(createExportOptions({ dateStart: null, dateEnd: null }))
      expect(allDates.map((m) => m.id).sort()).toEqual(['importe-2023', 'importe-2025', 'importe-sans'])
    })

    it('n’exporte que la liste affichée (abonnement expiré), avant la limite de quantité', async () => {
      const expired = (id: string) =>
        createMemberFixture({ id, lastName: id, isSubscriptionValid: false, createdAt: new Date('2024-06-01') })
      const valid = createMemberFixture({ id: 'valide', createdAt: new Date('2024-06-01') })
      mockRepository.getAll.mockResolvedValueOnce({
        data: [valid, expired('exp-a'), expired('exp-b'), expired('exp-c')],
        pagination: { hasNextPage: false, totalItems: 4 },
      })

      const result = await service.fetchMembersForExport(
        createExportOptions({ situation: 'abonnement-expire', quantity: 2 }),
      )

      expect(result.map((m) => m.id)).toEqual(['exp-a', 'exp-b'])
      expect(mockGetStarredMembers).not.toHaveBeenCalled()
    })

    it('n’exporte que les membres étoilés depuis la liste « Avec étoiles »', async () => {
      mockGetStarredMembers.mockResolvedValueOnce(new Map([['etoile', 2]]))
      mockRepository.getAll.mockResolvedValueOnce({
        data: [
          createMemberFixture({ id: 'etoile', createdAt: new Date('2024-06-01') }),
          createMemberFixture({ id: 'sans-etoile', createdAt: new Date('2024-06-01') }),
        ],
        pagination: { hasNextPage: false, totalItems: 2 },
      })

      const result = await service.fetchMembersForExport(createExportOptions({ situation: 'avec-etoiles' }))

      expect(result.map((m) => m.id)).toEqual(['etoile'])
    })

    it('devrait appliquer le filtre véhicule', async () => {
      const memberWithCar = createMemberFixture({ 
        id: 'user-1', 
        hasCar: true,
        createdAt: new Date('2024-06-01'),
      })
      const memberWithoutCar = createMemberFixture({ 
        id: 'user-2', 
        hasCar: false,
        createdAt: new Date('2024-06-01'),
      })

      mockRepository.getAll.mockResolvedValueOnce({
        data: [memberWithCar, memberWithoutCar],
        pagination: {
          hasNextPage: false,
          totalItems: 2,
        },
      })

      const options = createExportOptions({
        vehicleFilter: 'with',
      })

      await service.fetchMembersForExport(options)

      expect(mockRepository.getAll).toHaveBeenCalledWith(
        expect.objectContaining({ hasCar: true }),
        1,
        500,
      )
    })

    it('devrait trier par ordre alphabétique A-Z', async () => {
      const memberA = createMemberFixture({ 
        id: 'user-1', 
        firstName: 'Alice',
        lastName: 'Dupont',
        createdAt: new Date('2024-06-01'),
      })
      const memberB = createMemberFixture({ 
        id: 'user-2', 
        firstName: 'Bob',
        lastName: 'Martin',
        createdAt: new Date('2024-06-01'),
      })

      mockRepository.getAll.mockResolvedValueOnce({
        data: [memberB, memberA],
        pagination: {
          hasNextPage: false,
          totalItems: 2,
        },
      })

      const options = createExportOptions({
        sortOrder: 'A-Z',
      })

      const result = await service.fetchMembersForExport(options)

      expect(result[0].firstName).toBe('Alice')
      expect(result[1].firstName).toBe('Bob')
    })

    it('devrait trier par ordre alphabétique Z-A', async () => {
      const memberA = createMemberFixture({ 
        id: 'user-1', 
        firstName: 'Alice',
        lastName: 'Dupont',
        createdAt: new Date('2024-06-01'),
      })
      const memberB = createMemberFixture({ 
        id: 'user-2', 
        firstName: 'Bob',
        lastName: 'Martin',
        createdAt: new Date('2024-06-01'),
      })

      mockRepository.getAll.mockResolvedValueOnce({
        data: [memberA, memberB],
        pagination: {
          hasNextPage: false,
          totalItems: 2,
        },
      })

      const options = createExportOptions({
        sortOrder: 'Z-A',
      })

      const result = await service.fetchMembersForExport(options)

      expect(result[0].firstName).toBe('Bob')
      expect(result[1].firstName).toBe('Alice')
    })

    it('devrait limiter la quantité en mode custom', async () => {
      const members = Array.from({ length: 20 }, (_, i) =>
        createMemberFixture({
          id: `user-${i + 1}`,
          createdAt: new Date('2024-06-01'),
        })
      )

      mockRepository.getAll.mockResolvedValueOnce({
        data: members,
        pagination: {
          hasNextPage: false,
          totalItems: 20,
        },
      })

      const options = createExportOptions({
        quantityMode: 'custom',
        quantity: 5,
      })

      const result = await service.fetchMembersForExport(options)

      expect(result).toHaveLength(5)
    })

    it('devrait récupérer tous les membres en mode all', async () => {
      const members = Array.from({ length: 20 }, (_, i) =>
        createMemberFixture({
          id: `user-${i + 1}`,
          createdAt: new Date('2024-06-01'),
        })
      )

      mockRepository.getAll.mockResolvedValueOnce({
        data: members,
        pagination: {
          hasNextPage: false,
          totalItems: 20,
        },
      })

      const options = createExportOptions({
        quantityMode: 'all',
      })

      const result = await service.fetchMembersForExport(options)

      expect(result).toHaveLength(20)
    })

    it('devrait paginer correctement', async () => {
      const page1 = Array.from({ length: 100 }, (_, i) =>
        createMemberFixture({
          id: `user-${i + 1}`,
          createdAt: new Date('2024-06-01'),
        })
      )
      const page2 = Array.from({ length: 50 }, (_, i) =>
        createMemberFixture({
          id: `user-${i + 101}`,
          createdAt: new Date('2024-06-01'),
        })
      )

      mockRepository.getAll
        .mockResolvedValueOnce({
          data: page1,
          pagination: {
            hasNextPage: true,
            totalItems: 150,
          },
        })
        .mockResolvedValueOnce({
          data: page2,
          pagination: {
            hasNextPage: false,
            totalItems: 150,
          },
        })

      const options = createExportOptions({
        quantityMode: 'all',
      })

      const result = await service.fetchMembersForExport(options)

      expect(result).toHaveLength(150)
      expect(mockRepository.getAll).toHaveBeenCalledTimes(2)
      expect(mockRepository.getAll).toHaveBeenNthCalledWith(1, expect.any(Object), 1, 500)
      expect(mockRepository.getAll).toHaveBeenNthCalledWith(2, expect.any(Object), 2, 500)
    })
  })

  describe('buildRow', () => {
    it('devrait construire une ligne d\'export avec membre et dossier', () => {
      const member = createMemberFixture()
      const dossier = createDossierFixture()

      const row = service.buildRow(member, dossier)

      expect(row).toHaveProperty('Matricule', member.matricule)
      expect(row).toHaveProperty('Prénom', dossier.identity.firstName)
      expect(row).toHaveProperty('Nom', dossier.identity.lastName)
      expect(row).toHaveProperty('Email', dossier.identity.email)
      expect(row).toHaveProperty('Province', dossier.address.province)
      expect(row).toHaveProperty('Entreprise', dossier.company.companyName)
    })

    it('devrait construire une ligne avec seulement le membre si dossier est null', () => {
      const member = createMemberFixture()

      const row = service.buildRow(member, null)

      expect(row).toHaveProperty('Matricule', member.matricule)
      expect(row).toHaveProperty('Prénom', member.firstName)
      expect(row).toHaveProperty('Nom', member.lastName)
      expect(row).toHaveProperty('Email', member.email)
    })

    it('devrait formater les contacts correctement', () => {
      const member = createMemberFixture()
      const dossier = createDossierFixture({
        identity: {
          contacts: ['+33612345678', '+33612345679'],
        },
      })

      const row = service.buildRow(member, dossier)

      expect(row).toHaveProperty('Téléphones', '+33612345678 | +33612345679')
    })

    it('devrait calculer le total des paiements', () => {
      const member = createMemberFixture()
      const dossier = createDossierFixture({
        payments: [
          { amount: 100 },
          { amount: 200 },
          { amount: 50 },
        ],
      })

      const row = service.buildRow(member, dossier)

      expect(row).toHaveProperty('Nombre de paiements', 3)
      expect(row).toHaveProperty('Total des paiements', 350)
    })

    it('devrait formater les dates en jj/mm/aaaa', () => {
      const member = createMemberFixture({
        createdAt: new Date('2024-01-01T10:00:00Z'),
      })
      const dossier = createDossierFixture({
        createdAt: new Date('2024-01-01T10:00:00Z'),
      })

      const row = service.buildRow(member, dossier)

      expect(row['Début adhésion']).toBe('01/01/2024')
      expect(row['Date de naissance']).toBe('01/01/1990')
      expect(row['Demande soumise le']).toMatch(/^01\/01\/2024 \d{2}:\d{2}$/)
    })

    it('devrait placer les colonnes de la liste de référence en premier', () => {
      const row = service.buildRow(createMemberFixture(), createDossierFixture())

      expect(Object.keys(row).slice(0, 14)).toEqual([
        'Nom',
        'Prénom',
        'Téléphones',
        'Sexe',
        'Type de membre',
        'Première adhésion',
        'Début adhésion',
        'Durée',
        'Abonnement',
        "Fin d'abonnement",
        'Date de naissance',
        'Charité 1',
        'Charité 2',
        'Voiture',
      ])
      expect(row).not.toHaveProperty('Adhéré le')
      expect(row).not.toHaveProperty('Possède un véhicule')
    })

    it('devrait écrire le sexe, le type de membre et la voiture en clair', () => {
      const row = service.buildRow(
        createMemberFixture({ hasCar: true }),
        createDossierFixture({ identity: { gender: 'female', hasCar: true } }),
      )

      expect(row['Sexe']).toBe('Femme')
      expect(row['Type de membre']).toBe('Adhérant')
      expect(row['Voiture']).toBe('Oui')

      const imported = service.buildRow(createMemberFixture({ gender: 'MASCULIN', hasCar: false }), null)
      expect(imported['Sexe']).toBe('Homme')
      expect(imported['Voiture']).toBe('Non')
    })

    it('devrait calculer la durée d’adhésion à la date de l’export', () => {
      const member = createMemberFixture({ createdAt: new Date(2022, 0, 15) })

      expect(service.buildRow(member, null, '', [], new Date(2024, 3, 20))['Durée']).toBe('2 ans 3 mois')
      expect(service.buildRow(member, null, '', [], new Date(2023, 0, 20))['Durée']).toBe('1 an')
      expect(service.buildRow(member, null, '', [], new Date(2022, 4, 15))['Durée']).toBe('4 mois')
      expect(service.buildRow(member, null, '', [], new Date(2022, 0, 30))['Durée']).toBe('Moins d’un mois')
    })

    it('devrait prendre le début d’abonnement comme adhésion d’un membre importé', () => {
      const member = createMemberFixture({
        migrationSource: 'excel',
        createdAt: new Date(2026, 11, 1),
        lastSubscription: { dateStart: new Date(2019, 5, 10), dateEnd: new Date(2020, 5, 10) },
      })

      const row = service.buildRow(member, null, '', [], new Date(2026, 11, 17))

      expect(row['Début adhésion']).toBe('10/06/2019')
      expect(row['Durée']).toBe('7 ans 6 mois')
    })

    it('devrait donner l’état de l’abonnement et sa date de fin', () => {
      const asOf = new Date(2026, 11, 18)
      const withSub = (dateEnd: Date, valid: boolean) =>
        createMemberFixture({ isSubscriptionValid: valid, lastSubscription: { dateStart: new Date(2025, 0, 1), dateEnd } })

      const valide = service.buildRow(withSub(new Date(2027, 5, 1), true), null, '', [], asOf)
      expect(valide['Abonnement']).toBe('Valide')
      expect(valide["Fin d'abonnement"]).toBe('01/06/2027')
      expect(service.buildRow(withSub(new Date(2027, 0, 5), true), null, '', [], asOf)['Abonnement']).toBe('Expire bientôt')
      expect(service.buildRow(withSub(new Date(2026, 2, 1), false), null, '', [], asOf)['Abonnement']).toBe('Expiré')
      const aucun = service.buildRow(createMemberFixture({ isSubscriptionValid: false, lastSubscription: null }), null, '', [], asOf)
      expect(aucun['Abonnement']).toBe('Aucun')
      expect(aucun["Fin d'abonnement"]).toBe('')
    })

    it('devrait indiquer Oui ou Non pour les deux dernières œuvres organisées', () => {
      const charities = [{ eventId: 'noel', title: 'Noël 2025', participatedAt: new Date(2025, 11, 20) }]
      const latest = ['noel', 'rentree']
      const asOf = new Date(2026, 11, 18)

      const row = service.buildRow(createMemberFixture(), null, '', charities, asOf, latest)
      expect(row['Charité 1']).toBe('Oui')
      expect(row['Charité 2']).toBe('Non')
      // Une seule œuvre organisée : « Charité 2 » reste vide.
      expect(service.buildRow(createMemberFixture(), null, '', [], asOf, ['noel'])['Charité 2']).toBe('')
      // Lecture impossible : on ne sait pas, les cases restent vides.
      expect(service.buildRow(createMemberFixture(), null, '', null, asOf, latest)['Charité 1']).toBe('')
      expect(service.buildRow(createMemberFixture(), null, '', charities, asOf, null)['Charité 1']).toBe('')
    })

    it('devrait donner la première adhésion quand le membre a plusieurs abonnements', () => {
      // Importé, adhérent depuis 2019, réabonné en 2025.
      const member = createMemberFixture({
        migrationSource: 'excel',
        createdAt: new Date(2026, 11, 1),
        firstSubscriptionStart: new Date(2019, 5, 10),
        lastSubscription: { dateStart: new Date(2025, 5, 10), dateEnd: new Date(2026, 5, 10) },
      })

      const row = service.buildRow(member, null)

      expect(row['Première adhésion']).toBe('10/06/2019')
      expect(row['Début adhésion']).toBe('10/06/2025')
      // Sans abonnement daté, un membre inscrit dans l'app garde la création de son compte.
      const appMember = createMemberFixture({ createdAt: new Date(2026, 2, 3), lastSubscription: null })
      expect(service.buildRow(appMember, null)['Première adhésion']).toBe('03/03/2026')
    })

    it('devrait gérer les dates invalides', () => {
      const member = createMemberFixture()
      const dossier = createDossierFixture({
        createdAt: 'invalid-date',
      })

      const row = service.buildRow(member, dossier)

      expect(row['Demande soumise le']).toBe('')
    })
  })

  describe('buildExportRows', () => {
    it('lit les dossiers en parallèle et garde l’ordre des membres', async () => {
      const members = ['a', 'b', 'c', 'd'].map((id) =>
        createMemberFixture({ id, lastName: id.toUpperCase(), dossier: `dossier-${id}`, createdAt: new Date('2024-06-01') }),
      )
      mockRepository.getAll.mockResolvedValueOnce({ data: members, pagination: { hasNextPage: false, totalItems: 4 } })
      let inFlight = 0
      let maxInFlight = 0
      // Le premier dossier répond en dernier.
      vi.mocked(getMembershipRequestById).mockImplementation(async (id: string) => {
        inFlight++
        maxInFlight = Math.max(maxInFlight, inFlight)
        await new Promise((resolve) => setTimeout(resolve, id === 'dossier-a' ? 20 : 1))
        inFlight--
        return createDossierFixture({ identity: { ...createDossierFixture().identity, lastName: id } }) as any
      })

      const rows = await service.buildExportRows(createExportOptions())

      expect(maxInFlight).toBeGreaterThan(1)
      expect(rows.map((row) => row['Nom'])).toEqual(['dossier-a', 'dossier-b', 'dossier-c', 'dossier-d'])
    })

    it('devrait construire les lignes d\'export pour tous les membres', async () => {
      const member1 = createMemberFixture({ 
        id: 'user-1', 
        firstName: 'Jean',
        lastName: 'Dupont',
        createdAt: new Date('2024-06-01') 
      })
      const member2 = createMemberFixture({ 
        id: 'user-2', 
        firstName: 'Marie',
        lastName: 'Martin',
        createdAt: new Date('2024-06-01') 
      })
      const dossier1 = createDossierFixture()
      const dossier2 = createDossierFixture({ 
        identity: { 
          firstName: 'Marie',
          lastName: 'Martin',
        } 
      })

      mockRepository.getAll.mockResolvedValueOnce({
        data: [member1, member2],
        pagination: {
          hasNextPage: false,
          totalItems: 2,
        },
      })

      vi.mocked(getMembershipRequestById)
        .mockResolvedValueOnce(dossier1 as any)
        .mockResolvedValueOnce(dossier2 as any)

      const options = createExportOptions()
      const rows = await service.buildExportRows(options)

      expect(rows).toHaveLength(2)
      expect(rows[0]).toHaveProperty('Prénom', 'Jean')
      expect(rows[1]).toHaveProperty('Prénom', 'Marie')
    })

    it('devrait gérer les erreurs lors de la récupération des dossiers', async () => {
      const member = createMemberFixture({ id: 'user-1', createdAt: new Date('2024-06-01') })

      mockRepository.getAll.mockResolvedValueOnce({
        data: [member],
        pagination: {
          hasNextPage: false,
          totalItems: 1,
        },
      })

      vi.mocked(getMembershipRequestById).mockRejectedValueOnce(new Error('Dossier not found'))

      const options = createExportOptions()
      const rows = await service.buildExportRows(options)

      expect(rows).toHaveLength(1)
      expect(rows[0]).toHaveProperty('Matricule', member.matricule)
      // Devrait utiliser les données du membre si dossier échoue
      expect(rows[0]).toHaveProperty('Prénom', member.firstName)
    })

    it('devrait gérer les membres sans dossier', async () => {
      const member = createMemberFixture({ 
        id: 'user-1', 
        dossier: undefined,
        createdAt: new Date('2024-06-01'),
      })

      mockRepository.getAll.mockResolvedValueOnce({
        data: [member],
        pagination: {
          hasNextPage: false,
          totalItems: 1,
        },
      })

      const options = createExportOptions()
      const rows = await service.buildExportRows(options)

      expect(rows).toHaveLength(1)
      expect(rows[0]).toHaveProperty('Matricule', member.matricule)
      expect(getMembershipRequestById).not.toHaveBeenCalled()
    })

    it('devrait remplir Charité 1 et 2 selon les deux dernières œuvres organisées', async () => {
      const member = createMemberFixture({ id: 'user-1', createdAt: new Date('2024-06-01') })
      mockRepository.getAll.mockResolvedValueOnce({
        data: [member],
        pagination: { hasNextPage: false, totalItems: 1 },
      })
      mockGetSupportedEventsMany.mockResolvedValueOnce(
        new Map([
          ['user-1', [
            { eventId: 'e2', title: 'Noël', participatedAt: new Date(2025, 11, 20) },
            { eventId: 'e1', title: 'Rentrée', participatedAt: new Date(2025, 8, 1) },
            { eventId: 'e0', title: 'Pâques', participatedAt: new Date(2025, 3, 1) },
          ]],
        ]),
      )
      // Dernière œuvre organisée : e2 (soutenue) ; avant-dernière : e9 (non soutenue).
      mockGetLatestOrganizedEventIds.mockResolvedValueOnce(['e2', 'e9'])

      const rows = await service.buildExportRows(createExportOptions())

      expect(mockGetSupportedEventsMany).toHaveBeenCalledWith(['user-1'])
      expect(rows[0]['Charité 1']).toBe('Oui')
      expect(rows[0]['Charité 2']).toBe('Non')
    })

    it('devrait exporter même si la lecture des charités échoue', async () => {
      const member = createMemberFixture({ id: 'user-1', createdAt: new Date('2024-06-01') })
      mockRepository.getAll.mockResolvedValueOnce({
        data: [member],
        pagination: { hasNextPage: false, totalItems: 1 },
      })
      mockGetSupportedEventsMany.mockRejectedValueOnce(new Error('permission-denied'))

      const rows = await service.buildExportRows(createExportOptions())

      expect(rows).toHaveLength(1)
      expect(rows[0]['Charité 1']).toBe('')
    })
  })

  describe('toCSV', () => {
    it('devrait convertir des lignes en CSV', () => {
      const rows = [
        { Matricule: '123', Prénom: 'Jean', Nom: 'Dupont' },
        { Matricule: '456', Prénom: 'Marie', Nom: 'Martin' },
      ]

      const csv = service.toCSV(rows)

      expect(csv).toContain('Matricule;Prénom;Nom')
      expect(csv).toContain('123;Jean;Dupont')
      expect(csv).toContain('456;Marie;Martin')
      // BOM UTF-8 pour Excel
      expect(csv.charCodeAt(0)).toBe(0xfeff)
    })

    it('devrait échapper les valeurs avec des caractères spéciaux', () => {
      const rows = [
        { Matricule: '123', Prénom: 'Jean;Dupont', Nom: 'Test"Quote' },
      ]

      const csv = service.toCSV(rows)

      expect(csv).toContain('"Jean;Dupont"')
      expect(csv).toContain('"Test""Quote"')
    })

    it('devrait retourner une chaîne vide si aucune ligne', () => {
      const csv = service.toCSV([])
      expect(csv).toBe('')
    })
  })

  describe('exportMembersToCsv', () => {
    it('devrait exporter les membres en CSV', async () => {
      const member = createMemberFixture({ id: 'user-1', createdAt: new Date('2024-06-01') })
      const dossier = createDossierFixture()

      mockRepository.getAll.mockResolvedValueOnce({
        data: [member],
        pagination: {
          hasNextPage: false,
          totalItems: 1,
        },
      })

      vi.mocked(getMembershipRequestById).mockResolvedValueOnce(dossier as any)

      const options = createExportOptions({ format: 'csv' })
      const blob = await service.exportMembersToCsv(options)

      expect(blob).toBeInstanceOf(Blob)
      expect(blob.type).toBe('text/csv;charset=utf-8;')
    })
  })

  describe('exportMembersToExcel', () => {
    it('devrait exporter les membres en Excel', async () => {
      const member = createMemberFixture({ id: 'user-1', createdAt: new Date('2024-06-01') })
      const dossier = createDossierFixture()

      mockRepository.getAll.mockResolvedValueOnce({
        data: [member],
        pagination: {
          hasNextPage: false,
          totalItems: 1,
        },
      })

      vi.mocked(getMembershipRequestById).mockResolvedValueOnce(dossier as any)

      const options = createExportOptions({ format: 'excel' })
      
      await expect(service.exportMembersToExcel(options)).resolves.not.toThrow()
    })
  })

  describe('exportMembersToPdf', () => {
    it('devrait exporter les membres en PDF', async () => {
      const member = createMemberFixture({ id: 'user-1', createdAt: new Date('2024-06-01') })
      const dossier = createDossierFixture()

      mockRepository.getAll.mockResolvedValueOnce({
        data: [member],
        pagination: {
          hasNextPage: false,
          totalItems: 1,
        },
      })

      vi.mocked(getMembershipRequestById).mockResolvedValueOnce(dossier as any)

      const options = createExportOptions({ format: 'pdf' })
      
      await expect(service.exportMembersToPdf(options)).resolves.not.toThrow()
    })

    it('devrait gérer le cas où il n\'y a aucun membre', async () => {
      mockRepository.getAll.mockResolvedValueOnce({
        data: [],
        pagination: {
          hasNextPage: false,
          totalItems: 0,
        },
      })

      const options = createExportOptions({ format: 'pdf' })
      
      await expect(service.exportMembersToPdf(options)).resolves.not.toThrow()
    })
  })

  describe('exportMembers', () => {
    it('devrait router vers exportMembersToCsv pour format csv', async () => {
      const member = createMemberFixture({ id: 'user-1', createdAt: new Date('2024-06-01') })
      const dossier = createDossierFixture()

      mockRepository.getAll.mockResolvedValueOnce({
        data: [member],
        pagination: {
          hasNextPage: false,
          totalItems: 1,
        },
      })

      vi.mocked(getMembershipRequestById).mockResolvedValueOnce(dossier as any)

      const options = createExportOptions({ format: 'csv' })
      const result = await service.exportMembers(options)

      expect(result).toBeInstanceOf(Blob)
    })

    it('devrait router vers exportMembersToExcel pour format excel', async () => {
      const member = createMemberFixture({ id: 'user-1', createdAt: new Date('2024-06-01') })
      const dossier = createDossierFixture()

      mockRepository.getAll.mockResolvedValueOnce({
        data: [member],
        pagination: {
          hasNextPage: false,
          totalItems: 1,
        },
      })

      vi.mocked(getMembershipRequestById).mockResolvedValueOnce(dossier as any)

      const options = createExportOptions({ format: 'excel' })
      
      await expect(service.exportMembers(options)).resolves.not.toThrow()
    })

    it('devrait router vers exportMembersToPdf pour format pdf', async () => {
      const member = createMemberFixture({ id: 'user-1', createdAt: new Date('2024-06-01') })
      const dossier = createDossierFixture()

      mockRepository.getAll.mockResolvedValueOnce({
        data: [member],
        pagination: {
          hasNextPage: false,
          totalItems: 1,
        },
      })

      vi.mocked(getMembershipRequestById).mockResolvedValueOnce(dossier as any)

      const options = createExportOptions({ format: 'pdf' })
      
      await expect(service.exportMembers(options)).resolves.not.toThrow()
    })

    it('devrait lancer une erreur pour un format non supporté', async () => {
      const options = createExportOptions({ format: 'unknown' as any })
      
      await expect(service.exportMembers(options)).rejects.toThrow(
        "Format d'export non supporté"
      )
    })
  })
})
