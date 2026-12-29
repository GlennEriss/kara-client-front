import { describe, expect, it } from 'vitest'
import { readMemberCharityContributionDates, readMemberRenewalQuote } from '../server'

type Doc = { path: string; data: Record<string, unknown> }

/** Faux Firestore : documents rangés par chemin complet. */
function fakeDb(docs: Doc[], pricing?: Record<string, unknown>) {
  const ref = (path: string) => {
    const parts = path.split('/')
    const build = (index: number): any => {
      if (index < 0) return null
      const collectionRef = { id: parts[index - 1], parent: build(index - 2) }
      return { id: parts[index], parent: collectionRef }
    }
    return build(parts.length - 1)
  }
  const group = (name: string) => ({
    get: async () => ({
      docs: docs
        .filter((doc) => doc.path.split('/').at(-2) === name)
        .map((doc) => ({ id: doc.path.split('/').at(-1), ref: ref(doc.path), data: () => doc.data, get: (key: string) => doc.data[key] })),
    }),
  })
  return {
    collectionGroup: group,
    collection: () => ({ doc: () => ({ get: async () => ({ data: () => pricing }) }) }),
  } as never
}

const docs: Doc[] = [
  { path: 'charity-events/E1/participants/P1', data: { participantType: 'member', memberId: 'M1' } },
  { path: 'charity-events/E1/participants/P2', data: { participantType: 'member', memberId: 'M2' } },
  { path: 'charity-events/E1/participants/G1', data: { participantType: 'group', groupId: 'GR' } },
  { path: 'charity-events/E1/contributions/C1', data: { participantId: 'P1', status: 'confirmed', contributionDate: new Date('2026-05-01T00:00:00Z') } },
  { path: 'charity-events/E1/contributions/C2', data: { participantId: 'P2', status: 'pending', contributionDate: new Date('2026-05-01T00:00:00Z') } },
  { path: 'charity-events/E1/contributions/C3', data: { participantId: 'G1', status: 'confirmed', contributionDate: new Date('2026-05-01T00:00:00Z') } },
  // Un don sans date saisie prend sa date de création.
  { path: 'charity-events/E1/contributions/C4', data: { participantId: 'P2', createdAt: new Date('2025-02-01T00:00:00Z') } },
  // Une autre sous-collection « participants » n'est pas une œuvre de charité.
  { path: 'groups/X/participants/P1', data: { participantType: 'member', memberId: 'M9' } },
]

describe('dons des membres aux œuvres de charité', () => {
  it('garde les dons confirmés faits au nom du membre, avec leur date', async () => {
    const dates = await readMemberCharityContributionDates(fakeDb(docs))
    expect(dates.get('M1')).toEqual([new Date('2026-05-01T00:00:00Z')])
    expect(dates.get('M2')).toEqual([new Date('2025-02-01T00:00:00Z')])
    expect(dates.has('M9')).toBe(false)
    expect(dates.has('GR')).toBe(false)
  })

  it('limite la lecture aux membres demandés', async () => {
    const dates = await readMemberCharityContributionDates(fakeDb(docs), ['M2'])
    expect([...dates.keys()]).toEqual(['M2'])
  })

  it('calcule le montant d’un membre avec les tarifs enregistrés', async () => {
    const subscription = { dateStart: new Date('2026-01-01T00:00:00Z'), dateEnd: new Date('2027-01-01T00:00:00Z') }
    const db = fakeDb(docs, { withCharity: 12_000, withoutCharity: 35_000, withCharityText: 'tarif solidaire' })
    expect(await readMemberRenewalQuote(db, { id: 'M1', lastSubscription: subscription })).toMatchObject({ amount: 12_000, participated: true, reason: 'tarif solidaire' })
    // Le don de M2 date de 2025 : hors de son abonnement 2026.
    expect(await readMemberRenewalQuote(db, { id: 'M2', lastSubscription: subscription })).toMatchObject({ amount: 35_000, participated: false })
  })
})
