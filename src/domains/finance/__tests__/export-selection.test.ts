import { NextRequest } from 'next/server'
import { describe, expect, it, vi } from 'vitest'
import { read, utils } from 'xlsx'
import { getFinanceFile } from '../server/files'

const { getDemandsWithFilters } = vi.hoisted(() => ({
  getDemandsWithFilters: vi.fn(),
}))

vi.mock('../server/authorization', () => ({
  requireFinanceCaller: vi.fn(async () => ({
    access: { isSuperAdmin: true },
  })),
  financePermissionPrefix: () => 'creditSpeciale',
}))
vi.mock('../server/services', () => ({
  createFinanceServices: () => ({ creditSpeciale: { getDemandsWithFilters } }),
}))

describe('Export financier de l’application', () => {
  it('exporte les 501 demandes correspondant au filtre, même depuis une autre page', async () => {
    const requests = Array.from({ length: 501 }, (_, index) => ({
      id: `DEMANDE-TEST-${index + 1}`,
      status: 'APPROVED',
      amount: 10000,
      clientFirstName: 'Client',
      clientLastName: 'Fictif',
    }))
    getDemandsWithFilters.mockResolvedValue(requests)

    const query = new URLSearchParams({
      type: 'export',
      format: 'excel',
      kind: 'demands',
      filters: JSON.stringify({ status: 'APPROVED', page: 2, cursor: 'DEMANDE-TEST-12' }),
    })
    const response = await getFinanceFile(
      new NextRequest(`https://kara.example/api/mobile/finance/credit-speciale/new/file?${query}`),
      'credit-speciale',
      'new',
    )

    expect(response.status).toBe(200)
    expect(getDemandsWithFilters).toHaveBeenCalledWith(expect.objectContaining({
      status: 'APPROVED',
      creditType: 'SPECIALE',
    }))
    const { base64 } = await response.json()
    const workbook = read(base64, { type: 'base64' })
    const rows = utils.sheet_to_json<{ Référence: string }>(workbook.Sheets['LE KARA'])
    expect(rows.map(row => row.Référence)).toEqual(requests.map(row => row.id))
  })
})
