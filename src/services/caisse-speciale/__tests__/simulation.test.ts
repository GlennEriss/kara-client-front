import { describe, expect, it, vi } from 'vitest'

vi.mock('@/db/caisse/settings.db', () => ({ getActiveSettings: vi.fn() }))

import { runCaisseSpecialeSimulationWithSettings } from '../CaisseSpecialeSimulationService'

// Barème : 1 % au 4ᵉ mois complet, 2 % au 5ᵉ (M4 = index 3).
const settings = { id: 'S1', bonusTable: { M4: 1, M5: 2, M6: 3, M7: 4, M8: 5, M9: 6, M10: 7, M11: 8, M12: 9 } }

describe('simulation de caisse spéciale', () => {
  it('annonce au terme le bonus de la dernière échéance, sans additionner les échéances', async () => {
    const result = await runCaisseSpecialeSimulationWithSettings(
      { caisseType: 'STANDARD', monthlyAmount: 10_000, durationMonths: 6, startDate: new Date('2026-12-28T00:00:00') } as any,
      vi.fn(async () => settings) as any,
    )

    expect(result.rows.map((r) => r.bonusAmount)).toEqual([0, 0, 0, 0, 500, 1_200])
    expect(result.totalAmount).toBe(60_000)
    // 2 % de 60 000, et non 500 + 1 200.
    expect(result.totalBonus).toBe(1_200)
  })
})
