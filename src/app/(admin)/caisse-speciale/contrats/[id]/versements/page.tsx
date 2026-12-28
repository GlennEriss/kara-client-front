'use client'

import { formatPaymentMode } from '@/utils/payment-mode'
import { gabonDateISO } from '@/utils/gabon-date'
import { toast } from 'sonner'

import { getCaisseSpecialeRecordedVersements } from '@/utils/versement-history'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { firebaseCollectionNames } from '@/constantes/firebase-collection-names'
import routes from '@/constantes/routes'
import { getAdminById } from '@/db/admin.db'
import { getGroupById } from '@/db/group.db'
import { useCaisseContract, useContractPayments } from '@/domains/financial/caisse-speciale/contrats/hooks'
import { db } from '@/firebase/firestore'
import { useAuth } from '@/hooks/useAuth'
import { useMember } from '@/hooks/useMembers'
import { useQuery } from '@tanstack/react-query'
import { doc, getDoc } from 'firebase/firestore'
import { AlertCircle, AlertTriangle, ArrowLeft, Calendar, CheckCircle, Clock, DollarSign, Download, FileText, TrendingUp, Users } from 'lucide-react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import React from 'react'
import { contractBonusSummary } from '@/services/caisse/contractLabels'
import { useActiveCaisseSettingsByType } from '@/hooks/useCaisseSettings'

// Fonction de traduction des statuts de contrat
const translateContractStatus = (status: string): string => {
  const statusMap: Record<string, string> = {
    'DRAFT': 'En cours',
    'ACTIVE': 'Actif',
    'LATE_NO_PENALTY': 'Retard (J+0..3)',
    'LATE_WITH_PENALTY': 'Retard (J+4..12)',
    'DEFAULTED_AFTER_J12': 'Résilié (>J+12)',
    'EARLY_WITHDRAW_REQUESTED': 'Retrait anticipé demandé',
    'FINAL_REFUND_PENDING': 'Remboursement final en attente',
    'EARLY_REFUND_PENDING': 'Remboursement anticipé en attente',
    'RESCINDED': 'Résilié',
    'CLOSED': 'Clos'
  }
  return statusMap[status] || status
}

// Fonction de traduction des statuts de versement
const translatePaymentStatus = (status: string): string => {
  const statusMap: Record<string, string> = {
    'PAID': 'Payé',
    'PENDING': 'En attente',
    'OVERDUE': 'En retard'
  }
  return statusMap[status] || status
}

export default function ContractPaymentsPage() {
  const params = useParams()
  const contractId = params.id as string
  const { user } = useAuth()

  // Récupérer les données du contrat
  const { data: contract, isLoading: isLoadingContracts, error } = useCaisseContract(contractId)

  // Récupérer les versements du contrat
  const { data: payments = [], isLoading: isLoadingPayments, error: paymentsError } = useContractPayments(contractId)
  const { data: activeSettings, isLoading: isLoadingActiveSettings } = useActiveCaisseSettingsByType(contract?.caisseType as any)
  const bonusSummary = contract ? contractBonusSummary(contract as any, activeSettings as any, payments) : null
  const { data: member } = useMember(contract?.memberId)
  const { data: group } = useQuery({
    queryKey: ['group-identity', contract?.groupeId],
    queryFn: () => getGroupById(contract?.groupeId as string, true),
    enabled: Boolean(contract?.groupeId),
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  })

  // État pour stocker les informations des administrateurs
  const [adminInfos, setAdminInfos] = React.useState<Record<string, { firstName: string; lastName: string }>>({})
  const [loadingAdmins, setLoadingAdmins] = React.useState<Set<string>>(new Set())
  
  // État pour stocker les informations du setting
  const [contractSettings, setContractSettings] = React.useState<any>(null)
  const [loadingSettings, setLoadingSettings] = React.useState(false)

  // Fonction pour récupérer les informations d'un administrateur
  const fetchAdminInfo = React.useCallback(async (adminId: string) => {
    if (adminInfos[adminId] || loadingAdmins.has(adminId)) return

    setLoadingAdmins(prev => new Set(prev).add(adminId))
    
    try {
      // Si c'est l'utilisateur connecté, utiliser ses informations
      if (user?.uid === adminId) {
        setAdminInfos(prev => ({
          ...prev,
          [adminId]: {
            firstName: user.displayName?.split(' ')[0] || 'Utilisateur',
            lastName: user.displayName?.split(' ').slice(1).join(' ') || 'Connecté'
          }
        }))
      } else {
        // Sinon, récupérer les informations depuis la collection admins
        const adminData = await getAdminById(adminId)
        if (adminData) {
          setAdminInfos(prev => ({
            ...prev,
            [adminId]: {
              firstName: adminData.firstName,
              lastName: adminData.lastName
            }
          }))
        }
      }
    } catch (error) {
      console.error('Erreur lors de la récupération de l\'administrateur:', error)
    } finally {
      setLoadingAdmins(prev => {
        const newSet = new Set(prev)
        newSet.delete(adminId)
        return newSet
      })
    }
  }, [adminInfos, loadingAdmins, user])

  // Charger les informations des administrateurs pour tous les versements
  React.useEffect(() => {
    if (!payments.length) return

    const uniqueAdminIds = [...new Set(payments.map(p => p.updatedBy).filter((id): id is string => Boolean(id)))]
    uniqueAdminIds.forEach(adminId => {
      fetchAdminInfo(adminId)
    })
  }, [payments, fetchAdminInfo])

  // Charger les informations du setting du contrat
  React.useEffect(() => {
    const fetchContractSettings = async () => {
      const settingsVersion = (contract as any)?.settingsVersion
      if (!settingsVersion || contractSettings) return
      
      setLoadingSettings(true)
      try {
        const settingsDoc = await getDoc(doc(db, firebaseCollectionNames.caisseSettings, settingsVersion))
        if (settingsDoc.exists()) {
          setContractSettings({ id: settingsDoc.id, ...settingsDoc.data() })
        }
      } catch (error) {
        console.error('Erreur lors de la récupération des paramètres:', error)
      } finally {
        setLoadingSettings(false)
      }
    }

    fetchContractSettings()
  }, [(contract as any)?.settingsVersion, contractSettings])

  // Fonction pour obtenir le nom de l'administrateur
  const getAdminDisplayName = (adminId?: string) => {
    if (!adminId) return 'Non renseigné'
    
    if (loadingAdmins.has(adminId)) {
      return 'Chargement...'
    }
    
    const adminInfo = adminInfos[adminId]
    if (adminInfo) {
      return `${adminInfo.firstName} ${adminInfo.lastName}`
    }
    
    // Si on n'est pas en train de charger mais qu'on n'a pas d'info, on reste sur "Chargement..."
    // pour éviter l'effet de clignotement entre ID et nom
    return 'Chargement...'
  }

  // Fonction pour exporter les versements en Excel
  const exportToExcel = async () => {
    if (!payments.length) return

    // Convertit Date | Timestamp | string en Date valide (contribs = Timestamps bruts).
    const asDate = (v: unknown): Date | null => {
      if (!v) return null
      const d = typeof (v as any)?.toDate === 'function' ? (v as any).toDate() : new Date(v as any)
      return Number.isNaN(d.getTime()) ? null : d
    }

    // Préparer les données pour l'export
    const exportData = payments.map((payment, _index) => {
      const now = new Date()
      const dueDate = asDate(payment.dueAt)

      let status = ''
      if (payment.status === 'PAID') {
        status = 'Payé'
      } else if (dueDate && now > dueDate) {
        status = 'En retard'
      } else {
        status = 'En attente'
      }

      // Contrats LIBRE / paiements importés : paidAt/time/mode vivent dans
      // contribs[] — repli sur la dernière contribution (la plus récente).
      const contribs = Array.isArray(payment.contribs) ? payment.contribs : []
      const lastContrib = contribs.length
        ? contribs.reduce((last: any, c: any) => {
            const paid = asDate(c.paidAt)
            const lastPaid = asDate(last.paidAt)
            return paid && (!lastPaid || paid.getTime() > lastPaid.getTime()) ? c : last
          }, contribs[0])
        : null
      const paidAt = asDate(payment.paidAt) ?? asDate(lastContrib?.paidAt)
      const time = payment.time || lastContrib?.time || ''
      const mode = payment.mode || lastContrib?.mode || ''

      return {
        'N° Échéance': payment.dueMonthIndex,
        'ID Versement': payment.id,
        'Date d\'échéance': dueDate ? dueDate.toLocaleDateString('fr-FR') : 'Non définie',
        'Montant': payment.amount || 0,
        'Statut': status,
        'Date de paiement': paidAt ? paidAt.toLocaleDateString('fr-FR') : '',
        'Heure de paiement': time,
        'Moyen de paiement': formatPaymentMode(mode),
        'Pénalité appliquée': payment.penaltyApplied || 0,
        'Jours de retard': (payment as any).penaltyDays || 0,
        'Traité par': getAdminDisplayName(payment.updatedBy),
        'Nombre de contributions': payment.contribs?.length || 0,
        'Montant accumulé': payment.accumulatedAmount || payment.amount || 0,
        'Montant cible': payment.targetAmount || payment.amount || 0,
        'Preuve de paiement': payment.proofUrl ? 'Oui' : 'Non'
      }
    })

    // Créer le workbook et la feuille
    const XLSX = await import('xlsx')
    const ws = XLSX.utils.json_to_sheet(exportData)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Versements')

    // Définir la largeur des colonnes
    const colWidths = [
      { wch: 12 }, // N° Échéance
      { wch: 25 }, // ID Versement
      { wch: 15 }, // Date d'échéance
      { wch: 12 }, // Montant
      { wch: 12 }, // Statut
      { wch: 15 }, // Date de paiement
      { wch: 15 }, // Heure de paiement
      { wch: 15 }, // Moyen de paiement
      { wch: 18 }, // Pénalité appliquée
      { wch: 15 }, // Jours de retard
      { wch: 20 }, // Traité par
      { wch: 20 }, // Nombre de contributions
      { wch: 18 }, // Montant accumulé
      { wch: 15 }, // Montant cible
      { wch: 18 }  // Preuve de paiement
    ]
    ws['!cols'] = colWidths

    // Générer le nom du fichier avec la date
    const now = new Date()
    const dateStr = gabonDateISO(now)
    const fileName = `versements_contrat_${contractId}_${dateStr}.xlsx`

    // Télécharger le fichier
    XLSX.writeFile(wb, fileName)
  }

  // Exporter PDF d’un seul versement : même design que "Exporter PDF" (2 premières pages + bloc "VERSEMENT i DU date" pour l’échéance)
  const exportSinglePaymentToPDF = async (payment: any) => {
    if (!contract) return
    if (!getCaisseSpecialeRecordedVersements(payment).length) {
      toast.info('Aucun versement enregistré pour cette échéance')
      return
    }
    const { generateSingleVersementPDF } = await import('@/services/caisse/versementPdfExport')
    await generateSingleVersementPDF({
      contract,
      contractId,
      member: member ?? undefined,
      group: group ?? undefined,
      payments,
      payment,
      getAdminDisplayName,
    })
  }

  // Fonction pour exporter les versements en PDF
  const exportToPDF = async () => {
    if (!contract) return
    if (!payments.some((payment) => getCaisseSpecialeRecordedVersements(payment).length > 0)) {
      toast.info('Aucun versement enregistré à exporter')
      return
    }
    const { buildVersementPDFFirstTwoPages, loadLogoDataUrl } = await import('@/services/caisse/versementPdfExport')
    const logoDataUrl = await loadLogoDataUrl()
    const sortedPayments = [...payments].sort((a, b) => a.dueMonthIndex - b.dueMonthIndex)
    const { jsPDF } = await import('jspdf')
    const doc = new jsPDF('l', 'mm', 'a4')
    const { drawPaymentBlock, firstBlockY, drawFooter } = buildVersementPDFFirstTwoPages(doc, {
      contract,
      contractId,
      member,
      group,
      sortedPayments,
      logoDataUrl,
      getAdminDisplayName,
    })

    let blockY = firstBlockY
    sortedPayments.filter((payment) => getCaisseSpecialeRecordedVersements(payment).length > 0).forEach((payment) => {
      blockY = drawPaymentBlock(payment, blockY) + 6
    })
    drawFooter()

    const dateStr = gabonDateISO()
    doc.save(`historique_versement_caisse_speciale_${contractId}_${dateStr}.pdf`)
  }

  if (isLoadingContracts || isLoadingPayments) {
    return (
      <div className="p-6 space-y-6">
        <div className="space-y-2">
          <Skeleton className="h-9 w-64" />
          <Skeleton className="h-5 w-96" />
        </div>
        <Card>
          <CardHeader>
            <Skeleton className="h-7 w-48" />
          </CardHeader>
          <CardContent className="space-y-4">
            {[...Array(3)].map((_, i) => (
              <Skeleton key={i} className="h-20 w-full" />
            ))}
          </CardContent>
        </Card>
      </div>
    )
  }

  if (error || paymentsError) {
    return (
      <div className="p-6 space-y-6">
        <div className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">Historique des Versements</h1>
          <p className="text-muted-foreground">
            Erreur lors du chargement des données
          </p>
        </div>
        <Alert className="border-0 bg-gradient-to-r from-red-50 to-rose-50 shadow-lg">
          <AlertCircle className="h-5 w-5 text-red-600" />
          <AlertDescription className="text-red-700 font-medium">
            Une erreur est survenue lors du chargement des données : {String((error as any)?.message || error || paymentsError)}
          </AlertDescription>
        </Alert>
      </div>
    )
  }

  if (!contract) {
    return (
      <div className="p-6 space-y-6">
        <div className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">Historique des Versements</h1>
          <p className="text-muted-foreground">
            Contrat introuvable
          </p>
        </div>
        <Alert className="border-0 bg-gradient-to-r from-yellow-50 to-amber-50 shadow-lg">
          <AlertCircle className="h-5 w-5 text-yellow-600" />
          <AlertDescription className="text-yellow-700 font-medium">
            Le contrat avec l'ID {contractId} n'a pas été trouvé.
          </AlertDescription>
        </Alert>
      </div>
    )
  }

  return (
    <div className="p-4 sm:p-6 space-y-6 overflow-x-hidden">
      {/* En-tête avec bouton retour */}
      <div className="space-y-2">
        <div className="flex items-center gap-4 flex-wrap">
          <Link
            href={routes.admin.caisseSpecialeContractDetails(contractId)}
            className="flex items-center gap-2 text-blue-600 hover:text-blue-800 transition-colors"
          >
            <ArrowLeft className="h-5 w-5" />
            Retour au contrat
          </Link>
          <Link
            href={routes.admin.caisseSpecialeContractRefunds(contractId)}
            className="flex items-center gap-2 text-orange-600 hover:text-orange-800 transition-colors"
          >
            Remboursements &amp; Déclarations →
          </Link>
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Historique des Versements</h1>
        <p className="text-muted-foreground break-words">
          Versements du contrat <span className="font-mono text-sm break-all">#{contract.id}</span>
        </p>
      </div>

      {/* Informations du contrat */}
      <Card>
        <CardHeader>
          <CardTitle className="text-xl font-bold text-gray-900 flex items-center gap-2">
            <FileText className="h-5 w-5" />
            Informations du contrat
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <p className="text-sm font-medium text-gray-600">Statut</p>
                             <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                 contract.status === 'ACTIVE' ? 'bg-green-100 text-green-800' :
                 contract.status === 'DRAFT' ? 'bg-yellow-100 text-yellow-800' :
                 contract.status === 'CLOSED' ? 'bg-gray-100 text-gray-800' :
                 'bg-red-100 text-red-800'
               }`}>
                 {translateContractStatus(contract.status)}
               </span>
            </div>
            <div>
              <p className="text-sm font-medium text-gray-600">Type</p>
              <p className="text-base text-gray-900">{contract.contractType}</p>
            </div>
            <div>
              <p className="text-sm font-medium text-gray-600">Montant mensuel</p>
              <p className="text-base text-gray-900">
                {['LIBRE', 'LIBRE_CHARITABLE', 'JOURNALIERE', 'JOURNALIERE_CHARITABLE'].includes(contract.caisseType)
                  ? 'Libre'
                  : `${contract.monthlyAmount?.toLocaleString('fr-FR') ?? 0} FCFA`}
              </p>
            </div>
            <div>
              <p className="text-sm font-medium text-gray-600">Durée</p>
              <p className="text-base text-gray-900">{contract.monthsPlanned} mois</p>
            </div>
            <div>
              <p className="text-sm font-medium text-gray-600">Montant nominal payé</p>
              <p className="text-base text-gray-900">{contract.nominalPaid?.toLocaleString('fr-FR')} FCFA</p>
            </div>
            <div>
              <p className="text-sm font-medium text-gray-600">Prochaine échéance</p>
              <p className="text-base text-gray-900">
                {contract.nextDueAt ? new Date(contract.nextDueAt).toLocaleDateString('fr-FR') : 'Non définie'}
              </p>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50 p-4">
            <p className="text-sm font-medium text-blue-900">Bonus global du contrat à ce jour</p>
            <p className="mt-1 text-xl font-bold text-blue-900">
              {isLoadingPayments || isLoadingActiveSettings ? 'Chargement…' : `${(bonusSummary?.amount || 0).toLocaleString('fr-FR')} FCFA`}
            </p>
            {!isLoadingPayments && !isLoadingActiveSettings && <p className="mt-1 text-xs text-blue-800">{bonusSummary?.subtitle}</p>}
            <p className="mt-2 text-xs text-blue-800">Le taux retenu s’applique au total versé. Les pénalités sont déduites du bonus.</p>
          </div>

          {/* Informations sur le barème enregistré au contrat */}
          {contractSettings && !loadingSettings && (
            <div className="mt-4 pt-4 border-t border-gray-200">
              <h4 className="text-sm font-semibold text-gray-700 mb-3">Barème enregistré au contrat (historique)</h4>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Bonus */}
                <div className="bg-blue-50 p-3 rounded-lg">
                  <div className="flex items-center gap-2 mb-2">
                    <TrendingUp className="h-4 w-4 text-blue-600" />
                    <p className="text-sm font-medium text-blue-900">Bonus par mois</p>
                  </div>
                  <div className="space-y-1 text-xs text-blue-800">
                    <p>• Mois 1-3: <span className="font-semibold">0%</span></p>
                    {contractSettings.bonusTable && Object.keys(contractSettings.bonusTable).sort((a, b) => Number(a.replace(/\D/g, '')) - Number(b.replace(/\D/g, ''))).map((key: string) => {
                      const monthNum = key.replace('M', '')
                      return (
                        <p key={key}>• Mois {monthNum}: <span className="font-semibold">{contractSettings.bonusTable[key]}%</span></p>
                      )
                    })}
                  </div>
                </div>

                {/* Pénalités */}
                <div className="bg-red-50 p-3 rounded-lg">
                  <div className="flex items-center gap-2 mb-2">
                    <AlertTriangle className="h-4 w-4 text-red-600" />
                    <p className="text-sm font-medium text-red-900">Pénalités de retard</p>
                  </div>
                  <div className="space-y-1 text-xs text-red-800">
                    <p>• Jours 1-3: <span className="font-semibold">0%</span></p>
                    {contractSettings.penaltyRules?.day4To12?.perDay !== undefined && (
                      <p>• Jours 4-12: <span className="font-semibold">{contractSettings.penaltyRules.day4To12.perDay}% par jour</span></p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {loadingSettings && (
            <div className="mt-4 pt-4 border-t border-gray-200">
              <p className="text-sm text-gray-500 animate-pulse">Chargement des paramètres...</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Historique des versements */}
      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <CardTitle className="text-lg sm:text-xl font-bold text-gray-900 flex items-center gap-2">
              <DollarSign className="h-5 w-5" />
              Historique des versements
              <span className="text-sm font-normal text-gray-500">
                ({payments.filter((p) => p.status === 'PAID').length} payée{payments.filter((p) => p.status === 'PAID').length > 1 ? 's' : ''} sur {payments.length} échéance{payments.length > 1 ? 's' : ''})
              </span>
            </CardTitle>
            {payments.length > 0 && (
              <div className="flex items-center gap-2">
                <Button
                  onClick={exportToPDF}
                  variant="outline"
                  size="sm"
                  className="flex items-center justify-center gap-1.5 sm:gap-2 border-red-300 text-red-700 hover:bg-red-50 h-9 px-2 sm:px-3 text-xs sm:text-sm"
                >
                  <FileText className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  <span className="hidden sm:inline">Exporter PDF</span>
                  <span className="sm:hidden">PDF</span>
                </Button>
                <Button
                  onClick={exportToExcel}
                  variant="outline"
                  size="sm"
                  className="flex items-center justify-center gap-1.5 sm:gap-2 border-green-300 text-green-700 hover:bg-green-50 h-9 px-2 sm:px-3 text-xs sm:text-sm"
                >
                  <Download className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  <span className="hidden sm:inline">Exporter Excel</span>
                  <span className="sm:hidden">Excel</span>
                </Button>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {payments.length > 0 ? (
            <div className="space-y-4">
              {payments.map((payment) => {
                // Calculer le statut réel basé sur la date actuelle
                const now = new Date()
                const dueDate = payment.dueAt ? new Date(payment.dueAt) : null
                
                let statusLabel = ''
                let statusColor = ''
                let statusIcon = null
                
                if (payment.status === 'PAID') {
                  statusLabel = translatePaymentStatus('PAID')
                  statusColor = 'bg-green-100 text-green-800'
                  statusIcon = <CheckCircle className="h-4 w-4 text-green-600" />
                } else if (dueDate) {
                  // Si la date d'échéance est passée et pas payé = en retard
                  if (now > dueDate) {
                    statusLabel = 'En retard'
                    statusColor = 'bg-red-100 text-red-800'
                    statusIcon = <AlertTriangle className="h-4 w-4 text-red-600" />
                  } else {
                    // Si la date d'échéance n'est pas encore arrivée = en attente
                    statusLabel = 'En attente'
                    statusColor = 'bg-yellow-100 text-yellow-800'
                    statusIcon = <Clock className="h-4 w-4 text-yellow-600" />
                  }
                } else {
                  // Pas de date d'échéance = en attente
                  statusLabel = 'En attente'
                  statusColor = 'bg-yellow-100 text-yellow-800'
                  statusIcon = <Clock className="h-4 w-4 text-yellow-600" />
                }
                
                return (
                <div key={payment.id} className="border rounded-lg p-4 hover:shadow-md transition-shadow">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-3">
                    <div className="flex-1 min-w-0">
                      <h3 className="font-semibold text-sm sm:text-base text-gray-900 break-words">
                        Versement <span className="font-mono text-xs break-all">#{payment.id}</span> - Mois {payment.dueMonthIndex + 1}
                      </h3>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        onClick={() => exportSinglePaymentToPDF(payment)}
                        variant="outline"
                        size="sm"
                        className="flex items-center gap-1 border-blue-300 text-blue-700 hover:bg-blue-50 h-8 px-2"
                      >
                        <Download className="h-3 w-3" />
                        <span className="hidden sm:inline">PDF</span>
                      </Button>
                      <span className={`px-2 py-1 rounded-full text-xs font-medium whitespace-nowrap ${statusColor}`}>
                        {statusLabel}
                      </span>
                      {statusIcon}
                    </div>
                  </div>
                  
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                    <div className="flex items-center gap-2">
                      <Calendar className="h-4 w-4 text-gray-500" />
                      <span className="text-gray-600">Échéance:</span>
                      <span className="font-medium">
                        {payment.dueAt ? new Date(payment.dueAt).toLocaleDateString('fr-FR') : 'Non définie'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-gray-600">Montant:</span>
                      <span className="font-medium">{payment.amount?.toLocaleString('fr-FR')} FCFA</span>
                    </div>
                  </div>

                  {/* Le bonus est global ; seules les pénalités portent sur un versement. */}
                  <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
                    {/* Pénalités */}
                    <div className="flex items-center gap-2 text-sm">
                      <AlertTriangle className="h-4 w-4 text-red-600" />
                      <span className="text-gray-600">Pénalité:</span>
                      {(() => {
                        const penaltyApplied = (payment as any).penaltyApplied
                        const penaltyDays = (payment as any).penaltyDays
                        
                        if (penaltyApplied && penaltyApplied > 0) {
                          return (
                            <div className="flex flex-col gap-1">
                            <span className="font-medium text-red-700">
                              {penaltyApplied.toLocaleString('fr-FR')} FCFA
                              {contractSettings?.penaltyRules?.day4To12?.perDay && (
                                <span className="ml-1 text-xs">({contractSettings.penaltyRules.day4To12.perDay}%/jour)</span>
                              )}
                            </span>
                              {penaltyDays && penaltyDays > 0 && (
                                <span className="text-xs text-red-600">
                                  {penaltyDays} jour{penaltyDays > 1 ? 's' : ''} de retard
                                </span>
                              )}
                            </div>
                          )
                        } else if (penaltyDays && penaltyDays > 0 && penaltyDays <= 3) {
                          // Période de tolérance : retard mais pas de pénalité
                          return (
                            <div className="flex flex-col gap-1">
                              <span className="font-medium text-orange-700">Tolérance</span>
                              <span className="text-xs text-orange-600">
                                {penaltyDays} jour{penaltyDays > 1 ? 's' : ''} de retard
                              </span>
                            </div>
                          )
                        } else {
                          return <span className="font-medium text-gray-500">Non</span>
                        }
                      })()}
                    </div>
                  </div>

                  {payment.paidAt && (
                    <div className="mt-3 pt-3 border-t border-gray-100">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                        <div className="flex items-center gap-2 text-green-700">
                          <CheckCircle className="h-4 w-4" />
                          <span>Payé le {new Date(payment.paidAt).toLocaleDateString('fr-FR')}</span>
                        </div>
                        {payment.time && (
                          <div className="flex items-center gap-2 text-green-700">
                            <Clock className="h-4 w-4" />
                            <span>Heure: {payment.time}</span>
                          </div>
                        )}
                        {payment.mode && (
                          <div className="flex items-center gap-2 text-green-700">
                            <DollarSign className="h-4 w-4" />
                            <span>Mode : {formatPaymentMode(payment.mode, payment as any)}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {payment.updatedBy && (
                    <div className="mt-3 pt-3 border-t border-gray-100">
                      <div className="flex items-center gap-2 text-sm text-gray-600">
                        <Users className="h-4 w-4" />
                        <span>Traité par:</span>
                        <span className={`font-medium ${loadingAdmins.has(payment.updatedBy) ? 'animate-pulse' : ''}`}>
                          {getAdminDisplayName(payment.updatedBy)}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Contributions de groupe */}
                  {(payment as any).groupContributions && (payment as any).groupContributions.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-gray-100">
                      <div className="mb-2">
                        <h4 className="text-sm font-medium text-gray-700">Contributions de groupe ({(payment as any).groupContributions.length}):</h4>
                      </div>
                      <div className="space-y-3">
                        {(payment as any).groupContributions.map((contrib: any, _index: number) => (
                          <div key={_index} className="bg-gray-50 p-3 rounded-lg">
                            <div className="flex items-center justify-between mb-2">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-medium text-gray-900">
                                  {contrib.memberFirstName} {contrib.memberLastName}
                                </span>
                                <span className="text-xs text-gray-500">({contrib.memberMatricule})</span>
                              </div>
                            </div>
                            
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-gray-600">
                              <div className="flex items-center gap-2">
                                <DollarSign className="h-3 w-3" />
                                <span>Montant: {contrib.amount?.toLocaleString('fr-FR')} FCFA</span>
                              </div>
                              
                              {contrib.createdAt && (
                                <div className="flex items-center gap-2">
                                  <Calendar className="h-3 w-3" />
                                  <span>Versé le {(() => {
                                    try {
                                      const createdAtAny = contrib.createdAt as any
                                      const date = createdAtAny?.toDate ? createdAtAny.toDate() : new Date(contrib.createdAt)
                                      return date.toLocaleDateString('fr-FR')
                                    } catch (error) {
                                      return 'Date invalide'
                                    }
                                  })()}</span>
                                </div>
                              )}
                              
                              {contrib.time && (
                                <div className="flex items-center gap-2">
                                  <Clock className="h-3 w-3" />
                                  <span>Heure: {contrib.time}</span>
                                </div>
                              )}
                              
                              {contrib.mode && (
                                <div className="flex items-center gap-2">
                                  <span>Mode : {formatPaymentMode(contrib.mode, contrib as any)}</span>
                                </div>
                              )}

                              {/* Pénalités pour cette contribution de groupe */}
                              {(contrib.penalty !== undefined && 
                                contrib.penalty !== null && 
                                Number(contrib.penalty) > 0) && (
                                <div className="flex items-center gap-2 text-red-600">
                                  <AlertTriangle className="h-3 w-3" />
                                  <span>Pénalité: {Number(contrib.penalty).toLocaleString('fr-FR')} FCFA</span>
                                </div>
                              )}

                              {(contrib.penaltyDays !== undefined && 
                                contrib.penaltyDays !== null && 
                                Number(contrib.penaltyDays) > 0) && (
                                <div className="flex items-center gap-2">
                                  <Clock className="h-3 w-3 text-gray-500" />
                                  <span className={
                                    Number(contrib.penaltyDays) <= 3 
                                      ? 'text-orange-600' 
                                      : 'text-red-600'
                                  }>
                                    Retard: {Number(contrib.penaltyDays)} jour{Number(contrib.penaltyDays) > 1 ? 's' : ''}
                                    {Number(contrib.penaltyDays) <= 3 && ' (tolérance)'}
                                  </span>
                                </div>
                              )}
                            </div>
                            
                            {contrib.proofUrl && (
                              <div className="mt-2 pt-2 border-t border-gray-200">
                                <a 
                                  href={contrib.proofUrl} 
                                  target="_blank" 
                                  rel="noopener noreferrer"
                                  className="text-xs text-blue-600 hover:text-blue-800 underline"
                                >
                                  Voir la preuve de paiement
                                </a>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Contributions individuelles */}
                  {payment.contribs && payment.contribs.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-gray-100">
                      <div className="mb-2">
                        <h4 className="text-sm font-medium text-gray-700">Détail des contributions:</h4>
                      </div>
                      <div className="space-y-3">
                        {payment.contribs.map((contrib, _index) => (
                          <div key={_index} className="bg-gray-50 p-3 rounded-lg">
                            <div className="flex items-center justify-between mb-2">
                              <span className="text-sm font-medium text-gray-900">Membre {contrib.memberId}</span>
                              <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                                contrib.paidAt ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800'
                              }`}>
                                {contrib.paidAt ? 'Payé' : 'En attente'}
                              </span>
                            </div>
                            
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-gray-600">
                              <div className="flex items-center gap-2">
                                <DollarSign className="h-3 w-3" />
                                <span>Montant: {contrib.amount?.toLocaleString('fr-FR')} FCFA</span>
                              </div>
                              
                              {contrib.paidAt && (
                                <div className="flex items-center gap-2">
                                  <Calendar className="h-3 w-3" />
                                  <span>Payé le {(() => {
                                    try {
                                      // Gérer les Timestamps Firestore
                                      const paidAtAny = contrib.paidAt as any
                                      const date = paidAtAny?.toDate ? paidAtAny.toDate() : new Date(contrib.paidAt)
                                      return date.toLocaleDateString('fr-FR')
                                    } catch (error) {
                                      return 'Date invalide'
                                    }
                                  })()}</span>
                                </div>
                              )}
                              
                              {contrib.time && (
                                <div className="flex items-center gap-2">
                                  <Clock className="h-3 w-3" />
                                  <span>Heure: {contrib.time}</span>
                                </div>
                              )}
                              
                              {contrib.mode && (
                                <div className="flex items-center gap-2">
                                  <span>Mode : {formatPaymentMode(contrib.mode, contrib as any)}</span>
                                </div>
                              )}

                              {/* Affichage des pénalités pour cette contribution */}
                              {((contrib as any).penalty !== undefined && 
                                (contrib as any).penalty !== null && 
                                Number((contrib as any).penalty) > 0) && (
                                <div className="flex items-center gap-2 text-red-600">
                                  <AlertTriangle className="h-3 w-3" />
                                  <span>Pénalité: {Number((contrib as any).penalty).toLocaleString('fr-FR')} FCFA</span>
                                </div>
                              )}
                              {((contrib as any).penaltyDays !== undefined && 
                                (contrib as any).penaltyDays !== null && 
                                Number((contrib as any).penaltyDays) > 0) && (
                                <div className="flex items-center gap-2">
                                  <Clock className="h-3 w-3 text-gray-500" />
                                  <span className={
                                    Number((contrib as any).penaltyDays) <= 3 
                                      ? 'text-orange-600' 
                                      : 'text-red-600'
                                  }>
                                    Retard: {Number((contrib as any).penaltyDays)} jour{Number((contrib as any).penaltyDays) > 1 ? 's' : ''}
                                    {Number((contrib as any).penaltyDays) <= 3 && ' (tolérance)'}
                                  </span>
                                </div>
                              )}
                            </div>
                            
                            {contrib.proofUrl && (
                              <div className="mt-2 pt-2 border-t border-gray-200">
                                <a 
                                  href={contrib.proofUrl} 
                                  target="_blank" 
                                  rel="noopener noreferrer"
                                  className="text-xs text-blue-600 hover:text-blue-800 underline"
                                >
                                  Voir la preuve de paiement
                                </a>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                 </div>
               )
               })}
             </div>
          ) : (
            <Alert className="border-0 bg-gradient-to-r from-blue-50 to-indigo-50 shadow-lg">
              <AlertCircle className="h-5 w-5 text-blue-600" />
              <AlertDescription className="text-blue-700 font-medium">
                Aucun versement trouvé pour ce contrat.
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
