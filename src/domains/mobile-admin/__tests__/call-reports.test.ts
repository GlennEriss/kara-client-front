import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveAdminAccess } from '@/domains/auth/access-policy'
import { getAdminModule } from '../catalog'
import { administrationActions } from '../operations/administration'
import { actionSchema, type AdminContext } from '../server/registry'
import { readRows } from '../server/read-model'
import { staffExportRow, staffRow } from '../server/staff-presentation'
import { visibleActions } from '../server/gateway'
import type { MobileCaller } from '@/domains/mobile/server/access'

const module = getAdminModule('calls')!
const dataset = module.datasets.find((d) => d.key === 'reports')!
const report = (authorId: string, date: string, extra: Record<string, unknown> = {}) => ({
  date,
  authorId,
  authorName: authorId === 'AGENT1' ? 'Agent A' : 'Agent B',
  text: `Rapport de ${authorId}`,
  createdAt: `${date}T16:42:00.000Z`,
  updatedAt: `${date}T16:42:00.000Z`,
  editableUntil: `${date}T22:59:59.999Z`,
  ...extra,
})
const caller = (uid: string, role = 'AgentRecouvrement') =>
  ({ claims: { uid, email: `${uid}@example.test`, name: uid === 'AGENT1' ? 'Agent A' : uid }, access: resolveAdminAccess([{ role }], {}) }) as unknown as MobileCaller

function context(row: Record<string, unknown> = {}, existing: unknown = null) {
  const saveCallReport = vi.fn().mockResolvedValue({ created: !existing, report: { id: 'AGENT1_2026-12-16', date: '2026-12-16', authorId: 'AGENT1', authorName: 'Agent A' } })
  const createNotification = vi.fn().mockResolvedValue({})
  const ctx = {
    id: 'AGENT1_2026-12-16',
    row,
    caller: caller('AGENT1'),
    services: {
      callReports: { saveCallReport, getCallReport: vi.fn().mockResolvedValue(existing) },
      notifications: { createNotification },
    },
  } as unknown as AdminContext
  return { ctx, saveCallReport, createNotification }
}
const action = (id: string) => administrationActions(module, dataset).find((a) => a.id === id)!

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-16T18:00:00+01:00'))
})
afterEach(() => vi.useRealTimers())

describe('rapport du jour dans l’app mobile', () => {
  it('envoie le rapport du jour au nom du compte connecté et prévient le super admin', async () => {
    const { ctx, saveCallReport, createNotification } = context()
    const create = action('report.create')
    expect(create.scope).toBe('workspace')
    expect(actionSchema(create).safeParse({ text: '   ' }).success).toBe(false)
    await create.run(ctx, actionSchema(create).parse({ text: ' 8 appels, 3 promesses. ' }))
    expect(saveCallReport).toHaveBeenCalledWith({ authorId: 'AGENT1', authorEmail: 'AGENT1@example.test', authorName: 'Agent A', text: '8 appels, 3 promesses.' })
    expect(createNotification).toHaveBeenCalledWith(expect.objectContaining({ module: 'recouvrement', type: 'call_report_submitted', entityId: 'AGENT1_2026-12-16' }))
  })

  it('refuse un deuxième rapport le même jour, et ne corrige que le sien du jour', async () => {
    const { ctx, saveCallReport } = context({}, report('AGENT1', '2026-12-16'))
    await expect(action('report.create').run(ctx, { text: 'Autre' })).rejects.toThrow('existe déjà')

    const update = action('report.update')
    await expect(update.run({ ...ctx, row: report('AGENT2', '2026-12-16') } as AdminContext, { text: 'x' })).rejects.toThrow('Seul le rapport du jour')
    await expect(update.run({ ...ctx, row: report('AGENT1', '2026-12-15') } as AdminContext, { text: 'x' })).rejects.toThrow('Seul le rapport du jour')
    expect(saveCallReport).not.toHaveBeenCalled()

    const { ctx: own, saveCallReport: save, createNotification } = context(report('AGENT1', '2026-12-16'), report('AGENT1', '2026-12-16'))
    await update.run(own, { text: 'Corrigé' })
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ authorId: 'AGENT1', text: 'Corrigé' }))
    expect(createNotification).not.toHaveBeenCalled()
  })

  it('présente le rapport et ne propose la correction qu’à son auteur avant minuit', () => {
    const today = staffRow('calls', report('AGENT1', '2026-12-16', { updatedAt: '2026-12-16T17:10:00.000Z' }))
    expect(today).toMatchObject({ displayName: 'Rapport du 16/12/2026', authorName: 'Agent A', adminId: 'AGENT1', editable: true, sentAt: '16/12/2026 à 17:42 · modifié le 16/12/2026 à 18:10' })
    expect(staffRow('calls', report('AGENT1', '2026-12-15')).editable).toBe(false)
    expect(staffExportRow('calls', today)).toEqual({ Jour: '2026-12-16', 'Chargé de relance': 'Agent A', Envoi: today.sentAt, Rapport: 'Rapport de AGENT1' })

    const ids = (who: MobileCaller, row: Record<string, unknown>) => visibleActions(who, module, dataset, row).map((a) => a.id)
    expect(ids(caller('AGENT1'), report('AGENT1', '2026-12-16'))).toContain('report.update')
    expect(ids(caller('AGENT1'), report('AGENT1', '2026-12-15'))).not.toContain('report.update')
    expect(ids(caller('SUPER1', 'SuperAdmin'), report('AGENT1', '2026-12-16'))).not.toContain('report.update')
  })

  it('ne liste que ses propres rapports, sauf pour le super admin', async () => {
    const docs = [report('AGENT1', '2026-12-16'), report('AGENT2', '2026-12-16')].map((data) => ({ id: `${data.authorId}_${data.date}`, data: () => data }))
    const services = {
      db: { collection: () => ({ limit: () => ({ get: async () => ({ size: docs.length, docs }) }), get: async () => ({ size: docs.length, docs }) }) },
    } as never
    const mine = await readRows(services, module, dataset, caller('AGENT1'))
    expect(mine.map((r) => r.authorId)).toEqual(['AGENT1'])
    const all = await readRows(services, module, dataset, caller('SUPER1', 'SuperAdmin'))
    expect(all.map((r) => r.authorId)).toEqual(['AGENT1', 'AGENT2'])
    expect(all[0].displayName).toBe('Rapport du 16/12/2026')
  })
})
