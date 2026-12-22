import { describe, expect, it } from 'vitest'
import { clientProductLabel, clientProductPossessive } from '../utils/clientProduct'
import { defaultTemplateBody } from '../constants/message-templates'
import { renderTemplate } from '../utils/renderTemplate'

describe('nom des produits dans les messages aux clients', () => {
  it.each(['Crédit Spéciale', 'Crédit spécial', 'SPECIALE', 'credit-speciale'])('%s devient « Accompagnement Exceptionnel »', (product) => {
    expect(clientProductLabel(product)).toBe('Accompagnement Exceptionnel')
    expect(clientProductPossessive(product)).toBe('ton Accompagnement Exceptionnel')
  })

  it('accorde « ton » et « ta » selon le produit', () => {
    expect(clientProductPossessive('Caisse Spéciale')).toBe('ta Caisse Spéciale')
    expect(clientProductPossessive('Caisse Imprévue')).toBe('ta Caisse Imprévue')
    expect(clientProductPossessive('Crédit Fixe')).toBe('ton Crédit Fixe')
    expect(clientProductPossessive('AIDE')).toBe('ton Crédit Aide')
    expect(clientProductPossessive('Placement')).toBe('ton Placement')
  })

  it('aucun texte par défaut envoyé au client ne parle de crédit spécial', () => {
    const message = renderTemplate(defaultTemplateBody('paymentReminderSingle'), {
      civilite: 'Madame',
      nom: 'NGUEMA Awa',
      produit: clientProductLabel('Crédit Spéciale'),
      tonProduit: clientProductPossessive('Crédit Spéciale'),
      typeVersement: 'Mensualité',
      montant: '150 000',
      dateEcheance: '23/12/2026',
      joursRetard: '3 jours',
    })
    expect(message).toContain('pour ton Accompagnement Exceptionnel')
    expect(message.toLowerCase()).not.toMatch(/cr[ée]dit sp[ée]cial/)
    expect(renderTemplate(defaultTemplateBody('creditSimulationCalculated'), { produit: clientProductLabel('SPECIALE') })).toContain(
      '*ÉCHÉANCIER — Accompagnement Exceptionnel*',
    )
    expect(renderTemplate(defaultTemplateBody('creditSimulationCustom'), { produit: clientProductLabel('SPECIALE') })).toContain(
      'ÉCHÉANCIER PERSONNALISÉ — Accompagnement Exceptionnel',
    )
  })
})
