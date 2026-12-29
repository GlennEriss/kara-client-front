'use client'

import { useEffect, useState } from 'react'
import { HeartHandshake, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useMyAccess } from '@/hooks/useMyAccess'
import { useSaveSubscriptionPricing, useSubscriptionPricing } from '../hooks'
import { formatFcfa, subscriptionPricingError } from '../model'

/**
 * Tarifs du renouvellement d'abonnement (super admin) : montant réduit pour un
 * membre qui a fait un don à une œuvre de charité pendant son abonnement,
 * montant plein sinon. Ils figurent dans les relances et pré-remplissent le
 * formulaire de renouvellement.
 */
export function SubscriptionPricingSettings() {
  const { isSuperAdmin } = useMyAccess()
  const query = useSubscriptionPricing(isSuperAdmin)
  const save = useSaveSubscriptionPricing()
  const [withCharity, setWithCharity] = useState('')
  const [withoutCharity, setWithoutCharity] = useState('')

  const pricing = query.data?.pricing
  useEffect(() => {
    if (!pricing) return
    setWithCharity(String(pricing.withCharity))
    setWithoutCharity(String(pricing.withoutCharity))
  }, [pricing])

  if (!isSuperAdmin) return null

  const values = { withCharity: Number(withCharity), withoutCharity: Number(withoutCharity) }
  const error = withCharity === '' || withoutCharity === '' ? 'Saisissez les deux montants.' : subscriptionPricingError(values)
  const unchanged = !!pricing && values.withCharity === pricing.withCharity && values.withoutCharity === pricing.withoutCharity

  const submit = async () => {
    if (error) return
    try {
      await save.mutateAsync(values)
      toast.success('Tarifs du renouvellement enregistrés')
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Enregistrement impossible. Réessayez.')
    }
  }

  return (
    <Card data-testid="subscription-pricing-settings">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <HeartHandshake className="h-5 w-5 text-[#234D65]" /> Tarifs du renouvellement d’abonnement
        </CardTitle>
        <p className="text-sm text-gray-500">
          Un membre qui a fait au moins un don confirmé à une œuvre de charité pendant son abonnement renouvelle au
          tarif réduit. Le montant apparaît dans les relances (variable {'{{montant}}'}) et pré-remplit le formulaire de
          renouvellement, qui reste modifiable.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {query.isLoading ? (
          <p className="text-sm text-gray-500">Chargement…</p>
        ) : query.isError ? (
          <p className="text-sm text-red-600">Impossible de charger les tarifs. Réessayez plus tard.</p>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="pricing-with-charity">Avec participation à une œuvre de charité (FCFA)</Label>
                <Input id="pricing-with-charity" type="number" min={0} step={1} value={withCharity} onChange={(e) => setWithCharity(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="pricing-without-charity">Sans participation (FCFA)</Label>
                <Input id="pricing-without-charity" type="number" min={0} step={1} value={withoutCharity} onChange={(e) => setWithoutCharity(e.target.value)} />
              </div>
            </div>
            {error ? (
              <p className="text-sm text-red-600">{error}</p>
            ) : (
              <p className="text-sm text-gray-500">
                Avec participation : {formatFcfa(values.withCharity)} · sans participation : {formatFcfa(values.withoutCharity)}
              </p>
            )}
            <Button type="button" onClick={submit} disabled={!!error || unchanged || save.isPending} className="bg-[#234D65] text-white hover:bg-[#1b3b4d]">
              {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Enregistrer les tarifs
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  )
}
