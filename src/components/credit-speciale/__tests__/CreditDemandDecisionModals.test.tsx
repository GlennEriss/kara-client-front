/**
 * Fenêtres de décision d'une demande de crédit : approbation (montant accordé,
 * mensualité), rejet et réouverture, chacune avec son motif obligatoire.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import type { CreditDemand } from '@/types/types'

const state = vi.hoisted(() => ({ updateStatus: { mutateAsync: vi.fn(), isPending: false } }))

vi.mock('@/hooks/useCreditSpeciale', () => ({
  useCreditDemandMutations: () => ({ updateStatus: state.updateStatus }),
}))

import ValidateDemandModal from '../ValidateDemandModal'
import ReopenDemandModal from '../ReopenDemandModal'

const demand = (overrides: Partial<CreditDemand> = {}) =>
  ({
    id: 'MK_DEMANDE_CSP_9997_261226_1000',
    clientId: '9997.MK.010100',
    clientFirstName: 'Client',
    clientLastName: 'TEST-AUTO',
    clientContacts: [],
    creditType: 'SPECIALE',
    amount: 100_000,
    monthlyPaymentAmount: 40_000,
    desiredDate: '2026-12-26',
    cause: 'Achat de matériel professionnel',
    status: 'PENDING',
    guarantorIsMember: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    createdBy: 'admin-test',
    ...overrides,
  }) as CreditDemand

describe('ValidateDemandModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.updateStatus.mutateAsync.mockResolvedValue(undefined)
  })

  it('approbation : préremplit montant et mensualité, envoie le motif sans espaces autour', async () => {
    const onClose = vi.fn()
    render(<ValidateDemandModal isOpen demand={demand()} action="approve" onClose={onClose} />)
    expect(screen.getByLabelText(/Montant accordé/)).toHaveValue(100_000)
    expect(screen.getByLabelText(/Mensualité/)).toHaveValue(40_000)

    fireEvent.change(screen.getByLabelText(/Montant accordé/), { target: { value: '90000' } })
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '  Dossier complet  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Approuver' }))

    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(state.updateStatus.mutateAsync).toHaveBeenCalledWith({
      id: 'MK_DEMANDE_CSP_9997_261226_1000',
      status: 'APPROVED',
      comments: 'Dossier complet',
      amount: 90_000,
      monthlyPaymentAmount: 40_000,
    })
  })

  it('approbation : refuse un montant nul', async () => {
    render(<ValidateDemandModal isOpen demand={demand()} action="approve" onClose={vi.fn()} />)
    fireEvent.change(screen.getByLabelText(/Montant accordé/), { target: { value: '0' } })
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Dossier complet' } })
    fireEvent.click(screen.getByRole('button', { name: 'Approuver' }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Veuillez saisir un montant valide'))
    expect(state.updateStatus.mutateAsync).not.toHaveBeenCalled()
  })

  it('approbation sans motif : bouton désactivé', () => {
    render(<ValidateDemandModal isOpen demand={demand()} action="approve" onClose={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Approuver' })).toBeDisabled()
  })

  it('achat en boutique : montant verrouillé, pas de mensualité envoyée', async () => {
    const shop = demand({ shopPurchase: { shopId: 's1', shopName: 'Boutique test', article: 'Téléphone', price: 100_000 } as CreditDemand['shopPurchase'] })
    render(<ValidateDemandModal isOpen demand={shop} action="approve" onClose={vi.fn()} />)
    expect(screen.getByLabelText(/Montant accordé/)).toBeDisabled()
    expect(screen.queryByLabelText(/Mensualité/)).toBeNull()

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Article disponible' } })
    fireEvent.click(screen.getByRole('button', { name: 'Approuver' }))
    await waitFor(() => expect(state.updateStatus.mutateAsync).toHaveBeenCalled())
    expect(state.updateStatus.mutateAsync.mock.calls[0][0]).not.toHaveProperty('monthlyPaymentAmount')
  })

  it('rejet : envoie seulement le statut et le motif, et reste ouverte en cas d’erreur', async () => {
    state.updateStatus.mutateAsync.mockRejectedValueOnce(new Error('Seule une demande en attente peut être approuvée ou rejetée'))
    const onClose = vi.fn()
    render(<ValidateDemandModal isOpen demand={demand()} action="reject" onClose={onClose} />)
    expect(screen.queryByLabelText(/Montant accordé/)).toBeNull()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Revenus insuffisants' } })
    fireEvent.click(screen.getByRole('button', { name: 'Rejeter' }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Seule une demande en attente peut être approuvée ou rejetée'))
    expect(state.updateStatus.mutateAsync).toHaveBeenCalledWith({ id: 'MK_DEMANDE_CSP_9997_261226_1000', status: 'REJECTED', comments: 'Revenus insuffisants' })
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('ReopenDemandModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.updateStatus.mutateAsync.mockResolvedValue(undefined)
  })

  it('remet la demande en attente avec le motif préfixé « Réouverture: »', async () => {
    const onClose = vi.fn()
    render(<ReopenDemandModal isOpen demand={demand({ status: 'REJECTED' })} onClose={onClose} />)
    expect(screen.getByRole('button', { name: 'Réouvrir la demande' })).toBeDisabled()

    fireEvent.change(screen.getByLabelText(/motif/i), { target: { value: '  Nouveau justificatif  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Réouvrir la demande' }))

    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(state.updateStatus.mutateAsync).toHaveBeenCalledWith({
      id: 'MK_DEMANDE_CSP_9997_261226_1000',
      status: 'PENDING',
      comments: 'Réouverture: Nouveau justificatif',
    })
  })
})
