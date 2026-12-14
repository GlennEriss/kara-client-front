import { describe, expect, it, vi } from 'vitest'
import { DemandExportService } from '../../services/DemandExportService'

const getPaginated = vi.hoisted(() => vi.fn())
vi.mock('../../repositories/DemandCIRepository', () => ({
  DemandCIRepository: { getInstance: () => ({ getPaginated }) },
}))

describe('Export des demandes de Caisse imprévue', () => {
  it('exporte les demandes au-delà de la première page et respecte les statuts', async () => {
    const items = Array.from({ length: 121 }, (_, index) => ({
      id: `CI-TEST-${index + 1}`,
      status: index === 0 ? 'REJECTED' : 'APPROVED',
      createdAt: new Date(2026, 10, 1),
    }))
    getPaginated.mockImplementation(async (_filters, pagination) => ({
      items: pagination ? items.slice(0, 100) : items,
      pagination: { hasNextPage: Boolean(pagination) },
    }))

    const rows = await DemandExportService.getInstance().fetchDemandsForExport({
      scopeMode: 'all',
      format: 'excel',
      statusFilters: { APPROVED: true },
      sortBy: 'date_desc',
    })
    expect(rows.map(row => row.id)).toEqual(items.slice(1).map(row => row.id))
    expect(getPaginated).toHaveBeenCalledTimes(1)
  })
})
