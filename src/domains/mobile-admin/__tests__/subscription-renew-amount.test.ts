import { describe, expect, it } from 'vitest'
import { publicAdminAction } from '../server/registry'
import { moneyField } from '@/domains/finance/actions'

const renew = { id: 'subscription.renew', label: 'Renouveler l’abonnement', permission: 'members.edit', scope: 'contract', fields: [moneyField('paymentAmount', 'Montant (FCFA)')] } as never

describe('renouvellement depuis l’app : montant proposé', () => {
  it('pré-remplit le montant et explique pourquoi', () => {
    const action = publicAdminAction(renew, { subscriptionRenewal: { amount: 10_000, amountLabel: '10 000 FCFA', participated: true } })
    const field = action.fields.find((f: { key: string }) => f.key === 'paymentAmount') as { initial?: unknown; help?: string }
    expect(field.initial).toBe(10_000)
    expect(field.help).toContain('don à une œuvre de charité pendant l’abonnement')
  })

  it('laisse le champ à saisir sans montant calculé', () => {
    const field = publicAdminAction(renew, {}).fields.find((f: { key: string }) => f.key === 'paymentAmount') as { initial?: unknown }
    expect(field.initial).toBeUndefined()
  })
})
