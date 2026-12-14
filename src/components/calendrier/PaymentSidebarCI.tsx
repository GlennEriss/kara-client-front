"use client"

import PaymentCIModal, { PaymentFormData } from "@/components/caisse-imprevue/PaymentCIModal"
import { ServiceFactory } from "@/factories/ServiceFactory"
import { useAuth } from "@/hooks/useAuth"
import { useMyAccess } from "@/hooks/useMyAccess"
import type { CalendarPaymentItemCI } from "@/hooks/useCalendarCaisseImprevue"
import PaymentReceiptCIModal from '@/components/caisse-imprevue/PaymentReceiptCIModal'
import { generateSingleVersementCIPDF } from '@/services/caisse-imprevue/generateSingleVersementCIPDF'
import { getUserById } from '@/db/user.db'
import { useQueryClient } from "@tanstack/react-query"
import { format } from "date-fns"
import { X } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { PaymentSidebarActionsCI } from "./PaymentSidebarActionsCI"
import { PaymentSidebarContentCI } from "./PaymentSidebarContentCI"
import { PaymentSidebarHeaderCI } from "./PaymentSidebarHeaderCI"
import { CalendarContractLink } from "./CalendarContractLink"
import { invalidateAppStats } from '@/lib/invalidateAppStats'

interface PaymentSidebarCIProps {
  payment: CalendarPaymentItemCI
  onClose: () => void
}

export function PaymentSidebarCI({ payment, onClose }: PaymentSidebarCIProps) {
  const [showReceipt, setShowReceipt] = useState(false)
  const [showPaymentModal, setShowPaymentModal] = useState(false)
  const [isGenerating, setGenerating] = useState(false)
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const { canRecordPayments, canDownloadDocuments, canSeeAmounts } = useMyAccess()

  const handleRecordPayment = () => {
    if (!canRecordPayments) return
    setShowPaymentModal(true)
  }

  const handlePaymentSubmit = async (data: PaymentFormData) => {
    if (!canRecordPayments) throw new Error("Vous n’avez pas l’autorisation d’encaisser depuis le calendrier")
    if (!user?.uid) {
      toast.error("Vous devez être connecté pour enregistrer un paiement")
      return
    }
    if (!data.proofFile) {
      toast.error("Veuillez téléverser une preuve de paiement")
      return
    }

    try {
      const service = ServiceFactory.getCaisseImprevueService()
      await service.createVersement(
        payment.contract.id,
        payment.monthIndex,
        {
          date: data.date,
          time: data.time,
          amount: data.amount,
          mode: data.mode,
          agentRecouvrementId: data.agentRecouvrementId,
        },
        data.proofFile,
        user.uid
      )

      toast.success("Versement enregistré avec succès")
      invalidateAppStats(queryClient)
      setShowPaymentModal(false)

      // Invalider les queries pour rafraîchir les données
      queryClient.invalidateQueries({
        queryKey: ["calendar-caisse-imprevue"],
      })
      queryClient.invalidateQueries({
        queryKey: ["paymentsCI", payment.contract.id],
      })

      // Fermer la sidebar pour voir les changements dans le calendrier
      onClose()
    } catch {
      toast.error("Erreur lors de l'enregistrement du versement")
      throw new Error("Erreur lors de l'enregistrement du versement")
    }
  }

  const handleViewReceipt = async () => {
    if (canSeeAmounts) setShowReceipt(true)
  }
  const handleDownloadReceiptClick = async () => {
    if (!canSeeAmounts || !canDownloadDocuments || isGenerating) return
    setGenerating(true)
    try {
      const member = payment.contract.memberId ? await getUserById(payment.contract.memberId) : null
      await generateSingleVersementCIPDF(payment.contract, payment, { contractId: payment.contract.id, member: member ?? undefined,
        getAdminDisplayName: id => user && id === user.uid ? user.displayName || user.uid : id || '-' })
    } catch { toast.error('Impossible de générer le reçu PDF. Réessayez.') }
    finally { setGenerating(false) }
  }

  return (
    <>
      {/* Sidebar avec animation */}
      <div
        className="fixed right-0 top-0 h-full w-full sm:w-[500px] bg-white shadow-2xl z-50 flex flex-col animate-in slide-in-from-right duration-300"
        style={{
          boxShadow: '-10px 0 50px -12px rgba(0, 0, 0, 0.25)'
        }}
      >
        {/* Bouton fermer mobile */}
        <button
          onClick={onClose}
          className="absolute top-4 left-4 sm:hidden z-10 w-10 h-10 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 transition-colors"
        >
          <X className="h-5 w-5" />
        </button>

        {/* En-tête fixe */}
        <div className="flex-shrink-0">
          <PaymentSidebarHeaderCI payment={payment} onClose={onClose} />
        </div>

        {/* Contenu scrollable */}
        <div className="flex-1 overflow-y-auto bg-gradient-to-b from-gray-50/50 to-white">
          <PaymentSidebarContentCI
            payment={payment}
            showReceipt={false}
            receiptUrl={null}
          />
        </div>

        {/* Actions fixes en bas */}
        <div className="flex-shrink-0 border-t border-gray-100">
          <div className="px-5 pt-3">
            <CalendarContractLink product="Caisse Imprévue" contractId={payment.contract.id} className="w-full" />
          </div>
          <PaymentSidebarActionsCI
            payment={payment}
            onRecordPayment={handleRecordPayment}
            onViewReceipt={handleViewReceipt}
            onDownloadReceipt={handleDownloadReceiptClick}
            isGeneratingReceipt={isGenerating}
          />
        </div>
      </div>

      {/* Overlay avec animation */}
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-sm z-40 animate-in fade-in duration-300"
        onClick={onClose}
      />

      {/* Modal de paiement */}
      {showReceipt && canSeeAmounts && <PaymentReceiptCIModal isOpen onClose={() => setShowReceipt(false)}
        contract={payment.contract} payment={payment} isMonthly={payment.contract.paymentFrequency === 'MONTHLY'}
        allowDownload={canDownloadDocuments} />}
      <PaymentCIModal
        isOpen={showPaymentModal && canRecordPayments}
        onClose={() => setShowPaymentModal(false)}
        onSubmit={handlePaymentSubmit}
        title={`Versement pour le mois ${payment.monthIndex + 1}`}
        description={`Enregistrer le versement pour ${payment.memberDisplayName || "le membre"}`}
        defaultDate={format(payment.dueDate, "yyyy-MM-dd")}
        defaultAmount={payment.targetAmount - payment.accumulatedAmount}
        isMonthly={payment.contract.paymentFrequency === "MONTHLY"}
        isDateFixed={false}
        contractId={payment.contract.id}
      />
    </>
  )
}

export default PaymentSidebarCI
