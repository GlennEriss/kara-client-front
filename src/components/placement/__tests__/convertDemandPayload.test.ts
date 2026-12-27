import { describe, expect, it } from 'vitest'
import { placementDataFromConvertForm } from '../convertDemandPayload'

const base = { handoverLocation: '  Agence Libreville  ', handoverDate: '2026-12-26', handoverTime: '10:30' }

describe('placementDataFromConvertForm', () => {
  it('mobile money : garde les frais, la date de remise locale et la 1re commission', () => {
    const data = placementDataFromConvertForm({ ...base, paymentMode: 'airtel_money', withFees: false, firstCommissionDate: '2027-01-26' })
    expect(data).toEqual({
      paymentMode: 'airtel_money',
      withFees: false,
      handoverLocation: 'Agence Libreville',
      handoverDate: new Date(2026, 11, 26, 0, 0, 0),
      handoverTime: '10:30',
      firstCommissionDate: new Date('2027-01-26'),
    })
  })

  it('espèces : aucun champ vide ou indéfini, rien que Firestore refuserait', () => {
    const data = placementDataFromConvertForm({ ...base, paymentMode: 'cash', withFees: true, paymentMethodOther: 'Wave' })
    expect(data).not.toHaveProperty('withFees')
    expect(data).not.toHaveProperty('paymentMethodOther')
    expect(data).not.toHaveProperty('firstCommissionDate')
    expect(data).not.toHaveProperty('startDate')
    expect(Object.values(data)).not.toContain(undefined)
  })

  it('autre moyen : garde son nom, sans espaces autour', () => {
    expect(placementDataFromConvertForm({ ...base, paymentMode: 'other', paymentMethodOther: ' Wave ' }).paymentMethodOther).toBe('Wave')
  })
})
