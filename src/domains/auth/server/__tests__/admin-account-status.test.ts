import { beforeEach, describe, expect, it, vi } from 'vitest'

const { updateUser, revokeRefreshTokens } = vi.hoisted(() => ({
  updateUser: vi.fn(),
  revokeRefreshTokens: vi.fn(),
}))
vi.mock('@/firebase/adminAuth', () => ({ adminAuth: { updateUser, revokeRefreshTokens } }))

import { syncAccountAuthStatus } from '../admin-account-status'

describe('syncAccountAuthStatus', () => {
  beforeEach(() => {
    updateUser.mockReset().mockResolvedValue({})
    revokeRefreshTokens.mockReset().mockResolvedValue(undefined)
  })

  it('bloque la connexion et révoque les sessions à la désactivation', async () => {
    await syncAccountAuthStatus('u1', false)
    expect(updateUser).toHaveBeenCalledWith('u1', { disabled: true })
    expect(revokeRefreshTokens).toHaveBeenCalledWith('u1')
  })

  it('rouvre la connexion à la réactivation', async () => {
    await syncAccountAuthStatus('u1', true)
    expect(updateUser).toHaveBeenCalledWith('u1', { disabled: false })
    expect(revokeRefreshTokens).not.toHaveBeenCalled()
  })

  it('ignore une fiche sans compte de connexion', async () => {
    updateUser.mockRejectedValue({ code: 'auth/user-not-found' })
    await expect(syncAccountAuthStatus('u1', false)).resolves.toBeUndefined()
    expect(revokeRefreshTokens).not.toHaveBeenCalled()
  })

  it('remonte les autres erreurs', async () => {
    updateUser.mockRejectedValue({ code: 'auth/internal-error' })
    await expect(syncAccountAuthStatus('u1', false)).rejects.toEqual({ code: 'auth/internal-error' })
  })
})
