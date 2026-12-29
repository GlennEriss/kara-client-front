'use client'

import { useCallback } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { MemberWithSubscription } from '@/db/member.db'
import { subscriptionRenewalQuote, type SubscriptionPricing, type SubscriptionRenewalQuote } from './model'

export const SUBSCRIPTION_PRICING_QUERY_KEY = ['subscription-pricing'] as const

interface PricingPayload {
  pricing: SubscriptionPricing
  contributions: Record<string, string[]>
}

async function fetchPricing(): Promise<PricingPayload> {
  const response = await fetch('/api/memberships/subscription-pricing', { cache: 'no-store' })
  if (!response.ok) throw new Error('Impossible de calculer les montants de renouvellement.')
  return response.json()
}

/** Tarifs et dons aux œuvres de charité (pour calculer chaque renouvellement). */
export function useSubscriptionPricing(enabled = true) {
  return useQuery({ queryKey: SUBSCRIPTION_PRICING_QUERY_KEY, queryFn: fetchPricing, enabled, staleTime: 60_000 })
}

/**
 * `quoteFor(member)` : montant du renouvellement, ou `null` tant que les
 * données ne sont pas chargées (ou en cas d'erreur).
 */
export function useSubscriptionRenewalQuote(enabled = true) {
  const query = useSubscriptionPricing(enabled)
  const data = query.data
  const quoteFor = useCallback(
    (member: Pick<MemberWithSubscription, 'id' | 'lastSubscription'>): SubscriptionRenewalQuote | null =>
      data ? subscriptionRenewalQuote(member.lastSubscription, data.contributions[member.id], data.pricing) : null,
    [data],
  )
  return { quoteFor, pricing: data?.pricing ?? null, isLoading: query.isLoading, isError: query.isError, refetch: query.refetch }
}

/** Enregistre les tarifs (super admin). */
export function useSaveSubscriptionPricing() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (pricing: SubscriptionPricing) => {
      const response = await fetch('/api/memberships/subscription-pricing', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pricing),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw new Error(body?.error || 'Enregistrement impossible. Réessayez.')
      return body.pricing as SubscriptionPricing
    },
    meta: { skipStatsInvalidation: true },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: SUBSCRIPTION_PRICING_QUERY_KEY }),
  })
}
