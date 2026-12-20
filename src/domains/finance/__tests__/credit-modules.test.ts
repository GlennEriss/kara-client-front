import { describe, it, expect, vi } from 'vitest'
import { financeActions } from '../registry'
describe('opérations propres aux crédits fixe et aide', () => {
  it.each(['credit-fixe', 'caisse-aide'] as const)(
    'ne propose pas les repos, rajouts, phase fixe et commissions du garant pour %s',
    (module) => {
      const actions = financeActions(module)
      expect(actions.some((a) => a.id === 'payment.create')).toBe(true)
      expect(
        actions.some((a) =>
          [
            'rest.create',
            'contract.rest',
            'contract.extend',
            'contract.fixed',
            'guarantor.pay',
            'guarantor.delete',
          ].includes(a.id),
        ),
      ).toBe(false)
      expect(actions.some((a) => a.id === 'contract.writeoff')).toBe(true)
    },
  )
  it.each([
    ['credit-fixe', 50, 14],
    ['caisse-aide', 5, 3],
  ] as const)(
    'applique les bornes du type %s au formulaire de conversion',
    (module, maxRate, maxMonths) => {
      const action = financeActions(module).find(
        (a) => a.id === 'demand.convert',
      )!
      const rate = action.fields.find((f) => f.key === 'interestRate')!,
        duration = action.fields.find((f) => f.key === 'duration')!
      expect(rate.schema.safeParse(maxRate).success).toBe(true)
      expect(rate.schema.safeParse(maxRate + 1).success).toBe(false)
      expect(duration.schema.safeParse(maxMonths + 1).success).toBe(false)
      expect(
        action.fields.some((f) => f.key === 'guarantorRemunerationPercentage'),
      ).toBe(false)
    },
  )
})

describe('création du contrat de crédit spécial depuis l’app mobile', () => {
  const run = async (demand: Record<string, unknown> | null, data: Record<string, unknown>) => {
    const action = financeActions('credit-speciale').find((a) => a.id === 'demand.convert')!
    const creditSpeciale = {
      getDemandById: vi.fn().mockResolvedValue(demand),
      createContractFromDemand: vi.fn().mockResolvedValue({ id: 'contract' }),
    }
    const context = { services: { creditSpeciale }, caller: { claims: { uid: 'admin' } }, id: 'demand-1', files: {} }
    const result = action.run(context as never, data)
    return { result, creditSpeciale }
  }

  it('la date de décaissement n’est plus exigée par le schéma (reprise sans décaissement)', () => {
    const action = financeActions('credit-speciale').find((a) => a.id === 'demand.convert')!
    const date = action.fields.find((f) => f.key === 'disbursementDate')!
    expect(date.schema.safeParse(undefined).success).toBe(true)
  })

  it('reprise d’un crédit aide : crée le contrat sans décaissement', async () => {
    const { result, creditSpeciale } = await run({ id: 'demand-1', takeover: { sourceContractId: 'MK_CA_1' } }, {})
    await expect(result).resolves.toEqual({ id: 'contract' })
    expect(creditSpeciale.createContractFromDemand).toHaveBeenCalled()
  })

  it('demande ordinaire : refuse sans date de décaissement', async () => {
    const { result, creditSpeciale } = await run({ id: 'demand-1' }, {})
    await expect(result).rejects.toThrow('date de décaissement')
    expect(creditSpeciale.createContractFromDemand).not.toHaveBeenCalled()
  })
})
