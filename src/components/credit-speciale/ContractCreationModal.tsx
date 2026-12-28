'use client'

import { gabonDateISO } from '@/utils/gabon-date'
import EmergencyContactMemberSelector from '@/components/shared/EmergencyContactMemberSelector'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog } from '@/components/ui/dialog'
import { ModalBody, ModalContent, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import SelectApp from '@/components/forms/SelectApp'
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table'
import routes from '@/constantes/routes'
import { useCreditContractMutations } from '@/hooks/useCreditSpeciale'
import { EmergencyContact, emergencyContactErrors } from '@/schemas/emergency-contact.schema'
import type { CreditDemand, CustomSimulation, StandardSimulation, PaymentMode } from '@/types/types'
import {
    ArrowLeft,
    ArrowRight,
    CheckCircle,
    DollarSign,
    FileText,
    Loader2,
    Percent,
    User,
    Users
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { PAYMENT_MODE_LABELS } from '@/constantes/membership-requests'
import { toast } from 'sonner'
import { addContractMonths } from '@/utils/contract-months'
import { getDefaultGuarantorRate, isUnknownGuarantor } from '@/utils/guarantor-commission'
import ShopPurchaseDemandSummary from './ShopPurchaseDemandSummary'
import { clampShopCreditInstallments, computeWeeklyCreditTotals, formatCreditDuration, splitFlatInstallments } from '@/utils/credit-weekly'

interface ContractCreationModalProps {
  isOpen: boolean
  onClose: () => void
  demand: CreditDemand
  simulation: StandardSimulation | CustomSimulation
  contractListPath?: string
}

type Step = 'summary' | 'guarantor' | 'emergency' | 'payment' | 'confirm'

// Fonction d'arrondi personnalisée
const customRound = (num: number): number => {
  const decimalPart = num - Math.floor(num)
  if (decimalPart >= 0.5) {
    return Math.ceil(num)
  } else {
    return Math.floor(num)
  }
}

const toDateInputValue = (value?: Date | string | null) => {
  if (!value) return ''
  const dateValue = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(dateValue.getTime())) return ''
  return gabonDateISO(dateValue)
}

const toDisplayDateString = (value?: string | Date | null) => {
  if (!value) return ''
  const dateValue = typeof value === 'string' ? new Date(value) : value
  if (!(dateValue instanceof Date) || Number.isNaN(dateValue.getTime())) return ''
  return dateValue.toLocaleDateString('fr-FR')
}

const PAYMENT_METHOD_OPTIONS: Array<{ value: PaymentMode; label: string }> = [
  { value: 'airtel_money', label: PAYMENT_MODE_LABELS.airtel_money },
  { value: 'mobicash', label: PAYMENT_MODE_LABELS.mobicash },
  { value: 'cash', label: PAYMENT_MODE_LABELS.cash },
  { value: 'bank_transfer', label: PAYMENT_MODE_LABELS.bank_transfer },
  { value: 'other', label: PAYMENT_MODE_LABELS.other },
]

const MOBILE_MONEY_MODES: PaymentMode[] = ['airtel_money', 'mobicash']

const STEP_LABELS: Record<Step, string> = {
  summary: 'Récapitulatif',
  guarantor: 'Rémunération parrain',
  emergency: 'Contact d\'urgence',
  payment: 'Moyen de paiement',
  confirm: 'Confirmation finale',
}

export default function ContractCreationModal({
  isOpen,
  onClose,
  demand,
  simulation,
  contractListPath,
}: ContractCreationModalProps) {
  const router = useRouter()
  const { createFromDemand } = useCreditContractMutations()
  const isSimpleCredit = demand.creditType === 'FIXE' || demand.creditType === 'AIDE'
  const resolvedContractListPath = contractListPath
    || (
      demand.creditType === 'FIXE'
        ? routes.admin.creditFixeContrats
        : demand.creditType === 'AIDE'
          ? routes.admin.creditAideContrats
          : routes.admin.creditSpecialeContrats
    )
  const creditTypeLabel = demand.creditType === 'FIXE'
    ? 'fixe'
    : demand.creditType === 'AIDE'
      ? 'aide'
      : 'spéciale'
  
  const [currentStep, setCurrentStep] = useState<Step>('summary')
  const simulationDurationUnit = 'durationUnit' in simulation ? simulation.durationUnit : undefined
  const isWeeklySimulation = simulationDurationUnit === 'WEEKS'
  const [emergencyContact, setEmergencyContact] = useState<Partial<EmergencyContact>>({})
  const [isSubmitting, setIsSubmitting] = useState(false)
  // Par défaut 2 % (jusqu'à 5 %), 0 % si le garant est inconnu.
  const [guarantorRemunerationPercentage, setGuarantorRemunerationPercentage] = useState<number>(() => getDefaultGuarantorRate(demand))
  const [paymentMode, setPaymentMode] = useState<PaymentMode | ''>('')
  const [paymentWithFees, setPaymentWithFees] = useState<boolean | undefined>(undefined)
  const [paymentLocation, setPaymentLocation] = useState('')
  const [paymentMethodOther, setPaymentMethodOther] = useState('')
  const [disbursementDate, setDisbursementDate] = useState(() => toDateInputValue(demand.approvedAt ?? demand.updatedAt))
  const dialogContentRef = useRef<HTMLDivElement | null>(null)

  // Déterminer si le garant est un membre (et donc peut recevoir une rémunération)
  const hasGuarantor = !!demand.guarantorId
  const guarantorIsMember = hasGuarantor && !isUnknownGuarantor(demand) && demand.guarantorIsMember && demand.creditType === 'SPECIALE'

  // Calcul des étapes selon le contexte
  const isMobileMoneyMode = paymentMode ? MOBILE_MONEY_MODES.includes(paymentMode) : false

  // Reprise d'un crédit aide transformé : aucun argent remis, pas d'étape de décaissement.
  const isTakeover = !!demand.takeover
  const steps = useMemo(() => {
    const baseSteps: Step[] = ['summary']
    if (guarantorIsMember) {
      baseSteps.push('guarantor')
    }
    baseSteps.push('emergency', ...(isTakeover ? [] : ['payment' as Step]), 'confirm')
    return baseSteps
  }, [guarantorIsMember, isTakeover])

  const currentStepIndex = steps.indexOf(currentStep)
  const _isLastStep = currentStepIndex === steps.length - 1
  const isFirstStep = currentStepIndex === 0

  // Réinitialiser les étapes quand le modal s'ouvre
  useEffect(() => {
    if (isOpen) {
      setCurrentStep('summary')
      setEmergencyContact({})
      setGuarantorRemunerationPercentage(getDefaultGuarantorRate({ guarantorId: demand.guarantorId }))
      setPaymentMode('')
      setPaymentWithFees(undefined)
      setPaymentLocation('')
      setPaymentMethodOther('')
      setDisbursementDate(toDateInputValue(demand.approvedAt ?? demand.updatedAt))
    }
  }, [isOpen, demand.approvedAt, demand.updatedAt, demand.guarantorId])

  useEffect(() => {
    if (!isMobileMoneyMode) {
      setPaymentWithFees(undefined)
    }
  }, [isMobileMoneyMode])

  useEffect(() => {
    if (paymentMode !== 'other') {
      setPaymentMethodOther('')
    }
  }, [paymentMode])

  // Calculer l'échéancier pour l'affichage
  const schedule = useMemo(() => {
    const result = simulation
    const firstDate = new Date(result.firstPaymentDate)
    const isCustom = 'monthlyPayments' in result && result.monthlyPayments?.length > 0

    // Crédit en semaines : une seule échéance, capital + intérêts appliqués une fois.
    if ('durationUnit' in result && result.durationUnit === 'WEEKS') {
      const { interest, totalAmount } = computeWeeklyCreditTotals(result.amount, result.interestRate)
      return [{ month: 1, date: firstDate, payment: totalAmount, interest, remaining: 0 }]
    }

    // Achat en boutique : intérêts une fois, 2 ou 3 mensualités égales.
    if (demand.shopPurchase && demand.creditType === 'SPECIALE') {
      const months = clampShopCreditInstallments(result.duration)
      const { interest, totalAmount } = computeWeeklyCreditTotals(result.amount, result.interestRate)
      const payments = splitFlatInstallments(totalAmount, months)
      const interests = splitFlatInstallments(interest, months)
      let remaining = totalAmount
      return payments.map((payment, index) => {
        remaining = Math.max(0, remaining - payment)
        return { month: index + 1, date: addContractMonths(firstDate, index), payment, interest: interests[index], remaining }
      })
    }

    const items: Array<{
      month: number
      date: Date
      payment: number
      interest: number
      remaining: number
    }> = []

    // Crédit fixe : intérêt unique (pas d'intérêt mensuel composé)
    if (isSimpleCredit) {
      const totalAmount = customRound(result.totalAmount)
      let cumulativePaid = 0

      if (isCustom) {
        for (let i = 0; i < result.duration; i++) {
          const monthNum = i + 1
          const date = addContractMonths(firstDate, i)

          const planned = result.monthlyPayments.find((p) => p.month === monthNum) ?? result.monthlyPayments[i]
          const payment = Math.max(0, customRound(planned?.amount ?? 0))
          cumulativePaid += payment

          items.push({
            month: monthNum,
            date,
            payment,
            interest: 0,
            remaining: Math.max(0, customRound(totalAmount - cumulativePaid)),
          })
        }

        return items
      }

      const duration = Math.max(1, result.duration)
      const baseMonthlyPayment = Math.floor(totalAmount / duration)

      for (let i = 0; i < duration; i++) {
        const monthNum = i + 1
        const date = addContractMonths(firstDate, i)

        const isLastMonth = monthNum === duration
        const payment = isLastMonth
          ? Math.max(0, totalAmount - cumulativePaid)
          : baseMonthlyPayment
        cumulativePaid += payment

        items.push({
          month: monthNum,
          date,
          payment: customRound(payment),
          interest: 0,
          remaining: Math.max(0, customRound(totalAmount - cumulativePaid)),
        })
      }

      return items
    }

    // Crédit spéciale / aide : intérêts mensuels composés selon la logique historique
    const monthlyRate = result.interestRate / 100
    let remaining = result.amount

    for (let i = 0; i < result.duration; i++) {
      if (remaining <= 0) break

      const date = addContractMonths(firstDate, i)
      const monthNum = i + 1

      const interest = remaining * monthlyRate
      const balanceWithInterest = remaining + interest

      let payment: number
      if (isCustom) {
        const planned = result.monthlyPayments.find((p) => p.month === monthNum) ?? result.monthlyPayments[i]
        payment = planned?.amount ?? 0
        if (payment >= balanceWithInterest) {
          payment = balanceWithInterest
          remaining = 0
        } else {
          remaining = Math.max(0, customRound(balanceWithInterest - payment))
        }
      } else {
        const monthlyPayment = 'monthlyPayment' in result ? result.monthlyPayment : 0
        if (monthlyPayment > balanceWithInterest) {
          payment = balanceWithInterest
          remaining = 0
        } else if (remaining < monthlyPayment) {
          payment = remaining
          remaining = 0
        } else {
          payment = monthlyPayment
          remaining = Math.max(0, balanceWithInterest - payment)
        }
      }

      items.push({
        month: monthNum,
        date,
        payment: customRound(payment),
        interest: customRound(interest),
        remaining: customRound(remaining),
      })
    }

    return items
  }, [simulation, isSimpleCredit])

  // Calculer l'échéancier référence (pour crédit spéciale uniquement, 7 mois)
  const referenceSchedule = useMemo(() => {
    if (demand.creditType !== 'SPECIALE' || isWeeklySimulation) return []
    
    const result = simulation
    const monthlyRate = result.interestRate / 100
    const firstDate = new Date(result.firstPaymentDate)
    
    // Calculer le montant global avec intérêts composés sur exactement 7 mois
    let lastMontant = result.amount
    for (let i = 1; i <= 7; i++) {
      lastMontant = lastMontant * monthlyRate + lastMontant
    }
    
    // Le montant global après 7 mois d'intérêts composés
    const montantGlobal = lastMontant
    
    // Diviser ce montant global par 7 pour obtenir la mensualité
    const monthlyPaymentRaw = montantGlobal / 7
    
    // Arrondir : si décimal >= 0.5, arrondir à l'entier supérieur, sinon à l'entier inférieur
    const monthlyPaymentRef = monthlyPaymentRaw % 1 >= 0.5 
      ? Math.ceil(monthlyPaymentRaw) 
      : Math.floor(monthlyPaymentRaw)
    
    // Générer l'échéancier avec cette mensualité (identique pour les 7 mois)
    const referenceSchedule: Array<{
      month: number
      date: Date
      payment: number
    }> = []

    for (let i = 0; i < 7; i++) {
      const date = addContractMonths(firstDate, i)
      
      referenceSchedule.push({
        month: i + 1,
        date,
        payment: monthlyPaymentRef,
      })
    }
    return referenceSchedule
  }, [simulation, demand.creditType])

  // Calculer le tableau de rémunération du garant (pourcentage du reste dû, limité à 7 mois)
  const guarantorRemunerationSchedule = useMemo(() => {
    if (!guarantorIsMember) return []
    
    // Limiter à 7 mois maximum
    const maxMonths = Math.min(7, schedule.length)
    
    return schedule.slice(0, maxMonths).map((item, index) => {
      // Pour le mois 1, le reste dû au début = montant emprunté
      // Pour les mois suivants, le reste dû au début = remaining du mois précédent
      let remainingAtStartOfMonth = 0;
      if (index === 0) {
        // Mois 1 : utiliser le montant emprunté depuis la simulation
        remainingAtStartOfMonth = simulation.amount;
      } else {
        // Mois > 1 : utiliser le remaining du mois précédent
        const previousItem = schedule[index - 1];
        if (previousItem) {
          remainingAtStartOfMonth = previousItem.remaining;
        }
      }
      
      return {
        month: item.month,
        date: item.date,
        monthlyPayment: item.payment,
        remainingAtStart: remainingAtStartOfMonth, // Reste dû au début du mois
        guarantorAmount: customRound(remainingAtStartOfMonth * guarantorRemunerationPercentage / 100),
      }
    })
  }, [schedule, guarantorIsMember, guarantorRemunerationPercentage, simulation.amount])

  const totalGuarantorRemuneration = guarantorRemunerationSchedule.reduce(
    (sum, item) => sum + item.guarantorAmount, 
    0
  )

  // Validation du contact d'urgence : mêmes règles qu'en Caisse Spéciale
  // (le contact INCONNU passe sans téléphone, lien ni pièce).
  const emergencyErrors = useMemo(() => emergencyContactErrors(emergencyContact), [emergencyContact])
  const isEmergencyContactValid = emergencyErrors.length === 0

  const isPaymentStepValid = () => {
    if (!paymentMode) return false
    if (paymentMode === 'other' && paymentMethodOther.trim() === '') return false
    if (!disbursementDate) return false
    if (!paymentLocation || paymentLocation.trim() === '') return false
    if (isMobileMoneyMode && paymentWithFees === undefined) return false
    return true
  }

  // Gérer la mise à jour du contact d'urgence
  const handleEmergencyContactUpdate = (field: string, value: any) => {
    setEmergencyContact(prev => ({
      ...prev,
      [field]: value
    }))
  }
  const scrollToContractCreationTop = () => {
    if (dialogContentRef.current) {
      dialogContentRef.current.scrollTo({ top: 0, behavior: 'smooth' })
    }
    if (typeof document === 'undefined') return
    const element = document.getElementById('credit-contract-creation-title')
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      scrollToContractCreationTop()
    }, 50)
    return () => clearTimeout(timer)
  }, [currentStep])

  // Navigation entre étapes
  const goToNextStep = () => {
    const nextIndex = currentStepIndex + 1
    if (nextIndex < steps.length) {
      setCurrentStep(steps[nextIndex])
      scrollToContractCreationTop()
    }
  }

  const goToPreviousStep = () => {
    const prevIndex = currentStepIndex - 1
    if (prevIndex >= 0) {
      setCurrentStep(steps[prevIndex])
      scrollToContractCreationTop()
    }
  }

  // Créer le contrat
  const handleCreateContract = async () => {
    if (!isEmergencyContactValid) {
      toast.error(`Les informations du contact d'urgence sont incomplètes ou invalides :\n${emergencyErrors.join('\n')}`)
      return
    }

    try {
      setIsSubmitting(true)

      const isCustom = 'monthlyPayments' in simulation && simulation.monthlyPayments?.length > 0
        const simulationData = {
          amount: simulation.amount,
          interestRate: simulation.interestRate,
          monthlyPaymentAmount: 'monthlyPayment' in simulation 
            ? simulation.monthlyPayment 
            : isCustom 
              ? simulation.monthlyPayments[0].amount 
              : simulation.amount / simulation.duration,
          duration: simulation.duration,
          durationUnit: simulationDurationUnit,
          ...('installmentsChangeReason' in simulation && simulation.installmentsChangeReason
            ? { installmentsChangeReason: simulation.installmentsChangeReason }
            : {}),
          firstPaymentDate: simulation.firstPaymentDate,
          totalAmount: simulation.totalAmount,
          ...(isCustom ? { customSchedule: simulation.monthlyPayments } : {}),
          emergencyContact: emergencyContact as EmergencyContact,
          guarantorRemunerationPercentage: guarantorIsMember ? guarantorRemunerationPercentage : 0,
          ...(isTakeover
            ? {}
            : {
                disbursementPaymentMode: paymentMode || undefined,
                disbursementWithFees: isMobileMoneyMode ? paymentWithFees : undefined,
                disbursementLocation: paymentLocation.trim() || undefined,
                disbursementDate: disbursementDate ? new Date(disbursementDate) : undefined,
                disbursementPaymentMethodOther: paymentMode === 'other'
                  ? paymentMethodOther.trim() || undefined
                  : undefined,
              }),
        }

      await createFromDemand.mutateAsync({
        demandId: demand.id,
        simulationData,
      })

      toast.success('Contrat créé avec succès')
      // Attendre un peu pour que les queries soient invalidées
      await new Promise(resolve => setTimeout(resolve, 500))
      onClose()
      // Rediriger vers les contrats ou rester sur la page des demandes
      router.push(resolvedContractListPath)
    } catch (error: any) {
      console.error('Erreur lors de la création du contrat:', error)
      toast.error(error?.message || 'Erreur lors de la création du contrat')
    } finally {
      setIsSubmitting(false)
    }
  }

  // Vérifier si on peut passer à l'étape suivante
  const canProceed = () => {
    switch (currentStep) {
      case 'summary':
        return true
      case 'guarantor':
        // Valider que le pourcentage est entre 0 et 2
        return guarantorRemunerationPercentage >= 0 && guarantorRemunerationPercentage <= 5
      case 'emergency':
        return isEmergencyContactValid
      case 'payment':
        return isPaymentStepValid()
      case 'confirm':
        // Reprise d'un crédit aide : pas d'étape de décaissement, rien à vérifier.
        return isEmergencyContactValid && (isTakeover || isPaymentStepValid())
      default:
        return false
    }
  }

  const renderStepIndicator = () => (
    <div className="flex items-center justify-center space-x-2 mb-6">
      {steps.map((step, index) => (
        <React.Fragment key={step}>
          <div className={`flex items-center justify-center w-8 h-8 rounded-full text-sm font-bold transition-colors ${
            index < currentStepIndex 
              ? 'bg-green-500 text-white' 
              : index === currentStepIndex 
                ? 'bg-[#234D65] text-white' 
                : 'bg-gray-200 text-gray-500'
          }`}>
            {index < currentStepIndex ? (
              <CheckCircle className="w-5 h-5" />
            ) : (
              index + 1
            )}
          </div>
          {index < steps.length - 1 && (
            <div className={`w-12 h-1 rounded ${
              index < currentStepIndex ? 'bg-green-500' : 'bg-gray-200'
            }`} />
          )}
        </React.Fragment>
      ))}
    </div>
  )

  const renderStepContent = () => {
    switch (currentStep) {
      case 'summary':
        return (
          <div className="space-y-6">
            <div className="text-center mb-4">
              <h3 className="text-lg font-semibold text-[#234D65]">Récapitulatif de la simulation</h3>
              <p className="text-gray-600 text-sm">Vérifiez les détails avant de continuer</p>
            </div>

            {/* Infos client */}
            <Card className="border-[#234D65]/20">
              <CardHeader className="py-3 bg-[#234D65]/5">
                <CardTitle className="text-sm flex items-center gap-2">
                  <User className="w-4 h-4" />
                  Informations client
                </CardTitle>
              </CardHeader>
              <CardContent className="py-3">
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <span className="text-gray-500">Nom complet:</span>
                    <span className="ml-2 font-medium">{demand.clientFirstName} {demand.clientLastName}</span>
                  </div>
                  <div>
                    <span className="text-gray-500">Type de crédit:</span>
                    <span className="ml-2">
                      <Badge variant="outline">{demand.creditType}</Badge>
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Résumé simulation */}
            <Card className="border-green-200 bg-green-50/50">
              <CardHeader className="py-3 bg-green-100/50">
                <CardTitle className="text-sm flex items-center gap-2 text-green-800">
                  <DollarSign className="w-4 h-4" />
                  Simulation validée
                </CardTitle>
              </CardHeader>
              <CardContent className="py-3">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                  <div className="text-center p-2 bg-white rounded-lg">
                    <p className="text-gray-500">Montant</p>
                    <p className="font-bold text-lg">{simulation.amount.toLocaleString('fr-FR')} FCFA</p>
                  </div>
                  <div className="text-center p-2 bg-white rounded-lg">
                    <p className="text-gray-500">{isWeeklySimulation ? 'Montant à l’échéance' : 'Mensualité'}</p>
                    <p className="font-bold text-lg">
                      {'monthlyPayment' in simulation 
                        ? simulation.monthlyPayment.toLocaleString('fr-FR') 
                        : simulation.monthlyPayments[0]?.amount.toLocaleString('fr-FR') || '-'} FCFA
                    </p>
                  </div>
                  <div className="text-center p-2 bg-white rounded-lg">
                    <p className="text-gray-500">Durée</p>
                    <p className="font-bold text-lg">{formatCreditDuration(simulation.duration, simulationDurationUnit)}</p>
                  </div>
                  <div className="text-center p-2 bg-white rounded-lg">
                    <p className="text-gray-500">Total à rembourser</p>
                    <p className="font-bold text-lg">{customRound(simulation.totalAmount).toLocaleString('fr-FR')} FCFA</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Échéancier calculé */}
            <div className="space-y-4">
              <div>
                <h4 className="font-semibold mb-3 text-sm">
                  {isWeeklySimulation
                    ? 'Première échéance du forfait'
                    : `Échéancier calculé (${schedule.filter(row => row.payment > 0).length} mois)`}
                </h4>
                <div className="max-h-60 overflow-y-auto border rounded-lg">
                  <Table>
                    <TableHeader className="sticky top-0 bg-white">
                      <TableRow>
                        <TableHead>Mois</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead className="text-right">Mensualité</TableHead>
                        {!isSimpleCredit && <TableHead className="text-right">Intérêts</TableHead>}
                        <TableHead className="text-right">Reste dû</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {schedule
                        .filter(row => row.payment > 0) // Filtrer les lignes avec mensualité à 0
                        .map((row) => (
                        <TableRow key={row.month}>
                          <TableCell className="font-medium">M{row.month}</TableCell>
                          <TableCell>{row.date.toLocaleDateString('fr-FR')}</TableCell>
                          <TableCell className="text-right">{row.payment.toLocaleString('fr-FR')} FCFA</TableCell>
                          {!isSimpleCredit && (
                            <TableCell className="text-right">{row.interest.toLocaleString('fr-FR')} FCFA</TableCell>
                          )}
                          <TableCell className="text-right">{row.remaining.toLocaleString('fr-FR')} FCFA</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>

              {/* Échéancier référence (pour crédit spéciale uniquement) */}
              {demand.creditType === 'SPECIALE' && referenceSchedule.length > 0 && (
                <div className="lg:max-w-md">
                  <h4 className="font-semibold mb-3 text-sm">Échéancier référence (7 mois)</h4>
                  <div className="border rounded-lg overflow-hidden">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Mois</TableHead>
                          <TableHead>Date</TableHead>
                          <TableHead className="text-right">Mensualité</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {referenceSchedule.map((row) => (
                          <TableRow key={row.month}>
                            <TableCell className="font-medium">M{row.month}</TableCell>
                            <TableCell>{row.date.toLocaleDateString('fr-FR')}</TableCell>
                            <TableCell className="text-right">{row.payment.toLocaleString('fr-FR')} FCFA</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              )}
            </div>

            {/* Info garant si présent */}
            {hasGuarantor && (
              <Card className="border-blue-200 bg-blue-50/50">
                <CardHeader className="py-3 bg-blue-100/50">
                  <CardTitle className="text-sm flex items-center gap-2 text-blue-800">
                    <Users className="w-4 h-4" />
                    Garant
                  </CardTitle>
                </CardHeader>
                <CardContent className="py-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-medium">{demand.guarantorFirstName} {demand.guarantorLastName}</p>
                      <p className="text-sm text-gray-500">{demand.guarantorRelation}</p>
                    </div>
                    {guarantorIsMember && (
                      <Badge className="bg-purple-500">Membre - Éligible rémunération</Badge>
                    )}
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        )

      case 'guarantor':
        return (
          <div className="space-y-6">
            <div className="text-center mb-4">
              <h3 className="text-lg font-semibold text-[#234D65]">Rémunération du garant</h3>
              <p className="text-gray-600 text-sm">Le garant membre gagne un pourcentage du reste dû au début de chaque échéance (0% à 5%). {isWeeklySimulation ? 'Pour le forfait en semaines, cette commission cesse un mois après le départ du calendrier.' : 'Calcul limité aux 7 mois de la partie spéciale.'}</p>
            </div>

            <Alert className="border-purple-200 bg-purple-50">
              <Users className="h-4 w-4 text-purple-600" />
              <AlertDescription className="text-purple-800">
                <strong>{demand.guarantorFirstName} {demand.guarantorLastName}</strong> est un membre de l'association et recevra une rémunération sur chaque échéance de la partie spéciale, calculée sur le reste dû. {isWeeklySimulation ? 'Les nouvelles commissions cessent un mois après le départ du calendrier.' : 'La limite est de 7 mois.'}
              </AlertDescription>
            </Alert>

            {/* Champ de saisie du pourcentage */}
            <Card className="border-purple-200 bg-purple-50/50">
              <CardContent className="py-4">
                <div className="space-y-2">
                  <Label htmlFor="remunerationPercentage" className="text-sm font-semibold text-purple-800 flex items-center gap-2">
                    <Percent className="w-4 h-4" />
                    Pourcentage de rémunération (%)
                  </Label>
                  <div className="flex items-center gap-3">
                    <Input
                      id="remunerationPercentage"
                      type="number"
                      min="0"
                      max="5"
                      step="0.1"
                      value={guarantorRemunerationPercentage}
                      onChange={(e) => {
                        const value = parseFloat(e.target.value)
                        if (!isNaN(value)) {
                          // Limiter entre 0 et 5
                          const clampedValue = Math.max(0, Math.min(5, value))
                          setGuarantorRemunerationPercentage(clampedValue)
                        } else if (e.target.value === '') {
                          setGuarantorRemunerationPercentage(0)
                        }
                      }}
                      className="w-32 border-purple-300 focus:border-purple-500 focus:ring-purple-500/20"
                      placeholder="2.0"
                    />
                    <span className="text-sm text-gray-600">% (entre 0% et 5%)</span>
                  </div>
                  {(guarantorRemunerationPercentage < 0 || guarantorRemunerationPercentage > 5) && (
                    <p className="text-sm text-red-600">
                      Le pourcentage doit être compris entre 0% et 5%
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Tableau de rémunération */}
            <Card>
              <CardHeader className="py-3">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Percent className="w-4 h-4" />
                  Tableau de rémunération ({guarantorRemunerationPercentage}% du reste dû, {isWeeklySimulation ? 'limite d’un mois après le départ' : 'max 7 mois'})
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <div className="max-h-60 overflow-y-auto">
                  <Table>
                    <TableHeader className="sticky top-0 bg-white">
                      <TableRow>
                        <TableHead>Mois</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead className="text-right">Reste dû</TableHead>
                        <TableHead className="text-right">Rémunération parrain ({guarantorRemunerationPercentage}%)</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {guarantorRemunerationSchedule.map((row) => (
                        <TableRow key={row.month}>
                          <TableCell className="font-medium">M{row.month}</TableCell>
                          <TableCell>{row.date.toLocaleDateString('fr-FR')}</TableCell>
                          <TableCell className="text-right">{row.remainingAtStart.toLocaleString('fr-FR')} FCFA</TableCell>
                          <TableCell className="text-right text-purple-600 font-medium">
                            {row.guarantorAmount.toLocaleString('fr-FR')} FCFA
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>

            {/* Total */}
            <div className="p-4 bg-purple-100 rounded-lg flex items-center justify-between">
              <span className="font-medium text-purple-800">Total rémunération parrain:</span>
              <span className="text-xl font-bold text-purple-600">
                {totalGuarantorRemuneration.toLocaleString('fr-FR')} FCFA
              </span>
            </div>
          </div>
        )

      case 'emergency':
        return (
          <div className="space-y-6">
            <div className="text-center mb-4">
              <h3 className="text-lg font-semibold text-[#234D65]">Contact d'urgence</h3>
              <p className="text-gray-600 text-sm">Renseignez une personne à contacter en cas d'urgence</p>
            </div>

            <EmergencyContactMemberSelector
              memberId={emergencyContact.memberId}
              lastName={emergencyContact.lastName || ''}
              firstName={emergencyContact.firstName || ''}
              phone1={emergencyContact.phone1 || ''}
              phone2={emergencyContact.phone2 || ''}
              relationship={emergencyContact.relationship || ''}
              idNumber={emergencyContact.idNumber || ''}
              typeId={emergencyContact.typeId || ''}
              documentPhotoUrl={emergencyContact.documentPhotoUrl || ''}
              onUpdate={handleEmergencyContactUpdate}
              excludeMemberIds={demand.clientId ? [demand.clientId] : []}
            />
          </div>
        )

      case 'payment':
        return (
          <div className="space-y-6">
            <div className="text-center mb-4">
              <h3 className="text-lg font-semibold text-[#234D65]">Moyen de remise</h3>
              <p className="text-gray-600 text-sm">
                {demand.shopPurchase
                  ? 'Achat en boutique : les fonds ne sont pas remis au membre, l’association règle le vendeur'
                  : 'Indiquez comment les fonds seront remis au membre'}
              </p>
            </div>

            {demand.shopPurchase && <ShopPurchaseDemandSummary purchase={demand.shopPurchase} compact />}

            <Card className="border-[#234D65]/20">
              <CardContent className="space-y-6">
                <div className="space-y-2">
                  <Label className="text-sm font-semibold text-[#234D65]">Moyen de paiement</Label>
                  <SelectApp
                    options={PAYMENT_METHOD_OPTIONS}
                    value={paymentMode}
                    onChange={(value) => setPaymentMode(value as PaymentMode)}
                    placeholder="Sélectionner un moyen de remise"
                  />
                </div>

                {paymentMode === 'other' && (
                  <div className="space-y-2">
                    <Label className="text-sm font-semibold text-[#234D65]">
                      Préciser le moyen de paiement <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      value={paymentMethodOther}
                      onChange={(e) => setPaymentMethodOther(e.target.value)}
                      placeholder="Ex: Retrait en espèces chez le responsable"
                      className="border-gray-300 focus:border-[#234D65] focus:ring-[#234D65]/20"
                    />
                    {paymentMethodOther.trim() === '' && (
                      <p className="text-sm text-red-500">Veuillez préciser le moyen de paiement</p>
                    )}
                  </div>
                )}

                {isMobileMoneyMode && (
                  <div className="space-y-2">
                    <Label className="text-sm font-semibold text-[#234D65]">Frais</Label>
                    <RadioGroup
                      className="grid grid-cols-2 gap-3"
                      value={
                        paymentWithFees === undefined
                          ? undefined
                          : paymentWithFees ? 'with' : 'without'
                      }
                      onValueChange={(value) => setPaymentWithFees(value === 'with')}
                    >
                      <label className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 cursor-pointer">
                        <RadioGroupItem value="with" />
                        Avec frais
                      </label>
                      <label className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 cursor-pointer">
                        <RadioGroupItem value="without" />
                        Sans frais
                      </label>
                    </RadioGroup>
                    {paymentWithFees === undefined && (
                      <p className="text-sm text-red-500">Choisissez si la remise inclut des frais ou non</p>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <Label className="text-sm font-semibold text-[#234D65]">
                    Lieu de remise de l'argent <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    value={paymentLocation}
                    onChange={(e) => setPaymentLocation(e.target.value)}
                    placeholder="Ex: Charbonnages, Libreville"
                    className="border-gray-300 focus:border-[#234D65] focus:ring-[#234D65]/20"
                  />
                  {!paymentLocation.trim() && (
                    <p className="text-sm text-red-500">Le lieu de remise est requis</p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label className="text-sm font-semibold text-[#234D65]">
                    Date de remise <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    type="date"
                    value={disbursementDate}
                    onChange={(e) => setDisbursementDate(e.target.value)}
                    className="border-gray-300 focus:border-[#234D65] focus:ring-[#234D65]/20"
                  />
                  {demand.approvedAt || demand.updatedAt ? (
                    <p className="text-xs text-gray-500">
                      Par défaut : {toDisplayDateString(demand.approvedAt ?? demand.updatedAt)}
                    </p>
                  ) : (
                    <p className="text-xs text-gray-500">Spécifiez la date à laquelle les fonds seront remis.</p>
                  )}
                  {!disbursementDate && (
                    <p className="text-sm text-red-500">La date de remise est requise</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        )

      case 'confirm':
        return (
          <div className="space-y-6">
            <div className="text-center mb-4">
              <h3 className="text-lg font-semibold text-[#234D65]">Confirmation</h3>
              <p className="text-gray-600 text-sm">Vérifiez les informations avant de créer le contrat</p>
            </div>

            <Alert className="border-green-200 bg-green-50">
              <CheckCircle className="h-4 w-4 text-green-600" />
              <AlertDescription className="text-green-800">
                Toutes les informations sont complètes. Vous pouvez créer le contrat.
              </AlertDescription>
            </Alert>

            {/* Récapitulatif final */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Card className="border-gray-200">
                <CardHeader className="py-2 bg-gray-50">
                  <CardTitle className="text-sm">Client</CardTitle>
                </CardHeader>
                <CardContent className="py-2 text-sm">
                  <p className="font-medium">{demand.clientFirstName} {demand.clientLastName}</p>
                </CardContent>
              </Card>

              <Card className="border-gray-200">
                <CardHeader className="py-2 bg-gray-50">
                  <CardTitle className="text-sm">Montant & Durée</CardTitle>
                </CardHeader>
                <CardContent className="py-2 text-sm">
                  <p>{simulation.amount.toLocaleString('fr-FR')} FCFA sur {formatCreditDuration(simulation.duration, simulationDurationUnit)}</p>
                </CardContent>
              </Card>

              {hasGuarantor && (
                <Card className="border-gray-200">
                  <CardHeader className="py-2 bg-gray-50">
                    <CardTitle className="text-sm">Garant</CardTitle>
                  </CardHeader>
                  <CardContent className="py-2 text-sm">
                    <p className="font-medium">{demand.guarantorFirstName} {demand.guarantorLastName}</p>
                    {guarantorIsMember && (
                      <Badge className="mt-1 bg-purple-500">
                        Membre - {guarantorRemunerationPercentage}%
                      </Badge>
                    )}
                  </CardContent>
                </Card>
              )}

              <Card className="border-gray-200">
                <CardHeader className="py-2 bg-gray-50">
                  <CardTitle className="text-sm">Contact d'urgence</CardTitle>
                </CardHeader>
                <CardContent className="py-2 text-sm">
                  <p className="font-medium">{emergencyContact.lastName} {emergencyContact.firstName}</p>
                  <p className="text-gray-500">{emergencyContact.phone1}</p>
                  <p className="text-gray-500">{emergencyContact.relationship}</p>
                </CardContent>
              </Card>

              <Card className="border-gray-200">
                <CardHeader className="py-2 bg-gray-50">
                  <CardTitle className="text-sm">Remise des fonds</CardTitle>
                </CardHeader>
                <CardContent className="py-2 text-sm space-y-1">
                  {isTakeover ? (
                    <p className="text-gray-600">
                      Aucun décaissement : ce crédit spécial reprend le reste dû du crédit aide {demand.takeover?.sourceContractId}.
                    </p>
                  ) : (<>
                  <p className="font-medium">
                    {paymentMode === 'other'
                      ? (paymentMethodOther.trim() || PAYMENT_MODE_LABELS.other)
                      : PAYMENT_MODE_LABELS[paymentMode] ?? paymentMode}
                  </p>
                  {paymentMode === 'other' && paymentMethodOther.trim() && (
                    <p className="text-gray-500">Détail : {paymentMethodOther.trim()}</p>
                  )}
                  {isMobileMoneyMode && (
                    <p className="text-gray-500">{paymentWithFees ? 'Avec frais' : 'Sans frais'}</p>
                  )}
                  <p className="text-gray-500">Lieu : {paymentLocation}</p>
                  <p className="text-gray-500">
                    Date : {disbursementDate ? toDisplayDateString(disbursementDate) : '-'}
                  </p>
                  </>)}
                </CardContent>
              </Card>
            </div>
          </div>
        )

      default:
        return null
    }
  }

  const getStepTitle = () => {
    const stepIndex = steps.indexOf(currentStep)
    const label = STEP_LABELS[currentStep] ?? currentStep
    return `Étape ${stepIndex + 1} / ${steps.length} — ${label}`
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <ModalContent className="!max-w-[90vw] !w-[90vw]">
        <ModalHeader
          icon={FileText}
          title={`Création du contrat de crédit ${creditTypeLabel}`}
          description={getStepTitle()}
        />

        <ModalBody ref={dialogContentRef}>
        {renderStepIndicator()}

        <div className="py-4">
          {renderStepContent()}
        </div>
        </ModalBody>

        {/* Navigation */}
        <ModalFooter className="justify-between">
          <Button
            variant="outline"
            onClick={isFirstStep ? onClose : goToPreviousStep}
            disabled={isSubmitting}
          >
            {isFirstStep ? (
              'Annuler'
            ) : (
              <>
                <ArrowLeft className="w-4 h-4 mr-2" />
                Précédent
              </>
            )}
          </Button>

          {currentStep === 'confirm' ? (
            <Button
              onClick={handleCreateContract}
              disabled={isSubmitting || !canProceed()}
              className="bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Création en cours...
                </>
              ) : (
                <>
                  <CheckCircle className="w-4 h-4 mr-2" />
                  Créer le contrat
                </>
              )}
            </Button>
          ) : (
            <Button
              onClick={goToNextStep}
              disabled={!canProceed()}
              className="bg-[#234D65] hover:bg-[#1a3a4c]"
            >
              Suivant
              <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          )}
        </ModalFooter>
      </ModalContent>
    </Dialog>
  )
}
