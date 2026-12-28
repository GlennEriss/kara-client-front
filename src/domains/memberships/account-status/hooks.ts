'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/domains/auth/hooks/useAuth'
import { useAuditLogger } from '@/hooks/useAuditLog'
import { deactivateMemberAccount, reactivateMemberAccount } from './service'

export interface MemberAccountStatusInput {
  memberId: string
  memberName: string
  /** `false` pour désactiver (motif obligatoire), `true` pour réactiver. */
  active: boolean
  reason?: string
}

/** Désactive ou réactive le compte d'un membre, puis le journalise. */
export function useSetMemberAccountStatus() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const { log } = useAuditLogger()

  return useMutation({
    mutationFn: async (input: MemberAccountStatusInput) => {
      if (!user?.uid) throw new Error('Reconnectez-vous pour continuer.')
      const actor = { adminId: user.uid, adminName: user.displayName?.trim() || user.email || 'Administrateur' }
      if (input.active) await reactivateMemberAccount(input.memberId, actor)
      else await deactivateMemberAccount(input.memberId, actor, input.reason ?? '')
      // Bloque (ou débloque) aussi le compte de connexion : un compte désactivé
      // ne peut plus se connecter, ni à l'espace membre ni aux apps. 404 : le
      // membre n'a pas de compte de connexion.
      const response = await fetch('/api/firebase/auth/update-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid: input.memberId, disabled: !input.active }),
      })
      if (!response.ok && response.status !== 404) {
        throw new Error(input.active
          ? 'Fiche réactivée, mais la connexion reste bloquée. Réessayez.'
          : 'Fiche désactivée, mais la connexion n’a pas pu être bloquée. Réessayez.')
      }
      return input
    },
    onSuccess: (input) => {
      for (const key of ['membership-details', 'memberships', 'memberships-list-v2', 'member'])
        void queryClient.invalidateQueries({ queryKey: [key] })
      log({
        action: 'update',
        module: 'members',
        moduleLabel: 'Membres',
        targetType: 'membre',
        targetId: input.memberId,
        description: input.active
          ? `Réactivation du compte de ${input.memberName}`
          : `Désactivation du compte de ${input.memberName} — motif : ${input.reason?.trim()}`,
        metadata: { active: input.active, ...(input.active ? {} : { reason: input.reason?.trim() }) },
      })
    },
  })
}
