import { describe, expect, it } from 'vitest'
import { formatForfaitCI } from '../caisse-imprevue-utils'

describe('formatForfaitCI', () => {
  it('affiche toujours « Forfait X » à partir du code, quel que soit le libellé saisi', () => {
    expect(formatForfaitCI('A', 'FORFAIT-A')).toBe('Forfait A')
    expect(formatForfaitCI('C', 'Forfait C')).toBe('Forfait C')
    expect(formatForfaitCI('b', undefined)).toBe('Forfait B')
  })

  it('retrouve le code dans le libellé quand le code manque', () => {
    expect(formatForfaitCI('', 'FORFAIT-A')).toBe('Forfait A')
    expect(formatForfaitCI(null, 'forfait_d')).toBe('Forfait D')
  })

  it('garde un libellé libre ou affiche un tiret', () => {
    expect(formatForfaitCI('', 'Offre spéciale')).toBe('Offre spéciale')
    expect(formatForfaitCI(undefined, undefined)).toBe('-')
  })
})
