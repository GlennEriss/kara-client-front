"use client"

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ModalBody, ModalContent, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useMembershipExport } from '@/domains/memberships/hooks/useMembershipExport'
import type { ExportFormat, QuantityMode, SortOrder, VehicleFilter } from '@/domains/memberships/services/MembershipExportService'
import { MEMBERS_SITUATION_LABELS, type MembersSituation } from '@/domains/memberships/services/MembershipsListService'
import { MEMBERSHIP_TYPE_LABELS, type UserFilters } from '@/types/types'
import { Calendar, Car, Download, Loader2, SortAsc, Users } from 'lucide-react'
import React from 'react'

interface ExportMembershipModalProps {
  isOpen: boolean
  onClose: () => void
  filters: UserFilters
  /** Liste « Autres listes » affichée : l'export ne garde que ces membres. */
  situation?: MembersSituation
}

/** Nom de la liste exportée, tel que l'admin la voit dans la page. */
function exportedListLabel(filters: UserFilters, situation: MembersSituation): string {
  if (situation !== 'all') return MEMBERS_SITUATION_LABELS[situation]
  const types = filters.membershipType ?? []
  if (types.length === 1) return MEMBERSHIP_TYPE_LABELS[types[0]] ?? 'Tous les membres'
  return 'Tous les membres'
}

export default function ExportMembershipModal({ isOpen, onClose, filters, situation = 'all' }: ExportMembershipModalProps) {
  const today = new Date()
  const defaultStart = new Date(today.getFullYear(), 0, 1)

  const [sortOrder, setSortOrder] = React.useState<SortOrder>('A-Z')
  const [quantityMode, setQuantityMode] = React.useState<QuantityMode>('custom')
  const [quantity, setQuantity] = React.useState<number>(50)
  // Par défaut, toutes les dates : une période ne s'applique que si on la choisit.
  const [periodMode, setPeriodMode] = React.useState<'all' | 'period'>('all')
  const [dateStart, setDateStart] = React.useState<string>(formatDateInput(defaultStart))
  const [dateEnd, setDateEnd] = React.useState<string>(formatDateInput(today))
  const [vehicleFilter, setVehicleFilter] = React.useState<VehicleFilter>('all')
  const [exportFormat, setExportFormat] = React.useState<ExportFormat>('excel')

  const { exportMembers, isExporting } = useMembershipExport()

  function formatDateInput(d: Date): string {
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const da = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${da}`
  }

  // « 2024-03-01 » lu comme une date locale (new Date('2024-03-01') serait minuit UTC).
  const parseDateInput = (value: string): Date | null => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
    return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null
  }
  const start = parseDateInput(dateStart)
  const end = parseDateInput(dateEnd)
  const periodError =
    periodMode !== 'period'
      ? null
      : !start || !end
        ? 'Choisissez les deux dates.'
        : start > end
          ? 'La date de début doit précéder la date de fin.'
          : null

  const handleExport = async () => {
    if (periodError) return
    try {
      await exportMembers({
        filters,
        situation,
        format: exportFormat,
        sortOrder,
        quantityMode,
        quantity,
        dateStart: periodMode === 'period' ? start : null,
        dateEnd: periodMode === 'period' ? end : null,
        vehicleFilter,
      })
      onClose()
    } catch (error) {
      // L'erreur est déjà gérée dans le hook (toast)
      console.error('Erreur export:', error)
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !isExporting && !open && onClose()}>
      <ModalContent size="lg">
        <ModalHeader
          icon={Download}
          title="Exporter les membres"
          description="Personnalisez votre export avant de générer le fichier."
        />

        <ModalBody>
          <div className="rounded-lg bg-slate-50 p-3 text-sm" data-testid="export-members-list">
            <p className="text-slate-500">Liste exportée</p>
            <p className="font-semibold text-slate-900">{exportedListLabel(filters, situation)}</p>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#234D65]">
                <Download className="h-3.5 w-3.5" />
                Format d'export
              </p>
              <Select value={exportFormat} onValueChange={(v) => setExportFormat(v as ExportFormat)} disabled={isExporting}>
                <SelectTrigger className="h-11 rounded-xl border-slate-200 bg-white">
                  <SelectValue placeholder="Choisir un format" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="excel">Excel (.xlsx)</SelectItem>
                  <SelectItem value="csv">CSV (.csv)</SelectItem>
                  <SelectItem value="pdf">PDF (.pdf)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#234D65]">
                <Car className="h-3.5 w-3.5" />
                Filtre véhicule
              </p>
              <Select value={vehicleFilter} onValueChange={(v) => setVehicleFilter(v as VehicleFilter)} disabled={isExporting}>
                <SelectTrigger className="h-11 rounded-xl border-slate-200 bg-white">
                  <SelectValue placeholder="Choisir un filtre" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tous les membres</SelectItem>
                  <SelectItem value="with">Membres avec véhicule</SelectItem>
                  <SelectItem value="without">Membres sans véhicule</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#234D65]">
                <SortAsc className="h-3.5 w-3.5" />
                Ordre alphabétique
              </p>
              <Select value={sortOrder} onValueChange={(v) => setSortOrder(v as SortOrder)} disabled={isExporting}>
                <SelectTrigger className="h-11 rounded-xl border-slate-200 bg-white">
                  <SelectValue placeholder="Choisir un ordre" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="A-Z">A - Z</SelectItem>
                  <SelectItem value="Z-A">Z - A</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#234D65]">
                <Users className="h-3.5 w-3.5" />
                Nombre de membres
              </p>
              <div className="flex gap-2">
                <Select value={quantityMode} onValueChange={(v) => setQuantityMode(v as QuantityMode)} disabled={isExporting}>
                  <SelectTrigger className="h-11 w-40 rounded-xl border-slate-200 bg-white">
                    <SelectValue placeholder="Mode" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="custom">Nombre</SelectItem>
                    <SelectItem value="all">Tous</SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  type="number"
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value))}
                  disabled={isExporting || quantityMode === 'all'}
                  className="h-11 w-36 rounded-xl border-slate-200 bg-white"
                  min={1}
                />
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#234D65]">
              <Calendar className="h-3.5 w-3.5" />
              Date d'adhésion
            </p>
            <Select value={periodMode} onValueChange={(v) => setPeriodMode(v as 'all' | 'period')} disabled={isExporting}>
              <SelectTrigger className="mb-3 h-11 rounded-xl border-slate-200 bg-white" aria-label="Date d'adhésion">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Toutes les dates</SelectItem>
                <SelectItem value="period">Adhésion entre deux dates</SelectItem>
              </SelectContent>
            </Select>
            {periodMode === 'period' && (
            <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Date de début</label>
                <Input type="date" value={dateStart} onChange={(e) => setDateStart(e.target.value)} disabled={isExporting} className="h-11 rounded-xl border-slate-200 bg-white" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Date de fin</label>
                <Input type="date" value={dateEnd} onChange={(e) => setDateEnd(e.target.value)} disabled={isExporting} className="h-11 rounded-xl border-slate-200 bg-white" />
              </div>
            </div>
            <p className={`mt-2 text-xs ${periodError ? 'text-red-600' : 'text-slate-500'}`}>
              {periodError ?? 'Date de la colonne « Début adhésion ». Les membres sans date d’adhésion ne sont pas exportés.'}
            </p>
            </>
            )}
          </div>
        </ModalBody>

        <ModalFooter className="flex-col-reverse gap-2 sm:flex-row [&>button]:w-full sm:[&>button]:w-auto">
          <Button variant="outline" onClick={onClose} disabled={isExporting} className="h-10 rounded-xl border-slate-300 px-4 text-slate-700 hover:bg-slate-50">
            Annuler
          </Button>
          <Button onClick={handleExport} disabled={isExporting || !!periodError} className="h-10 rounded-xl bg-gradient-to-r from-[#234D65] to-[#2c5a73] px-5 text-white hover:from-[#2c5a73] hover:to-[#234D65]">
            {isExporting ? (
              <span className="inline-flex items-center"><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Export...</span>
            ) : (
              'Exporter'
            )}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Dialog>
  )
}
