'use client'

import { useMemo, useState } from 'react'
import { CalendarClock, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { ModalBody, ModalContent, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAdmins } from '@/hooks/useAdmins'
import { usePlannedCallBatches, useScheduleCallBatch } from '@/hooks/useCallPlans'
import { ADMIN_ROLE_LABELS, type AdminUser } from '@/db/admin.db'
import { effectivePermissions, restrictedRoleOf } from '@/constantes/permissions'
import type { CallPlanTarget } from '@/services/call-logs/callPlan'
import { callPlanToday, isValidCallPlanDate, plannedCallBatchLabel } from '@/utils/call-plan-dates'
import { CallPlanDatePicker } from './CallPlanDatePicker'

/** Reproduit le calcul d'accès de la plateforme pour le module Calendrier. */
function canAccessCalendar(admin: AdminUser): boolean {
  if (admin.roles.includes('SuperAdmin')) return true

  const restrictedRole = restrictedRoleOf(admin.roles)
  // Une ancienne fiche non restreinte sans permissions explicites conserve
  // l'accès complet, comme dans `useMyAccess`.
  if (!restrictedRole && admin.permissions === undefined) return true

  const permissions = effectivePermissions(admin.permissions ?? [], {
    version: admin.permissionsVersion,
    restrictedRole,
  })
  return permissions.includes('calendar.view')
}

const NEW_BATCH = 'new'

function adminRoleLabel(admin: AdminUser): string {
  return admin.roles.map((role) => ADMIN_ROLE_LABELS[role] ?? role).join(' / ') || 'Compte administratif'
}

interface ScheduleCallBatchDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Produit affiché dans la description (« … dans Caisse spéciale »). */
  product: string
  /** Personnes à appeler, une tâche par personne. */
  targets: CallPlanTarget[]
  /** Appelé après une planification réussie (pour vider la sélection). */
  onScheduled?: () => void
}

/**
 * Fenêtre « Planifier le lot d'appels », commune aux retards et aux
 * versements à venir : date, attribution facultative, puis création du lot.
 */
export function ScheduleCallBatchDialog({ open, onOpenChange, product, targets, onScheduled }: ScheduleCallBatchDialogProps) {
  const [scheduledDate, setScheduledDate] = useState(callPlanToday())
  const [assigneeId, setAssigneeId] = useState('unassigned')
  const [batchChoice, setBatchChoice] = useState(NEW_BATCH)
  const scheduleBatch = useScheduleCallBatch()
  const { data: plannedBatches = [] } = usePlannedCallBatches(open)
  const existingBatch = plannedBatches.find((batch) => batch.batchId === batchChoice)
  const { data: adminsPage } = useAdmins({}, 1, 100)
  const eligibleAdmins = useMemo(
    () => (adminsPage?.data ?? []).filter((admin) =>
      admin.isActive && !!admin.email && canAccessCalendar(admin)
    ),
    [adminsPage],
  )
  const count = targets.length

  const handleSchedule = async () => {
    if (count === 0) return
    const selectedAdmin = eligibleAdmins.find((admin) => admin.id === assigneeId)
    try {
      const created = await scheduleBatch.mutateAsync(existingBatch ? {
        // La date et l'agent du lot existant s'appliquent.
        scheduledDate: existingBatch.scheduledDate,
        assignee: existingBatch.assignee,
        batchId: existingBatch.batchId,
        targets,
      } : {
        scheduledDate,
        assignee: selectedAdmin?.email
          ? {
              adminId: selectedAdmin.id,
              email: selectedAdmin.email,
              name: `${selectedAdmin.firstName} ${selectedAdmin.lastName}`.trim() || selectedAdmin.email,
            }
          : undefined,
        targets,
      })
      toast.success(created
        ? `${created} appel${created > 1 ? 's' : ''} ${existingBatch ? 'ajouté' : 'planifié'}${created > 1 ? 's' : ''}${existingBatch ? ' au lot' : ''}`
        : 'Les personnes sélectionnées sont déjà planifiées à cette date.')
      onScheduled?.()
      onOpenChange(false)
      setAssigneeId('unassigned')
      setBatchChoice(NEW_BATCH)
    } catch (error) {
      console.error('[callPlan] planification impossible:', error)
      toast.error(error instanceof Error ? error.message : "Le lot d'appels n'a pas pu être planifié.")
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <ModalContent size="md">
        <ModalHeader
          icon={CalendarClock}
          title="Planifier le lot d'appels"
          description={`${count} personne${count > 1 ? 's' : ''} sélectionnée${count > 1 ? 's' : ''} dans ${product}.`}
        />

        <ModalBody>
          <div className="space-y-2">
            <Label htmlFor="call-plan-batch">Lot</Label>
            <Select value={existingBatch ? batchChoice : NEW_BATCH} onValueChange={setBatchChoice}>
              <SelectTrigger id="call-plan-batch">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NEW_BATCH}>Nouveau lot</SelectItem>
                {plannedBatches.map((batch) => (
                  <SelectItem key={batch.batchId} value={batch.batchId}>{plannedCallBatchLabel(batch)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {existingBatch && (
              <p className="text-xs text-gray-500">
                Les appels rejoignent ce lot, à sa date et avec son agent. Une personne déjà présente garde un seul appel,
                complété avec ses retards ou ses échéances à venir.
              </p>
            )}
          </div>

          {!existingBatch && <CallPlanDatePicker id="call-plan-date" value={scheduledDate} onChange={setScheduledDate} />}

          {!existingBatch && <div className="space-y-2">
            <Label htmlFor="call-plan-assignee">Attribuer le lot (facultatif)</Label>
            <Select value={assigneeId} onValueChange={setAssigneeId}>
              <SelectTrigger id="call-plan-assignee">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="unassigned">Non attribué — visible par tous</SelectItem>
                {eligibleAdmins.map((admin) => (
                  <SelectItem key={admin.id} value={admin.id}>
                    {`${admin.firstName} ${admin.lastName}`.trim() || admin.email} — {adminRoleLabel(admin)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>}
        </ModalBody>

        <ModalFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={scheduleBatch.isPending}>Annuler</Button>
          <Button className="bg-[#234D65] hover:bg-[#1b3b4d] text-white" onClick={handleSchedule} disabled={scheduleBatch.isPending || count === 0 || (!existingBatch && !isValidCallPlanDate(scheduledDate))}>
            {scheduleBatch.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {existingBatch ? 'Ajouter' : 'Planifier'} {count} appel{count > 1 ? 's' : ''}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Dialog>
  )
}
