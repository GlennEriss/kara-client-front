import { describe, expect, it, vi } from 'vitest'

vi.mock('@/domains/mobile/server/access', () => ({
  requireMobileCaller: vi.fn(),
  mobileJson: vi.fn(),
}))
vi.mock('../server/context', () => ({ createAdminServices: vi.fn() }))
vi.mock('../server/read-model', () => ({
  plain: (value: unknown) => value,
  title: () => '',
  normalized: (value: string) => value,
  readRows: vi.fn(),
  relatedRows: vi.fn(),
}))
vi.mock('../server/storage-port', () => ({ validateAdminFile: vi.fn() }))
vi.mock('@/domains/finance/server/operations', () => ({
  FinanceRequestConflict: class extends Error {},
  financeFingerprint: vi.fn(),
  beginFinanceOperation: vi.fn(),
  endFinanceOperation: vi.fn(),
}))
vi.mock('../operations', () => ({
  adminActions: () => [
    { id: 'member.deactivate', label: 'Désactiver le compte', permission: 'members.edit', scope: 'contract', superAdminOnly: true, destructive: true, fields: [] },
    { id: 'member.reactivate', label: 'Réactiver le compte', permission: 'members.edit', scope: 'contract', superAdminOnly: true, fields: [] },
  ],
}))

import { visibleActions } from '../server/gateway'

const caller = (isSuperAdmin: boolean) =>
  ({
    claims: { uid: 'a1' },
    access: { isSuperAdmin, permissions: ['members.edit'], permissionsDefined: true, isAgent: false, restrictedRole: null },
    mustChangePassword: false,
  }) as any
const module = { key: 'members' } as any
const dataset = { key: 'members' } as any
const ids = (isSuperAdmin: boolean, row: Record<string, unknown>) =>
  visibleActions(caller(isSuperAdmin), module, dataset, row).map((a: { id: string }) => a.id)

describe('actions de statut du compte membre (app mobile)', () => {
  it('propose « Désactiver » sur un compte actif et « Réactiver » sur un compte désactivé', () => {
    expect(ids(true, {})).toEqual(['member.deactivate'])
    expect(ids(true, { isActive: true })).toEqual(['member.deactivate'])
    expect(ids(true, { isActive: false })).toEqual(['member.reactivate'])
  })

  it('ne les propose pas à un administrateur qui n’est pas super admin', () => {
    expect(ids(false, {})).toEqual([])
    expect(ids(false, { isActive: false })).toEqual([])
  })
})
