'use client'

import { useMyAccess } from '@/hooks/useMyAccess'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
    useMarkAllNotificationsAsRead,
    useMarkNotificationAsRead,
    useUnreadCount,
    useUnreadNotifications,
} from '@/hooks/notifications'
import { cn } from '@/lib/utils'
import {
    isNotificationSoundMuted,
    playNotificationSound,
    setNotificationSoundMuted,
} from '@/lib/notificationSound'
import { Notification } from '@/types/types'
import { Bell, BellRing, Cake, CheckCheck, Volume2, VolumeX } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/hooks/useAuth'
import { enablePush, getPushStatus, listenForegroundMessages, refreshPushToken, type PushStatus } from '@/lib/push'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'

/**
 * Formate une date pour l'affichage
 */
function formatNotificationDate(date: Date): string {
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const notificationDate = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const diffTime = today.getTime() - notificationDate.getTime()
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24))

  if (diffDays === 0) {
    return `Aujourd'hui à ${date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
  } else if (diffDays === 1) {
    return `Hier à ${date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
  } else if (diffDays < 7) {
    return `Il y a ${diffDays} jours`
  } else {
    return date.toLocaleDateString('fr-FR', {
      day: 'numeric',
      month: 'short',
      year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
      hour: '2-digit',
      minute: '2-digit',
    })
  }
}

/**
 * Affiche le badge de priorité pour une notification d'anniversaire
 */
function BirthdayBadge({ daysUntil }: { daysUntil?: number }) {
  if (daysUntil === undefined) return null

  if (daysUntil === 0) {
    return (
      <Badge variant="default" className="bg-green-500 text-white">
        Aujourd'hui
      </Badge>
    )
  } else if (daysUntil === 2) {
    return (
      <Badge variant="secondary" className="bg-blue-500 text-white">
        Dans 2 jours
      </Badge>
    )
  } else if (daysUntil === -1) {
    return (
      <Badge variant="outline" className="bg-gray-100 text-gray-700">
        Hier
      </Badge>
    )
  }

  return null
}

/**
 * Composant pour afficher une notification individuelle
 */
function NotificationItem({
  notification,
  onMarkAsRead,
  onNavigate,
}: {
  notification: Notification
  onMarkAsRead: (id: string) => void
  onNavigate: (path: string) => void
}) {
  const isBirthday = notification.type === 'birthday_reminder'
  const isUnread = !notification.isRead

  const handleClick = () => {
    if (!notification.isRead) {
      onMarkAsRead(notification.id)
    }

    // Navigation selon le type de notification
    if (isBirthday && notification.metadata?.memberId) {
      onNavigate(`/memberships?tab=birthdays`)
    } else if (notification.module === 'memberships' && notification.entityId) {
      // Vérifier si c'est une notification de corrections (demande d'adhésion)
      if (notification.type === 'corrections_submitted' || notification.type === 'corrections_requested' || notification.metadata?.requestId) {
        // Rediriger vers la page des demandes d'adhésion
        onNavigate(`/membership-requests/${notification.entityId}`)
      } else {
        // Sinon, c'est un membre
        onNavigate(`/memberships/${notification.entityId}`)
      }
    } else if (notification.module === 'caisse_imprevue' && notification.metadata?.contractId) {
      // Navigation vers les détails du contrat CI
      onNavigate(`/caisse-imprevue/contrats/${notification.metadata.contractId}`)
    } else if (notification.module === 'caisse_imprevue' && notification.type === 'payment_due' && notification.metadata?.contractId) {
      // Navigation vers la page des versements du contrat
      onNavigate(`/caisse-imprevue/contrats/${notification.metadata.contractId}/versements`)
    } else if (notification.module === 'vehicule') {
      // Déclaration envoyée par un membre : file « À valider » des véhicules.
      onNavigate(notification.metadata?.prospectId ? '/vehicules/prospection' : notification.type === 'vehicle_declared' ? '/vehicules?vue=a-valider' : '/vehicules')
    } else if (notification.module === 'recouvrement' || notification.module === 'rapports_activite') {
      // Rapport d'activité (ou ancien rapport du jour) : section Rapports d'activité.
      const reportId = typeof notification.metadata?.reportId === 'string' ? notification.metadata.reportId : ''
      onNavigate(reportId ? `/rapports-activite?rapport=${encodeURIComponent(reportId)}` : '/rapports-activite')
    } else if (notification.module === 'boutique') {
      // Boutique soumise par un membre : l'annuaire l'affiche dans sa file
      // « À valider ».
      onNavigate('/boutiques')
    }
  }

  return (
    <DropdownMenuItem
      className={cn(
        'flex w-full flex-col items-start gap-2 p-3 cursor-pointer',
        isUnread && 'bg-blue-50 border-l-4 border-l-blue-500'
      )}
      onClick={handleClick}
    >
      <div className="flex items-start gap-3 w-full">
        {isBirthday && (
          <div className="flex-shrink-0 mt-0.5">
            <Cake className="h-4 w-4 text-pink-500" />
          </div>
        )}
        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-semibold text-sm text-gray-900">{notification.title}</p>
            {isBirthday && <BirthdayBadge daysUntil={notification.metadata?.daysUntil} />}
          </div>
          <p className="text-xs text-gray-600 line-clamp-2">{notification.message}</p>
          {isBirthday && notification.metadata?.age && (
            <p className="text-xs text-gray-500">
              {notification.metadata.memberFirstName} {notification.metadata.memberLastName} (
              {notification.metadata.age} ans)
            </p>
          )}
          <p className="text-xs text-gray-400">{formatNotificationDate(notification.createdAt)}</p>
        </div>
        {isUnread && (
          <div className="flex-shrink-0 w-2 h-2 bg-blue-500 rounded-full mt-1.5" />
        )}
      </div>
    </DropdownMenuItem>
  )
}

/** Module de permission correspondant au module d'une notification. */
const NOTIFICATION_MODULE_PERMISSION: Record<string, string> = {
  memberships: 'members',
  vehicule: 'vehicules',
  caisse_speciale: 'caisseSpeciale',
  caisse_imprevue: 'caisseImprevue',
  bienfaiteur: 'bienfaiteur',
  placement: 'placements',
  credit_speciale: 'creditSpeciale',
  boutique: 'boutiques',
}

/**
 * Composant principal NotificationBell
 */
export default function NotificationBell() {
  const router = useRouter()
  const { data: allUnreadCount = 0, isLoading: isLoadingCount } = useUnreadCount()
  const { data: allNotifications = [], isLoading: isLoadingNotifications } =
    useUnreadNotifications(50)
  // Rôles restreints : seulement les notifications de leurs modules (ex. déclarations
  // de véhicules pour le gestionnaire des véhicules).
  // Les rapports d'activité ne concernent que le super administrateur.
  const { isAgent, isSuperAdmin, can } = useMyAccess()
  const notifications = allNotifications.filter((notification) => {
    if (notification.module === 'recouvrement' || notification.module === 'rapports_activite') return isSuperAdmin
    if (!isAgent) return true
    const key =
      notification.type === 'birthday_reminder' ? 'birthdays' : NOTIFICATION_MODULE_PERMISSION[notification.module]
    return !!key && can(`${key}.view`)
  })
  const hiddenUnread = allNotifications.filter((notification) => !notification.isRead).length - notifications.filter((notification) => !notification.isRead).length
  const unreadCount = isAgent ? notifications.filter((notification) => !notification.isRead).length : Math.max(0, allUnreadCount - hiddenUnread)
  const markAsReadMutation = useMarkNotificationAsRead()
  const markAllAsReadMutation = useMarkAllNotificationsAsRead()

  const previousCountRef = useRef<number | null>(null)
  const [isMuted, setIsMuted] = useState<boolean>(false)

  // ---- Push web (FCM) ----
  const { user } = useAuth()
  const [pushStatus, setPushStatus] = useState<PushStatus>('unsupported')
  useEffect(() => {
    let unsub: (() => void) | undefined
    void (async () => {
      const status = await getPushStatus()
      setPushStatus(status)
      if (status === 'granted' && user?.uid) {
        void refreshPushToken([user.uid])
      }
      unsub = await listenForegroundMessages(({ title, body }) => {
        toast(title, { description: body })
      })
    })()
    return () => unsub?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid])

  const handleEnablePush = async () => {
    if (!user?.uid) return
    const status = await enablePush([user.uid])
    setPushStatus(status)
    if (status === 'granted') toast.success('Notifications push activées sur cet appareil')
    else if (status === 'denied') toast.error('Permission refusée — autorisez les notifications dans votre navigateur')
  }

  // Initial muted state from localStorage (client only)
  useEffect(() => {
    setIsMuted(isNotificationSoundMuted())
  }, [])

  // Play sound when the unread count increases (new notification arrived).
  // Skips the very first poll so we don't ring on initial page load.
  useEffect(() => {
    if (isLoadingCount) return
    const previous = previousCountRef.current
    if (previous !== null && unreadCount > previous) {
      playNotificationSound()
    }
    previousCountRef.current = unreadCount
  }, [unreadCount, isLoadingCount])

  const handleToggleMute = (e: React.MouseEvent) => {
    e.stopPropagation()
    const next = !isMuted
    setIsMuted(next)
    setNotificationSoundMuted(next)
  }

  const handleMarkAsRead = (id: string) => {
    markAsReadMutation.mutate(id)
  }

  const handleMarkAllAsRead = () => {
    // Les notifications admin sont partagées : un rôle restreint ne marque que
    // celles qu'il voit, pas celles des autres modules.
    if (isAgent) {
      notifications.filter((notification) => !notification.isRead).forEach((notification) => markAsReadMutation.mutate(notification.id))
      return
    }
    markAllAsReadMutation.mutate()
  }

  const handleNavigate = (path: string) => {
    router.push(path)
  }

  const hasUnreadNotifications = unreadCount > 0

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative">
          <Bell className="h-5 w-5" />
          {!isLoadingCount && hasUnreadNotifications && (
            <Badge
              variant="destructive"
              className="absolute -top-1 -right-1 h-5 w-5 flex items-center justify-center p-0 text-xs"
            >
              {unreadCount > 99 ? '99+' : unreadCount}
            </Badge>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[calc(100vw-1.5rem)] max-w-[400px] max-h-[min(600px,80dvh)] overflow-y-auto">
        <DropdownMenuLabel className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <span>Notifications</span>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              className="h-auto p-1 text-xs"
              onClick={handleToggleMute}
              title={isMuted ? 'Activer le son' : 'Couper le son'}
              aria-label={isMuted ? 'Activer le son des notifications' : 'Couper le son des notifications'}
            >
              {isMuted ? (
                <VolumeX className="h-3.5 w-3.5 text-gray-500" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 text-gray-700" />
              )}
            </Button>
            {hasUnreadNotifications && (
              <Button
                variant="ghost"
                size="sm"
                className="h-auto p-1 text-xs"
                onClick={(e) => {
                  e.stopPropagation()
                  handleMarkAllAsRead()
                }}
                disabled={markAllAsReadMutation.isPending}
              >
                <CheckCheck className="h-3 w-3 mr-1" />
                Tout marquer comme lu
              </Button>
            )}
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {pushStatus === 'default' && user?.uid && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault()
                void handleEnablePush()
              }}
              className="flex w-full items-center gap-2 bg-[#234D65]/5 px-3 py-2.5 text-left text-xs font-medium text-[#234D65] hover:bg-[#234D65]/10"
            >
              <BellRing className="h-4 w-4 shrink-0" />
              Activer les notifications push sur cet appareil
            </button>
            <DropdownMenuSeparator />
          </>
        )}
        {isLoadingNotifications ? (
          <div className="p-4 text-center text-sm text-gray-500">Chargement...</div>
        ) : notifications.length === 0 ? (
          <div className="p-4 text-center text-sm text-gray-500">
            Aucune notification
          </div>
        ) : (
          <div className="max-h-[500px] overflow-y-auto">
            {notifications.map((notification) => (
              <NotificationItem
                key={notification.id}
                notification={notification}
                onMarkAsRead={handleMarkAsRead}
                onNavigate={handleNavigate}
              />
            ))}
            {unreadCount > notifications.length && (
              <p className="px-3 py-2 text-center text-xs text-gray-500">
                Les {notifications.length} plus récentes sur {unreadCount} non lues
              </p>
            )}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

