import { describe, expect, it } from 'vitest'
import { gabonDateISO } from '../gabon-date'

describe('date calendrier au Gabon', () => {
  it('donne déjà le jour suivant à 00:30 au Gabon, quand UTC est encore la veille', () => {
    const halfPastMidnightInGabon = new Date('2026-12-27T23:30:00Z')
    expect(halfPastMidnightInGabon.toISOString().slice(0, 10)).toBe('2026-12-27')
    expect(gabonDateISO(halfPastMidnightInGabon)).toBe('2026-12-28')
  })

  it('garde le même jour en journée', () => {
    expect(gabonDateISO(new Date('2026-12-28T12:00:00Z'))).toBe('2026-12-28')
  })
})
