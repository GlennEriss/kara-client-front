import { describe, expect, it } from 'vitest'
import { KARA_SPONSOR_ID, prospectSchema, type InsuranceProspect } from '../model'
import { PROSPECT_EXPORT_HEADERS, prospectExportRows, prospectsExcel, prospectsPdf } from '../prospect-export'

const base = {
  ...prospectSchema.parse({
    ownerName: 'Contact fictif',
    phone: '077000000',
    plateNumber: 'AB-123-CD',
    vehicleType: 'car',
    city: 'Libreville',
    locationType: 'quarter',
    quarter: 'Awendjé',
    insuranceCompany: 'NSIA',
    endDate: '2026-12-26',
  }),
  id: 'P1',
  status: 'tracking',
  sponsorMemberId: 'M001',
  sponsorName: 'NZE Paul',
  source: 'member',
  followUpDate: '2026-12-20',
} as InsuranceProspect
const now = new Date('2026-12-16T10:00:00Z')

describe('export de la prospection', () => {
  it('produit une ligne par prospect, alignée sur les en-têtes', () => {
    const [row] = prospectExportRows([base], now)
    expect(row).toHaveLength(PROSPECT_EXPORT_HEADERS.length)
    const cell = (header: (typeof PROSPECT_EXPORT_HEADERS)[number]) => row[PROSPECT_EXPORT_HEADERS.indexOf(header)]
    expect(cell('Fin de l’assurance')).toBe('26/12/2026')
    expect(cell('Jours restants')).toBe(10)
    expect(cell('Repère')).toBe('À contacter')
    expect(cell('Prochaine relance')).toBe('20/12/2026')
    expect(cell('Parrain')).toBe('NZE Paul')
    expect(cell('Origine')).toBe('Membre')
  })

  it('nomme les prospects de l’association « Sans parrain » et vide l’échéance des dossiers clos', () => {
    const [row] = prospectExportRows([{ ...base, status: 'lost', sponsorMemberId: KARA_SPONSOR_ID, sponsorName: 'LE KARA — Inconnu' }], now)
    expect(row[PROSPECT_EXPORT_HEADERS.indexOf('Parrain')]).toBe('Sans parrain — LE KARA')
    expect(row[PROSPECT_EXPORT_HEADERS.indexOf('Jours restants')]).toBe('')
    expect(row[PROSPECT_EXPORT_HEADERS.indexOf('Suivi')]).toBe('Prospect perdu')
  })

  it('rappelle les filtres dans le classeur et génère le PDF', async () => {
    const book = await prospectsExcel([base], now, 'Parrain : NZE Paul')
    const sheet = book.getWorksheet('Prospects')!
    expect(String(sheet.getCell(2, 1).value)).toContain('Parrain : NZE Paul')
    expect(sheet.getRow(6).getCell(1).value).toBe('Contact fictif')
    const pdf = await prospectsPdf([base], now, 'Parrain : NZE Paul')
    expect(pdf.getNumberOfPages()).toBe(1)
  })
})
