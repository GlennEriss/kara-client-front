import { fireEvent, render, screen } from '@testing-library/react'
import { Calendar } from 'lucide-react'
import { describe, expect, it, vi } from 'vitest'
import { DayDetailsModal, DayItemCard } from '../DayDetailsModal'

describe('modale d’un jour du calendrier', () => {
  it('reprend la modale partagée et les cartes du site', () => {
    const onClick = vi.fn()
    render(
      <DayDetailsModal
        isOpen
        onClose={vi.fn()}
        date={new Date(2026, 11, 23)}
        icon={Calendar}
        subtitle="1 versement à traiter"
        totals={{ total: 150_000, paid: 0, remaining: 150_000 }}
        showAmounts
      >
        <DayItemCard color="orange" title="EUGENIE BOUYOBA" status="À payer" onClick={onClick}>
          <span>Mois 9</span>
        </DayItemCard>
      </DayDetailsModal>,
    )

    const modal = screen.getByTestId('calendar-day-modal')
    expect(modal.querySelector('[data-slot="modal-header"]')).not.toBeNull()
    expect(screen.getByRole('heading', { name: 'mercredi 23 décembre 2026' })).toBeInTheDocument()
    expect(modal).toHaveTextContent('1 versement à traiter')
    expect(modal).toHaveTextContent('Reste')
    expect(modal).toHaveTextContent('0%')

    // Carte : initiales, nom, statut et détails ; un clic ouvre l’échéance.
    expect(screen.getByText('EB')).toBeInTheDocument()
    expect(screen.getByText('À payer')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /EUGENIE BOUYOBA/ }))
    expect(onClick).toHaveBeenCalled()
  })

  it('masque les montants sans le droit de les voir', () => {
    render(
      <DayDetailsModal
        isOpen
        onClose={vi.fn()}
        date={new Date(2026, 11, 23)}
        icon={Calendar}
        subtitle="1 versement à traiter"
        totals={{ total: 150_000, paid: 0, remaining: 150_000 }}
        showAmounts={false}
      >
        <div />
      </DayDetailsModal>,
    )
    expect(screen.getByTestId('calendar-day-modal')).not.toHaveTextContent('Reste')
  })
})
