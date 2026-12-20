import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import ConvertDemandToPlacementModal from '../ConvertDemandToPlacementModal'
import type { PlacementDemand } from '@/types/types'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const demand = (payoutMode: PlacementDemand['payoutMode']) =>
  ({
    id: 'demand-1',
    benefactorId: 'member-1',
    amount: 1_000_000,
    rate: 5,
    periodMonths: 3,
    payoutMode,
    desiredDate: '2026-08-06',
    status: 'APPROVED',
    createdAt: new Date(),
    updatedAt: new Date(),
    createdBy: 'admin-1',
  }) as PlacementDemand

const fill = () => {
  fireEvent.change(screen.getByLabelText('Lieu de remise'), { target: { value: 'Agence Libreville' } })
  fireEvent.click(screen.getByRole('button', { name: 'Avec frais' }))
}

describe('ConvertDemandToPlacementModal', () => {
  it('versements mensuels : propose la 1re commission un mois après le début et la transmet', async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined)
    render(<ConvertDemandToPlacementModal isOpen demand={demand('MonthlyCommission_CapitalEnd')} onClose={vi.fn()} onConfirm={onConfirm} />)

    const input = screen.getByTestId('first-commission-date') as HTMLInputElement
    expect(input.value).toBe('2026-09-06')
    expect(input.min).toBe('2026-08-07')
    // Pas de date maximale : la 1re commission peut tomber plusieurs mois après.
    expect(input.max).toBe('')

    fill()
    fireEvent.change(input, { target: { value: '2026-12-15' } })
    fireEvent.click(screen.getByRole('button', { name: 'Créer le placement' }))

    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ firstCommissionDate: '2026-12-15' })))
  })

  it('refuse une 1re commission le jour du début ou avant', async () => {
    const onConfirm = vi.fn()
    render(<ConvertDemandToPlacementModal isOpen demand={demand('MonthlyCommission_CapitalEnd')} onClose={vi.fn()} onConfirm={onConfirm} />)
    fill()
    fireEvent.change(screen.getByTestId('first-commission-date'), { target: { value: '2026-08-06' } })
    fireEvent.click(screen.getByRole('button', { name: 'Créer le placement' }))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('tout à la fin : pas de date de 1re commission', async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined)
    render(<ConvertDemandToPlacementModal isOpen demand={demand('CapitalPlusCommission_End')} onClose={vi.fn()} onConfirm={onConfirm} />)
    expect(screen.queryByTestId('first-commission-date')).toBeNull()
    fill()
    fireEvent.click(screen.getByRole('button', { name: 'Créer le placement' }))
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    expect(onConfirm.mock.calls[0][0]).not.toHaveProperty('firstCommissionDate')
  })
})
