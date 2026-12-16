'use client'

import { insurerLabel } from "@/domains/vehicles/insurance-companies"
import { assetTypeLabel } from '@/domains/vehicles/asset-types'

import MembershipPagination from '@/components/memberships/MembershipPagination'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { VehicleInsurance, VehicleInsuranceListResult } from '@/types/types'
import { Building2, Calendar, Car, CheckCircle2, Eye, MapPin, Pencil, Phone, RefreshCw, Trash2, XCircle } from 'lucide-react'
import { VehicleInsuranceBadge } from './VehicleInsuranceBadge'
import { InsuranceWhatsAppReminderButton } from './InsuranceWhatsAppReminderButton'

interface Props {
  data?: VehicleInsuranceListResult
  isLoading: boolean
  onView: (insurance: VehicleInsurance) => void
  /** Absents = action non autorisée (bouton masqué). */
  onEdit?: (insurance: VehicleInsurance) => void
  onRenew?: (insurance: VehicleInsurance) => void
  onDelete?: (insurance: VehicleInsurance) => void
  /** Déclarations de membres en attente : valider ou refuser. */
  onValidate?: (insurance: VehicleInsurance) => void
  onReject?: (insurance: VehicleInsurance) => void
  onPageChange: (page: number) => void
  onItemsPerPageChange: (limit: number) => void
}


const ENERGY_LABELS: Record<string, string> = {
  essence: 'Essence',
  diesel: 'Diesel',
  electrique: 'Électrique',
  hybride: 'Hybride',
  gaz: 'Gaz',
  autre: 'Autre',
}

export function VehicleInsuranceTable({ data, isLoading, onView, onEdit, onRenew, onDelete, onValidate, onReject, onPageChange, onItemsPerPageChange }: Props) {
  const paginationInfo = data
    ? {
        currentPage: data.page,
        totalPages: Math.max(1, Math.ceil(data.total / data.limit)),
        totalItems: data.total,
        itemsPerPage: data.limit,
        hasNextPage: data.hasNextPage,
        hasPrevPage: data.hasPrevPage,
      }
    : undefined

  return (
    <Card className="rounded-2xl border border-gray-100 bg-white shadow-sm overflow-hidden">
      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-gray-50">
              <TableRow>
                <TableHead>Membre</TableHead>
                <TableHead>Bien assuré</TableHead>
                <TableHead>Assurance</TableHead>
                <TableHead>Montant</TableHead>
                <TableHead>Validité</TableHead>
                <TableHead>Statut</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading &&
                [...Array(5)].map((_, index) => (
                  <TableRow key={`skeleton-${index}`}>
                    <TableCell colSpan={7}>
                      <Skeleton className="h-8 w-full" />
                    </TableCell>
                  </TableRow>
                ))}

              {!isLoading && data?.items.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-10 text-gray-500">
                    Aucun dossier assurance trouvé.
                  </TableCell>
                </TableRow>
              )}

              {data?.items.map(item => {
                const holderFirstName = (item.holderType === 'member' ? item.memberFirstName : item.nonMemberFirstName) || ''
                const holderLastName = (item.holderType === 'member' ? item.memberLastName : item.nonMemberLastName) || ''
                const holderLabel = item.holderType === 'member' ? 'Membre LE KARA' : 'Non-membre'
                const holderReference = item.holderType === 'member' ? (item.memberMatricule || 'Matricule inconnu') : 'Externe'
                const phone = item.primaryPhone || item.memberContacts?.[0] || item.nonMemberPhone1 || ''
                const city = [item.city, item.quarterId ? item.quarter : item.locationType === 'other' ? item.locationDetails : 'Quartier à renseigner'].filter(Boolean).join(' · ')
                const vehicleTypeLabel = assetTypeLabel(item.vehicleType, item.vehicleDescription)
                const energyLabel = item.energySource ? (ENERGY_LABELS[item.energySource] || item.energySource) : ''
                return (
                  <TableRow key={item.id} className="hover:bg-gray-50">
                    <TableCell>
                      <div className="space-y-1">
                        <p className="font-semibold text-gray-900">
                          {holderFirstName} {holderLastName}
                        </p>
                        <p className="text-xs uppercase tracking-wide text-gray-500">{holderLabel}</p>
                        <p className="text-sm text-gray-500">{holderReference}</p>
                        <p className="text-xs text-gray-500">
                          Parrain : {item.sponsorMemberId
                            ? <span className="font-medium text-gray-700">{item.sponsorName || item.sponsorMemberId}</span>
                            : <span className="font-medium text-amber-700">non renseigné</span>}
                        </p>
                        {city && (
                          <p className="text-xs text-gray-500 flex items-center gap-1">
                            <MapPin className="h-3 w-3" />
                            {city}
                          </p>
                        )}
                        {phone && (
                          <p className="text-xs text-gray-500 flex items-center gap-1">
                            <Phone className="h-3 w-3" />
                            {phone}
                          </p>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div>
                        <p className="flex items-center gap-1.5 font-medium text-gray-900">
                          <Car className="h-3.5 w-3.5 text-gray-400 shrink-0" />
                          {item.vehicleBrand} {item.vehicleModel}
                        </p>
                        <p className="text-sm text-gray-500">
                          {vehicleTypeLabel} • {item.plateNumber}
                        </p>
                        {(energyLabel || item.fiscalPower) && (
                          <p className="text-xs text-gray-500">
                            {energyLabel}
                            {energyLabel && item.fiscalPower ? ' • ' : ''}
                            {item.fiscalPower}
                          </p>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div>
                        <p className="flex items-center gap-1.5 font-medium text-gray-900">
                          <Building2 className="h-3.5 w-3.5 text-gray-400 shrink-0" />
                          {insurerLabel(item.insuranceCompany)}
                        </p>
                        <p className="text-sm text-gray-500">{item.policyNumber}</p>
                      </div>
                    </TableCell>
                    <TableCell>
                      <p className="font-semibold text-gray-900">
                        {item.premiumAmount.toLocaleString('fr-FR')} {item.currency}
                      </p>
                      <p className="text-xs text-gray-500">
                        {item.warrantyMonths ? `${item.warrantyMonths} mois de garantie` : 'Durée non renseignée'}
                      </p>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-start gap-1.5 text-sm text-gray-700">
                        <Calendar className="h-3.5 w-3.5 text-gray-400 shrink-0 mt-0.5" />
                        <div>
                          <p>Du {item.startDate.toLocaleDateString('fr-FR')}</p>
                          <p>Au {item.endDate.toLocaleDateString('fr-FR')}</p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      {item.declarationStatus === 'pending' ? (
                        <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                          À valider
                        </span>
                      ) : (
                        <VehicleInsuranceBadge status={item.status} />
                      )}
                      {item.declarationStatus === 'pending' && item.submittedAt && (
                        <p className="mt-1 text-xs text-gray-500">envoyée le {item.submittedAt.toLocaleDateString('fr-FR')}</p>
                      )}
                    </TableCell>
                    <TableCell className="text-right space-x-2">
                      <InsuranceWhatsAppReminderButton insurance={item} iconOnly />
                      <Button variant="ghost" size="icon" onClick={() => onView(item)}>
                        <Eye className="h-4 w-4" />
                      </Button>
                      {onEdit && (
                        <Button variant="ghost" size="icon" onClick={() => onEdit(item)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                      )}
                      {onRenew && (
                        <Button variant="ghost" size="icon" onClick={() => onRenew(item)}>
                          <RefreshCw className="h-4 w-4" />
                        </Button>
                      )}
                      {onValidate && item.declarationStatus === 'pending' && (
                        <Button variant="ghost" size="icon" className="text-emerald-600 hover:text-emerald-700" title="Valider" onClick={() => onValidate(item)}>
                          <CheckCircle2 className="h-4 w-4" />
                        </Button>
                      )}
                      {onReject && item.declarationStatus === 'pending' && (
                        <Button variant="ghost" size="icon" className="text-red-600 hover:text-red-700" title="Refuser" onClick={() => onReject(item)}>
                          <XCircle className="h-4 w-4" />
                        </Button>
                      )}
                      {onDelete && (
                        <Button variant="ghost" size="icon" className="text-red-600 hover:text-red-700" onClick={() => onDelete(item)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>

        {paginationInfo && (
          <div className="border-t p-4">
            <MembershipPagination pagination={paginationInfo} onPageChange={onPageChange} onItemsPerPageChange={onItemsPerPageChange} isLoading={isLoading} />
          </div>
        )}
      </CardContent>
    </Card>
  )
}

