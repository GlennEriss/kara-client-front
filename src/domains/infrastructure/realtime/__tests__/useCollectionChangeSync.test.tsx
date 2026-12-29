import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

const listeners = new Map<string, (snapshot: { metadata: { hasPendingWrites: boolean } }) => void>()
const unsubscribe = vi.fn()

vi.mock('@/firebase/firestore', () => ({
  db: {},
  doc: (_db: unknown, collection: string, id: string) => `${collection}/${id}`,
  onSnapshot: (path: string, next: (snapshot: { metadata: { hasPendingWrites: boolean } }) => void) => {
    listeners.set(path, next)
    return unsubscribe
  },
}))

import { useCollectionChangeSync } from '../useCollectionChangeSync'

const fire = (path: string, hasPendingWrites = false) => act(() => listeners.get(path)?.({ metadata: { hasPendingWrites } }))

describe('useCollectionChangeSync', () => {
  let client: QueryClient
  let invalidate: MockInstance<QueryClient['invalidateQueries']>
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>

  beforeEach(() => {
    vi.useFakeTimers()
    listeners.clear()
    unsubscribe.mockReset()
    client = new QueryClient()
    invalidate = vi.spyOn(client, 'invalidateQueries')
  })
  afterEach(() => vi.useRealTimers())

  it('écoute un marqueur par collection, pas la collection entière', () => {
    renderHook(() => useCollectionChangeSync(['caisseContracts', 'caisseSpecialeDemands'], [['caisse-contracts']]), { wrapper })
    expect([...listeners.keys()]).toEqual(['syncMarkers/caisseContracts', 'syncMarkers/caisseSpecialeDemands'])
  })

  it("ignore l'état à l'ouverture, puis rafraîchit une seule fois par rafale", () => {
    renderHook(() => useCollectionChangeSync(['caisseContracts', 'caisseSpecialeDemands'], [['caisse-contracts'], ['caisse-contracts-stats']]), { wrapper })
    fire('syncMarkers/caisseContracts')
    fire('syncMarkers/caisseSpecialeDemands')
    act(() => vi.advanceTimersByTime(500))
    expect(invalidate).not.toHaveBeenCalled()

    fire('syncMarkers/caisseContracts')
    fire('syncMarkers/caisseSpecialeDemands')
    act(() => vi.advanceTimersByTime(500))
    expect(invalidate.mock.calls.map(([filters]) => (filters as { queryKey: unknown }).queryKey)).toEqual([['caisse-contracts'], ['caisse-contracts-stats']])
  })

  it('ne fait rien quand il est désactivé, et se désabonne au démontage', () => {
    const { rerender, unmount } = renderHook(({ on }) => useCollectionChangeSync(['contractsCI'], [['contractsCI']], on), { wrapper, initialProps: { on: false } })
    expect(listeners.size).toBe(0)
    rerender({ on: true })
    expect(listeners.size).toBe(1)
    unmount()
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })
})
