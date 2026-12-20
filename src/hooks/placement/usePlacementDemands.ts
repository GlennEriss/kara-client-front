import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ServiceFactory } from '@/factories/ServiceFactory'
import { PLACEMENT_AUDIT_MODULE } from '@/constantes/audit-modules'
import { useAuditLogger } from '@/hooks/useAuditLog'
import { useAuth } from '../useAuth'
import { toast } from 'sonner'
import { PlacementDemandFilters } from '@/types/types'
import { PlacementDemandFormInput, approveDemandSchema, rejectDemandSchema, reopenDemandSchema } from '@/schemas/placement.schema'
import { z } from 'zod'

const service = ServiceFactory.getPlacementService()

/**
 * Hook pour récupérer la liste des demandes avec filtres
 */
export function usePlacementDemands(filters?: PlacementDemandFilters) {
    return useQuery({
        queryKey: ['placementDemands', filters],
        queryFn: () => service.getDemandsWithFilters(filters),
        staleTime: 30 * 1000, // 30 secondes
    })
}

/**
 * Hook pour récupérer une demande par ID
 */
export function usePlacementDemand(id: string) {
    return useQuery({
        queryKey: ['placementDemand', id],
        queryFn: () => service.getDemandById(id),
        enabled: !!id,
        staleTime: 30 * 1000,
    })
}

/**
 * Hook pour récupérer les statistiques des demandes
 */
export function usePlacementDemandsStats(filters?: PlacementDemandFilters) {
    return useQuery({
        queryKey: ['placementDemandsStats', filters],
        queryFn: () => service.getDemandsStats(filters),
        staleTime: 2 * 60 * 1000, // 2 minutes
    })
}

/**
 * Hook pour les mutations (create, approve, reject, reopen, convert)
 */
export function usePlacementDemandMutations() {
    const qc = useQueryClient()
    const { user } = useAuth()
    const { log } = useAuditLogger()

    const create = useMutation({
        mutationFn: (data: PlacementDemandFormInput) => {
            if (!user?.uid) throw new Error('Utilisateur non authentifié')
            return service.createDemand(data as any, user.uid)
        },
        onSuccess: (result: any) => {
            qc.invalidateQueries({ queryKey: ['placementDemands'] })
            qc.invalidateQueries({ queryKey: ['placementDemandsStats'] })
            log({ action: 'create', ...PLACEMENT_AUDIT_MODULE, targetType: 'demande', targetId: result?.id, description: 'Création d\'une demande de placement' })
            toast.success('Demande créée avec succès')
        },
        onError: (error: any) => {
            toast.error(error?.message || 'Erreur lors de la création de la demande')
        },
    })

    const approve = useMutation({
        mutationFn: ({ demandId, reason }: { demandId: string; reason: string }) => {
            if (!user?.uid) throw new Error('Utilisateur non authentifié')
            // Valider avec Zod
            approveDemandSchema.parse({ reason })
            return service.approveDemand(demandId, user.uid, reason)
        },
        onSuccess: (_result, variables) => {
            qc.invalidateQueries({ queryKey: ['placementDemands'] })
            qc.invalidateQueries({ queryKey: ['placementDemandsStats'] })
            qc.invalidateQueries({ queryKey: ['placementDemand'] })
            log({ action: 'validate', ...PLACEMENT_AUDIT_MODULE, targetType: 'demande', targetId: variables.demandId, description: 'Acceptation d\'une demande de placement' })
            toast.success('Demande acceptée avec succès')
        },
        onError: (error: any) => {
            if (error instanceof z.ZodError) {
                toast.error(error.issues[0]?.message || 'Erreur de validation')
            } else {
                toast.error(error?.message || 'Erreur lors de l\'acceptation de la demande')
            }
        },
    })

    const reject = useMutation({
        mutationFn: ({ demandId, reason }: { demandId: string; reason: string }) => {
            if (!user?.uid) throw new Error('Utilisateur non authentifié')
            // Valider avec Zod
            rejectDemandSchema.parse({ reason })
            return service.rejectDemand(demandId, user.uid, reason)
        },
        onSuccess: (_result, variables) => {
            qc.invalidateQueries({ queryKey: ['placementDemands'] })
            qc.invalidateQueries({ queryKey: ['placementDemandsStats'] })
            qc.invalidateQueries({ queryKey: ['placementDemand'] })
            log({ action: 'reject', ...PLACEMENT_AUDIT_MODULE, targetType: 'demande', targetId: variables.demandId, description: 'Refus d\'une demande de placement' })
            toast.success('Demande refusée')
        },
        onError: (error: any) => {
            if (error instanceof z.ZodError) {
                toast.error(error.issues[0]?.message || 'Erreur de validation')
            } else {
                toast.error(error?.message || 'Erreur lors du refus de la demande')
            }
        },
    })

    const reopen = useMutation({
        mutationFn: ({ demandId, reason }: { demandId: string; reason: string }) => {
            if (!user?.uid) throw new Error('Utilisateur non authentifié')
            // Valider avec Zod
            reopenDemandSchema.parse({ reason })
            return service.reopenDemand(demandId, user.uid, reason)
        },
        onSuccess: (_result, variables) => {
            qc.invalidateQueries({ queryKey: ['placementDemands'] })
            qc.invalidateQueries({ queryKey: ['placementDemandsStats'] })
            qc.invalidateQueries({ queryKey: ['placementDemand'] })
            log({ action: 'update', ...PLACEMENT_AUDIT_MODULE, targetType: 'demande', targetId: variables.demandId, description: 'Réouverture d\'une demande de placement' })
        },
        onError: (error: any) => {
            if (error instanceof z.ZodError) {
                toast.error(error.issues[0]?.message || 'Erreur de validation')
            } else {
                toast.error(error?.message || 'Erreur lors de la réouverture de la demande')
            }
        },
    })

    const convert = useMutation({
        mutationFn: ({ demandId, placementData }: { demandId: string; placementData?: any }) => {
            if (!user?.uid) throw new Error('Utilisateur non authentifié')
            return service.convertDemandToPlacement(demandId, user.uid, placementData)
        },
        onSuccess: (result, variables) => {
            qc.invalidateQueries({ queryKey: ['placementDemands'] })
            qc.invalidateQueries({ queryKey: ['placementDemandsStats'] })
            qc.invalidateQueries({ queryKey: ['placementDemand'] })
            if (result?.placement) {
                qc.invalidateQueries({ queryKey: ['placements'] })
            }
            log({
                action: 'validate',
                ...PLACEMENT_AUDIT_MODULE,
                targetType: 'demande',
                targetId: variables.demandId,
                description: 'Conversion d\'une demande en placement',
                metadata: { placementId: result?.placement?.id },
            })
            toast.success('Placement créé avec succès')
        },
        onError: (error: any) => {
            toast.error(error?.message || 'Erreur lors de la conversion en placement')
        },
    })

    const remove = useMutation({
        mutationFn: (demandId: string) => service.deleteDemand(demandId),
        onSuccess: (_, demandId) => {
            qc.invalidateQueries({ queryKey: ['placementDemands'] })
            qc.invalidateQueries({ queryKey: ['placementDemandsStats'] })
            qc.invalidateQueries({ queryKey: ['placementDemand'] })
            // Le placement issu de la demande est supprimé avec elle.
            qc.invalidateQueries({ queryKey: ['placements'] })
            log({
                action: 'delete',
                ...PLACEMENT_AUDIT_MODULE,
                targetType: 'demande',
                targetId: demandId,
                description: 'Suppression d\'une demande de placement (et de son placement s\'il existe)',
            })
            toast.success('Demande supprimée')
        },
        onError: (error: any) => {
            toast.error(error?.message || 'Erreur lors de la suppression de la demande')
        },
    })

    return {
        create,
        approve,
        reject,
        reopen,
        convert,
        remove,
    }
}

