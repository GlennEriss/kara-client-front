import { describe, expect, it, vi } from 'vitest'

vi.mock('@/firebase/firestore', () => {
  const unused = () => {
    throw new Error('Firestore réel non disponible dans ce test')
  }
  return Object.fromEntries(
    ['addDoc', 'arrayUnion', 'collection', 'doc', 'documentId', 'getDoc', 'getDocs', 'orderBy', 'query', 'serverTimestamp', 'updateDoc', 'where']
      .map((name) => [name, unused])
      .concat([['db', {}], ['Timestamp', {}]] as never),
  )
})

import { createCharityStarsService } from '../services/CharityStarsService'

const NOW = new Date(2026, 11, 18)

describe('CharityStarsService.getStarredMembers', () => {
  it('garde les membres qui ont une étoile en cours, avec leur solde', async () => {
    const summaries: Record<string, Record<string, unknown>> = {
      deux: {
        starredEvents: [
          { eventId: 'a', earnedAt: new Date(2025, 0, 1) },
          { eventId: 'b', earnedAt: new Date(2026, 5, 1) },
        ],
      },
      expiree: { starredEvents: [{ eventId: 'a', earnedAt: new Date(2019, 0, 1) }] },
      retiree: { starredEvents: [{ eventId: 'a', earnedAt: new Date(2025, 0, 1) }], starDeductions: [new Date(2026, 0, 1)] },
      vide: {},
    }
    const getDocs = vi.fn(async (ref: { name: string }) => ({
      docs: ref.name === 'member-charity-summary'
        ? Object.entries(summaries).map(([id, data]) => ({ id, data: () => data }))
        : [],
    }))
    const { CharityStarsService } = createCharityStarsService({
      db: {} as never,
      collection: ((_db: unknown, name: string) => ({ name })) as never,
      getDocs: getDocs as never,
    })

    const starred = await CharityStarsService.getInstance().getStarredMembers(NOW)

    expect(getDocs).toHaveBeenCalledTimes(1)
    expect([...starred.entries()]).toEqual([['deux', 2]])
  })
})

describe('CharityStarsService.getLatestOrganizedEventIds', () => {
  it('rend les deux dernières œuvres déjà commencées, sans brouillon ni œuvre à venir', async () => {
    const events: Record<string, Record<string, unknown>> = {
      noel: { status: 'closed', startDate: new Date(2025, 11, 20) },
      rentree: { status: 'archived', startDate: new Date(2025, 8, 1) },
      paques: { status: 'closed', startDate: new Date(2025, 3, 1) },
      encours: { status: 'ongoing', startDate: new Date(2026, 10, 30) },
      brouillon: { status: 'draft', startDate: new Date(2026, 11, 1) },
      avenir: { status: 'upcoming', startDate: new Date(2027, 0, 15) },
      sansdate: { status: 'closed' },
    }
    const getDocs = vi.fn(async (ref: { name: string }) => ({
      docs: ref.name === 'charity-events' ? Object.entries(events).map(([id, data]) => ({ id, data: () => data })) : [],
    }))
    const { CharityStarsService } = createCharityStarsService({
      db: {} as never,
      collection: ((_db: unknown, name: string) => ({ name })) as never,
      getDocs: getDocs as never,
    })

    expect(await CharityStarsService.getInstance().getLatestOrganizedEventIds(2, NOW)).toEqual(['encours', 'noel'])
  })
})
