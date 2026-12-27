/**
 * Fenêtres de décision sur une demande de placement : acceptation, refus,
 * réouverture (motif d'au moins 10 caractères) et suppression définitive
 * (identifiant de la demande à recopier).
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PlacementDemand } from '@/types/types'

const mutations = vi.hoisted(() => {
  const mutation = () => ({ mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false })
  return { approve: mutation(), reject: mutation(), reopen: mutation(), remove: mutation() }
})

vi.mock('@/hooks/placement/usePlacementDemands', () => ({
  usePlacementDemandMutations: () => mutations,
}))

import AcceptDemandModal from '../AcceptDemandModal'
import DeletePlacementDemandModal from '../DeletePlacementDemandModal'
import RejectDemandModal from '../RejectDemandModal'
import ReopenDemandModal from '../ReopenDemandModal'

const demand = {
  id: 'MK_DEMANDE_PL_9998_261226_1652',
  benefactorId: '9998.MK.010100',
  benefactorName: 'Bienfaiteur TEST-AUTO',
  amount: 500_000,
  rate: 5,
  periodMonths: 3,
  payoutMode: 'MonthlyCommission_CapitalEnd',
  desiredDate: '2026-12-26',
  status: 'PENDING',
  createdAt: new Date('2026-12-26'),
  updatedAt: new Date('2026-12-26'),
  createdBy: 'admin',
} as PlacementDemand

const decisions = [
  { name: 'acceptation', Modal: AcceptDemandModal, button: 'Accepter', mutation: 'approve' },
  { name: 'refus', Modal: RejectDemandModal, button: 'Refuser', mutation: 'reject' },
  { name: 'réouverture', Modal: ReopenDemandModal, button: 'Réouvrir', mutation: 'reopen' },
] as const

describe('Fenêtres de décision sur une demande de placement', () => {
  beforeEach(() => vi.clearAllMocks())

  describe.each(decisions)('$name', ({ Modal, button, mutation }) => {
    it('exige un motif d’au moins 10 caractères', () => {
      render(<Modal isOpen onClose={vi.fn()} demand={demand} />)
      const confirm = screen.getByRole('button', { name: button })
      expect(confirm).toBeDisabled()

      fireEvent.change(screen.getByRole('textbox'), { target: { value: '   court   ' } })
      expect(confirm).toBeDisabled()

      fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Motif suffisamment détaillé' } })
      expect(confirm).toBeEnabled()
    })

    it('envoie le motif sans espaces superflus puis ferme la fenêtre', async () => {
      const onClose = vi.fn()
      const onSuccess = vi.fn()
      render(<Modal isOpen onClose={onClose} onSuccess={onSuccess} demand={demand} />)

      fireEvent.change(screen.getByRole('textbox'), { target: { value: '  Dossier complet et vérifié  ' } })
      fireEvent.click(screen.getByRole('button', { name: button }))

      await waitFor(() => expect(onClose).toHaveBeenCalled())
      expect(mutations[mutation].mutateAsync).toHaveBeenCalledWith({ demandId: demand.id, reason: 'Dossier complet et vérifié' })
      expect(onSuccess).toHaveBeenCalled()
    })

    it('reste ouverte si l’enregistrement échoue', async () => {
      mutations[mutation].mutateAsync.mockRejectedValueOnce(new Error('Refusé par le serveur'))
      const onClose = vi.fn()
      render(<Modal isOpen onClose={onClose} demand={demand} />)

      fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Motif suffisamment détaillé' } })
      fireEvent.click(screen.getByRole('button', { name: button }))

      await waitFor(() => expect(mutations[mutation].mutateAsync).toHaveBeenCalled())
      expect(onClose).not.toHaveBeenCalled()
    })
  })
})

describe('Suppression définitive d’une demande de placement', () => {
  beforeEach(() => vi.clearAllMocks())

  const confirmButton = () => screen.getByTestId('delete-placement-demand-modal').querySelector<HTMLButtonElement>('[data-slot="modal-footer"] button:last-child')!

  it('ne supprime qu’après avoir recopié exactement l’identifiant', async () => {
    const onClose = vi.fn()
    render(<DeletePlacementDemandModal isOpen onClose={onClose} demand={demand} />)
    const input = screen.getByPlaceholderText("Recopiez l'ID de la demande")

    expect(confirmButton()).toBeDisabled()
    fireEvent.change(input, { target: { value: 'MK_DEMANDE_PL_9998' } })
    expect(confirmButton()).toBeDisabled()

    fireEvent.change(input, { target: { value: ` ${demand.id} ` } })
    expect(confirmButton()).toBeEnabled()
    fireEvent.click(confirmButton())

    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(mutations.remove.mutateAsync).toHaveBeenCalledWith(demand.id)
  })

  it('reste ouverte si la suppression est refusée (commission déjà versée)', async () => {
    mutations.remove.mutateAsync.mockRejectedValueOnce(new Error('Commission déjà versée'))
    const onClose = vi.fn()
    render(<DeletePlacementDemandModal isOpen onClose={onClose} demand={demand} />)

    fireEvent.change(screen.getByPlaceholderText("Recopiez l'ID de la demande"), { target: { value: demand.id } })
    fireEvent.click(confirmButton())

    await waitFor(() => expect(mutations.remove.mutateAsync).toHaveBeenCalled())
    expect(onClose).not.toHaveBeenCalled()
  })
})
