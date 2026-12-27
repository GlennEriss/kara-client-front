import { describe, expect, it } from 'vitest'
import { messageRendererFrom } from '../server/readMessageRenderer'
import { defaultTemplateBody } from '../constants/message-templates'
import { renderTemplate } from '../utils/renderTemplate'

describe('modèles de messages côté serveur', () => {
  it('utilise le texte personnalisé, et revient au défaut pour un texte vide ou absent', () => {
    const render = messageRendererFrom({ templates: { birthday: 'Bonne fête {{prenom}} !', paymentReminderSingle: '   ' } })
    expect(render('birthday', { prenom: 'Awa' })).toBe('Bonne fête Awa !')
    expect(render('paymentReminderSingle', { nom: 'Awa', montant: '5000' }))
      .toBe(renderTemplate(defaultTemplateBody('paymentReminderSingle'), { nom: 'Awa', montant: '5000' }))
    expect(messageRendererFrom(undefined)('birthday', { prenom: 'Awa' })).toMatch(/^Joyeux anniversaire Awa/)
  })

  it('applique l’adresse configurée des liens, comme le site', () => {
    const render = messageRendererFrom({ urls: { communityEventInvitation: 'https://membres.example.com' } })
    const text = render('communityEventInvitation', { lienEvenement: 'Voir l’événement : https://association-le-kara.com/events/evt-1', evenement: 'Gala' })
    expect(text).toContain('https://membres.example.com/events/evt-1')
    expect(text).not.toContain('association-le-kara.com')
  })

  it('ignore une adresse invalide au lieu de casser le message', () => {
    const render = messageRendererFrom({ urls: { communityEventInvitation: 'javascript:alert(1)' } })
    expect(render('communityEventInvitation', { lienEvenement: 'Voir : https://association-le-kara.com/events/evt-1' })).toContain('https://association-le-kara.com/events/evt-1')
  })
})
