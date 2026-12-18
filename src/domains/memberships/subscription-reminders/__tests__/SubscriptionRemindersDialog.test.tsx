import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import type { MemberWithSubscription } from '@/db/member.db'
import { SubscriptionRemindersDialog } from '../components/SubscriptionRemindersDialog'
import { SubscriptionReminderButton } from '../components/SubscriptionReminderButton'
import { localDayKey } from '../model'

const remind = vi.fn()
const reminders: unknown[] = []
vi.mock('../hooks', () => ({
  useSubscriptionReminders: () => ({ data: reminders, isLoading: false, isError: false }),
  useSendSubscriptionReminder: () => ({ remind }),
}))

function days(n: number): Date {
  const d = new Date()
  d.setHours(12, 0, 0, 0)
  d.setDate(d.getDate() + n)
  return d
}

function member(id: string, endIn: number, phone = '066 00 00 00'): MemberWithSubscription {
  const end = days(endIn)
  return {
    id,
    matricule: `M-${id}`,
    firstName: 'Awa',
    lastName: id.toUpperCase(),
    contacts: phone ? [phone] : [],
    isActive: true,
    lastSubscription: { id: `s-${id}`, userId: id, dateEnd: end, dateStart: days(endIn - 365) } as MemberWithSubscription['lastSubscription'],
    isSubscriptionValid: endIn >= 0,
  } as MemberWithSubscription
}

describe('SubscriptionRemindersDialog', () => {
  beforeEach(() => {
    remind.mockReset()
    reminders.length = 0
  })

  it('liste les membres à relancer et relance le suivant', () => {
    const members = [member('b', 10), member('a', 3), member('nophone', 1, ''), member('x', -20)]
    reminders.push({ id: 'r', memberId: 'a', memberName: '', phone: '', subscriptionEnd: localDayKey(days(3)), kind: 'expiring', channel: 'whatsapp', sentBy: 'u', sentByName: 'Marie', sentAt: new Date() })
    render(<SubscriptionRemindersDialog open onOpenChange={() => {}} members={members} />)

    expect(screen.getByTestId('subscription-reminders-summary').textContent).toContain('3 membres concernés : 2 à relancer, 1 déjà relancé')
    // Filtre par défaut « À relancer » : « a » (déjà relancé) n'apparaît pas.
    expect(screen.queryByTestId('subscription-reminder-row-a')).toBeNull()
    expect(screen.getByTestId('subscription-reminder-send-nophone')).toHaveProperty('disabled', true)

    // Le suivant ignore les membres sans numéro.
    fireEvent.click(screen.getByTestId('subscription-reminders-next'))
    expect(remind).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }))

    fireEvent.click(screen.getByTestId('subscription-reminders-filter-done'))
    const row = screen.getByTestId('subscription-reminder-row-a')
    expect(within(row).getByText(/Relancé le .* par Marie/)).toBeTruthy()
    expect(within(row).getByRole('button', { name: /Relancer à nouveau/ })).toBeTruthy()

    fireEvent.click(screen.getByTestId('subscription-reminders-kind-expired'))
    fireEvent.click(screen.getByTestId('subscription-reminders-filter-all'))
    expect(screen.getByTestId('subscription-reminder-row-x')).toBeTruthy()
  })

  it('n’affiche le bouton de la carte que pour un abonnement à relancer', () => {
    const onRemind = vi.fn()
    const { rerender } = render(<SubscriptionReminderButton member={member('far', 200)} onRemind={onRemind} />)
    expect(screen.queryByTestId('subscription-reminder-far')).toBeNull()

    rerender(<SubscriptionReminderButton member={member('soon', 5)} onRemind={onRemind} />)
    fireEvent.click(screen.getByRole('button', { name: /Relancer : expire bientôt/ }))
    expect(onRemind).toHaveBeenCalledWith(expect.objectContaining({ id: 'soon' }))
    expect(screen.getByText('Pas encore relancé')).toBeTruthy()
  })
})
