import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SUBSCRIPTION_PRICING } from '../model'
import { SubscriptionPricingSettings } from '../components/SubscriptionPricingSettings'

const state = vi.hoisted(() => ({ superAdmin: true, save: vi.fn() }))

vi.mock('@/hooks/useMyAccess', () => ({ useMyAccess: () => ({ isSuperAdmin: state.superAdmin }) }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('../hooks', () => ({
  useSubscriptionPricing: () => ({ data: { pricing: DEFAULT_SUBSCRIPTION_PRICING }, isLoading: false, isError: false }),
  useSaveSubscriptionPricing: () => ({ mutateAsync: state.save, isPending: false }),
}))

describe('Tarifs du renouvellement : textes de {{tarif}}', () => {
  beforeEach(() => {
    state.superAdmin = true
    state.save.mockReset().mockResolvedValue(undefined)
  })

  it('affiche les deux textes enregistrés et enregistre le texte modifié', async () => {
    render(<SubscriptionPricingSettings />)
    const withText = screen.getByLabelText('Texte de {{tarif}} avec participation')
    expect(withText).toHaveValue(DEFAULT_SUBSCRIPTION_PRICING.withCharityText)
    expect(screen.getByLabelText('Texte de {{tarif}} sans participation')).toHaveValue(DEFAULT_SUBSCRIPTION_PRICING.withoutCharityText)

    const button = screen.getByRole('button', { name: 'Enregistrer les tarifs et les textes' })
    expect(button).toBeDisabled()
    fireEvent.change(withText, { target: { value: '  tarif solidaire, merci pour votre générosité  ' } })
    expect(button).toBeEnabled()
    fireEvent.click(button)
    await waitFor(() => expect(state.save).toHaveBeenCalledWith({
      ...DEFAULT_SUBSCRIPTION_PRICING,
      withCharityText: 'tarif solidaire, merci pour votre générosité',
    }))
  })

  it('refuse un texte vide', () => {
    render(<SubscriptionPricingSettings />)
    fireEvent.change(screen.getByLabelText('Texte de {{tarif}} sans participation'), { target: { value: '   ' } })
    expect(screen.getByText(/Saisissez les deux textes/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Enregistrer les tarifs et les textes' })).toBeDisabled()
  })

  it('n’apparaît pas pour un administrateur qui n’est pas super admin', () => {
    state.superAdmin = false
    const { container } = render(<SubscriptionPricingSettings />)
    expect(container).toBeEmptyDOMElement()
  })
})
