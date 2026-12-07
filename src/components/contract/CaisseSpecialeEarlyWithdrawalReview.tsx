'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useMyAccess } from '@/hooks/useMyAccess'
import { useDocumentViewer } from '@/components/documents/DocumentViewerProvider'
import { reviewPreparedCaisseRefund } from '@/db/caisse/early-withdrawal-draft.db'
import type { RefundWithDocument } from '@/types/types'

export function CaisseSpecialeEarlyWithdrawalReview({
  contractId,
  refund,
  onChanged,
}: {
  contractId: string
  refund: RefundWithDocument
  onChanged: () => Promise<unknown>
}) {
  const { openDocument } = useDocumentViewer()
  const { can } = useMyAccess()
  const canReview = can('caisseSpeciale.validate')
  const [busy, setBusy] = useState(false)
  const [decision, setDecision] = useState<'approve' | 'archive' | null>(null)
  const [reason, setReason] = useState('')
  const document = refund.document

  const review = async () => {
    if (!canReview || !decision || busy || (decision === 'archive' && !reason.trim())) return
    setBusy(true)
    try {
      await reviewPreparedCaisseRefund(contractId, refund.id, decision === 'archive' ? reason : undefined)
      toast.success(decision === 'archive' ? 'Demande archivée.' : 'Remboursement approuvé. La remise des fonds est en attente.')
      setDecision(null)
      try {
        await onChanged()
      } catch {
        toast.info('Actualisez la fiche pour afficher le dernier état de la demande.')
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Impossible de traiter la demande.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3 border-t pt-3">
      <p className="text-sm font-medium text-[#234D65]">Demande signée · En attente de validation</p>
      <p className="text-sm text-slate-700">
        {refund.withdrawalAmount?.toLocaleString('fr-FR')} FCFA · Réf. {refund.preparedRevision}
      </p>
      <div className="flex flex-wrap gap-2">
        {document?.url && (
          <Button type="button" variant="outline" onClick={() => openDocument({
            url: document.url,
            title: 'Demande de retrait signée',
            filename: document.originalFileName || 'demande-retrait-signee.pdf',
          })}>
            Voir le PDF signé
          </Button>
        )}
        {refund.withdrawalProofUrl && (
          <Button type="button" variant="outline" onClick={() => openDocument({
            url: refund.withdrawalProofUrl!,
            title: 'Justificatif de la demande',
            filename: 'justificatif-retrait',
          })}>
            Voir le justificatif
          </Button>
        )}
        {canReview && <Button type="button" disabled={busy || !document?.url} onClick={() => setDecision('approve')}>
          Approuver {refund.type === 'FINAL' ? 'le remboursement' : 'le retrait'}
        </Button>}
        {canReview && <Button type="button" variant="outline" disabled={busy} onClick={() => setDecision('archive')}>
          Archiver la demande
        </Button>}
      </div>
      {decision && (
        <div className="space-y-2 rounded-lg bg-slate-50 p-3">
          {decision === 'archive' ? (
            <Label className="block space-y-2">
              <span>Motif de l’archivage</span>
              <Textarea value={reason} onChange={event => setReason(event.target.value)} disabled={busy} />
            </Label>
          ) : (
            <p className="text-sm">Vérifiez les signatures et la référence du PDF. {refund.type === 'EARLY' ? 'L’approbation lance le délai de remise des fonds.' : 'Confirmez la remise séparément.'}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => setDecision(null)}>Annuler</Button>
            <Button type="button" disabled={busy || (decision === 'archive' && !reason.trim())} onClick={() => void review()}>
              {decision === 'archive' ? 'Confirmer l’archivage' : 'Confirmer l’approbation'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
