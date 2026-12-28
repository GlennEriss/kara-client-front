import { describe, expect, it, vi } from 'vitest'

vi.mock('@/db/caisse/contracts.db', () => ({ getContract: vi.fn(), updateContractIfUnchanged: vi.fn() }))
vi.mock('@/db/caisse/payments.db', () => ({ listPayments: vi.fn() }))
vi.mock('@/db/caisse/refunds.db', () => ({ listRefunds: vi.fn() }))

import { computeNextDueAt } from '../engine'
import { createCaisseReaders } from '../readers'

const start = new Date('2026-12-27T00:00:00')
const future = new Date(Date.now() + 40 * 24 * 3600 * 1000)

function readersFor(contract: Record<string, any>) {
  const updateContract = vi.fn(async () => true)
  const readers = createCaisseReaders({
    getContract: vi.fn(async () => structuredClone(contract)) as any,
    listPayments: vi.fn(async () => [{ id: 'p1', dueMonthIndex: 1, status: 'DUE', dueAt: future }]) as any,
    listRefunds: vi.fn(async () => []) as any,
    updateContractIfUnchanged: updateContract as any,
  })
  return { readers, updateContract }
}

describe('lecture d’un contrat de caisse spéciale avec son état calculé', () => {
  const base = { id: 'C1', caisseType: 'STANDARD', contractStartAt: start, currentMonthIndex: 1, nominalPaid: 10_000 }

  it("n'écrit rien quand le statut et l'échéance stockés sont déjà à jour", async () => {
    const nextDueAt = computeNextDueAt(base as any)
    const { readers, updateContract } = readersFor({ ...base, status: 'ACTIVE', nextDueAt: new Date(nextDueAt!) })

    const result = await readers.getContractWithComputedState('C1')

    expect(result).toMatchObject({ status: 'ACTIVE', nominalPaid: 10_000 })
    expect(updateContract).not.toHaveBeenCalled()
  })

  it('corrige le statut stocké quand il a changé', async () => {
    const nextDueAt = computeNextDueAt(base as any)
    const { readers, updateContract } = readersFor({ ...base, status: 'LATE_NO_PENALTY', nextDueAt })

    await readers.getContractWithComputedState('C1')

    expect(updateContract).toHaveBeenCalledWith('C1', expect.objectContaining({ status: 'LATE_NO_PENALTY' }), expect.objectContaining({ status: 'ACTIVE' }))
  })

  it("corrige l'échéance stockée quand elle a changé", async () => {
    const { readers, updateContract } = readersFor({ ...base, status: 'ACTIVE', nextDueAt: start })

    await readers.getContractWithComputedState('C1')

    expect(updateContract).toHaveBeenCalledWith('C1', expect.anything(), expect.objectContaining({ nextDueAt: computeNextDueAt(base as any) }))
  })

  it('ne remet pas « Actif » sur un contrat clôturé entre la lecture du contrat et celle des retraits', async () => {
    const nextDueAt = computeNextDueAt(base as any)
    const before = { ...base, status: 'EARLY_REFUND_PENDING', nextDueAt, updatedAt: new Date('2026-12-28T05:50:00Z') }
    const after = { ...before, status: 'CLOSED', updatedAt: new Date('2026-12-28T05:53:44Z') }
    const getContract = vi.fn().mockResolvedValueOnce(structuredClone(before)).mockResolvedValue(structuredClone(after))
    // Le retrait est déjà payé quand les retraits sont lus.
    const listRefunds = vi.fn(async () => [{ id: 'r1', type: 'EARLY', status: 'PAID' }])
    const updateContractIfUnchanged = vi.fn(async () => false)
    const readers = createCaisseReaders({
      getContract: getContract as any,
      listPayments: vi.fn(async () => [{ id: 'p1', dueMonthIndex: 1, status: 'DUE', dueAt: future }]) as any,
      listRefunds: listRefunds as any,
      updateContractIfUnchanged: updateContractIfUnchanged as any,
    })

    const result = await readers.getContractWithComputedState('C1')

    expect(updateContractIfUnchanged).toHaveBeenCalledTimes(1)
    expect(updateContractIfUnchanged).toHaveBeenCalledWith('C1', { status: 'EARLY_REFUND_PENDING', updatedAt: before.updatedAt }, expect.objectContaining({ status: 'ACTIVE' }))
    expect(result.status).toBe('CLOSED')
  })
})
