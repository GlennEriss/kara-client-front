'use client'

import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ModalBody, ModalContent, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { CreditContract } from '@/types/types'
import { ArrowRightLeft, Loader2 } from 'lucide-react'
import React, { useState } from 'react'

interface CreditTakeoverModalProps {
  isOpen: boolean
  onClose: () => void
  contract: CreditContract
  /** Capital restant repris par le crédit spécial. */
  remaining: number
  /** Pénalités après terme encore dues sur la caisse aide. */
  unpaidPenalties: number
  onConfirm: (cause: string) => Promise<void>
  isPending?: boolean
}

const fcfa = (value: number) => `${Math.round(value).toLocaleString('fr-FR')} FCFA`

/** Crédit aide « Transformé » : crée la demande de crédit spécial qui reprend le reste dû. */
export default function CreditTakeoverModal({
  isOpen,
  onClose,
  contract,
  remaining,
  unpaidPenalties,
  onConfirm,
  isPending = false,
}: CreditTakeoverModalProps) {
  const defaultCause = `Reprise en crédit spécial du crédit aide ${contract.id} : reste dû non remboursé à la dernière échéance prévue.`
  const [cause, setCause] = useState(defaultCause)
  const [error, setError] = useState<string | null>(null)
  const trimmed = cause.trim()
  const guarantor = [contract.guarantorFirstName, contract.guarantorLastName].filter(Boolean).join(' ')

  const handleClose = () => {
    setCause(defaultCause)
    setError(null)
    onClose()
  }

  const handleConfirm = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    if (trimmed.length < 10 || trimmed.length > 500) {
      setError('Le motif doit contenir entre 10 et 500 caractères.')
      return
    }
    try {
      await onConfirm(trimmed)
      handleClose()
    } catch (err: any) {
      setError(err?.message || 'La demande de reprise n’a pas pu être créée.')
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <ModalContent size="md">
        <ModalHeader
          icon={ArrowRightLeft}
          title="Basculer en crédit spécial"
          description="Une demande de crédit spécial préremplie est créée. Elle suit le circuit habituel : approbation, création du contrat, contrat signé. Aucun argent n’est remis au membre."
        />
        <ModalBody>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div className="rounded-lg bg-slate-50 p-3">
              <dt className="text-slate-500">Membre</dt>
              <dd className="font-semibold">{contract.clientFirstName} {contract.clientLastName}</dd>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <dt className="text-slate-500">Montant du crédit spécial</dt>
              <dd className="font-semibold tabular-nums">{fcfa(remaining)}</dd>
            </div>
            <div className="rounded-lg bg-slate-50 p-3 sm:col-span-2">
              <dt className="text-slate-500">Garant repris</dt>
              <dd className="font-semibold">{guarantor || 'Aucun garant'}</dd>
            </div>
          </dl>
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            Le crédit spécial reprend seulement le capital restant. Les pénalités après terme
            {unpaidPenalties > 0 ? <> déjà dues (<b>{fcfa(unpaidPenalties)}</b>)</> : null} restent à payer sur
            cette caisse aide ; elles s’arrêtent à la création du contrat de crédit spécial.
          </div>
          <form id="credit-takeover-form" onSubmit={handleConfirm} className="space-y-2">
            <Label htmlFor="credit-takeover-cause">Motif de la demande (10 à 500 caractères)</Label>
            <Textarea
              id="credit-takeover-cause"
              value={cause}
              onChange={(event) => setCause(event.target.value)}
              rows={4}
              disabled={isPending}
              className="resize-y"
            />
            {error && <p className="text-sm text-red-600">{error}</p>}
            <p className="text-xs text-gray-500">{trimmed.length}/500 caractères</p>
          </form>
        </ModalBody>
        <ModalFooter>
          <Button type="button" variant="outline" onClick={handleClose} disabled={isPending}>
            Annuler
          </Button>
          <Button
            type="submit"
            form="credit-takeover-form"
            disabled={isPending || trimmed.length < 10 || trimmed.length > 500}
            className="bg-[#234D65] hover:bg-[#1b3b4d] text-white"
          >
            {isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Création de la demande…
              </>
            ) : (
              'Créer la demande de crédit spécial'
            )}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Dialog>
  )
}
