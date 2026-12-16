import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { setTermExplanations } from '@/hooks/useTermExplanations'
import { TotalsTags } from './totals-tags'

describe('TotalsTags', () => {
  afterEach(() => act(() => setTermExplanations(true)))

  it('affiche chaque total avec sa valeur formatée et le nombre d’éléments', () => {
    render(
      <TotalsTags
        unitLabel="contrats"
        count={1250}
        items={[
          { label: 'Capital prêté', value: 1500000, hint: 'Somme des montants empruntés.' },
          { label: 'Taux de recouvrement', value: 42.4, unit: 'percent' },
        ]}
      />,
    )
    expect(screen.getAllByText('Capital prêté')).toHaveLength(2)
    expect(screen.getByText(/1\s500\s000 FCFA/)).toBeTruthy()
    expect(screen.getByText('42 %')).toBeTruthy()
    expect(screen.getByText(/1\s250 contrats, selon les filtres/)).toBeTruthy()
    expect(screen.getByTitle('Somme des montants empruntés.')).toBeTruthy()
  })

  it('explique chaque total, sauf si les explications sont masquées', () => {
    const items = [{ label: 'Objectif', value: 10, hint: 'Mensualité × durée de chaque contrat.' }]
    const { rerender } = render(<TotalsTags unitLabel="contrats" items={items} />)
    expect(screen.getByText(/: Mensualité × durée de chaque contrat\./)).toBeTruthy()

    act(() => setTermExplanations(false))
    rerender(<TotalsTags unitLabel="contrats" items={items} />)
    expect(screen.queryByText(/: Mensualité × durée de chaque contrat\./)).toBeNull()
    expect(screen.getByText('Objectif')).toBeTruthy()
  })

  it('n’affiche ni valeurs ni compte pendant le chargement', () => {
    render(<TotalsTags unitLabel="contrats" count={3} isLoading items={[{ label: 'Capital', value: 1 }]} />)
    expect(screen.queryByText('Capital')).toBeNull()
    expect(screen.queryByText(/selon les filtres/)).toBeNull()
  })

  it('signale un échec de calcul', () => {
    render(<TotalsTags unitLabel="contrats" error items={[]} />)
    expect(screen.getByText(/n.ont pas pu être calculés/)).toBeTruthy()
  })
})
