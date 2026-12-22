"use client"

import { Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type FilePickerButtonProps = {
  label?: string
  disabled?: boolean
  className?: string
} & ({ inputId: string; onPick?: never } | { inputId?: never; onPick: () => void })

export function FilePickerButton({
  inputId,
  onPick,
  label = 'Choisir un fichier',
  disabled,
  className,
}: FilePickerButtonProps) {
  return (
    <Button
      type="button"
      variant="outline"
      disabled={disabled}
      className={cn('mt-3 min-h-11 max-w-full whitespace-normal', className)}
      onClick={(event) => {
        if (onPick) {
          onPick()
          return
        }
        const input = event.currentTarget.ownerDocument.getElementById(inputId)
        if (input instanceof HTMLInputElement && input.type === 'file' && !input.disabled) {
          input.click()
        }
      }}
    >
      <Upload aria-hidden="true" />
      {label}
    </Button>
  )
}
