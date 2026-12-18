import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const m = vi.hoisted(() => ({ mutateAsync: vi.fn(), isPending: false }))
vi.mock('../hooks', () => ({ useSetMemberAccountStatus: () => m }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { MemberAccountStatusDialog } from '../components/MemberAccountStatusDialog'

const renderDialog = (currentlyActive: boolean, onOpenChange = vi.fn()) =>
  render(
    <MemberAccountStatusDialog
      open
      onOpenChange={onOpenChange}
      memberId="m1"
      memberName="Awa ONDO"
      currentlyActive={currentlyActive}
    />,
  )

describe('MemberAccountStatusDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.mutateAsync.mockResolvedValue(undefined)
  })

  it('exige un motif avant de désactiver', async () => {
    const onOpenChange = vi.fn()
    renderDialog(true, onOpenChange)
    const confirm = screen.getByTestId('member-account-confirm')
    expect(confirm).toBeDisabled()
    fireEvent.change(screen.getByTestId('member-account-reason'), { target: { value: 'ab' } })
    expect(confirm).toBeDisabled()
    fireEvent.change(screen.getByTestId('member-account-reason'), { target: { value: 'Compte en double' } })
    expect(confirm).toBeEnabled()
    fireEvent.click(confirm)
    await waitFor(() =>
      expect(m.mutateAsync).toHaveBeenCalledWith({
        memberId: 'm1',
        memberName: 'Awa ONDO',
        active: false,
        reason: 'Compte en double',
      }),
    )
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })

  it('réactive sans motif', async () => {
    renderDialog(false)
    expect(screen.queryByTestId('member-account-reason')).toBeNull()
    fireEvent.click(screen.getByTestId('member-account-confirm'))
    await waitFor(() =>
      expect(m.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ memberId: 'm1', active: true })),
    )
  })
})
