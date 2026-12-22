import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import FileInput from './file-input'
import { FilePickerButton } from './file-picker-button'

describe('Sélection de fichiers', () => {
  it('ouvre une seule fois le sélecteur de la zone sans soumettre le formulaire', () => {
    const submit = vi.fn()
    const { container } = render(
      <form onSubmit={submit}>
        <FileInput onFileSelect={vi.fn()} />
      </form>,
    )
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!
    const click = vi.spyOn(input, 'click')
    fireEvent.click(screen.getByRole('button', { name: 'Choisir un fichier' }))
    expect(click).toHaveBeenCalledTimes(1)
    expect(submit).not.toHaveBeenCalled()
  })

  it('utilise le champ associé au bouton lorsque plusieurs fichiers sont demandés', () => {
    const { container } = render(
      <>
        <input id="recto" type="file" />
        <input id="verso" type="file" />
        <FilePickerButton inputId="verso" label="Choisir le verso" />
      </>,
    )
    const front = vi.spyOn(container.querySelector<HTMLInputElement>('#recto')!, 'click')
    const back = vi.spyOn(container.querySelector<HTMLInputElement>('#verso')!, 'click')
    fireEvent.click(screen.getByRole('button', { name: 'Choisir le verso' }))
    expect(front).not.toHaveBeenCalled()
    expect(back).toHaveBeenCalledTimes(1)
  })

  it('accepte encore le dépôt sur la zone et le bloque si le champ est désactivé', () => {
    const select = vi.fn()
    const file = new File(['document'], 'contrat.pdf', { type: 'application/pdf' })
    const { rerender } = render(<FileInput accept=".pdf" onFileSelect={select} />)
    const zone = screen.getByText(/glissez-déposez/i)
    fireEvent.drop(zone, { dataTransfer: { files: [file] } })
    expect(select).toHaveBeenCalledWith(file)

    rerender(<FileInput accept=".pdf" onFileSelect={select} disabled />)
    fireEvent.drop(screen.getByText('contrat.pdf'), { dataTransfer: { files: [file] } })
    expect(select).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Changer de fichier' })).toBeDisabled()
  })
})
