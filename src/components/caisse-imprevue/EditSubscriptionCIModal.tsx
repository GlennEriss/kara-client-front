'use client'
import SelectApp from '@/components/forms/SelectApp'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog } from '@/components/ui/dialog'
import { ModalBody, ModalContent, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SUBSCRIPTION_CODE_OPTIONS } from '@/constantes/subscription-codes'
import { useAuth } from '@/hooks/useAuth'
import { subscriptionCISchema, type SubscriptionCIFormData } from '@/schemas/caisse-imprevue.schema'
import { SubscriptionCI } from '@/types/types'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { useSubscriptionCI } from './SubscriptionCIContext'

interface EditSubscriptionCIModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  subscription: SubscriptionCI | null
}

export default function EditSubscriptionCIModal({ 
  open, 
  onOpenChange, 
  subscription 
}: EditSubscriptionCIModalProps) {
  const { updateSubscription } = useSubscriptionCI()
  const { user } = useAuth()

  const form = useForm<SubscriptionCIFormData>({
    resolver: zodResolver(subscriptionCISchema),
    defaultValues: subscription ? {
      label: subscription.label || '',
      code: subscription.code,
      amountPerMonth: subscription.amountPerMonth,
      nominal: subscription.nominal,
      durationInMonths: subscription.durationInMonths,
      penaltyRate: subscription.penaltyRate,
      penaltyDelayDays: subscription.penaltyDelayDays,
      supportMin: subscription.supportMin,
      supportMax: subscription.supportMax,
      status: subscription.status,
    } : undefined,
  })

  // Réinitialiser le formulaire quand la subscription change
  useEffect(() => {
    if (subscription) {
      form.reset({
        label: subscription.label || '',
        code: subscription.code,
        amountPerMonth: subscription.amountPerMonth,
        nominal: subscription.nominal,
        durationInMonths: subscription.durationInMonths,
        penaltyRate: subscription.penaltyRate,
        penaltyDelayDays: subscription.penaltyDelayDays,
        supportMin: subscription.supportMin,
        supportMax: subscription.supportMax,
        status: subscription.status,
      })
    }
  }, [subscription, form])

  // Comme à la création : le nominal suit toujours montant mensuel × durée.
  const amountPerMonth = form.watch('amountPerMonth')
  const durationInMonths = form.watch('durationInMonths')
  useEffect(() => {
    if (!subscription) return
    form.setValue('nominal', (amountPerMonth || 0) * (durationInMonths || 0))
  }, [amountPerMonth, durationInMonths, subscription, form])

  const onSubmit = async (data: SubscriptionCIFormData) => {
    if (!subscription) return

    // Préparer les données pour la mise à jour
    const updateData = {
      ...data,
      nominal: (data.amountPerMonth || 0) * (data.durationInMonths || 0),
      updatedAt: new Date(),
      updatedBy: user?.uid || '',
      status: data.status as 'ACTIVE' | 'INACTIVE',
    }

    // Utiliser la mutation de React Query
    updateSubscription.mutate(
      { id: subscription.id, data: updateData },
      {
        onSuccess: () => {
          onOpenChange(false)
          // Toast géré par le hook de mutation
        },
        // Erreur gérée par le hook de mutation
      }
    )
  }

  if (!subscription) return null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <ModalContent size="3xl">
        <ModalHeader
          title={`Modifier le forfait ${subscription.code}`}
          description="Modifiez les paramètres du forfait"
        />

        <ModalBody>
        <Form {...form}>
          <form id="edit-subscription-form" onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            {/* Section 1: Identification */}
            <Card>
              <CardContent className="pt-6 space-y-4">
                <h3 className="font-semibold text-lg">Identification du forfait</h3>
                
                <FormField
                  control={form.control}
                  name="label"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Libellé du forfait</FormLabel>
                      <FormControl>
                        <Input placeholder="Ex: Forfait Hospitalisation" {...field} />
                      </FormControl>
                      <FormDescription>
                        Nom descriptif pour identifier ce forfait
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="code"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Code du forfait *</FormLabel>
                      <FormControl>
                        <SelectApp
                          options={SUBSCRIPTION_CODE_OPTIONS}
                          value={field.value}
                          onChange={field.onChange}
                          placeholder="Sélectionner un code (A-Z)"
                          disabled
                        />
                      </FormControl>
                      <FormDescription>
                        Le code ne peut pas être modifié après la création
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

            {/* Section 2: Configuration financière */}
            <Card>
              <CardContent className="pt-6 space-y-4">
                <h3 className="font-semibold text-lg">Configuration financière</h3>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="amountPerMonth"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Montant mensuel (FCFA) *</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            {...field}
                            onChange={(e) => field.onChange(parseInt(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="nominal"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Nominal (FCFA) *</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            {...field}
                            disabled
                            className="bg-gray-100 cursor-not-allowed"
                          />
                        </FormControl>
                        <FormDescription>
                          Calculé automatiquement : montant mensuel × durée
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="supportMin"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Appui minimum (FCFA) *</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            {...field}
                            onChange={(e) => field.onChange(parseInt(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="supportMax"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Appui maximum (FCFA) *</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            {...field}
                            onChange={(e) => field.onChange(parseInt(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </CardContent>
            </Card>

            {/* Section 3: Paramètres */}
            <Card>
              <CardContent className="pt-6 space-y-4">
                <h3 className="font-semibold text-lg">Paramètres du forfait</h3>
                
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <FormField
                    control={form.control}
                    name="durationInMonths"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Durée (en mois) *</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            {...field}
                            onChange={(e) => field.onChange(parseInt(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="penaltyRate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Taux de pénalité (%) *</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            step="0.1"
                            {...field}
                            onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="penaltyDelayDays"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Délai pénalités (jours) *</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            {...field}
                            onChange={(e) => field.onChange(parseInt(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <FormField
                  control={form.control}
                  name="status"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Statut *</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="ACTIVE">Actif</SelectItem>
                          <SelectItem value="INACTIVE">Inactif</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormDescription>
                        Les forfaits actifs sont disponibles pour les souscriptions
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

          </form>
        </Form>
        </ModalBody>

        <ModalFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={updateSubscription.isPending}
          >
            Annuler
          </Button>
          <Button
            type="submit"
            form="edit-subscription-form"
            className="bg-[#224D62] hover:bg-[#2c5a73]"
            disabled={updateSubscription.isPending}
          >
            {updateSubscription.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            Enregistrer les modifications
          </Button>
        </ModalFooter>
      </ModalContent>
    </Dialog>
  )
}
