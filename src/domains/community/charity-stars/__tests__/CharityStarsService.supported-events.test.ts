import { describe, expect, it, vi } from 'vitest'

// Toutes les dépendances Firestore sont injectées dans `createCharityStarsService` ;
// le module réel n'est jamais utilisé.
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

type FakeDoc = { id: string; data: () => Record<string, unknown> }

/**
 * Firestore simulé : chaque `query` porte le nom de la collection et les ids
 * demandés ; `getDocs` renvoie les documents correspondants.
 */
function buildService(collections: Record<string, Record<string, Record<string, unknown>>>) {
  const getDocs = vi.fn(async (q: { name: string; ids: string[] }) => ({
    docs: q.ids
      .filter((id) => collections[q.name]?.[id])
      .map((id): FakeDoc => ({ id, data: () => collections[q.name][id] })),
  }))
  const { CharityStarsService } = createCharityStarsService({
    db: {} as never,
    collection: ((_db: unknown, name: string) => ({ name })) as never,
    documentId: (() => '__name__') as never,
    where: ((_field: unknown, _op: unknown, ids: string[]) => ({ ids })) as never,
    query: ((ref: { name: string }, clause: { ids: string[] }) => ({ name: ref.name, ids: clause.ids })) as never,
    getDocs: getDocs as never,
  })
  return { service: CharityStarsService.getInstance(), getDocs }
}

describe('CharityStarsService.getSupportedEventsMany', () => {
  it('rend toutes les œuvres soutenues, sans fenêtre de six ans, de la plus récente à la plus ancienne', async () => {
    const { service } = buildService({
      'member-charity-summary': {
        m1: {
          starredEvents: [
            { eventId: 'old', earnedAt: new Date(2015, 0, 10) },
            { eventId: 'recent', earnedAt: new Date(2025, 11, 20) },
            { eventId: 'mid', earnedAt: new Date(2024, 5, 1) },
          ],
        },
      },
      'charity-events': {
        old: { title: 'Rentrée 2015' },
        recent: { title: ' Noël 2025 ' },
      },
    })

    const result = await service.getSupportedEventsMany(['m1', 'm2', 'm1'])

    expect(result.get('m1')).toEqual([
      { eventId: 'recent', title: 'Noël 2025', participatedAt: new Date(2025, 11, 20) },
      { eventId: 'mid', title: 'Œuvre supprimée', participatedAt: new Date(2024, 5, 1) },
      { eventId: 'old', title: 'Rentrée 2015', participatedAt: new Date(2015, 0, 10) },
    ])
    expect(result.has('m2')).toBe(false)
  })

  it('lit les résumés par lots de 30 et ne lit pas les œuvres quand personne n’a participé', async () => {
    const ids = Array.from({ length: 61 }, (_, i) => `m${i}`)
    const { service, getDocs } = buildService({})

    const result = await service.getSupportedEventsMany(ids)

    expect(result.size).toBe(0)
    expect(getDocs).toHaveBeenCalledTimes(3)
    expect(getDocs.mock.calls.map(([q]) => q.ids.length)).toEqual([30, 30, 1])
  })
})
