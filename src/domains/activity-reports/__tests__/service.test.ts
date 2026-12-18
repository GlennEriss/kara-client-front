import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/firebase/firestore', () => ({ db: {} }))
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(), doc: vi.fn(), getDocs: vi.fn(), query: vi.fn(), runTransaction: vi.fn(),
  serverTimestamp: vi.fn(), Timestamp: { fromDate: vi.fn() }, where: vi.fn(),
}))
vi.mock('firebase-admin/firestore', () => ({
  FieldValue: { serverTimestamp: () => 'SERVER_TIME' },
  Timestamp: { fromDate: (date: Date) => date },
}))

import { createActivityReportsService } from '../service'
import { activityReportFiltersFrom, activityReportsPage, readActivityReports, writeActivityReport } from '../server'

/** Firestore en mémoire, assez fidèle pour les deux SDK utilisés. */
function memoryStore() {
  const data = new Map<string, Record<string, unknown>>()
  const snapshot = (path: string) => ({
    id: path.split('/').pop()!,
    exists: data.has(path),
    data: () => data.get(path),
  })
  return { data, snapshot }
}

const now = new Date('2026-12-18T15:00:00+01:00')
const sections = { done: 'Appels de relance', recommendations: 'Prévoir un rappel SMS' }

describe('service web des rapports d’activité', () => {
  const store = memoryStore()
  const service = createActivityReportsService({
    db: {} as never,
    doc: ((_db: unknown, collection: string, id: string) => ({ path: `${collection}/${id}` })) as never,
    collection: ((_db: unknown, name: string) => ({ name })) as never,
    query: ((ref: { name: string }, ...filters: Array<{ value: string }>) => ({ ref, filters })) as never,
    where: ((_field: string, _op: string, value: string) => ({ value })) as never,
    getDocs: (async ({ ref, filters }: { ref: { name: string }; filters: Array<{ value: string }> }) => ({
      docs: [...store.data]
        .filter(([path, value]) => path.startsWith(`${ref.name}/`) && filters.every((f) => value.authorId === f.value))
        .map(([path, value]) => ({ id: path.split('/').pop(), data: () => value })),
    })) as never,
    serverTimestamp: (() => now) as never,
    Timestamp: { fromDate: (date: Date) => date } as never,
    runTransaction: (async (_db: unknown, action: (tx: unknown) => Promise<unknown>) =>
      action({
        get: async (ref: { path: string }) => {
          const snap = store.snapshot(ref.path)
          return { ...snap, exists: () => snap.exists }
        },
        set: (ref: { path: string }, value: Record<string, unknown>) => store.data.set(ref.path, value),
        update: (ref: { path: string }, value: Record<string, unknown>) => store.data.set(ref.path, { ...store.data.get(ref.path), ...value }),
      })) as never,
  })
  beforeEach(() => store.data.clear())

  it('crée un rapport par période, le corrige le jour même puis le fige', async () => {
    const input = { authorId: 'u1', authorName: 'Awa', periodType: 'week', date: '2026-12-16', sections }
    const first = await service.saveActivityReport(input, now)
    expect(first).toMatchObject({ created: true, report: { id: 'u1_week_2026-12-14', periodEnd: '2026-12-20', writtenOn: '2026-12-18' } })
    expect(store.data.get('activityReports/u1_week_2026-12-14')).toMatchObject({ periodType: 'week', sections, writtenOn: '2026-12-18' })

    const again = await service.saveActivityReport({ ...input, date: '2026-12-14', sections: { done: 'Corrigé' } }, now)
    expect(again.created).toBe(false)
    expect(store.data.get('activityReports/u1_week_2026-12-14')?.sections).toEqual({ done: 'Corrigé' })

    await expect(service.saveActivityReport(input, new Date('2026-12-19T09:00:00+01:00'))).rejects.toThrow('jour où il a été écrit')
  })

  it('montre au super administrateur tous les rapports et les anciens rapports du jour, aux autres les leurs', async () => {
    store.data.set('activityReports/u1_day_2026-12-18', { authorId: 'u1', authorName: 'Awa', periodType: 'day', periodStart: '2026-12-18', sections: { done: 'a' } })
    store.data.set('activityReports/u2_day_2026-12-18', { authorId: 'u2', authorName: 'Jean', periodType: 'day', periodStart: '2026-12-18', sections: { done: 'b' } })
    store.data.set('callReports/u2_2026-12-01', { authorId: 'u2', date: '2026-12-01', text: 'ancien' })
    expect((await service.listActivityReports({ authorId: 'u1', all: false })).map((r) => r.id)).toEqual(['u1_day_2026-12-18'])
    expect((await service.listActivityReports({ authorId: 'su', all: true })).map((r) => r.id).sort()).toEqual([
      'legacy_u2_2026-12-01',
      'u1_day_2026-12-18',
      'u2_day_2026-12-18',
    ])
  })
})

describe('rapports d’activité de l’app mobile', () => {
  const store = memoryStore()
  const query = (name: string, authorId?: string) => ({
    where: (_field: string, _op: string, value: string) => query(name, value),
    get: async () => ({
      docs: [...store.data]
        .filter(([path, value]) => path.startsWith(`${name}/`) && (!authorId || value.authorId === authorId))
        .map(([path, value]) => ({ id: path.split('/').pop(), data: () => value })),
    }),
    doc: (id: string) => ({ path: `${name}/${id}` }),
  })
  const db = {
    collection: (name: string) => query(name),
    runTransaction: async (action: (tx: unknown) => Promise<unknown>) =>
      action({
        get: async (ref: { path: string }) => store.snapshot(ref.path),
        set: (ref: { path: string }, value: Record<string, unknown>) => store.data.set(ref.path, value),
        update: (ref: { path: string }, value: Record<string, unknown>) => store.data.set(ref.path, { ...store.data.get(ref.path), ...value }),
      }),
  } as never
  beforeEach(() => store.data.clear())

  it('applique les mêmes règles que le site et prépare la liste de l’app', async () => {
    const created = await writeActivityReport(db, { authorId: 'u1', authorName: 'Awa', periodType: 'day', date: '2026-12-18', sections }, now)
    expect(created.created).toBe(true)
    store.data.set('activityReports/u1_day_2026-12-18', {
      ...store.data.get('activityReports/u1_day_2026-12-18'),
      createdAt: now,
      updatedAt: now,
    })
    store.data.set('callReports/u2_2026-12-01', { authorId: 'u2', authorName: 'Jean', date: '2026-12-01', text: 'ancien rapport', editableUntil: new Date('2026-12-01T23:59:59+01:00') })
    await expect(writeActivityReport(db, { authorId: 'u1', authorName: 'Awa', periodType: 'day', date: '2026-12-19', sections }, now)).rejects.toThrow('pas encore commencé')

    const mine = await readActivityReports(db, { uid: 'u1', isSuperAdmin: false })
    expect(mine.map((r) => r.id)).toEqual(['u1_day_2026-12-18'])
    const all = await readActivityReports(db, { uid: 'su', isSuperAdmin: true })
    expect(all).toHaveLength(2)

    const reader = { uid: 'u1', isSuperAdmin: false }
    const page = activityReportsPage(mine, {}, reader, 1, 20, now)
    expect(page).toMatchObject({ total: 1, withRecommendations: 1, canSeeAll: false, authors: [], today: '2026-12-18' })
    expect(page.items[0]).toMatchObject({
      periodLabel: 'Vendredi 18/12/2026',
      editable: true,
      mine: true,
      sections: [
        { key: 'done', label: 'Travail réalisé', text: 'Appels de relance' },
        { key: 'recommendations', label: 'Recommandations', text: 'Prévoir un rappel SMS' },
      ],
    })
    // Le filtre auteur est ignoré pour un admin, gardé pour le super admin.
    const params = new URLSearchParams({ authorId: 'u2', periodType: 'week', section: 'nope', from: '2026-13-01', search: ' relance ' })
    expect(activityReportFiltersFrom(params, reader)).toEqual({ search: 'relance', periodType: 'week', section: undefined, authorId: undefined, from: undefined, to: undefined })
    expect(activityReportFiltersFrom(params, { uid: 'su', isSuperAdmin: true }).authorId).toBe('u2')
    expect(activityReportsPage(all, {}, { uid: 'su', isSuperAdmin: true }, 1, 20, now).authors.map((a) => a.label)).toEqual(['Awa', 'Jean'])
  })
})
