import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  discardEarlyWithdrawalDraft,
  reviewPreparedCaisseRefund,
  saveEarlyWithdrawalDraft,
  submitPreparedEarlyWithdrawal,
  submitPreparedFinalRefund,
} from '@/db/caisse/early-withdrawal-draft.db'

const f = vi.hoisted(() => ({
  data: new Map<string, Record<string, unknown>>(),
  sequence: 0,
  deleted: Symbol('deleted'),
}))

vi.mock('@/firebase/auth', () => ({ auth: { currentUser: { uid: 'admin' } } }))
vi.mock('@/firebase/firestore', () => ({
  db: {},
  collection: (parent: { path: string }, name: string) => ({ path: `${parent.path}/${name}` }),
  doc: (parent: { path?: string }, ...segments: string[]) => {
    const id = segments.at(-1) ?? `version-${++f.sequence}`
    return { id, path: [parent.path, ...(segments.length ? segments : [id])].filter(Boolean).join('/') }
  },
  deleteField: () => f.deleted,
  serverTimestamp: () => new Date(),
  runTransaction: async (_db: unknown, callback: (tx: unknown) => Promise<void>) => {
    const writes: (() => void)[] = []
    await callback({
      get: async ({ path }: { path: string }) => ({
        exists: () => f.data.has(path),
        data: () => f.data.get(path),
      }),
      set: ({ path }: { path: string }, data: Record<string, unknown>) =>
        writes.push(() => f.data.set(path, data)),
      update: ({ path }: { path: string }, data: Record<string, unknown>) =>
        writes.push(() => {
          const row = f.data.get(path)!
          for (const [key, value] of Object.entries(data)) {
            if (value === f.deleted) delete row[key]
            else row[key] = value
          }
        }),
    })
    writes.forEach(write => write())
  },
}))

const id = 'test-contract'
const contractPath = `caisseContracts/${id}`
const details = {
  reason: 'Besoin urgent de trésorerie',
  withdrawalDate: '2026-11-01',
  withdrawalTime: '10:15',
  withdrawalAmount: 5000,
  withdrawalMode: 'cash' as const,
}
const signed = { document: { url: 'signed.pdf' }, withdrawalProofUrl: 'preuve.webp' }

beforeEach(() => {
  f.data.clear()
  f.data.set(contractPath, { status: 'ACTIVE', nominalPaid: 10000 })
})

it('soumet le remboursement final signé sans démarrer le délai de retrait anticipé', async () => {
  const draft = { revision: 'final-v1', details }
  f.data.set(contractPath, { status: 'ACTIVE', nominalPaid: 5000, finalRefundDraft: draft })

  await expect(submitPreparedFinalRefund(id, draft, {})).rejects.toThrow('Joignez le PDF signé')
  expect(f.data.get(contractPath)?.status).toBe('ACTIVE')
  await submitPreparedFinalRefund(id, draft, { document: signed.document, amountNominal: 5000 })

  const refundPath = `${contractPath}/refunds/${draft.revision}`
  expect(f.data.get(contractPath)).toMatchObject({ status: 'FINAL_REFUND_PENDING' })
  expect(f.data.get(contractPath)).not.toHaveProperty('finalRefundDraft')
  expect(f.data.get(refundPath)).toMatchObject({ status: 'PENDING', type: 'FINAL', document: signed.document })

  await reviewPreparedCaisseRefund(id, draft.revision)

  expect(f.data.get(refundPath)).toMatchObject({ status: 'APPROVED' })
  expect(f.data.get(refundPath)).not.toHaveProperty('payoutDueAt')
  expect(f.data.get(contractPath)?.status).toBe('FINAL_REFUND_PENDING')
})

describe('Retrait anticipé de Caisse spéciale', () => {
  it('reprend la préparation plus tard et lance le délai uniquement à l’approbation', async () => {
    const saved = await saveEarlyWithdrawalDraft(id, null, details)
    expect(f.data.get(contractPath)).toMatchObject({ status: 'ACTIVE', earlyWithdrawalDraft: saved })
    expect(f.data.size).toBe(1)

    const refundPath = `${contractPath}/refunds/${saved.revision}`
    await expect(submitPreparedEarlyWithdrawal(id, saved.revision, details, {})).rejects.toThrow('Joignez le PDF signé')
    expect(f.data.get(contractPath)?.status).toBe('ACTIVE')
    await submitPreparedEarlyWithdrawal(id, saved.revision, details, signed)
    expect(f.data.get(contractPath)).toMatchObject({ status: 'EARLY_REFUND_PENDING' })
    expect(f.data.get(contractPath)).not.toHaveProperty('earlyWithdrawalDraft')
    expect(f.data.get(refundPath)).toMatchObject({ status: 'PENDING', ...signed })
    expect(f.data.get(refundPath)).not.toHaveProperty('payoutDueAt')

    await expect(submitPreparedEarlyWithdrawal(id, saved.revision, details, signed)).rejects.toThrow('déjà été soumise')
    await reviewPreparedCaisseRefund(id, saved.revision)
    expect(f.data.get(refundPath)).toMatchObject({
      status: 'APPROVED',
      approvedAt: expect.any(Date),
      payoutDueAt: expect.any(Date),
    })
    const approved = f.data.get(refundPath)!
    expect(+new Date(approved.payoutDueAt as Date)).toBeGreaterThan(+new Date(approved.approvedAt as Date))
  })

  it('rejette l’ancienne version après une modification et permet d’abandonner la préparation', async () => {
    const original = await saveEarlyWithdrawalDraft(id, null, details)
    const updated = await saveEarlyWithdrawalDraft(id, original.revision, { ...details, withdrawalAmount: 6000 })
    await expect(submitPreparedEarlyWithdrawal(id, original.revision, details, signed)).rejects.toThrow('dernière version')
    expect(f.data.size).toBe(1)
    await discardEarlyWithdrawalDraft(id, updated.revision)
    expect(f.data.get(contractPath)).toEqual({ status: 'ACTIVE', nominalPaid: 10000 })
  })

  it('archive une demande signée sans remettre les fonds', async () => {
    const saved = await saveEarlyWithdrawalDraft(id, null, details)
    await submitPreparedEarlyWithdrawal(id, saved.revision, details, signed)
    await reviewPreparedCaisseRefund(id, saved.revision, 'Le membre a renoncé')
    expect(f.data.get(`${contractPath}/refunds/${saved.revision}`)).toMatchObject({ status: 'ARCHIVED' })
    expect(f.data.get(contractPath)).toEqual({ status: 'ACTIVE', nominalPaid: 10000, updatedAt: expect.any(Date) })
  })
})
