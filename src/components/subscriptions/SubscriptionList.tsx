"use client"

import dynamic from 'next/dynamic'
const MemberDetailsModal = dynamic(() => import('@/components/memberships/MemberDetailsModal'), { ssr: false })
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { getMembershipRequestById, updateMembershipPayment } from '@/db/membership.db'
import { createSubscription } from '@/db/subscription.db'
import { createFile } from '@/db/upload-image.db'
import { useAuth } from '@/hooks/useAuth'
import { useMemberSubscriptions, useMemberWithSubscription } from '@/hooks/useMembers'
import { useQueryClient } from '@tanstack/react-query'
import type { MembershipRequest, Subscription } from '@/types/types'
import { ArrowLeft, Calendar, Clock, CreditCard, FileText, Loader2, UploadCloud, User } from 'lucide-react'
import { useParams, useRouter } from 'next/navigation'
import React from 'react'
import { toast } from 'sonner'
import { useDocumentViewer } from '@/components/documents/DocumentViewerProvider'
import { computeSubscriptionPeriod } from '@/domains/memberships/utils/subscriptionPeriod'
import { EditSubscriptionPeriodModal } from './EditSubscriptionPeriodModal'

function formatDate(date: Date) {
    try { return new Date(date).toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' }) } catch { return 'Date invalide' }
}
function formatShortDate(date: Date) {
    try { return new Date(date).toLocaleDateString('fr-FR') } catch { return 'Date invalide' }
}
function isSubscriptionValid(sub: Subscription) { return sub.dateEnd > new Date() }
function daysRemaining(endDate: Date) {
    const diff = Math.ceil((endDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    if (diff < 0) return `Expiré depuis ${Math.abs(diff)} j`
    if (diff === 0) return `Expire aujourd'hui`
    return `Expire dans ${diff} j`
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
            className="border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300"
        >
            {isLoadingDetails ? (
                <span className="inline-flex items-center"><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Ouverture...</span>
            ) : (
                <span className="inline-flex items-center"><FileText className="w-4 h-4 mr-2" /> Fiche d&apos;adhésion</span>
            )}
        </Button>
    )

    if (isLoading) {
        return (
            <div className="container mx-auto p-4 lg:p-8">
                <Card className="shadow-2xl border-0">
                    <CardContent className="p-8">
                        <Skeleton className="h-8 w-64 mb-4" />
                        <Skeleton className="h-6 w-40 mb-6" />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            {[...Array(4)].map((_, i) => (
                                <Card key={i} className="p-6"><Skeleton className="h-6 w-48 mb-2" /><Skeleton className="h-4 w-32" /></Card>
                            ))}
                        </div>
                    </CardContent>
                </Card>
            </div>
        )
    }

    return (
        <>
        <div className="container mx-auto p-4 lg:p-8 space-y-6">
            <div className="flex items-center justify-between bg-gradient-to-r from-white to-gray-50/50 p-4 lg:p-6 rounded-2xl shadow-lg border-0">
                <div className="flex items-center gap-3">
                    <Button variant="ghost" onClick={() => router.back()} className="h-10 w-10 rounded-xl bg-white hover:bg-gray-100 shadow-md border-0">
                        <ArrowLeft className="w-4 h-4" />
                    </Button>
                    <div>
                        <h1 className="text-xl lg:text-2xl font-black bg-gradient-to-r from-[#234D65] to-[#2c5a73] bg-clip-text text-transparent">Abonnements du membre</h1>
                        {member && (
                            <p className="text-sm text-gray-600">{member.firstName} {member.lastName} • Matricule: {member.matricule}</p>
                        )}
                    </div>
                </div>
                <div className="hidden sm:block">
                    <div className="h-10 w-10 rounded-full bg-slate-100 flex items-center justify-center">
                        <User className="h-5 w-5 text-slate-600" />
                    </div>
                </div>
            </div>

            {subscriptions && subscriptions.length > 0 ? (
                <div className="space-y-6">
                    {/* Stats simples */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <Card className="p-6 text-center border-0 bg-gradient-to-br from-slate-50 to-slate-100"><div className="text-3xl font-bold text-slate-700 mb-2">{subscriptions.length}</div><p className="text-sm text-slate-600 font-medium">Total abonnements</p></Card>
                        <Card className="p-6 text-center border-0 bg-gradient-to-br from-emerald-50 to-emerald-100"><div className="text-3xl font-bold text-emerald-700 mb-2">{subscriptions.filter(isSubscriptionValid).length}</div><p className="text-sm text-emerald-700 font-medium">Actifs</p></Card>
                        <Card className="p-6 text-center border-0 bg-gradient-to-br from-rose-50 to-rose-100"><div className="text-3xl font-bold text-rose-700 mb-2">{subscriptions.filter(s => !isSubscriptionValid(s)).length}</div><p className="text-sm text-rose-700 font-medium">Expirés</p></Card>
                    </div>

                    {/* Actions: fiche d'adhésion + renouvellement - empilés en mobile, côte à côte en desktop */}
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2">
                        {adhesionFormButton}
                        <Button onClick={() => setRenewOpen(true)} className="bg-[#234D65] hover:bg-[#234D65] text-white">
                            <UploadCloud className="w-4 h-4 mr-2" /> Renouveler l'abonnement
                        </Button>
                    </div>

                    {/* Liste */}
                    <div className="space-y-4">
                        {subscriptions.map((subscription, index) => {
                            const active = isSubscriptionValid(subscription)
  return (
                                <Card key={subscription.id} className={`rounded-2xl bg-white shadow-sm transition-all duration-200 hover:shadow-md ${active ? 'border border-emerald-200' : 'border border-gray-100'}`}>
                                    <CardContent className="p-4 md:p-5">
                                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                                            <div className="flex items-center gap-3">
                                                <div className={`h-3 w-3 rounded-full ${active ? 'bg-emerald-500' : 'bg-gray-300'}`} />
                                                <div>
                                                    <h4 className="text-lg font-semibold text-gray-900">Abonnement {subscription.type}</h4>
                                                    {index === 0 && (<Badge variant="secondary" className="text-xs mt-1">Le plus récent</Badge>)}
                                                </div>
                                            </div>
                                            <span className={`flex items-center gap-1.5 text-xs font-semibold ${active ? 'text-emerald-700' : 'text-rose-700'}`}>
                                                <span className={`h-2 w-2 rounded-full shrink-0 ${active ? 'bg-emerald-500' : 'bg-rose-400'}`} />
                                                {active ? 'Actif' : 'Expiré'}
                                            </span>
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-6">
                                            <div className="flex items-start gap-3"><div className="h-8 w-8 rounded-lg bg-blue-100 flex items-center justify-center flex-shrink-0"><Calendar className="h-4 w-4 text-blue-600" /></div><div className="min-w-0"><p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Date de début</p><p className="font-semibold text-gray-900 truncate">{formatShortDate(subscription.dateStart)}</p></div></div>
                                            <div className="flex items-start gap-3"><div className="h-8 w-8 rounded-lg bg-amber-100 flex items-center justify-center flex-shrink-0"><Calendar className="h-4 w-4 text-amber-600" /></div><div className="min-w-0"><p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Date de fin</p><p className="font-semibold text-gray-900 truncate">{formatShortDate(subscription.dateEnd)}</p></div></div>
                                            {subscription.montant != null && (
                                              <div className="flex items-start gap-3"><div className="h-8 w-8 rounded-lg bg-emerald-100 flex items-center justify-center flex-shrink-0"><CreditCard className="h-4 w-4 text-emerald-600" /></div><div className="min-w-0"><p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Montant</p><p className="font-semibold text-gray-900 truncate">{subscription.montant} {subscription.currency || 'XOF'}</p></div></div>
                                            )}
                                            <div className="flex items-start gap-3"><div className="h-8 w-8 rounded-lg bg-purple-100 flex items-center justify-center flex-shrink-0"><Clock className="h-4 w-4 text-purple-600" /></div><div className="min-w-0"><p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Statut</p><p className={`font-semibold text-sm truncate ${active ? 'text-emerald-600' : 'text-rose-600'}`}>{daysRemaining(subscription.dateEnd)}</p></div></div>
                                        </div>

                                        <div className="flex flex-col sm:flex-row gap-3">
                                            <Button
                                              variant="outline"
                                              className="h-9 text-xs border-gray-200 text-gray-600 hover:border-[#234D65] hover:text-[#234D65]"
                                              onClick={() => {
                                                if (subscription.adhesionPdfURL) {
                                                  setPreviewUrl(subscription.adhesionPdfURL)
                                                  setPreviewOpen(true)
                                                } else {
                                                  toast.info("Aucune fiche d'adhésion disponible pour cet abonnement")
                                                }
                                              }}
                                            >
                                                <FileText className="h-4 w-4 mr-2" /> Voir fiche d'adhésion
                                            </Button>
                                            <Button
                                              variant="outline"
                                              className="h-9 text-xs border-gray-200 text-gray-600 hover:border-[#234D65] hover:text-[#234D65]"
                                              onClick={() => setEditingSubscription(subscription)}
                                            >
                                                <Calendar className="h-4 w-4 mr-2" /> Corriger la période
                                            </Button>
                                        </div>
                                    </CardContent>
                                </Card>
                            )
                        })}
                    </div>
                </div>
            ) : (
                <Card className="border-0 bg-gradient-to-br from-gray-50 to-gray-100 "><CardContent className="text-center py-16 px-6"><div className="mx-auto w-20 h-20 bg-white rounded-full flex items-center justify-center shadow-sm mb-6"><Calendar className="h-10 w-10 text-gray-400" /></div><div className="space-y-4"><div><h3 className="text-xl font-semibold text-gray-900 mb-2">Aucun abonnement trouvé</h3><p className="text-gray-600 max-w-md mx-auto">Ce membre n'a pas encore d'abonnement enregistré.</p></div><div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2">{adhesionFormButton}<Button onClick={() => setRenewOpen(true)} className="bg-[#234D65] hover:bg-[#234D65] text-white"><UploadCloud className="w-4 h-4 mr-2" /> Attribuer un abonnement</Button></div></div></CardContent></Card>
            )}

            {/* Modal Renouvellement */}
            <Dialog open={renewOpen} onOpenChange={setRenewOpen}>
                <DialogContent className="sm:max-w-lg shadow-2xl border-0">
                    <DialogHeader>
                        <DialogTitle className="text-xl font-bold text-gray-900">Renouveler l'abonnement</DialogTitle>
                        <DialogDescription className="text-gray-600">Téléversez la fiche d'adhésion (PDF) et renseignez le paiement</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4 py-2">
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
                            <label className="text-sm font-medium text-gray-700">Montant</label>
                            <Input type="number" value={paymentAmount} onChange={(e) => setPaymentAmount(e.target.value)} placeholder="Ex: 10000" />
                        </div>
                    </div>
                    <DialogFooter>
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
                            className="bg-[#234D65] hover:bg-[#234D65] text-white"
                        >
                            {isSubmitting ? (<span className="inline-flex items-center"><span className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent mr-2"></span>Renouvellement...</span>) : 'Renouveler'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Prévisualisation fiche d'adhésion */}
            <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
                <DialogContent className="sm:max-w-3xl shadow-2xl border-0">
                    <DialogHeader>
                        <DialogTitle className="text-xl font-bold text-gray-900">Fiche d'adhésion</DialogTitle>
                        <DialogDescription className="text-gray-600">Prévisualisation du PDF</DialogDescription>
                    </DialogHeader>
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
                            <Button onClick={() => { if (previewUrl) window.open(previewUrl, '_blank', 'noopener,noreferrer') }} className="bg-[#234D65] hover:bg-[#234D65] text-white">Ouvrir</Button>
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
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setPreviewOpen(false)}>Fermer</Button>
                    </DialogFooter>
                </DialogContent>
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

