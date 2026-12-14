import { describe, expect, it } from 'vitest'
import { financeContractTotals, financeDemandTotals } from '../server/selection-totals'

const value = (totals: { label: string; value: number }[], label: string) =>
  totals.find((item) => item.label.startsWith(label))?.value

describe('totaux mobiles de la sélection', () => {
  it('reprend le retard calculé pour les cartes de crédit', () => {
    const rows = [
      { id: 'a', status: 'ACTIVE', amount: 100_000, totalAmount: 120_000, amountPaid: 20_000, amountRemaining: 100_000, financeView: { overdue: true } },
      { id: 'b', status: 'ACTIVE', amount: 50_000, totalAmount: 60_000, amountPaid: 0, amountRemaining: 60_000, financeView: { overdue: false } },
    ]
    const totals = financeContractTotals(rows, 'credit-speciale', new Date('2026-12-14'))
    expect(value(totals, 'Capital prêté')).toBe(150_000)
    expect(value(totals, 'Reste dû en retard')).toBe(100_000)
  })

  it('lit le retard caisse imprévue depuis la carte projetée', () => {
    const rows = [
      { id: 'c', status: 'ACTIVE', totalMonthsPaid: 2, subscriptionCIAmountPerMonth: 10_000, subscriptionCINominal: 120_000, contractCard: { overdueSummary: { amount: 10_000, months: 1 } } },
    ]
    const totals = financeContractTotals(rows, 'caisse-imprevue')
    expect(value(totals, 'Cotisations encaissées')).toBe(20_000)
  })

  it('calcule les totaux des demandes selon le module', () => {
    expect(financeDemandTotals([{ status: 'PENDING', subscriptionCIAmountPerMonth: 5_000 }], 'caisse-imprevue').length).toBeGreaterThan(0)
  })
})
