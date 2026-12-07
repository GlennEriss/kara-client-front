'use client'

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { ModalBody, ModalContent, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { Textarea } from '@/components/ui/textarea'
import { DownloadRefundRequestButton } from '@/components/pdf/mutuelle/DownloadRefundRequestButton'
import { RefundFileInput } from '@/components/refunds/RefundFileInput'
import { useRefundSignaturePreparation } from '@/components/refunds/useRefundSignaturePreparation'
import { firebaseCollectionNames } from '@/constantes/firebase-collection-names'
import { getFinalRefundQuote, requestFinalRefund } from '@/services/caisse/mutations'
import { resolveContractEndAt } from '@/services/caisse/contractDates'
import type { User } from '@/types/types'

export function CaisseSpecialeFinalRefundPreparation({
  contractId, contract, member, onClose, onChanged,
}: {
  contractId: string
  contract: Parameters<typeof resolveContractEndAt>[0] & { memberId?: string; groupeId?: string }
  member?: User | null
  onClose: () => void
  onChanged: () => Promise<unknown>
}) {
  const preparation = useRefundSignaturePreparation(firebaseCollectionNames.caisseContracts, contractId, 'finalRefundDraft', true)
  const quote = useQuery({ queryKey: ['final-refund-quote', contractId], queryFn: () => getFinalRefundQuote(contractId), refetchOnMount: 'always' })
  const draft = preparation.data
  const total = quote.data ? quote.data.amountNominal + quote.data.amountBonus : 0
  const [reason, setReason] = useState('')
  const [file, setFile] = useState<File>()
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const current = !!draft && !quote.isFetching && !quote.error && draft.details.withdrawalAmount === total && draft.details.reason === reason.trim()

  useEffect(() => {
    if (draft) setReason(draft.details.reason)
  }, [draft])

  const run = async (task: () => Promise<void>) => {
    setBusy(true)
    try { await task() } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Action impossible.')
    } finally { setBusy(false) }
  }

  return (
    <Dialog open onOpenChange={open => !open && !busy && onClose()}>
      <ModalContent size="lg">
        <ModalHeader title="Préparer le remboursement final" description="Enregistrez le PDF à signer puis revenez avec la version signée." />
        <ModalBody className="space-y-4">
          {preparation.isLoading || quote.isFetching ? <p>Chargement de la préparation…</p> : null}
          {preparation.error || quote.error ? <p role="alert" className="text-red-700">
            {String((preparation.error || quote.error)?.message || 'Préparation indisponible.')}
          </p> : null}
          <div className="space-y-3 rounded-xl border border-[#234D65]/20 bg-[#234D65]/5 p-4">
            <p className="font-semibold text-[#234D65]">
              {draft ? 'En attente de signature' : 'PDF à signer'} · {total.toLocaleString('fr-FR')} FCFA
            </p>
            {draft && !current && !quote.isFetching && <p className="text-sm text-amber-800">Le motif ou le montant a changé. Enregistrez une nouvelle version à signer.</p>}
            {draft && current && (
              <DownloadRefundRequestButton
                fileName={`remboursement-final-${contractId}-${draft.revision}.pdf`}
                data={{
                  productLabel: 'Caisse Spéciale',
                  type: 'FINAL',
                  member: { ...member, matricule: member?.matricule ?? contract.memberId ?? contract.groupeId },
                  contract: { id: contractId, durationMonths: contract.monthsPlanned ?? undefined, startDate: contract.contractStartAt ?? contract.firstPaymentDate, endDate: resolveContractEndAt(contract) },
                  request: { reason: draft.details.reason, amount: total, requestedAt: draft.details.withdrawalDate, preparationReference: draft.revision },
                }}
              />
            )}
          </div>
          <Label htmlFor="cs-final-refund-reason">Motif de la demande</Label>
          <Textarea id="cs-final-refund-reason" value={reason} onChange={event => setReason(event.target.value)} maxLength={500} disabled={busy} />
          {!current && (
            <Button type="button" disabled={busy || !!preparation.error || preparation.isLoading || quote.isFetching || !!quote.error || total <= 0 || reason.trim().length < 10}
              onClick={() => void run(async () => {
                const now = new Date()
                await preparation.save({ reason, withdrawalAmount: total, withdrawalMode: 'cash', withdrawalDate: format(now, 'yyyy-MM-dd'), withdrawalTime: format(now, 'HH:mm') })
                setFile(undefined)
                setConfirmed(false)
              })}>
              {draft ? 'Enregistrer une nouvelle version' : 'Enregistrer pour signature'}
            </Button>
          )}
          {draft && current && (
            <div className="space-y-2">
              <Label htmlFor="cs-final-refund-pdf">PDF signé par le membre et l’administration</Label>
              <RefundFileInput key={draft.revision} id="cs-final-refund-pdf" accept="application/pdf" disabled={busy} onChange={event => {
                setFile(event.target.files?.[0])
                setConfirmed(false)
              }} />
              {file && <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
                <span>{file.name} · Je confirme les signatures et la référence {draft.revision}.</span>
              </label>}
            </div>
          )}
        </ModalBody>
        <ModalFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Fermer</Button>
          <Button type="button" disabled={busy || !draft || !current || !file || !confirmed} onClick={() => {
            if (!draft || !file) return
            void run(async () => {
              await requestFinalRefund(contractId, reason, { draft, pdf: file })
              toast.success('Demande de remboursement final soumise pour validation.')
              onClose()
              await onChanged()
            })
          }}>Soumettre pour validation</Button>
        </ModalFooter>
      </ModalContent>
    </Dialog>
  )
}
