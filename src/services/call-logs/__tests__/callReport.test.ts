import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { callReportDeadline, callReportId, getCallReport, isCallReportEditable, listCallReports, normalizeCallReportText, saveCallReport } from '../callReport'

const store = vi.hoisted(() => ({ data: new Map<string, Record<string, any>>() }))
vi.mock('@/firebase/firestore', () => ({ db: {} }))
vi.mock('firebase/firestore', () => {
  const snapshot = (ref: { id: string }) => ({ ref, id: ref.id, exists: () => store.data.has(ref.id), data: () => store.data.get(ref.id)! })
  return {
    collection: (_db: unknown, name: string) => ({ name }),
    doc: (...args: unknown[]) => ({ id: String(args.at(-1)) }),
    where: (field: string, op: string, value: unknown) => ({ field, op, value }),
    orderBy: () => ({}),
    query: (_ref: unknown, ...filters: unknown[]) => filters,
    serverTimestamp: () => new Date(),
    Timestamp: { fromDate: (date: Date) => date },
    getDoc: async (ref: { id: string }) => snapshot(ref),
    getDocs: async (filters: Array<{ field?: string; op?: string; value?: any }>) => ({
      docs: [...store.data].filter(([, data]) => filters.every(({ field, op, value }) => !field || (op === '>=' ? data[field] >= value : data[field] <= value))).map(([id]) => snapshot({ id })),
    }),
    runTransaction: async (_db: unknown, action: (tx: unknown) => Promise<unknown>) => action({
      get: async (ref: { id: string }) => snapshot(ref),
      set: (ref: { id: string }, data: Record<string, any>) => store.data.set(ref.id, data),
      update: (ref: { id: string }, updates: Record<string, any>) => store.data.set(ref.id, { ...store.data.get(ref.id), ...updates }),
    }),
  }
})

const author = { authorId: 'agent-1', authorEmail: 'agent@example.test', authorName: 'Agent A' }

beforeEach(() => {
  store.data.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-16T18:00:00+01:00'))
})
afterEach(() => vi.useRealTimers())

describe('rapport du jour des chargés de relance', () => {
  it('crée un seul rapport par compte et par jour du Gabon, modifiable jusqu’à minuit', async () => {
    const first = await saveCallReport({ ...author, text: '  8 appels, 3 promesses.  ' })
    expect(first.created).toBe(true)
    expect(first.report.id).toBe(callReportId('agent-1', '2026-12-16'))
    expect(store.data.get('agent-1_2026-12-16')).toMatchObject({ date: '2026-12-16', authorId: 'agent-1', text: '8 appels, 3 promesses.' })
    expect(store.data.get('agent-1_2026-12-16')?.editableUntil).toEqual(new Date('2026-12-16T23:59:59.999+01:00'))

    const second = await saveCallReport({ ...author, text: '8 appels, 4 promesses.' })
    expect(second.created).toBe(false)
    expect(store.data.size).toBe(1)
    expect(store.data.get('agent-1_2026-12-16')).toMatchObject({ text: '8 appels, 4 promesses.', authorName: 'Agent A' })
  })

  it('prend le jour au Gabon, même tard le soir en UTC', async () => {
    vi.setSystemTime(new Date('2026-12-16T23:30:00Z')) // 00:30 le 17 à Libreville
    const { report } = await saveCallReport({ ...author, text: 'Rapport' })
    expect(report.date).toBe('2026-12-17')
  })

  it('refuse un texte vide ou trop long, et toute correction après minuit', async () => {
    expect(() => normalizeCallReportText('   ')).toThrow('Écrivez votre rapport')
    expect(() => normalizeCallReportText('x'.repeat(5001))).toThrow('5000')
    store.data.set('agent-1_2026-12-16', { date: '2026-12-16', ...author, text: 'Ancien', editableUntil: new Date('2026-12-16T12:00:00+01:00') })
    await expect(saveCallReport({ ...author, text: 'Nouveau' })).rejects.toThrow('ne peut plus être modifié')
    expect(store.data.get('agent-1_2026-12-16')?.text).toBe('Ancien')
  })

  it('relit son rapport et liste ceux de la semaine, du plus récent au plus ancien', async () => {
    expect(await getCallReport('agent-1', '2026-12-16')).toBeNull()
    store.data.set('agent-1_2026-12-14', { date: '2026-12-14', ...author, text: 'Lundi', editableUntil: callReportDeadline('2026-12-14') })
    store.data.set('agent-2_2026-12-16', { date: '2026-12-16', authorId: 'agent-2', authorName: 'Bertrand', text: 'Mercredi B', editableUntil: callReportDeadline('2026-12-16') })
    store.data.set('agent-1_2026-12-16', { date: '2026-12-16', ...author, text: 'Mercredi A', editableUntil: callReportDeadline('2026-12-16') })
    store.data.set('agent-1_2026-12-08', { date: '2026-12-08', ...author, text: 'Semaine passée', editableUntil: callReportDeadline('2026-12-08') })

    expect((await getCallReport('agent-1', '2026-12-14'))?.text).toBe('Lundi')
    const week = await listCallReports('2026-12-14', '2026-12-20')
    expect(week.map((report) => report.text)).toEqual(['Mercredi A', 'Mercredi B', 'Lundi'])
    expect(isCallReportEditable(week[0])).toBe(true)
    expect(isCallReportEditable(week[2])).toBe(false)
  })
})
