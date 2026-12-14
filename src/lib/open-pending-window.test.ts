import { afterEach, describe, expect, it, vi } from 'vitest'
import { openPendingWindow } from './open-pending-window'

function fakeTab() {
  return { closed: false, opener: {} as unknown, location: { href: '' }, close: vi.fn() }
}

describe('openPendingWindow', () => {
  afterEach(() => vi.restoreAllMocks())

  it('ouvre l\'onglet dans le clic, puis y charge l\'URL obtenue plus tard', () => {
    const tab = fakeTab()
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window)

    const pending = openPendingWindow()
    expect(open).toHaveBeenCalledWith('about:blank', '_blank')
    expect(tab.opener).toBeNull()

    pending.navigate('https://example.com/doc.pdf')
    expect(tab.location.href).toBe('https://example.com/doc.pdf')
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('ferme l\'onglet vide quand il n\'y a rien à afficher', () => {
    const tab = fakeTab()
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window)
    openPendingWindow().close()
    expect(tab.close).toHaveBeenCalled()
  })

  it('retombe sur window.open si le navigateur a refusé l\'onglet', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    openPendingWindow().navigate('https://example.com/doc.pdf')
    expect(open).toHaveBeenLastCalledWith('https://example.com/doc.pdf', '_blank', 'noopener,noreferrer')
  })
})
