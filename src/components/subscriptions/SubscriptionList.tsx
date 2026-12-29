"use client"

import dynamic from 'next/dynamic'
const MemberDetailsModal = dynamic(() => import('@/components/memberships/MemberDetailsModal'), { ssr: false })
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { ModalBody, ModalContent, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { StatStrip } from '@/components/ui/stat-strip'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { getMembershipRequestById, updateMembershipPayment } from '@/db/membership.db'
import { createSubscription } from '@/db/subscription.db'
import { createFile } from '@/db/upload-image.db'
import { useAuth } from '@/hooks/useAuth'
import { useMemberSubscriptions, useMemberWithSubscription } from '@/hooks/useMembers'
import { useQueryClient } from '@tanstack/react-query'
import { MEMBERSHIP_TYPE_LABELS, type MembershipRequest, type Subscription } from '@/types/types'
import { ArrowLeft, Calendar, CalendarCheck, Clock, FileText, Loader2, UploadCloud } from 'lucide-react'
import routes from '@/constantes/routes'
import { backOr } from '@/lib/backNavigation'
import { useParams, useRouter } from 'next/navigation'
import React from 'react'
import { toast } from 'sonner'
import { useDocumentViewer } from '@/components/documents/DocumentViewerProvider'
import { computeSubscriptionPeriod } from '@/domains/memberships/utils/subscriptionPeriod'
import { EditSubscriptionPeriodModal } from './EditSubscriptionPeriodModal'
import { useSubscriptionRenewalQuote } from '@/domains/memberships/subscription-pricing/hooks'

function formatDate(date: Date) {
    try { return new Date(date).toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' }) } catch { return 'Date invalide' }
}
function formatShortDate(date: Date) {
    try { return new Date(date).toLocaleDateString('fr-FR') } catch { return 'Date invalide' }
}
function isSubscriptionValid(sub: Subscription) { return sub.dateEnd > new Date() }
function daysRemaining(endDate: Date) {
    const diff = Math.ceil((endDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    if (diff < 0) return `Expiré depuis ${Math.abs(diff)} jour${Math.abs(diff) > 1 ? 's' : ''}`
    if (diff === 0) return `Expire aujourd'hui`
    return `Expire dans ${diff} jour${diff > 1 ? 's' : ''}`
}
function formatAmount(value: number) {
    return new Intl.NumberFormat('fr-FR').format(value)
}

export default function SubscriptionList() {
    const { openDocument } = useDocumentViewer()
    const params = useParams()
    const router = useRouter()
    const memberId = params.id as string
    const { data: subscriptions, isLoading } = useMemberSubscriptions(memberId)
    const { data: member } = useMemberWithSubscription(memberId)
    const { user } = useAuth()
    const queryClient = useQueryClient()

    const [renewOpen, setRenewOpen] = React.useState(false)

  const [previewOpen, setPreviewOpen] = React.useState(false)
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null)
    const [pdfFile, setPdfFile] = React.useState<File | null>(null)
    const [paymentDate, setPaymentDate] = React.useState('')
    const [editingSubscription, setEditingSubscription] = React.useState<Subscription | null>(null)
    const [paymentTime, setPaymentTime] = React.useState('')
    const [paymentMode, setPaymentMode] = React.useState<'airtel_money' | 'mobicash' | ''>('')
    const [withFees, setWithFees] = React.useState<'yes' | 'no' | ''>('')
    const [paymentAmount, setPaymentAmount] = React.useState('')
    // Montant proposé : tarif réduit si le membre a fait un don à une œuvre de
    // charité pendant son abonnement (modifiable pour une exception).
    const { quoteFor, isError: quoteError } = useSubscriptionRenewalQuote()
    const renewalQuote = member ? quoteFor(member) : null
    const prefilledAmount = React.useRef(false)
    React.useEffect(() => {
        if (!renewOpen) {
            prefilledAmount.current = false
            return
        }
        if (prefilledAmount.current || !renewalQuote) return
        prefilledAmount.current = true
        setPaymentAmount((current) => current || String(renewalQuote.amount))
    }, [renewOpen, renewalQuote])
    const [isSubmitting, setIsSubmitting] = React.useState(false)
    const [detailsOpen, setDetailsOpen] = React.useState(false)
    const [detailsRequest, setDetailsRequest] = React.useState<MembershipRequest | null>(null)
    const [isLoadingDetails, setIsLoadingDetails] = React.useState(false)

    // Ouverture de la fiche d'adhésion : partagée entre l'état "aucun
    // abonnement" et la liste, pour éviter que les deux divergent.
    const openAdhesionForm = async () => {
        if (!member?.dossier) {
            toast.info('Dossier non disponible')
            return
        }
        try {
            setIsLoadingDetails(true)
            const req = await getMembershipRequestById(member.dossier)
            if (!req) {
                toast.error('Dossier introuvable')
                return
            }
            setDetailsRequest(req as any)
            setDetailsOpen(true)
        } catch {
            toast.error('Erreur au chargement du dossier')
        } finally {
            setIsLoadingDetails(false)
        }
    }

    const adhesionFormButton = (
        <Button
            variant="outline"
            onClick={openAdhesionForm}
            disabled={isLoadingDetails}
            className="h-10 border-gray-200 text-gray-700 hover:border-[#234D65] hover:text-[#234D65]"
        >
            {isLoadingDetails ? (
                <span className="inline-flex items-center"><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Ouverture...</span>
            ) : (
                <span className="inline-flex items-center"><FileText className="mr-2 h-4 w-4" /> Fiche d&apos;adhésion</span>
            )}
        </Button>
    )

    const renewButton = (
        <Button onClick={() => setRenewOpen(true)} className="h-10 bg-[#234D65] text-white hover:bg-[#1b3b4d]">
            <UploadCloud className="mr-2 h-4 w-4" />
            {subscriptions && subscriptions.length > 0 ? "Renouveler l'abonnement" : 'Attribuer un abonnement'}
        </Button>
    )

    if (isLoading) {
        return (
            <div className="container mx-auto space-y-6 p-4 lg:p-8">
                <Skeleton className="h-28 w-full rounded-2xl" />
                <Skeleton className="h-16 w-full rounded-xl" />
                {[...Array(2)].map((_, i) => (
                    <Skeleton key={i} className="h-48 w-full rounded-2xl" />
                ))}
            </div>
        )
    }

    const activeCount = subscriptions?.filter(isSubscriptionValid).length ?? 0
    const expiredCount = (subscriptions?.length ?? 0) - activeCount
    const current = subscriptions?.find(isSubscriptionValid)
    const typeLabel = member?.membershipType ? MEMBERSHIP_TYPE_LABELS[member.membershipType] : undefined

    return (
        <>
        <div className="container mx-auto space-y-6 p-4 lg:p-8" data-testid="member-subscriptions-page">
            {/* En-tête : même gabarit que la fiche du membre */}
            <div className="flex flex-col gap-4 rounded-2xl border-0 bg-gradient-to-r from-white to-gray-50/50 p-4 shadow-lg lg:flex-row lg:items-center lg:justify-between lg:p-8">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:gap-6">
                    <Button
                        variant="ghost"
                        onClick={() => backOr(router, routes.admin.membershipDetails(memberId))}
                        className="h-10 self-start rounded-xl border bg-white px-3 shadow-md transition-all duration-300 hover:bg-gray-100 hover:shadow-lg lg:h-12 lg:px-4"
                    >
                        <ArrowLeft className="mr-2 h-4 w-4" />
                        <span className="text-sm lg:text-base">Retour</span>
                    </Button>
                    <div className="space-y-1 lg:space-y-2">
                        <h1 className="bg-gradient-to-r from-[#234D65] to-[#2c5a73] bg-clip-text text-xl font-black leading-tight tracking-tight text-transparent lg:text-3xl">
                            Abonnements du membre
                        </h1>
                        {member && (
                            <div className="flex flex-wrap items-center gap-2 text-sm text-gray-600">
                                <span className="font-medium text-gray-900">{member.firstName} {member.lastName}</span>
                                <Badge variant="outline" className="text-xs">Matricule: {member.matricule}</Badge>
                                {typeLabel && <Badge variant="outline" className="bg-gray-50 text-xs">{typeLabel}</Badge>}
                            </div>
                        )}
                    </div>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    {adhesionFormButton}
                    {renewButton}
                </div>
            </div>

            {subscriptions && subscriptions.length > 0 ? (
                <div className="space-y-4">
                    <StatStrip
                        className="lg:grid-cols-4"
                        stats={[
                            { title: 'Abonnements', value: subscriptions.length },
                            { title: 'En cours', value: activeCount, accent: activeCount > 0 },
                            { title: 'Expirés', value: expiredCount },
                            {
                                title: current ? 'Fin de l’abonnement en cours' : 'Situation',
                                value: current ? formatShortDate(current.dateEnd) : 'Aucun abonnement en cours',
                                danger: !current,
                            },
                        ]}
                    />

                    <div className="space-y-4">
                        {subscriptions.map((subscription, index) => {
                            const active = isSubscriptionValid(subscription)
                            const subscriptionType = MEMBERSHIP_TYPE_LABELS[subscription.type as keyof typeof MEMBERSHIP_TYPE_LABELS] || subscription.type
                            return (
                                <Card
                                    key={subscription.id}
                                    data-testid={`subscription-card-${subscription.id}`}
                                    className="rounded-2xl border border-gray-100 bg-white shadow-sm transition-shadow hover:shadow-md"
                                >
                                    <CardContent className="flex flex-col gap-4 p-4 md:p-5">
                                        <div className="flex items-start gap-3">
                                            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#234D65]">
                                                <CalendarCheck className="h-4 w-4 text-white" />
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <p className="truncate text-sm font-semibold text-gray-900">Abonnement {subscriptionType}</p>
                                                <p className="text-xs text-gray-500">
                                                    Du {formatShortDate(subscription.dateStart)} au {formatShortDate(subscription.dateEnd)}
                                                </p>
                                            </div>
                                            <Badge
                                                variant="outline"
                                                className={active ? 'border-emerald-200 bg-emerald-50 text-[11px] text-emerald-700' : 'border-red-200 bg-red-50 text-[11px] text-red-700'}
                                            >
                                                {active ? 'En cours' : 'Expiré'}
                                            </Badge>
                                        </div>

                                        <div className="flex flex-wrap gap-1.5">
                                            {index === 0 && <Badge variant="outline" className="bg-gray-50 text-[11px] font-normal text-gray-600">Le plus récent</Badge>}
                                            <Badge variant="outline" className="bg-gray-50 text-[11px] font-normal text-gray-600">
                                                <Clock className="mr-1 h-3 w-3" /> {daysRemaining(subscription.dateEnd)}
                                            </Badge>
                                        </div>

                                        <div className="grid grid-cols-2 gap-3 rounded-xl bg-gray-50 p-3 sm:grid-cols-3">
                                            <div>
                                                <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-gray-400">Début</p>
                                                <p className="text-sm font-medium text-gray-700">{formatDate(subscription.dateStart)}</p>
                                            </div>
                                            <div>
                                                <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-gray-400">Fin</p>
                                                <p className="text-sm font-medium text-gray-700">{formatDate(subscription.dateEnd)}</p>
                                            </div>
                                            {subscription.montant != null && (
                                                <div>
                                                    <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-gray-400">Montant</p>
                                                    <p className="text-sm font-bold tabular-nums text-[#234D65]">
                                                        {formatAmount(subscription.montant)} <span className="text-[10px] font-normal text-gray-400">{subscription.currency || 'XOF'}</span>
                                                    </p>
                                                </div>
                                            )}
                                        </div>

                                        <div className="flex flex-wrap gap-2 border-t border-gray-100 pt-3">
                                            <Button
                                              variant="outline"
                                              size="sm"
                                              className="h-9 flex-1 border-gray-200 text-xs text-gray-600 hover:border-[#234D65] hover:text-[#234D65] sm:flex-none"
                                              onClick={() => {
                                                if (subscription.adhesionPdfURL) {
                                                  setPreviewUrl(subscription.adhesionPdfURL)
                                                  setPreviewOpen(true)
                                                } else {
                                                  toast.info("Aucune fiche d'adhésion disponible pour cet abonnement")
                                                }
                                              }}
                                            >
                                                <FileText className="mr-1.5 h-3.5 w-3.5" /> Voir fiche d&apos;adhésion
                                            </Button>
                                            <Button
                                              variant="outline"
                                              size="sm"
                                              className="h-9 flex-1 border-gray-200 text-xs text-gray-600 hover:border-[#234D65] hover:text-[#234D65] sm:flex-none"
                                              onClick={() => setEditingSubscription(subscription)}
                                            >
                                                <Calendar className="mr-1.5 h-3.5 w-3.5" /> Corriger la période
                                            </Button>
                                        </div>
                                    </CardContent>
                                </Card>
                            )
                        })}
                    </div>
                </div>
            ) : (
                <EmptyState
                    icon={Calendar}
                    title="Aucun abonnement trouvé"
                    description="Ce membre n'a pas encore d'abonnement enregistré."
                    action={<div className="flex flex-col gap-2 sm:flex-row sm:justify-center">{adhesionFormButton}{renewButton}</div>}
                />
            )}

            {/* Modal Renouvellement */}
            <Dialog open={renewOpen} onOpenChange={setRenewOpen}>
                <ModalContent size="md">
                    <ModalHeader
                        icon={UploadCloud}
                        title={subscriptions && subscriptions.length > 0 ? "Renouveler l'abonnement" : 'Attribuer un abonnement'}
                        description="Téléversez la fiche d'adhésion (PDF) et renseignez le paiement."
                    />
                    <ModalBody>
                    <div className="space-y-4">
                        <div className="space-y-2">
                            <label className="text-sm font-medium text-gray-700">Fiche d'adhésion (PDF)</label>
                            <Input type="file" accept="application/pdf" onChange={(e) => setPdfFile(e.target.files?.[0] || null)} />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <label className="text-sm font-medium text-gray-700">Date de paiement</label>
                                <Input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} />
                            </div>
                            <div className="space-y-2">
                                <label className="text-sm font-medium text-gray-700">Heure de paiement</label>
                                <Input type="time" value={paymentTime} onChange={(e) => setPaymentTime(e.target.value)} />
                            </div>
                        </div>
                        <div className="space-y-2">
                            <label className="text-sm font-medium text-gray-700">Moyen de paiement</label>
                            <Select value={paymentMode || undefined} onValueChange={(v) => setPaymentMode(v as any)}>
                                <SelectTrigger>
                                    <SelectValue placeholder="Choisir un mode" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="airtel_money">Airtel Money</SelectItem>
                                    <SelectItem value="mobicash">Mobicash</SelectItem>
                                    <SelectItem value="cash">Espèce</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-2">
                            <label className="text-sm font-medium text-gray-700">Frais</label>
                            <Select value={withFees || undefined} onValueChange={(v) => setWithFees(v as any)}>
                                <SelectTrigger>
                                    <SelectValue placeholder="Avec ou sans frais?" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="yes">Avec frais</SelectItem>
                                    <SelectItem value="no">Sans frais</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-2">
                            <label htmlFor="renew-amount" className="text-sm font-medium text-gray-700">Montant (FCFA)</label>
                            <Input id="renew-amount" type="number" value={paymentAmount} onChange={(e) => setPaymentAmount(e.target.value)} placeholder="Ex: 10000" />
                            <p className="text-xs text-gray-500" data-testid="renew-amount-reason">
                                {renewalQuote
                                    ? `Proposé : ${renewalQuote.amountLabel}, ${renewalQuote.participated ? 'don à une œuvre de charité pendant l’abonnement' : 'aucun don à une œuvre de charité pendant l’abonnement'}.`
                                    : quoteError
                                        ? 'Montant proposé indisponible : saisissez-le.'
                                        : 'Calcul du montant proposé…'}
                            </p>
                        </div>
                    </div>
                    </ModalBody>
                    <ModalFooter>
                        <Button variant="outline" onClick={() => setRenewOpen(false)} disabled={isSubmitting}>Annuler</Button>
                        <Button
                            disabled={!pdfFile || !paymentDate || !paymentTime || !paymentMode || !paymentAmount || !member?.id || isSubmitting}
                            onClick={async () => {
                                if (!member) return
                                try {
                                    setIsSubmitting(true)
                                    // L'abonnement court à partir de la date saisie, pas
                                    // de la date du jour : sinon la période choisie par
                                    // l'admin était silencieusement ignorée.
                                    const { start, end } = computeSubscriptionPeriod(paymentDate)
                                    // Construire un nom de fichier: firstname_lastname_YYYY-YYYY.pdf
                                    const safe = (s: string) => (s || '').trim().replace(/\s+/g, '_').replace(/[^\w\-\.]/g, '')
                                    const first = safe((member as any).firstName)
                                    const last = safe((member as any).lastName)
                                    const fileName = `${first}_${last}_${start.getFullYear()}-${end.getFullYear()}.pdf`
                                    const namedPdf = new File([pdfFile!], fileName, { type: pdfFile!.type })
                                    const { url: pdfUrl } = await createFile(namedPdf, member.id, 'membership-adhesion-pdfs')
                                    await createSubscription({
                                        userId: member.id,
                                        dateStart: start,
                                        dateEnd: end,
                                        montant: Number(paymentAmount),
                                        currency: 'XOF',
                                        type: member.membershipType,
                                        createdBy: user?.uid || 'unknown-admin',
                                        isValid: true,
                                        adhesionPdfURL: pdfUrl,
                                    } as any)
                                    // Enregistrer le paiement côté dossier (paymentType Subscription)
                                    if ((member as any)?.dossier) {
                                        const dt = new Date(`${paymentDate}T${paymentTime}:00`)
                                        await updateMembershipPayment((member as any).dossier, {
                                            date: dt,
                                            mode: paymentMode,
                                            amount: Number(paymentAmount),
                                            acceptedBy: user?.uid || 'unknown-admin',
                                            paymentType: 'Subscription',
                                            time: paymentTime,
                                            withFees: withFees === 'yes',
                                        } as any)
                                    }
                                    // Rafraîchir la liste sans rechargement manuel :
                                    // la mutation passe par le db direct, il faut donc
                                    // invalider explicitement la requête React Query.
                                    await queryClient.invalidateQueries({ queryKey: ['member', memberId, 'subscriptions'] })
                                    await queryClient.invalidateQueries({ queryKey: ['member', memberId, 'with-subscription'] })
                                    toast.success("Abonnement enregistré")
                                    setRenewOpen(false)
                                } catch (e: any) {
                                    toast.error('Erreur lors du renouvellement')
                                } finally {
                                    setIsSubmitting(false)
                                }
                            }}
                            className="bg-[#234D65] text-white hover:bg-[#1b3b4d]"
                        >
                            {isSubmitting ? (<span className="inline-flex items-center"><Loader2 className="mr-2 h-4 w-4 animate-spin" />Enregistrement...</span>) : 'Enregistrer'}
                        </Button>
                    </ModalFooter>
                </ModalContent>
            </Dialog>

            {/* Prévisualisation fiche d'adhésion */}
            <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
                <ModalContent size="xl">
                    <ModalHeader icon={FileText} title="Fiche d'adhésion" description="Prévisualisation du PDF" />
                    <ModalBody>
                    <div className="hidden md:block">
                        {previewUrl && (
                          <iframe
                            src={`${previewUrl}#toolbar=1`}
                            className="w-full h-[70dvh] rounded-lg border"
                          />
                        )}
                    </div>
                    <div className="md:hidden space-y-3">
                        <p className="text-sm text-gray-600">La prévisualisation sur mobile peut être limitée.</p>
                        <div className="flex gap-2">
                            <Button onClick={() => { if (previewUrl) window.open(previewUrl, '_blank', 'noopener,noreferrer') }} className="bg-[#234D65] text-white hover:bg-[#1b3b4d]">Ouvrir</Button>
                            {previewUrl && (
                              <Button
                                variant="outline"
                                onClick={() => openDocument({
                                  url: previewUrl,
                                  filename: `fiche_adhesion_${member?.lastName || ''}_${member?.firstName || ''}.pdf`,
                                  title: "Fiche d'adhésion",
                                })}
                              >
                                Télécharger
                              </Button>
                            )}
                        </div>
                    </div>
                    </ModalBody>
                    <ModalFooter>
                        <Button variant="outline" onClick={() => setPreviewOpen(false)}>Fermer</Button>
                    </ModalFooter>
                </ModalContent>
            </Dialog>
        </div>
        {/* Modal fiche d'adhésion */}
        {detailsRequest && (
          <MemberDetailsModal
            isOpen={detailsOpen}
            onClose={() => setDetailsOpen(false)}
            request={detailsRequest}
          />
        )}
        <EditSubscriptionPeriodModal
          isOpen={!!editingSubscription}
          onClose={() => setEditingSubscription(null)}
          subscription={editingSubscription}
          memberId={memberId}
          onUpdated={async () => {
            await queryClient.invalidateQueries({ queryKey: ['member', memberId, 'subscriptions'] })
            await queryClient.invalidateQueries({ queryKey: ['member', memberId, 'with-subscription'] })
          }}
        />
        </>
    )
}

