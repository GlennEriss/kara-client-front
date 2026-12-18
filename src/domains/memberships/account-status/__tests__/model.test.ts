import { describe, expect, it, vi } from 'vitest'

vi.mock('@/firebase/firestore', () => ({ db: { name: 'db' } }))
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(),
  serverTimestamp: vi.fn(),
  updateDoc: vi.fn(),
}))

import {
  accountStatusOf,
  deactivationSummary,
  deactivationUpdate,
  normalizeAccountReason,
  reactivationUpdate,
} from '../model'
import { createMemberAccountStatusService } from '../service'

const actor = { adminId: 'admin-1', adminName: 'Marie Admin' }

describe('account-status model', () => {
  it('exige un motif de 3 à 500 caractères', () => {
    expect(() => normalizeAccountReason('')).toThrow('3 caractères minimum')
    expect(() => normalizeAccountReason('  ab ')).toThrow('3 caractères minimum')
    expect(() => normalizeAccountReason(undefined)).toThrow()
    expect(() => normalizeAccountReason('x'.repeat(501))).toThrow('500 caractères')
    expect(normalizeAccountReason('  Départ du membre  ')).toBe('Départ du membre')
  })

  it('construit la mise à jour de désactivation avec la trace', () => {
    const ts = { server: true }
    expect(deactivationUpdate(actor, ' Fraude ', ts)).toEqual({
      isActive: false,
      deactivatedAt: ts,
      deactivatedBy: 'admin-1',
      deactivatedByName: 'Marie Admin',
      deactivationReason: 'Fraude',
      updatedAt: ts,
    })
    expect(() => deactivationUpdate(actor, 'a', ts)).toThrow()
  })

  it('construit la mise à jour de réactivation', () => {
    expect(reactivationUpdate(actor, 'TS')).toEqual({
      isActive: true,
      reactivatedAt: 'TS',
      reactivatedBy: 'admin-1',
      reactivatedByName: 'Marie Admin',
      updatedAt: 'TS',
    })
  })

  it('considère actif un membre sans champ isActive', () => {
    expect(accountStatusOf({}).active).toBe(true)
    expect(accountStatusOf(undefined).active).toBe(true)
    expect(accountStatusOf({ isActive: true }).active).toBe(true)
    expect(accountStatusOf({ isActive: false }).active).toBe(false)
  })

  it('lit les dates Firestore et résume la désactivation (date de Libreville)', () => {
    // 23 h 30 UTC le 17 = 00 h 30 le 18 à Libreville
    const at = new Date(Date.UTC(2026, 11, 17, 23, 30))
    const status = accountStatusOf({
      isActive: false,
      deactivatedAt: { toDate: () => at },
      deactivatedByName: 'Marie Admin',
      deactivationReason: 'Départ',
    })
    expect(status.deactivatedAt?.getTime()).toBe(at.getTime())
    expect(status.reason).toBe('Départ')
    expect(deactivationSummary(status)).toBe('Compte désactivé le 18/12/2026 par Marie Admin')
    expect(deactivationSummary(accountStatusOf({ isActive: false }))).toBe('Compte désactivé')
    expect(deactivationSummary(accountStatusOf({}))).toBe('Compte actif')
  })
})

describe('account-status service', () => {
  function setup() {
    const ref = { path: 'users/m1' }
    const deps = {
      db: { name: 'db' } as never,
      doc: vi.fn(() => ref) as never,
      serverTimestamp: vi.fn(() => 'SERVER_TS') as never,
      updateDoc: vi.fn(async () => undefined) as never,
    }
    return { ref, deps, service: createMemberAccountStatusService(deps) }
  }

  it('écrit la désactivation sur users/{id}', async () => {
    const { ref, deps, service } = setup()
    await service.deactivateMemberAccount('m1', actor, 'Départ du membre')
    expect(deps.doc).toHaveBeenCalledWith(deps.db, 'users', 'm1')
    expect(deps.updateDoc).toHaveBeenCalledWith(ref, expect.objectContaining({
      isActive: false,
      deactivationReason: 'Départ du membre',
      deactivatedAt: 'SERVER_TS',
    }))
  })

  it("n'écrit rien sans motif valable", async () => {
    const { deps, service } = setup()
    await expect(service.deactivateMemberAccount('m1', actor, ' ')).rejects.toThrow()
    expect(deps.updateDoc).not.toHaveBeenCalled()
  })

  it('écrit la réactivation', async () => {
    const { ref, deps, service } = setup()
    await service.reactivateMemberAccount('m1', actor)
    expect(deps.updateDoc).toHaveBeenCalledWith(ref, expect.objectContaining({ isActive: true, reactivatedBy: 'admin-1' }))
  })
})
