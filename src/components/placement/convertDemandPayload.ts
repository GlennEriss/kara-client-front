import type { ConvertDemandToPlacementInput } from '@/schemas/placement.schema'
import type { Placement } from '@/types/types'

/**
 * Données du placement à créer, à partir de la fenêtre « Créer le placement ».
 * Partagé par la liste des demandes et la fiche d'une demande.
 *
 * Pas de `startDate` : le début du placement est la date souhaitée de la
 * demande. La remise des fonds est un événement distinct.
 */
export function placementDataFromConvertForm(formData: ConvertDemandToPlacementInput): Partial<Placement> {
  const [year, month, day] = formData.handoverDate.split('-').map(Number)
  const handoverDate = new Date(year, (month || 1) - 1, day || 1, 0, 0, 0)

  // Firestore rejette `undefined` : on n'ajoute les champs conditionnels que
  // lorsqu'ils sont réellement renseignés.
  const isMobileMoney = formData.paymentMode === 'airtel_money' || formData.paymentMode === 'mobicash'
  const paymentMethodOther = formData.paymentMode === 'other' ? formData.paymentMethodOther?.trim() : undefined

  return {
    paymentMode: formData.paymentMode,
    ...(isMobileMoney && formData.withFees !== undefined ? { withFees: formData.withFees } : {}),
    ...(paymentMethodOther ? { paymentMethodOther } : {}),
    handoverLocation: formData.handoverLocation.trim(),
    handoverDate,
    handoverTime: formData.handoverTime,
    // Même lecture que la date de début (AAAA-MM-JJ) pour comparer les jours.
    ...(formData.firstCommissionDate ? { firstCommissionDate: new Date(formData.firstCommissionDate) } : {}),
  }
}
