"use client"

import type { PaymentCSFormData } from "@/components/contract/PaymentCSModal"
import PaymentCSModal from "@/components/contract/PaymentCSModal"
import { getGroupById } from "@/db/group.db"
import { getUserById } from "@/db/user.db"
import { useAuth } from "@/hooks/useAuth"
import { useMyAccess } from "@/hooks/useMyAccess"
import type { CalendarPaymentItem } from "@/hooks/useCalendarCaisseSpeciale"
import PaymentInvoiceModal from '@/components/contract/standard/PaymentInvoiceModal'
import { listPayments } from '@/db/caisse/payments.db'
import type { CaissePayment } from '@/services/caisse/types'
import { generateSingleVersementPDF } from '@/services/caisse/versementPdfExport'
import { pay } from "@/services/caisse/mutations"
import { useQueryClient } from "@tanstack/react-query"
import { X } from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { PaymentSidebarActions } from "./PaymentSidebarActions"
import { PaymentSidebarContent } from "./PaymentSidebarContent"
import { PaymentSidebarHeader } from "./PaymentSidebarHeader"
import { CalendarContractLink } from "./CalendarContractLink"
import { invalidateAppStats } from '@/lib/invalidateAppStats'

interface PaymentSidebarProps {
  payment: CalendarPaymentItem
  onClose: () => void
}

export function PaymentSidebar({ payment, onClose }: PaymentSidebarProps) {
  const [showReceipt, setShowReceipt] = useState(false)
  const [showPaymentModal, setShowPaymentModal] = useState(false)
  const [memberData, setMemberData] = useState<{
    name?: string
    matricule?: string
    photoURL?: string
    contacts?: string[]
  }>({})
  const [isGenerating, setGenerating] = useState(false)
  const [invoicePayments, setInvoicePayments] = useState<CaissePayment[]>([])
  const [invoiceMember, setInvoiceMember] = useState<Awaited<ReturnType<typeof getUserById>>>(null)
  const [invoiceGroup, setInvoiceGroup] = useState<Awaited<ReturnType<typeof getGroupById>>>(null)
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const { canRecordPayments, canDownloadDocuments, canSeeAmounts } = useMyAccess()

  // Charger les données du membre/groupe
  useEffect(() => {
    let canceled = false
    setMemberData({})
    const loadMemberData = async () => {
      const contract = payment.contract
      if (contract.contractType === "INDIVIDUAL" && contract.memberId) {
        try {
          const member = await getUserById(contract.memberId)
          if (member && !canceled) {
            setMemberData({
              name: `${member.firstName || ""} ${member.lastName || ""}`.trim(),
              matricule: member.matricule || member.id,
              photoURL: member.photoURL ?? undefined,
              contacts: member.contacts || [],
            })
          }
        } catch {
          // Error loading member - silently fail
        }
      } else if (contract.contractType === "GROUP" && contract.groupeId) {
        try {
          const group = await getGroupById(contract.groupeId, true)
          if (group && !canceled) {
            setMemberData({
              name: group.name,
            })
          }
        } catch {
          // Error loading group - silently fail
        }
      }
    }
    loadMemberData()
    return () => { canceled = true }
  }, [payment])

  const handleRecordPayment = () => {
    if (!canRecordPayments) return
    setShowPaymentModal(true)
  }

  const handlePaymentSubmit = async (data: PaymentCSFormData) => {
    if (!canRecordPayments) throw new Error("Vous n’avez pas l’autorisation d’encaisser depuis le calendrier")
    if (!user?.uid) {
      toast.error("Vous devez être connecté pour enregistrer un paiement")
      return
    }

    try {
      const memberIdForPayment =
        payment.contract.memberId || payment.contract.groupeId || "UNKNOWN"

      await pay({
        contractId: payment.contract.id || "",
        dueMonthIndex: payment.dueMonthIndex,
        memberId: memberIdForPayment,
        amount: data.amount,
        file: data.proofFile,
        paidAt: new Date(data.date),
        time: data.time,
        mode: data.mode,
        withFees: data.withFees,
        paymentMethodOther: data.paymentMethodOther,
        agentRecouvrementId: data.agentRecouvrementId,
      })

      toast.success("Versement enregistré avec succès")
      invalidateAppStats(queryClient)
      setShowPaymentModal(false)

      // Invalider les queries pour rafraîchir les données
      queryClient.invalidateQueries({
        queryKey: ["calendar-caisse-speciale"],
      })
      queryClient.invalidateQueries({
        queryKey: ["caisse-contract", payment.contract.id],
      })

      onClose()
    } catch (error: any) {
      console.error("Erreur lors de l'enregistrement du paiement:", error)
      toast.error(error?.message || "Erreur lors de l'enregistrement du paiement")
      throw error
    }
  }

  const receiptData = async () => {
    const contract = payment.contract
    const [payments, member, group] = await Promise.all([
      listPayments(contract.id),
      contract.memberId ? getUserById(contract.memberId) : Promise.resolve(null),
      contract.groupeId ? getGroupById(contract.groupeId, true) : Promise.resolve(null),
    ])
    return { payments, member, group }
  }
  const handleViewReceipt = async () => {
    if (!canSeeAmounts || isGenerating) return
    setGenerating(true)
    try {
      const data = await receiptData()
      setInvoicePayments(data.payments)
      setInvoiceMember(data.member)
      setInvoiceGroup(data.group)
      setShowReceipt(true)
    } catch { toast.error('Impossible de charger le reçu. Réessayez.') }
    finally { setGenerating(false) }
  }
  const handleDownloadReceiptClick = async () => {
    if (!canSeeAmounts || !canDownloadDocuments || isGenerating) return
    setGenerating(true)
    try {
      const data = await receiptData()
      await generateSingleVersementPDF({ contract: payment.contract, contractId: payment.contract.id,
        payment, ...data, getAdminDisplayName: id => id === user?.uid ? user.displayName || id : id })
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
          <PaymentSidebarHeader
            payment={payment}
            memberName={memberData.name}
            memberMatricule={memberData.matricule}
            memberPhotoURL={memberData.photoURL}
            memberContacts={memberData.contacts}
            onClose={onClose}
          />
        </div>

        {/* Contenu scrollable */}
        <div className="flex-1 overflow-y-auto bg-gradient-to-b from-gray-50/50 to-white">
          <PaymentSidebarContent
            payment={payment}
            showReceipt={false}
            receiptUrl={null}
          />
        </div>

        {/* Actions fixes en bas */}
        <div className="flex-shrink-0 border-t border-gray-100">
          <div className="px-5 pt-3">
            <CalendarContractLink product="Caisse Spéciale" contractId={payment.contract.id} className="w-full" />
          </div>
          <PaymentSidebarActions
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

      {showReceipt && canSeeAmounts && <PaymentInvoiceModal isOpen onClose={() => setShowReceipt(false)}
        payment={payment} contractData={payment.contract} payments={invoicePayments}
        member={invoiceMember} group={invoiceGroup} allowDownload={canDownloadDocuments} />}

      {/* Modal de paiement */}
      <PaymentCSModal
        isOpen={showPaymentModal && canRecordPayments}
        onClose={() => setShowPaymentModal(false)}
        onSubmit={handlePaymentSubmit}
        title={`Versement pour le mois M${payment.dueMonthIndex + 1}`}
        description={`Enregistrer le versement pour ${memberData.name || "le membre"}`}
        defaultAmount={payment.amount}
        isGroupContract={payment.contract.contractType === "GROUP"}
      />
    </>
  )
}

export default PaymentSidebar
