import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { TotalsTags } from './totals-tags'

describe('TotalsTags', () => {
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
    expect(screen.getByText('Capital prêté')).toBeTruthy()
    expect(screen.getByText(/1\s500\s000 FCFA/)).toBeTruthy()
    expect(screen.getByText('42 %')).toBeTruthy()
    expect(screen.getByText(/1\s250 contrats, selon les filtres/)).toBeTruthy()
    expect(screen.getByTitle('Somme des montants empruntés.')).toBeTruthy()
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
