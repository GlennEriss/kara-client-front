import { describe, it, expect } from 'vitest'
import { filterRows } from '../server/read-model'
import { listSchema } from '../server/gateway'
import { HELP_TOPICS } from '@/domains/help/content'
import { sectionFilters } from '../server/filters'
import { adminModules } from '../catalog'
import { KARA_SPONSOR_ID } from '@/domains/insurance-prospects/model'
describe('filtres des sections natives', () => {
  it('filtre les assurances et prospects par parrain, ou sans parrain', () => {
    const rows = [
      { id: 'paul', sponsorMemberId: 'M1', sponsorName: 'NZE Paul', sponsorMatricule: '0001' },
      { id: 'paul-2', sponsorMemberId: 'M1', sponsorName: 'NZE Paul', sponsorMatricule: '0001' },
      { id: 'ancienne', sponsorMemberId: '' },
      { id: 'association', sponsorMemberId: KARA_SPONSOR_ID, sponsorName: 'LE KARA — Inconnu' },
    ]
    expect(filterRows(rows, { sponsorMemberId: 'none' }, 'vehicles').map((r) => r.id))
      .toEqual(['ancienne', 'association'])
    expect(filterRows(rows, { sponsorMemberId: 'M1' }, 'vehicles').map((r) => r.id))
      .toEqual(['paul', 'paul-2'])
    expect(filterRows(rows, { search: '0001' }, 'vehicles')).toHaveLength(2)
    expect(listSchema.safeParse({ sponsorMemberId: 'none' }).success).toBe(true)

    const vehicles = adminModules.find((m) => m.key === 'vehicles')!
    const dataset = vehicles.datasets.find((d) => d.key === 'insurance')!
    const sponsor = sectionFilters(vehicles, dataset, rows).find((f) => f.key === 'sponsorMemberId')
    expect(sponsor?.options).toEqual([
      { value: 'none', label: 'Sans parrain (2)' },
      { value: 'M1', label: 'NZE Paul · 0001 (2)' },
    ])
  })
  it('sépare les abonnements valides des absents ou expirés', () => {
    const rows = [
      { id: 'active', isSubscriptionValid: true },
      { id: 'expired', isSubscriptionValid: false },
    ]
    expect(
      filterRows(rows, { isSubscriptionValid: 'true' }, 'members').map(
        (r) => r.id,
      ),
    ).toEqual(['active'])
    expect(
      filterRows(rows, { isSubscriptionValid: 'false' }, 'members').map(
        (r) => r.id,
      ),
    ).toEqual(['expired'])
  })
  it('range les membres dans les mêmes onglets d’abonnement que le site', () => {
    const inDays = (days: number) => new Date(Date.now() + days * 86400000)
    const rows = [
      { id: 'valide', isSubscriptionValid: true, lastSubscription: { dateEnd: inDays(200) } },
      { id: 'bientot', isSubscriptionValid: true, lastSubscription: { dateEnd: inDays(10) } },
      { id: 'expire', isSubscriptionValid: false, lastSubscription: { dateEnd: inDays(-10) } },
      { id: 'sans', isSubscriptionValid: false },
    ]
    const ids = (subscriptionStatus: string) =>
      filterRows(rows, { subscriptionStatus }, 'members').map((r) => r.id)

    expect(ids('valid')).toEqual(['valide', 'bientot'])
    expect(ids('expiring')).toEqual(['bientot'])
    expect(ids('expired')).toEqual(['expire'])
    expect(ids('none')).toEqual(['sans'])
  })
  it('ne range dans « Désactivés » que les comptes explicitement désactivés', () => {
    const rows = [
      { id: 'actif', isActive: true },
      { id: 'sans-champ' },
      { id: 'desactive', isActive: false },
    ]
    expect(filterRows(rows, { isActive: 'false' }, 'members').map((r) => r.id)).toEqual(['desactive'])
    expect(filterRows(rows, { isActive: 'true' }, 'members').map((r) => r.id)).toEqual(['actif', 'sans-champ'])
  })
  it('retrouve les anniversaires récents et accepte plusieurs mois', () => {
    const rows = [
      { id: 'recent', daysUntil: 360, birthDate: '1990-01-01' },
      { id: 'upcoming', daysUntil: 14, birthDate: '1990-02-01' },
    ]
    expect(
      filterRows(rows, { birthdayPeriod: 'recent' }, 'birthdays').map(
        (r) => r.id,
      ),
    ).toEqual(['recent'])
    expect(
      filterRows(rows, { birthdayMonths: '1,2' }, 'birthdays'),
    ).toHaveLength(2)
    expect(listSchema.safeParse({ birthdayMonths: '13' }).success).toBe(false)
  })
  it('limite la vue anniversaire initiale aux groupes visibles du site et borne la pagination', () => {
    const rows = [0, 1, 7, 8, 30, 31, 357, 358, 364].map((daysUntil) => ({
      id: String(daysUntil),
      daysUntil,
    }))
    expect(
      filterRows(rows, { birthdayPeriod: 'nearby' }, 'birthdays').map(
        (r) => r.daysUntil,
      ),
    ).toEqual([0, 1, 7, 8, 30, 358, 364])
    expect(listSchema.parse({ limit: '10' }).limit).toBe(10)
    expect(listSchema.safeParse({ limit: '201' }).success).toBe(false)
    expect(listSchema.safeParse({ limit: '0' }).success).toBe(false)
  })
  it('filtre les appels sur leur date prévue au lieu de leur date de création', () => {
    expect(
      filterRows(
        [{ scheduledDate: '2027-01-01', createdAt: '2026-01-01' }],
        { from: '2026-12-31', to: '2027-01-02' },
        'calls',
      ),
    ).toHaveLength(1)
  })
  it('cherche les termes de l’aide dans les procédures avec le moteur du site', () => {
    const rows = HELP_TOPICS.map((t) => ({ ...t, id: t.key }))
    const results = filterRows(rows, { search: 'paiement pénalité' }, 'help')
    expect(results.length).toBeGreaterThan(0)
    expect(results.every((r) => r.sections.length > 0)).toBe(true)
  })
})

describe('groupes et projets', () => {
  it('recherche le projet et filtre le type sans supprimer les autres projets du groupe', () => {
    const group = {
      id: 'G',
      name: 'Quartier',
      projects: [
        { name: 'Réfrigérateur', kind: 'PURCHASE' },
        { name: 'Épargne', kind: 'TONTINE' },
      ],
    }
    expect(
      filterRows(
        [group],
        listSchema.parse({ search: 'refrigerateur', projectKind: 'PURCHASE' }),
        'groups',
      ),
    ).toHaveLength(1)
    expect(
      filterRows([group], { projectKind: 'OTHER' }, 'groups'),
    ).toHaveLength(0)
    expect(listSchema.safeParse({ projectKind: 'invalid' }).success).toBe(false)
  })
})
