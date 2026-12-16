'use client'

import { Info } from 'lucide-react'
import * as React from 'react'

import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useTermExplanations } from '@/hooks/useTermExplanations'
import { cn } from '@/lib/utils'

/** Interrupteur « Afficher les explications » : un seul réglage pour toutes les sections. */
export function TermExplanationsToggle({ className }: { className?: string }) {
  const [visible, setVisible] = useTermExplanations()
  const id = React.useId()
  return (
    <div className={cn('flex items-center justify-end gap-2', className)}>
      <Switch id={id} checked={visible} onCheckedChange={setVisible} />
      <Label htmlFor={id} className="cursor-pointer text-sm text-gray-600">
        Afficher les explications
      </Label>
    </div>
  )
}

/** Explication d'un terme, affichée seulement si l'interrupteur est activé. */
export function TermExplanation({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  const [visible] = useTermExplanations()
  if (!visible || !children) return null
  return (
    <p className={cn('flex items-start gap-1.5 text-xs leading-snug text-gray-500', className)}>
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#234D65]/60" aria-hidden="true" />
      <span>{children}</span>
    </p>
  )
}

/**
 * Explication de l'onglet affiché et de ses sous-filtres, sous la barre
 * d'onglets : « Retard — … · J+4 et plus — … ».
 */
export function TabExplanation({
  items,
  className,
}: {
  items: Array<{ label: string; text?: string } | null | undefined | false>
  className?: string
}) {
  const shown = items.filter((item): item is { label: string; text: string } => !!item && !!item.text)
  if (!shown.length) return null
  return (
    <TermExplanation className={cn('mt-2', className)}>
      {shown.map((item, index) => (
        <React.Fragment key={item.label}>
          {index > 0 && ' · '}
          <strong className="font-semibold text-gray-600">{item.label}</strong> : {item.text}
        </React.Fragment>
      ))}
    </TermExplanation>
  )
}
