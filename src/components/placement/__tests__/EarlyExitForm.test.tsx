/**
 * Formulaire de sortie anticipée : les montants viennent du calcul du service
 * (non modifiables) et le versement exige un motif et le document signé.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  requestEarlyExit: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false },
  calculated: { commissionDue: 50_000.4 } as { commissionDue: number } | undefined,
}))

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { uid: 'admin-test' } }) }))
vi.mock('@/hooks/usePlacements', () => ({
  usePlacement: () => ({ data: { id: 'MK_BF_9998_261226_1652', amount: 500_000, benefactorId: '9998.MK.010100' } }),
  usePlacementMutations: () => ({ requestEarlyExit: state.requestEarlyExit }),
  useCalculateEarlyExit: () => ({ data: state.calculated, isLoading: false }),
}))

import EarlyExitForm from '../EarlyExitForm'

const fieldByLabel = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement
const fileInput = () => document.querySelector('input[type="file"]') as HTMLInputElement

describe('EarlyExitForm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.calculated = { commissionDue: 50_000.4 }
  })

  it('affiche la commission due et le montant à verser calculés, arrondis et non modifiables', async () => {
    render(<EarlyExitForm placementId="MK_BF_9998_261226_1652" onClose={vi.fn()} />)

    await waitFor(() => expect(fieldByLabel(/Commission due/).value).toBe('50000'))
    expect(fieldByLabel(/Montant à verser/).value).toBe('550000')
    expect(fieldByLabel(/Commission due/)).toHaveAttribute('readonly')
    expect(fieldByLabel(/Montant à verser/)).toHaveAttribute('readonly')
  })

  it('refuse un motif trop court', async () => {
    render(<EarlyExitForm placementId="MK_BF_9998_261226_1652" onClose={vi.fn()} />)
    fireEvent.change(fieldByLabel(/Motif du retrait anticipé/), { target: { value: 'Court' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer le retrait' }))

    expect(await screen.findByText('Le motif doit contenir au moins 10 caractères')).toBeInTheDocument()
    expect(state.requestEarlyExit.mutateAsync).not.toHaveBeenCalled()
  })

  it('exige le document PDF signé', async () => {
    render(<EarlyExitForm placementId="MK_BF_9998_261226_1652" onClose={vi.fn()} />)
    fireEvent.change(fieldByLabel(/Motif du retrait anticipé/), { target: { value: 'Besoin urgent de trésorerie' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer le retrait' }))

    expect(await screen.findByText('Le document PDF de retrait anticipé signé est requis')).toBeInTheDocument()
    expect(state.requestEarlyExit.mutateAsync).not.toHaveBeenCalled()
  })

  it('envoie les montants recalculés, pas des montants saisis', async () => {
    const onClose = vi.fn()
    render(<EarlyExitForm placementId="MK_BF_9998_261226_1652" onClose={onClose} />)
    await waitFor(() => expect(fieldByLabel(/Commission due/).value).toBe('50000'))

    fireEvent.change(fieldByLabel(/Motif du retrait anticipé/), { target: { value: '  Besoin urgent de trésorerie  ' } })
    const pdf = new File(['%PDF-1.4'], 'retrait-signe.pdf', { type: 'application/pdf' })
    fireEvent.change(fileInput(), { target: { files: [pdf] } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer le retrait' }))

    await waitFor(() => expect(state.requestEarlyExit.mutateAsync).toHaveBeenCalled())
    expect(state.requestEarlyExit.mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        placementId: 'MK_BF_9998_261226_1652',
        commissionDue: 50_000,
        payoutAmount: 550_000,
        paymentMode: 'cash',
        reason: 'Besoin urgent de trésorerie',
        documentPdf: pdf,
        benefactorId: '9998.MK.010100',
        adminId: 'admin-test',
      }),
    )
  })
})
