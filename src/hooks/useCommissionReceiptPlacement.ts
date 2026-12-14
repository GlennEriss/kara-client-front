"use client"

import { useState } from "react"
import { CommissionPaymentPlacement } from "@/types/types"
import { RepositoryFactory } from "@/factories/RepositoryFactory"
import { openPendingWindow } from "@/lib/open-pending-window"

export function useCommissionReceiptPlacement(commission: CommissionPaymentPlacement) {
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null)
  const [isGenerating, setIsGenerating] = useState(false)

  const generateReceipt = async () => {
    if (receiptUrl) return receiptUrl

    setIsGenerating(true)
    try {
      // Utiliser le repository pour récupérer le document de reçu
      const documentRepository = RepositoryFactory.getDocumentRepository()
      if (commission.receiptDocumentId) {
        const document = await documentRepository.getDocumentById(commission.receiptDocumentId)
        if (document) {
          setReceiptUrl(document.url)
          return document.url
        }
      }
      // Si pas de reçu, essayer avec proofDocumentId
      if (commission.proofDocumentId) {
        const document = await documentRepository.getDocumentById(commission.proofDocumentId)
        if (document) {
          setReceiptUrl(document.url)
          return document.url
        }
      }
      throw new Error("Reçu non disponible")
    } catch (error) {
      console.error("Erreur lors de la génération du reçu:", error)
      throw error
    } finally {
      setIsGenerating(false)
    }
  }

  const downloadReceipt = async () => {
    if (receiptUrl) {
      window.open(receiptUrl, "_blank")
      return
    }
    // Onglet ouvert avant l'appel Firestore : Safari iOS bloque un window.open tardif.
    const pendingWindow = openPendingWindow()
    try {
      const url = await generateReceipt()
      if (url) pendingWindow.navigate(url)
      else pendingWindow.close()
    } catch (error) {
      pendingWindow.close()
      throw error
    }
  }

  return {
    receiptUrl,
    isGenerating,
    generateReceipt,
    downloadReceipt,
  }
}
