import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ListContrats from './ListContrats'

const { writeExcel, writePdf, contracts } = vi.hoisted(() => {
  const contracts = Array.from({ length: 13 }, (_, index) => ({
    id: `CSP-TEST-${String(index + 1).padStart(2, '0')}`,
    clientFirstName: 'Membre',
    clientLastName: 'Fictif avec un nom long '.repeat(24).trim(),
    creditType: 'SPECIALE',
    status: 'ACTIVE',
    amount: 100000,
    totalAmount: 105000,
    monthlyPaymentAmount: 35000,
    amountPaid: 0,
    amountRemaining: 105000,
    duration: 3,
    interestRate: 5,
    createdAt: new Date(2026, 10, 1),
    firstPaymentDate: new Date(2026, 10, 1),
  }))
  return { contracts, writeExcel: vi.fn(), writePdf: vi.fn() }
})

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams('limit=12&view=list'),
}))
vi.mock('@/hooks/useCreditSpeciale', () => ({
  useCreditContracts: () => ({ data: contracts }),
  useCreditContractMutations: () => ({ uploadSignedContract: {}, replaceSignedContract: {} }),
  useCreditContractsPenalties: () => ({ data: undefined }),
}))
vi.mock('@/hooks/credit-speciale/useCreditContractsRealtimeSync', () => ({
  useCreditContractsRealtimeSync: () => {},
}))
vi.mock('@/hooks/credit-speciale/useCreditContractsLosses', () => ({
  useCreditContractsLosses: () => ({}),
}))
vi.mock('@/hooks/credit-speciale/useCreditContractsFixedPhase', () => ({
  useCreditContractsFixedPhase: () => ({}),
}))
vi.mock('@/hooks/credit-speciale/useCreditCardSummaries', () => ({
  useCreditCardSummaries: () => ({}),
}))
vi.mock('./StatisticsCreditContrats', () => ({ default: () => null }))
vi.mock('./DeleteCreditContractModal', () => ({ default: () => null }))
vi.mock('@/components/documents/DocumentViewerModal', () => ({ default: () => null }))
vi.mock('xlsx', async (original) => ({
  ...await original<typeof import('xlsx')>(),
  writeFile: writeExcel,
}))
vi.mock('jspdf', async (original) => {
  const { jsPDF } = await original<typeof import('jspdf')>()
  return {
    jsPDF: function (...args: ConstructorParameters<typeof jsPDF>) {
      const doc = new jsPDF(...args)
      return Object.assign(doc, {
        save: () => writePdf(doc.output()),
      })
    },
  }
})

describe('Export des contrats de Crédit spécial', () => {
  it.each(['Excel', 'PDF'])('inclut le treizième contrat dans le fichier %s depuis la première page', async (format) => {
    render(<ListContrats forcedCreditType="SPECIALE" />)
    expect(screen.queryByText('CSP-TEST-13', { exact: true })).not.toBeInTheDocument()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Exporter (13)' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: `Exporter ${format}` }))

    if (format === 'Excel') {
      await waitFor(() => expect(writeExcel).toHaveBeenCalled())
      const { utils } = await import('xlsx')
      const workbook = writeExcel.mock.calls[0][0]
      const ids = utils.sheet_to_json<string[]>(workbook.Sheets.Contrats, { header: 1 })
        .map(row => row[0]).filter(id => id?.startsWith('CSP-TEST-'))
      expect(ids).toEqual(contracts.map(contract => contract.id))
    } else {
      await waitFor(() => expect(writePdf).toHaveBeenCalled())
      const pdf = writePdf.mock.calls[0][0] as string
      for (const contract of contracts) expect(pdf).toContain(contract.id)
      expect(pdf).toContain('13 contrat')
      expect(pdf).toContain('Page 2 / ')
    }
  })
})

describe('Détails d’un contrat de Crédit spécial', () => {
  it('ouvre la modale partagée du site avec les montants et le calendrier', async () => {
    render(<ListContrats forcedCreditType="SPECIALE" />)
    fireEvent.keyDown(screen.getAllByTitle('Actions')[0], { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Voir toutes les infos' }))

    const modal = await screen.findByTestId('credit-contract-overview')
    expect(modal).toHaveTextContent('Détails du contrat')
    expect(modal).toHaveTextContent('CSP-TEST-01')
    expect(modal).toHaveTextContent('Montant total')
    expect(modal).toHaveTextContent('Calendrier du contrat')
    expect(modal.querySelector('[data-slot="modal-header"]')).not.toBeNull()
    expect(modal.querySelector('[data-slot="modal-footer"]')).not.toBeNull()

    // Le bouton « Fermer » du pied de modale (la croix porte aussi ce nom).
    fireEvent.click(within(modal.querySelector('[data-slot="modal-footer"]') as HTMLElement).getByRole('button', { name: 'Fermer' }))
    await waitFor(() => expect(screen.queryByTestId('credit-contract-overview')).not.toBeInTheDocument())
  })
})
