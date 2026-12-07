import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import EarlyWithdrawalRequestModal from '../EarlyWithdrawalRequestModal'

vi.mock('@/components/pdf/mutuelle/DownloadRefundRequestButton', () => ({
  DownloadRefundRequestButton: ({ fileName }: { fileName: string }) => (
    <button type="button">Télécharger {fileName}</button>
  ),
}))

describe('Préparation du PDF de retrait anticipé', () => {
  it('reprend la version enregistrée et exige une nouvelle préparation en cas de modification', async () => {
    const details = {
      reason: 'Motif du retrait demandé',
      withdrawalDate: '2026-11-01',
      withdrawalTime: '10:15',
      withdrawalAmount: 5000,
      withdrawalMode: 'cash' as const,
    }
    const save = vi.fn().mockResolvedValue(undefined)
    const submit = vi.fn()
    render(
      <EarlyWithdrawalRequestModal
        isOpen
        approvalOnly
        isSubmitting={false}
        onClose={vi.fn()}
        onSubmit={submit}
        memberDisplayName="Membre fictif"
        contractDisplayLabel="Contrat test"
        maxAmount={10000}
        submitLabel="Soumettre pour validation"
        preparation={{
          draft: { revision: 'version-1', details },
          save,
          discard: vi.fn(),
          filename: draft => `${draft.revision}.pdf`,
          pdf: draft => ({
            productLabel: 'Caisse Spéciale',
            type: 'EARLY',
            member: {},
            contract: {},
            request: { amount: draft.details.withdrawalAmount },
          }),
        }}
      />,
    )
    expect(screen.getByRole('button', { name: 'Télécharger version-1.pdf' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Soumettre pour validation' })).toBeDisabled()

    fireEvent.change(screen.getByLabelText(/Motif du retrait/), { target: { value: 'Nouveau motif du retrait' } })
    expect(screen.queryByRole('button', { name: 'Télécharger version-1.pdf' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer une nouvelle version' }))
    await waitFor(() => expect(save).toHaveBeenCalledWith({ ...details, reason: 'Nouveau motif du retrait' }))
    expect(submit).not.toHaveBeenCalled()
  })
})
