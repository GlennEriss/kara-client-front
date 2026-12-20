import { describe, expect, it } from 'vitest'
import type { CommissionPaymentPlacement, Placement } from '@/types/types'
import { buildPlacementSchedule, buildPlacementSummaryPdf, placementSummaryFileName } from '../placementSummaryPdf'

const day = (value: string) => new Date(value)

const placement = (patch: Partial<Placement> = {}): Placement =>
  ({
    id: 'MK_BF_9339030226_171226_1151',
    benefactorId: '9339.MK.030226',
    benefactorName: 'NGOLET ALICE BERTILLE',
    amount: 1_000_000,
    rate: 5,
    periodMonths: 3,
    payoutMode: 'MonthlyCommission_CapitalEnd',
    commissionConvention: 'arrears',
    status: 'Active',
    startDate: day('2026-08-25'),
    endDate: day('2026-11-25'),
    createdAt: day('2026-08-25'),
    updatedAt: day('2026-08-25'),
    createdBy: 'admin',
    ...patch,
  }) as Placement

const commission = (
  id: string,
  dueDate: string,
  patch: Partial<CommissionPaymentPlacement> = {},
): CommissionPaymentPlacement =>
  ({
    id,
    placementId: 'p',
    dueDate: day(dueDate),
    amount: 50_000,
    status: 'Due',
    createdAt: day('2026-08-25'),
    updatedAt: day('2026-08-25'),
    createdBy: 'admin',
    ...patch,
  }) as CommissionPaymentPlacement

describe('récapitulatif de placement', () => {
  it('liste les commissions dans l’ordre puis le capital, avec ce qui est versé et ce qui reste', () => {
    const schedule = buildPlacementSchedule({
      placement: placement(),
      commissions: [
        commission('c3', '2026-11-25'),
        commission('c1', '2026-09-25', { status: 'Paid', paidAmount: 50_000, paidAt: day('2026-09-26') }),
        commission('c2', '2026-10-25'),
      ],
      now: day('2026-11-01'),
    })

    expect(schedule.forecast).toBe(false)
    expect(schedule.lines.map((line) => [line.label, line.amount, line.paidAmount, line.status])).toEqual([
      ['Commission 1/3', 50_000, 50_000, 'paid'],
      ['Commission 2/3', 50_000, 0, 'overdue'],
      ['Commission 3/3', 50_000, 0, 'upcoming'],
      ['Remboursement du capital', 1_000_000, 0, 'upcoming'],
    ])
    expect(schedule.lines[0].statusLabel).toBe('Versée le 26/09/2026')
    expect(schedule.totals).toEqual({ commissions: 150_000, planned: 1_150_000, paid: 50_000, remaining: 1_100_000 })
  })

  it('brouillon : échéancier prévisionnel à partir de la date de 1re commission choisie', () => {
    const schedule = buildPlacementSchedule({
      placement: placement({ status: 'Draft', endDate: undefined, firstCommissionDate: day('2026-09-10') }),
      commissions: [],
      now: day('2026-08-25'),
    })

    expect(schedule.forecast).toBe(true)
    expect(schedule.lines.map((line) => [line.dueDate?.toISOString().slice(0, 10), line.statusLabel])).toEqual([
      ['2026-09-10', 'Prévue'],
      ['2026-10-10', 'Prévue'],
      ['2026-11-10', 'Prévue'],
      ['2026-11-10', 'Prévu'],
    ])
  })

  it('tout à la fin : une commission totale et le capital à la date de fin', () => {
    const schedule = buildPlacementSchedule({
      placement: placement({ payoutMode: 'CapitalPlusCommission_End' }),
      commissions: [commission('c', '2026-11-25', { amount: 150_000 })],
      now: day('2026-09-01'),
    })

    expect(schedule.lines.map((line) => [line.label, line.amount])).toEqual([
      ['Commissions (3 mois)', 150_000],
      ['Remboursement du capital', 1_000_000],
    ])
  })

  it('sortie anticipée : commissions annulées exclues, capital remboursé à la date de sortie', () => {
    const schedule = buildPlacementSchedule({
      placement: placement({ status: 'EarlyExit' }),
      commissions: [
        commission('c1', '2026-09-25', { status: 'Paid', paidAmount: 50_000, paidAt: day('2026-10-02'), settledByEarlyExit: true }),
        commission('c2', '2026-10-25', { status: 'Canceled' }),
        commission('c3', '2026-11-25', { status: 'Canceled' }),
      ],
      earlyExit: { paymentDate: day('2026-10-02') } as never,
      now: day('2026-10-05'),
    })

    expect(schedule.lines.map((line) => [line.label, line.statusLabel])).toEqual([
      ['Commission 1/1', 'Réglée avec la sortie anticipée'],
      ['Capital (sortie anticipée)', 'Remboursé le 02/10/2026'],
    ])
    expect(schedule.totals.remaining).toBe(0)
  })

  it('génère un PDF lisible avec le nom de fichier du placement', async () => {
    const doc = await buildPlacementSummaryPdf({
      placement: placement(),
      commissions: [commission('c1', '2026-09-25'), commission('c2', '2026-10-25'), commission('c3', '2026-11-25')],
      member: null,
      logo: null,
      now: day('2026-09-01'),
    })
    const bytes = new Uint8Array(doc.output('arraybuffer'))

    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe('%PDF-')
    expect(doc.getNumberOfPages()).toBe(1)
    expect(placementSummaryFileName(placement())).toBe('LE-KARA-recapitulatif-placement-MK_BF_9339030226_171226_1151.pdf')
  })
})
