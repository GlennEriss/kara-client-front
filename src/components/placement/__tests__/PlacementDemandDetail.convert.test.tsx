/**
 * Fiche d'une demande acceptée : « Créer le placement » ouvre la même fenêtre
 * que la liste (moyen de paiement, remise, 1re commission) au lieu de
 * convertir aussitôt sans ces informations.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  convert: { mutateAsync: vi.fn(), isPending: false },
  push: vi.fn(),
}))

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: state.push, back: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/hooks/placement/usePlacementDemands', () => ({
  usePlacementDemand: () => ({
    data: {
      id: 'MK_DEMANDE_PL_9998_261226_1000',
      benefactorId: '9998.MK.010100',
      benefactorName: 'Bienfaiteur TEST-AUTO',
      amount: 500_000,
      rate: 5,
      periodMonths: 3,
      payoutMode: 'MonthlyCommission_CapitalEnd',
      desiredDate: '2026-12-26',
      status: 'APPROVED',
      decisionMadeAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
      createdBy: 'admin-test',
    },
    isLoading: false,
    error: null,
  }),
  usePlacementDemandMutations: () => ({ convert: state.convert, approve: {}, reject: {}, reopen: {}, remove: {} }),
}))
vi.mock('@/hooks/placement/usePlacementDemandesRealtimeSync', () => ({ usePlacementDemandesRealtimeSync: () => {} }))
vi.mock('@/hooks/usePlacements', () => ({ usePlacement: () => ({ data: undefined, isFetched: true }) }))
vi.mock('@/hooks/useMyAccess', () => ({ useMyAccess: () => ({ can: () => true }) }))

import PlacementDemandDetail from '../PlacementDemandDetail'

describe('PlacementDemandDetail : création du placement', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.convert.mutateAsync.mockResolvedValue({ placement: { id: 'MK_BF_9998010100_261226_1000' } })
  })

  it('ouvre la fenêtre sans convertir', () => {
    render(<PlacementDemandDetail demandId="MK_DEMANDE_PL_9998_261226_1000" />)
    fireEvent.click(screen.getByRole('button', { name: /Créer le placement/ }))

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByLabelText('Lieu de remise')).toBeInTheDocument()
    expect(screen.getByLabelText('Date de la 1re commission')).toBeInTheDocument()
    expect(state.convert.mutateAsync).not.toHaveBeenCalled()
  })

  it('convertit avec les informations saisies, puis ouvre le placement', async () => {
    render(<PlacementDemandDetail demandId="MK_DEMANDE_PL_9998_261226_1000" />)
    fireEvent.click(screen.getByRole('button', { name: /Créer le placement/ }))
    const dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Lieu de remise'), { target: { value: 'Agence Libreville' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sans frais' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Créer le placement' }))

    await waitFor(() => expect(state.convert.mutateAsync).toHaveBeenCalledTimes(1))
    const { demandId, placementData } = state.convert.mutateAsync.mock.calls[0][0]
    expect(demandId).toBe('MK_DEMANDE_PL_9998_261226_1000')
    expect(placementData).toMatchObject({ paymentMode: 'airtel_money', withFees: false, handoverLocation: 'Agence Libreville' })
    expect(placementData.firstCommissionDate).toBeInstanceOf(Date)
    await waitFor(() => expect(state.push).toHaveBeenCalledWith(expect.stringContaining('MK_BF_9998010100_261226_1000')))
  })
})
