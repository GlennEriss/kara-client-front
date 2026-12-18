'use client'

import { useState } from 'react'
import { Loader2, UserCheck, UserX } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { ModalBody, ModalContent, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { Textarea } from '@/components/ui/textarea'
import { ACCOUNT_REASON_MAX_LENGTH, ACCOUNT_REASON_MIN_LENGTH } from '../model'
import { useSetMemberAccountStatus } from '../hooks'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  memberId: string
  memberName: string
  /** `true` : le compte est actif, la fenêtre propose de le désactiver. */
  currentlyActive: boolean
}

/** Désactiver (motif obligatoire) ou réactiver le compte d'un membre. */
export function MemberAccountStatusDialog({ open, onOpenChange, memberId, memberName, currentlyActive }: Props) {
  const [reason, setReason] = useState('')
  const mutation = useSetMemberAccountStatus()
  const deactivating = currentlyActive
  const reasonOk = reason.trim().length >= ACCOUNT_REASON_MIN_LENGTH
  const canSubmit = !mutation.isPending && (!deactivating || reasonOk)

  const close = (next: boolean) => {
    if (mutation.isPending) return
    if (!next) setReason('')
    onOpenChange(next)
  }
  const submit = async () => {
    try {
      await mutation.mutateAsync({ memberId, memberName, active: !deactivating, reason })
      toast.success(deactivating ? 'Compte désactivé' : 'Compte réactivé')
      close(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Opération impossible. Réessayez.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <ModalContent size="md" data-testid="member-account-status-dialog">
        <ModalHeader
          icon={deactivating ? UserX : UserCheck}
          tone={deactivating ? 'destructive' : 'success'}
          title={deactivating ? 'Désactiver le compte' : 'Réactiver le compte'}
          description={memberName}
        />
        <ModalBody>
          {deactivating ? (
            <>
              <div className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
                Le membre ne pourra plus se connecter à son espace ni à l&apos;app membre. Il sort des relances
                d&apos;abonnement et apparaît dans l&apos;onglet « Désactivés ». Ses données, contrats et
                versements sont conservés ; vous pourrez réactiver le compte à tout moment.
              </div>
              <div className="space-y-2">
                <Label htmlFor="account-reason">Motif *</Label>
                <Textarea
                  id="account-reason"
                  value={reason}
                  maxLength={ACCOUNT_REASON_MAX_LENGTH}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Ex. : membre décédé, départ de l'association, compte en double…"
                  rows={4}
                  disabled={mutation.isPending}
                  data-testid="member-account-reason"
                />
                <p className="text-xs text-gray-500">
                  {reason.trim().length}/{ACCOUNT_REASON_MAX_LENGTH} — gardé sur la fiche et dans le journal.
                </p>
              </div>
            </>
          ) : (
            <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
              Le membre pourra de nouveau se connecter à son espace et à l&apos;app membre, et réapparaît dans
              les listes habituelles.
            </div>
          )}
        </ModalBody>
        <ModalFooter>
          <Button variant="outline" onClick={() => close(false)} disabled={mutation.isPending}>
            Annuler
          </Button>
          <Button
            onClick={() => void submit()}
            disabled={!canSubmit}
            data-testid="member-account-confirm"
            className={deactivating ? 'bg-red-600 text-white hover:bg-red-700' : 'bg-[#234D65] text-white hover:bg-[#1b3b4d]'}
          >
            {mutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {deactivating ? 'Désactiver le compte' : 'Réactiver le compte'}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Dialog>
  )
}
