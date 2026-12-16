import { describe, expect, it } from 'vitest'
import {
  CAISSE_IMPREVUE_EXPORT_COLUMNS,
  CAISSE_SPECIALE_EXPORT_COLUMNS,
  caisseImprevueExportRow,
  caisseSpecialeExportRow,
  formatExportCell,
} from './caisse-contract-export'

describe('export des contrats de caisse', () => {
  it('caisse spéciale : colonnes demandées, dans l’ordre', () => {
    const row = caisseSpecialeExportRow(
      {
        id: 'CS-1', caisseType: 'STANDARD', monthlyAmount: 10_000, monthsPlanned: 12, nominalPaid: 30_000,
        contractStartAt: { toDate: () => new Date('2026-01-10T12:00:00Z') },
      },
      { lastName: 'NDONG', firstName: 'Marie' },
      [
        { status: 'PAID', accumulatedAmount: 10_000 },
        { status: 'PAID', accumulatedAmount: 10_000 },
        { status: 'PARTIAL', accumulatedAmount: 5_000 },
        { status: 'DUE', accumulatedAmount: 0 },
      ],
    )
    expect(Object.keys(row)).toEqual([...CAISSE_SPECIALE_EXPORT_COLUMNS])
    expect(row).toMatchObject({
      'ID contrat': 'CS-1', Nom: 'NDONG', Prénom: 'Marie', 'Date début': '10/01/2026',
      'Type de caisse': 'Standard', 'Mensualité (FCFA)': 10_000, 'Nombre de versements': 2,
      'Montant total versé (FCFA)': 25_000, 'Restant (FCFA)': 95_000, 'Durée (mois)': 12,
    })
    expect(row['Date fin']).toMatch(/\/2027$|\/2026$/)
  })

  it('caisse spéciale : groupe sans prénom, caisse libre sans restant', () => {
    const row = caisseSpecialeExportRow(
      { id: 'G', caisseType: 'LIBRE', monthlyAmount: 5_000, monthsPlanned: 6, nominalPaid: 8_000 },
      { groupName: 'Les Amis' },
      [],
    )
    expect(row).toMatchObject({ Nom: 'Les Amis', Prénom: '', 'Montant total versé (FCFA)': 8_000, 'Restant (FCFA)': 0 })
  })

  it('caisse imprévue : montant réellement versé, catégorie du forfait, restant', () => {
    const row = caisseImprevueExportRow(
      {
        id: 'CI-1', memberLastName: 'OBAME', memberFirstName: 'Paul', subscriptionCICode: 'B', subscriptionCILabel: 'Forfait B',
        subscriptionCIAmountPerMonth: 20_000, subscriptionCINominal: 240_000, subscriptionCIDuration: 12,
        paymentFrequency: 'MONTHLY', firstPaymentDate: '2026-02-05',
      },
      [
        { status: 'PAID', accumulatedAmount: 20_000 },
        { status: 'PARTIAL', accumulatedAmount: 7_500 },
      ],
    )
    expect(Object.keys(row)).toEqual([...CAISSE_IMPREVUE_EXPORT_COLUMNS])
    expect(row).toMatchObject({
      Nom: 'OBAME', Prénom: 'Paul', Catégorie: 'Forfait B', 'Date début': '05/02/2026', 'Date fin': '05/02/2027',
      'Nombre de versements': 1, 'Montant total versé (FCFA)': 27_500, 'Restant (FCFA)': 212_500, 'Durée (mois)': 12,
    })
  })

  it('met en forme les montants pour le PDF seulement', () => {
    expect(formatExportCell('Restant (FCFA)', 212500)).toBe('212 500')
    expect(formatExportCell('Durée (mois)', 12)).toBe('12')
  })
})
