'use client'

import { MessageCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { generateWhatsAppUrl } from '@/domains/memberships/utils/whatsappUrl'
import { getInsuranceHolderPhone, insuranceReminderTemplate } from '@/utils/vehicule/insuranceReminder'
import { useRenderMessageTemplate } from '@/domains/messaging/hooks/useMessageTemplates'
import { messageCivility } from '@/domains/messaging/utils/renderTemplate'
import { getUserById } from '@/db/user.db'
import { useAuditLogger } from '@/hooks/useAuditLog'
import { VEHICLE_AUDIT_MODULE } from '@/constantes/audit-modules'
import type { VehicleInsurance } from '@/types/types'

interface Props {
  insurance: VehicleInsurance
  /** Bouton icône compact (pour les lignes de tableau) ou bouton avec libellé. */
  iconOnly?: boolean
  className?: string
}

/**
 * Bouton « Rappel WhatsApp » : ouvre WhatsApp (wa.me) avec un message pré-rempli
 * rappelant au titulaire l'échéance de son assurance véhicule. Désactivé s'il n'y
 * a pas de numéro exploitable.
 */
export function InsuranceWhatsAppReminderButton({ insurance, iconOnly = false, className }: Props) {
  const phone = getInsuranceHolderPhone(insurance)
  const disabled = !phone
  // Texte personnalisable dans Système → Modèles de messages.
  const renderMessage = useRenderMessageTemplate()
  const { log } = useAuditLogger()

  const handleClick = async () => {
    if (!phone) {
      toast.error('Aucun numéro de téléphone pour ce titulaire')
      return
    }
    const memberId = insurance.holderType === 'member' ? insurance.memberId : undefined
    // Ouvrir pendant le clic pour garder la fenêtre autorisée pendant la lecture du membre.
    const tab = memberId ? window.open('about:blank', '_blank') : null
    if (tab) tab.opener = null
    try {
      const member = memberId ? await getUserById(memberId).catch(() => null) : null
      const { key, variables } = insuranceReminderTemplate(insurance)
      const url = generateWhatsAppUrl(phone, renderMessage(key, {
        ...variables,
        civilite: messageCivility(member?.gender),
      }))
      if (tab) tab.location.replace(url)
      else window.open(url, '_blank', 'noopener,noreferrer')
      log({
        action: 'other',
        ...VEHICLE_AUDIT_MODULE,
        targetType: 'assurance',
        targetId: insurance.id,
        description: `Ouverture d'un rappel WhatsApp pour une assurance véhicule${insurance.plateNumber ? ` (${insurance.plateNumber})` : ''}`,
      })
    } catch {
      tab?.close()
      toast.error('Numéro de téléphone invalide')
    }
  }

  if (iconOnly) {
    return (
      <Button
        variant="ghost"
        size="icon"
        onClick={handleClick}
        disabled={disabled}
        title={disabled ? 'Aucun numéro disponible' : 'Envoyer un rappel WhatsApp'}
        className={className}
      >
        <MessageCircle className={`h-4 w-4 ${disabled ? 'text-gray-300' : 'text-green-600'}`} />
      </Button>
    )
  }

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={handleClick}
      disabled={disabled}
      title={disabled ? 'Aucun numéro disponible' : undefined}
      className={`border-green-200 text-green-700 hover:bg-green-50 ${className ?? ''}`}
    >
      <MessageCircle className="mr-1 h-3.5 w-3.5" />
      Rappel WhatsApp
    </Button>
  )
}
