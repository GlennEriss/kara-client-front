'use client'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ModalBody, ModalContent, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { usePlacementDemandMutations } from '@/hooks/placement/usePlacementDemands'
import type { PlacementDemand } from '@/types/types'
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'

interface DeletePlacementDemandModalProps {
  isOpen: boolean
  onClose: () => void
  demand: PlacementDemand | null
  onSuccess?: () => void
}

/**
 * Suppression définitive d'une demande de placement, comme pour le crédit
 * spécial : si elle a été convertie, son placement et toutes ses données
 * partent avec elle. Confirmation en recopiant l'identifiant de la demande.
 */
export default function DeletePlacementDemandModal({ isOpen, onClose, demand, onSuccess }: DeletePlacementDemandModalProps) {
  const [confirmDemandId, setConfirmDemandId] = useState('')
  const { remove } = usePlacementDemandMutations()

  useEffect(() => {
    if (isOpen) setConfirmDemandId('')
  }, [isOpen, demand])

  if (!demand) return null

  const canConfirm = confirmDemandId.trim() === demand.id

  const handleSubmit = async () => {
    if (!canConfirm) return
    try {
      await remove.mutateAsync(demand.id)
      onSuccess?.()
      onClose()
    } catch {
      // Message affiché par le hook (ex. commissions déjà versées).
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open && !remove.isPending) onClose() }}>
      <ModalContent size="lg" data-testid="delete-placement-demand-modal">
        <ModalHeader
          icon={Trash2}
          tone="destructive"
          title="Supprimer définitivement la demande"
          description="Cette action est irréversible. La demande ne pourra pas être récupérée."
        />

        <ModalBody className="space-y-6">
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>
              <p className="font-semibold">Attention : suppression définitive</p>
              <p className="mt-2">
                En confirmant, vous supprimez définitivement cette demande de placement. Les données ne pourront pas
                être récupérées.
              </p>
            </AlertDescription>
          </Alert>

          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
            <p className="text-sm font-semibold text-amber-900">Éléments qui seront supprimés :</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-800">
              <li>La demande de placement</li>
              {demand.placementId ? (
                <li>
                  Le <strong>placement lié</strong> s’il existe encore, avec ses commissions et ses documents (contrat,
                  preuves, quittances et fichiers joints)
                </li>
              ) : null}
            </ul>
            {demand.placementId ? (
              <p className="mt-2 text-xs font-medium text-red-700">
                Impossible si une commission a déjà été versée ou si le placement est clos ou sorti par anticipation.
              </p>
            ) : null}
          </div>

          <div className="space-y-2">
            <p className="text-sm text-gray-700">Pour confirmer la suppression, recopiez exactement l’identifiant suivant :</p>
            <Label htmlFor="confirm-placement-demand-id" className="text-sm font-semibold text-gray-900">
              ID de la demande à supprimer
            </Label>
            <p className="break-all rounded bg-gray-100 p-2 font-mono text-xs text-gray-500">{demand.id}</p>
            <Input
              id="confirm-placement-demand-id"
              value={confirmDemandId}
              onChange={(event) => setConfirmDemandId(event.target.value)}
              placeholder="Recopiez l'ID de la demande"
              className="font-mono"
              data-testid="confirm-placement-demand-id"
            />
          </div>
        </ModalBody>

        <ModalFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={remove.isPending}>
            Annuler
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={handleSubmit}
            disabled={remove.isPending || !canConfirm}
            className="bg-red-600 hover:bg-red-700"
            data-testid="confirm-delete-placement-demand"
          >
            {remove.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Suppression...
              </>
            ) : (
              <>
                <Trash2 className="mr-2 h-4 w-4" />
                Supprimer définitivement
              </>
            )}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Dialog>
  )
}
