/**
 * Relecture d'une demande : les dates enregistrées par Firestore (Timestamp)
 * arrivent en Date. `approvedAt` non converti laissait vide la date de remise
 * proposée à la création du contrat.
 */
import { describe, expect, it, vi } from 'vitest'
import { CreditDemandRepository } from '../CreditDemandRepository'

const timestamp = (iso: string) => ({ toDate: () => new Date(iso) })

function repositoryReturning(data: Record<string, unknown>) {
  const firestore = vi.fn(async () => ({
    db: {},
    doc: vi.fn(() => ({})),
    getDoc: vi.fn(async () => ({ id: 'demande-1', exists: () => true, data: () => data })),
  }))
  return new CreditDemandRepository(firestore as never, true)
}

describe('CreditDemandRepository.getDemandById : dates', () => {
  it('convertit approvedAt et scoreUpdatedAt en Date', async () => {
    const demand = await repositoryReturning({
      status: 'APPROVED',
      createdAt: timestamp('2026-12-20T09:00:00Z'),
      updatedAt: timestamp('2026-12-26T10:00:00Z'),
      approvedAt: timestamp('2026-12-26T10:00:00Z'),
      scoreUpdatedAt: timestamp('2026-12-21T08:00:00Z'),
    }).getDemandById('demande-1')

    expect(demand?.approvedAt).toEqual(new Date('2026-12-26T10:00:00Z'))
    expect(demand?.scoreUpdatedAt).toEqual(new Date('2026-12-21T08:00:00Z'))
  })

  it('laisse approvedAt absent pour une demande en attente', async () => {
    const demand = await repositoryReturning({ status: 'PENDING', createdAt: timestamp('2026-12-20T09:00:00Z') }).getDemandById('demande-1')
    expect(demand?.approvedAt).toBeUndefined()
  })
})
