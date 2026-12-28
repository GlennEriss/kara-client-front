'use client'

import { gabonDateISO } from '@/utils/gabon-date'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ModalBody, ModalContent, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { DownloadRefundRequestButton } from '@/components/pdf/mutuelle/DownloadRefundRequestButton'
import type { RefundRequestPdfData } from '@/components/pdf/mutuelle/DemandeRemboursementPDF'
import { earlyWithdrawalDraftDetails, matchesEarlyWithdrawalDraft, type EarlyWithdrawalDraft, type EarlyWithdrawalDraftDetails } from '@/services/caisse/early-withdrawal-draft'
import { RefundFileInput } from '@/components/refunds/RefundFileInput'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
  defaultEarlyRefundCIValues,
  earlyRefundCISchema,
  WITHDRAWAL_MODES,
  type EarlyRefundCIFormData,
} from '@/schemas/caisse-imprevue/early-refund-ci.schema'
import { roundFcfa } from '@/utils/placementMoney'
import { format } from 'date-fns'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertTriangle,
  Banknote,
  Building2,
  Calendar,
  CheckCircle,
  Clock,
  CreditCard,
  DollarSign,
  FileText,
  InfoIcon,
  Loader2,
  Smartphone,
  TrendingUp,
  Upload,
} from 'lucide-react'
import React, { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'

export type EarlyWithdrawalRequestPayload = EarlyRefundCIFormData & {
  handoverDate?: string
  handoverTime?: string
}

interface EarlyWithdrawalRequestModalProps {
  isOpen: boolean
  onClose: () => void
  onSubmit: (payload: EarlyWithdrawalRequestPayload) => Promise<void>
  isSubmitting: boolean
  memberDisplayName: string
  contractDisplayLabel: string
  monthlyAmountLabel?: string
  maxAmount: number
  maxAmountLabel?: string
  lockAmount?: boolean
  /**
   * Notifie la date de retrait saisie, pour que l'appelant puisse recalculer
   * `maxAmount` sur cette date plutôt que sur le jour courant.
   */
  onWithdrawalDateChange?: (withdrawalDate: string) => void
  title?: string
  description?: string
  submitLabel?: string
  /** Mode approbation : la remise réelle sera confirmée dans une seconde étape. */
  collectFees?: boolean
  separateHandover?: boolean
  allowOtherMode?: boolean
  approvalOnly?: boolean
  preparation?: {
    draft?: EarlyWithdrawalDraft | null
    save: (details: EarlyWithdrawalDraftDetails) => Promise<void>
    discard: () => Promise<void>
    pdf: (draft: EarlyWithdrawalDraft) => RefundRequestPdfData
    filename: (draft: EarlyWithdrawalDraft) => string
  }
}

export default function EarlyWithdrawalRequestModal({
  isOpen,
  onClose,
  onSubmit,
  isSubmitting,
  memberDisplayName,
  contractDisplayLabel,
  monthlyAmountLabel,
  maxAmount,
  maxAmountLabel = 'Montant total versé',
  lockAmount = false,
  onWithdrawalDateChange,
  title = 'Demande de retrait anticipé',
  description = 'Remplissez tous les champs ci-dessous pour effectuer votre demande de retrait anticipé',
  submitLabel = 'Soumettre la demande',
  approvalOnly = false,
  allowOtherMode = true,
  separateHandover = false,
  collectFees = true,
  preparation,
}: EarlyWithdrawalRequestModalProps) {
  const normalizedMaxAmount = Math.max(0, roundFcfa(maxAmount))
  const {
    register,
    handleSubmit,
    formState: { errors },
    watch,
    getValues,
    setValue,
    reset,
  } = useForm<EarlyRefundCIFormData>({
    resolver: zodResolver(earlyRefundCISchema),
    defaultValues: defaultEarlyRefundCIValues,
  })

  const [withdrawalProofFile, setWithdrawalProofFile] = useState<File | null>(null)
  const [documentPdfFile, setDocumentPdfFile] = useState<File | null>(null)
  const [isPreparing, setIsPreparing] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [confirmedSignature, setConfirmedSignature] = useState(false)
  const [handoverDate, setHandoverDate] = useState('')
  const [handoverTime, setHandoverTime] = useState('')
  const draft = preparation?.draft
  const draftAtOpening = useRef(draft)
  draftAtOpening.current = draft
  const draftMatchesForm = preparation ? matchesEarlyWithdrawalDraft(watch(), draft) : true
  const busy = isSubmitting || isPreparing
  const withdrawalMode = watch('withdrawalMode')
  const requiresFeesChoice = collectFees && (withdrawalMode === 'airtel_money' || withdrawalMode === 'mobicash')
  const requiresOtherModeLabel = withdrawalMode === 'other'

  const latestMaxAmountRef = useRef(normalizedMaxAmount)
  latestMaxAmountRef.current = normalizedMaxAmount

  // Réinitialisation à l'ouverture uniquement : `normalizedMaxAmount` peut
  // changer en cours de saisie (recalcul sur la date de retrait), et un reset
  // à ce moment-là effacerait les champs déjà remplis.
  useEffect(() => {
    if (!isOpen) return
    reset({
      ...defaultEarlyRefundCIValues,
      withdrawalDate: format(new Date(), 'yyyy-MM-dd'),
      withdrawalTime: format(new Date(), 'HH:mm'),
      withdrawalAmount: latestMaxAmountRef.current,
      ...draftAtOpening.current?.details,
    })
    setWithdrawalProofFile(null)
    setDocumentPdfFile(null)
    setConfirmDiscard(false)
    setConfirmedSignature(false)
    setHandoverDate('')
    setHandoverTime('')
  }, [isOpen, reset])

  // Montant verrouillé : il doit suivre le recalcul (la commission dépend de la
  // date de retrait saisie) sans toucher au reste du formulaire. Montant libre :
  // simple pré-remplissage à l'ouverture, la saisie de l'utilisateur prime.
  useEffect(() => {
    if (!isOpen || !lockAmount) return
    setValue('withdrawalAmount', normalizedMaxAmount)
  }, [isOpen, lockAmount, normalizedMaxAmount, setValue])

  const handleWithdrawalProofChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      const validTypes = ['image/jpeg', 'image/png', 'image/webp']
      if (!validTypes.includes(file.type)) {
        toast.error('Le fichier doit être une image (JPEG, PNG, WebP)')
        e.target.value = ''
        return
      }
      if (file.size > 20 * 1024 * 1024) {
        toast.error('La taille du fichier ne doit pas dépasser 20 MB')
        e.target.value = ''
        return
      }
      setWithdrawalProofFile(file)
      setValue('withdrawalProof', file, { shouldValidate: true })
      return
    }
    setWithdrawalProofFile(null)
    setValue('withdrawalProof', undefined as any, { shouldValidate: true })
  }

  const handleDocumentPdfChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setConfirmedSignature(false)
    const file = e.target.files?.[0]
    if (file) {
      if (file.type !== 'application/pdf') {
        toast.error('Le fichier doit être un PDF')
        e.target.value = ''
        return
      }
      if (file.size > 10 * 1024 * 1024) {
        toast.error('La taille du PDF ne doit pas dépasser 10 MB')
        e.target.value = ''
        return
      }
      setDocumentPdfFile(file)
      setValue('documentPdf', file, { shouldValidate: true })
      return
    }
    setDocumentPdfFile(null)
    setValue('documentPdf', undefined as any, { shouldValidate: true })
  }

  const withdrawalDate = watch('withdrawalDate')
  useEffect(() => {
    if (!isOpen || !withdrawalDate) return
    onWithdrawalDateChange?.(withdrawalDate)
  }, [isOpen, withdrawalDate, onWithdrawalDateChange])

  const withdrawalAmount = watch('withdrawalAmount')
  const isAmountValid = Boolean(
    withdrawalAmount
    && withdrawalAmount > 0
    && (lockAmount
      ? roundFcfa(withdrawalAmount) === normalizedMaxAmount
      : withdrawalAmount <= normalizedMaxAmount),
  )

  const savePreparation = async () => {
    if (!preparation || busy) return
    const result = earlyWithdrawalDraftDetails.safeParse(getValues())
    if (!result.success) {
      toast.error(result.error.issues[0]?.message || 'Renseignez les informations de la demande.')
      return
    }
    if (!isAmountValid) {
      toast.error('Saisissez un montant compatible avec le solde actuel.')
      return
    }
    setIsPreparing(true)
    try {
      await preparation.save(result.data)
      setDocumentPdfFile(null)
      setConfirmedSignature(false)
      setValue('documentPdf', undefined as any)
      toast.success('Préparation enregistrée. Vous pouvez télécharger le PDF à signer.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Impossible d’enregistrer la préparation.')
    } finally {
      setIsPreparing(false)
    }
  }

  const discardPreparation = async () => {
    if (!preparation || busy) return
    setIsPreparing(true)
    try {
      await preparation.discard()
      toast.success('Préparation annulée.')
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Impossible d’annuler la préparation.')
    } finally {
      setIsPreparing(false)
    }
  }

  const handleFormSubmit = async (data: EarlyRefundCIFormData) => {
    if (busy || (preparation && (!confirmedSignature || !matchesEarlyWithdrawalDraft(data, draft)))) return
    if (separateHandover) {
      const handedOverAt = new Date(`${handoverDate}T${handoverTime}:00`)
      if (!handoverDate || !handoverTime || !Number.isFinite(handedOverAt.getTime()) || handedOverAt.getTime() > Date.now() + 60_000) {
        toast.error('Indiquez la date et l’heure réelles de remise des fonds.')
        return
      }
    }
    if (!withdrawalProofFile) {
      toast.error(approvalOnly ? 'Veuillez téléverser le justificatif de la demande' : 'Veuillez téléverser la preuve du retrait')
      return
    }
    if (!documentPdfFile) {
      toast.error('Veuillez téléverser le document PDF signé')
      return
    }
    const submittedWithdrawalAmount = lockAmount
      ? normalizedMaxAmount
      : data.withdrawalAmount

    if (submittedWithdrawalAmount > normalizedMaxAmount) {
      toast.error(`Le montant ne peut pas dépasser ${normalizedMaxAmount.toLocaleString('fr-FR')} FCFA`)
      return
    }

    try {
      await onSubmit({
        ...data,
        withdrawalAmount: submittedWithdrawalAmount,
        withdrawalProof: withdrawalProofFile,
        documentPdf: documentPdfFile,
        ...(separateHandover ? { handoverDate, handoverTime } : {}),
      })
    } catch {
      return // L'appelant affiche l'erreur et le formulaire reste ouvert.
    }

    reset(defaultEarlyRefundCIValues)
    setWithdrawalProofFile(null)
    setDocumentPdfFile(null)
    onClose()
  }

  const getModeIcon = (mode: string) => {
    switch (mode) {
      case 'cash':
        return <DollarSign className="h-4 w-4" />
      case 'bank_transfer':
        return <Building2 className="h-4 w-4" />
      case 'airtel_money':
        return <Smartphone className="h-4 w-4" />
      case 'mobicash':
        return <Banknote className="h-4 w-4" />
      case 'other':
        return <FileText className="h-4 w-4" />
      default:
        return <CreditCard className="h-4 w-4" />
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !busy && onClose()}>
      <ModalContent className="w-[calc(100vw-1rem)] max-w-[calc(100vw-1rem)] sm:w-[95vw] sm:max-w-5xl lg:max-w-6xl">
        <ModalHeader icon={TrendingUp} title={title} description={description} />

        <ModalBody className="px-3 py-3 sm:px-6 sm:py-5">
        <form onSubmit={handleSubmit(handleFormSubmit)} className="space-y-6">
          {preparation && (
            <section className="space-y-3 rounded-xl border border-[#234D65]/20 bg-[#234D65]/5 p-4">
              <h3 className="font-semibold text-[#234D65]">Préparation et signature</h3>
              <p className="text-sm text-slate-600">
                Enregistrez la préparation, téléchargez le PDF et faites-le signer par le membre et l’administration.
                Vous pourrez revenir sur ce contrat pour joindre le document signé et soumettre la demande.
              </p>
              {draft && (
                <p className="text-sm font-medium text-[#234D65]">
                  En attente de signature · Réf. {draft.revision}
                </p>
              )}
              {draft && !draftMatchesForm && (
                <p className="text-sm text-amber-800">
                  Les informations ont changé. Enregistrez une nouvelle version et faites signer le nouveau PDF.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {!draftMatchesForm && (
                  <Button type="button" onClick={() => void savePreparation()} disabled={busy}>
                    {draft ? 'Enregistrer une nouvelle version' : 'Enregistrer pour signature'}
                  </Button>
                )}
                {draft && draftMatchesForm && (
                  <DownloadRefundRequestButton data={preparation.pdf(draft)} fileName={preparation.filename(draft)} />
                )}
                {draft && (
                  <Button type="button" variant="outline" disabled={busy} onClick={() => {
                    if (confirmDiscard) void discardPreparation()
                    else setConfirmDiscard(true)
                  }}>
                    {confirmDiscard ? 'Confirmer l’annulation' : 'Annuler la préparation'}
                  </Button>
                )}
              </div>
            </section>
          )}

          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
            <div className="flex items-start gap-3">
              <InfoIcon className="h-5 w-5 text-blue-600 mt-0.5" />
              <div className="space-y-2 text-sm flex-1">
                <p className="font-semibold text-blue-900">{memberDisplayName}</p>
                <p className="text-blue-700">{contractDisplayLabel}</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-blue-700">
                  {monthlyAmountLabel ? <p>{monthlyAmountLabel}</p> : null}
                  <p>
                    {maxAmountLabel} : {normalizedMaxAmount.toLocaleString('fr-FR')} FCFA
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-4 border-b pb-4">
            <h3 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
              <Calendar className="h-5 w-5" />
              {approvalOnly ? 'Informations de la demande' : 'Informations du retrait'}
            </h3>

            <div>
              <Label htmlFor="reason" className="flex items-center gap-2 mb-2">
                <FileText className="h-4 w-4 text-muted-foreground" />
                Motif du retrait * (10-500 caractères)
              </Label>
              <Textarea
                id="reason"
                placeholder="Expliquez la raison du retrait anticipé..."
                rows={4}
                {...register('reason')}
                disabled={isSubmitting}
                className={errors.reason ? 'border-red-500' : ''}
              />
              {errors.reason ? <p className="text-xs text-red-500 mt-1">{errors.reason.message}</p> : null}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="withdrawalDate" className="flex items-center gap-2 mb-2">
                  <Calendar className="h-4 w-4 text-muted-foreground" />
                  {approvalOnly || separateHandover ? 'Date de la demande' : 'Date de retrait'} *
                </Label>
                <Input
                  id="withdrawalDate"
                  type="date"
                  {...register('withdrawalDate')}
                  disabled={isSubmitting}
                  className={errors.withdrawalDate ? 'border-red-500' : ''}
                  max={gabonDateISO()}
                />
                {errors.withdrawalDate ? <p className="text-xs text-red-500 mt-1">{errors.withdrawalDate.message}</p> : null}
              </div>

              <div>
                <Label htmlFor="withdrawalTime" className="flex items-center gap-2 mb-2">
                  <Clock className="h-4 w-4 text-muted-foreground" />
                  {approvalOnly || separateHandover ? 'Heure de la demande' : 'Heure de retrait'} * (HH:mm)
                </Label>
                <Input
                  id="withdrawalTime"
                  type="time"
                  {...register('withdrawalTime')}
                  disabled={isSubmitting}
                  className={errors.withdrawalTime ? 'border-red-500' : ''}
                />
                {errors.withdrawalTime ? <p className="text-xs text-red-500 mt-1">{errors.withdrawalTime.message}</p> : null}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="withdrawalAmount" className="flex items-center gap-2 mb-2">
                  <DollarSign className="h-4 w-4 text-muted-foreground" />
                  {approvalOnly ? 'Montant prévu' : 'Montant retiré'} (FCFA) *
                </Label>
                <Input
                  id="withdrawalAmount"
                  type="number"
                  placeholder="Montant en FCFA"
                  {...register('withdrawalAmount', { valueAsNumber: true })}
                  disabled={isSubmitting}
                  readOnly={lockAmount}
                  aria-readonly={lockAmount}
                  className={`${errors.withdrawalAmount ? 'border-red-500' : ''} ${lockAmount ? 'bg-slate-50' : ''}`}
                  min={0}
                  max={normalizedMaxAmount}
                />
                {errors.withdrawalAmount ? <p className="text-xs text-red-500 mt-1">{errors.withdrawalAmount.message}</p> : null}
                {!errors.withdrawalAmount && withdrawalAmount && withdrawalAmount > normalizedMaxAmount ? (
                  <p className="text-xs text-red-500 mt-1">
                    Le montant ne peut pas dépasser {normalizedMaxAmount.toLocaleString('fr-FR')} FCFA
                  </p>
                ) : null}
                <p className="text-xs text-muted-foreground mt-1">
                  {lockAmount
                    ? 'Montant calculé à partir du contrat.'
                    : `Maximum disponible : ${normalizedMaxAmount.toLocaleString('fr-FR')} FCFA`}
                </p>
              </div>

              <div>
                <Label htmlFor="withdrawalMode" className="flex items-center gap-2 mb-2">
                  <CreditCard className="h-4 w-4 text-muted-foreground" />
                  Mode de retrait *
                </Label>
                <Select
                  value={withdrawalMode}
                  onValueChange={(value) => {
                    setValue('withdrawalMode', value as any, { shouldValidate: true })
                    if (!collectFees && (value === 'airtel_money' || value === 'mobicash')) {
                      setValue('withFees', false, { shouldValidate: true })
                    }
                    if (value !== 'airtel_money' && value !== 'mobicash') {
                      setValue('withFees', undefined, { shouldValidate: true })
                    }
                    if (value !== 'other') {
                      setValue('paymentMethodOther', '', { shouldValidate: true })
                    }
                  }}
                  disabled={isSubmitting}
                >
                  <SelectTrigger className={errors.withdrawalMode ? 'border-red-500' : ''}>
                    <SelectValue placeholder="Sélectionner un mode" />
                  </SelectTrigger>
                  <SelectContent>
                    {WITHDRAWAL_MODES.filter(mode => allowOtherMode || mode.value !== 'other').map((mode) => (
                      <SelectItem key={mode.value} value={mode.value}>
                        <div className="flex items-center gap-2">
                          {getModeIcon(mode.value)}
                          {mode.label}
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.withdrawalMode ? <p className="text-xs text-red-500 mt-1">{errors.withdrawalMode.message}</p> : null}
              </div>
            </div>

            {requiresFeesChoice ? (
              <div>
                <Label htmlFor="withFees" className="flex items-center gap-2 mb-2">
                  <CreditCard className="h-4 w-4 text-muted-foreground" />
                  Frais mobile money *
                </Label>
                <Select
                  value={watch('withFees') === undefined ? '' : (watch('withFees') ? 'with_fees' : 'without_fees')}
                  onValueChange={(value) => setValue('withFees', value === 'with_fees', { shouldValidate: true })}
                  disabled={isSubmitting}
                >
                  <SelectTrigger className={errors.withFees ? 'border-red-500' : ''}>
                    <SelectValue placeholder="Sélectionner une option" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="with_fees">Avec frais</SelectItem>
                    <SelectItem value="without_fees">Sans frais</SelectItem>
                  </SelectContent>
                </Select>
                {errors.withFees ? <p className="text-xs text-red-500 mt-1">{errors.withFees.message}</p> : null}
              </div>
            ) : null}

            {requiresOtherModeLabel ? (
              <div>
                <Label htmlFor="paymentMethodOther" className="flex items-center gap-2 mb-2">
                  <FileText className="h-4 w-4 text-muted-foreground" />
                  Nom exact du mode de retrait *
                </Label>
                <Input
                  id="paymentMethodOther"
                  type="text"
                  placeholder="Ex: Wave, Orange Money, etc."
                  {...register('paymentMethodOther')}
                  disabled={isSubmitting}
                  className={errors.paymentMethodOther ? 'border-red-500' : ''}
                />
                {errors.paymentMethodOther ? <p className="text-xs text-red-500 mt-1">{errors.paymentMethodOther.message}</p> : null}
              </div>
            ) : null}
          </div>


          <div className="space-y-4 border-b pb-4">
            <h3 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
              <Upload className="h-5 w-5" />
              Pièces justificatives
            </h3>

            {separateHandover && draftMatchesForm && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="actual-handover-date">Date réelle de remise *</Label>
                  <Input id="actual-handover-date" type="date" max={format(new Date(), 'yyyy-MM-dd')} value={handoverDate} onChange={event => setHandoverDate(event.target.value)} />
                </div>
                <div>
                  <Label htmlFor="actual-handover-time">Heure réelle de remise *</Label>
                  <Input id="actual-handover-time" type="time" value={handoverTime} onChange={event => setHandoverTime(event.target.value)} />
                </div>
              </div>
            )}

            <div>
              <Label htmlFor="withdrawalProof" className="flex items-center gap-2 mb-2">
                <FileText className="h-4 w-4 text-muted-foreground" />
                {approvalOnly ? 'Justificatif de la demande' : 'Preuve du retrait'} * (Image uniquement, max 20MB)
              </Label>
              <div className="space-y-2">
                <RefundFileInput
                  id="withdrawalProof"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleWithdrawalProofChange}
                  disabled={busy || !draftMatchesForm}
                />
                {withdrawalProofFile ? (
                  <div className="flex items-center flex-wrap gap-2 text-sm text-green-600 bg-green-50 p-2 rounded-md">
                    <CheckCircle className="h-4 w-4" />
                    <span className="font-medium">Fichier sélectionné :</span>
                    <span className="break-all text-xs">{withdrawalProofFile.name}</span>
                    <span className="text-xs text-gray-500">({(withdrawalProofFile.size / 1024 / 1024).toFixed(2)} MB)</span>
                  </div>
                ) : null}
                {errors.withdrawalProof ? <p className="text-xs text-red-500 mt-1">{errors.withdrawalProof.message}</p> : null}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                {approvalOnly
                  ? 'Téléversez une pièce justifiant la demande (JPEG, PNG, WebP, max 20MB)'
                  : 'Téléversez une photo de la preuve du retrait (JPEG, PNG, WebP, max 20MB)'}
              </p>
            </div>

            <div>
              <Label htmlFor="documentPdf" className="flex items-center gap-2 mb-2">
                <FileText className="h-4 w-4 text-muted-foreground" />
                Document PDF signé * (max 10MB)
              </Label>
              <div className="space-y-2">
                <RefundFileInput
                  key={draft?.revision}
                  id="documentPdf"
                  accept="application/pdf"
                  onChange={handleDocumentPdfChange}
                  disabled={busy || !draftMatchesForm}
                />
                {documentPdfFile ? (
                  <div className="flex items-center flex-wrap gap-2 text-sm text-green-600 bg-green-50 p-2 rounded-md">
                    <CheckCircle className="h-4 w-4" />
                    <span className="font-medium">PDF sélectionné :</span>
                    <span className="break-all text-xs">{documentPdfFile.name}</span>
                    <span className="text-xs text-gray-500">({(documentPdfFile.size / 1024 / 1024).toFixed(2)} MB)</span>
                  </div>
                ) : null}
                {errors.documentPdf ? <p className="text-xs text-red-500 mt-1">{errors.documentPdf.message}</p> : null}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Téléversez le document PDF signé par le membre et l'administration (format PDF uniquement, max 10MB)
              </p>
              {draft && draftMatchesForm && documentPdfFile && (
                <label className="mt-3 flex items-start gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={confirmedSignature}
                    onChange={event => setConfirmedSignature(event.target.checked)}
                    disabled={busy}
                    className="mt-1 accent-[#234D65]"
                  />
                  <span>Je confirme que le PDF est signé et porte la référence {draft.revision}.</span>
                </label>
              )}
            </div>
          </div>

          {normalizedMaxAmount > 0 ? (
            <div className="bg-gray-50 border border-gray-200 rounded-lg p-4">
              <h3 className="text-sm font-semibold text-gray-900 mb-3">Récapitulatif</h3>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-gray-600">{maxAmountLabel} :</span>
                  <span className="font-semibold text-gray-900">{normalizedMaxAmount.toLocaleString('fr-FR')} FCFA</span>
                </div>
                {withdrawalAmount && withdrawalAmount > 0 ? (
                  <div className="flex justify-between">
                    <span className="text-gray-600">{lockAmount ? 'Montant à verser' : approvalOnly ? 'Montant prévu' : 'Montant retiré'} :</span>
                    <span className="font-semibold text-blue-600">{withdrawalAmount.toLocaleString('fr-FR')} FCFA</span>
                  </div>
                ) : null}
                {!lockAmount && withdrawalAmount && withdrawalAmount > 0 && normalizedMaxAmount > 0 ? (
                  <div className="flex justify-between border-t pt-2 mt-2">
                    <span className="text-gray-600">Solde restant :</span>
                    <span className="font-semibold text-green-600">{(normalizedMaxAmount - withdrawalAmount).toLocaleString('fr-FR')} FCFA</span>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          <Alert className="border-orange-200 bg-orange-50">
            <AlertTriangle className="h-4 w-4 text-orange-600" />
            <AlertDescription className="text-orange-700">
              <strong>Important :</strong>{' '}
              {approvalOnly
                ? "Cette validation démarre le délai de 30 jours. La remise d'argent devra ensuite être confirmée séparément."
                : 'Le retrait anticipé sera traité dans un délai de 45 jours.'}{' '}
              Assurez-vous que tous les documents sont correctement remplis et signés.
            </AlertDescription>
          </Alert>
        </form>
        </ModalBody>

        <ModalFooter className="grid grid-cols-2 px-3 py-3 sm:flex sm:px-6 sm:py-4 [&>button]:min-w-0 [&>button]:whitespace-normal">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {preparation ? 'Fermer' : 'Annuler'}
          </Button>
          <Button
            type="button"
            onClick={handleSubmit(handleFormSubmit)}
            disabled={
              busy ||
              !draftMatchesForm ||
              (separateHandover && (!handoverDate || !handoverTime)) ||
              (Boolean(preparation) && !confirmedSignature) ||
              !watch('reason') ||
              !watch('withdrawalDate') ||
              !watch('withdrawalTime') ||
              !watch('withdrawalAmount') ||
              !watch('withdrawalMode') ||
              (requiresFeesChoice && watch('withFees') === undefined) ||
              (requiresOtherModeLabel && !watch('paymentMethodOther')?.trim()) ||
              !withdrawalProofFile ||
              !documentPdfFile ||
              !isAmountValid
            }
            className="bg-gradient-to-r from-[#234D65] to-[#2c5a73] hover:from-[#2c5a73] hover:to-[#234D65]"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Traitement...
              </>
            ) : (
              <>
                <CheckCircle className="h-4 w-4 mr-2" />
                {submitLabel}
              </>
            )}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Dialog>
  )
}
