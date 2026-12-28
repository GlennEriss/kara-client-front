/**
 * Modèles de messages côté serveur (app mobile) : mêmes textes que le site.
 *
 * Comme `useRenderMessageTemplate`, un texte personnalisé vide revient au texte
 * par défaut, et l'adresse configurée des liens (Système → Modèles de messages)
 * s'applique aux modèles qui contiennent un lien.
 */
import type { Firestore } from 'firebase-admin/firestore'
import { defaultTemplateBody } from '../constants/message-templates'
import { renderTemplate, type TemplateVariables } from '../utils/renderTemplate'
import { LINK_TEMPLATE_KEYS, messageLinkVariables, normalizeMessageBaseUrl } from '../utils/message-template-links'
import type { MessageRenderer } from '../utils/renderMessage'

export function messageRendererFrom(data: Record<string, unknown> | undefined): MessageRenderer {
  const templates = (data?.templates ?? {}) as Record<string, unknown>
  const urls = (data?.urls ?? {}) as Record<string, unknown>
  return (key: string, variables: TemplateVariables = {}) => {
    const custom = typeof templates[key] === 'string' ? (templates[key] as string).trim() : ''
    let baseUrl: string | undefined
    if (LINK_TEMPLATE_KEYS.has(key) && typeof urls[key] === 'string') {
      try {
        baseUrl = normalizeMessageBaseUrl(urls[key] as string) || undefined
      } catch {
        // Adresse invalide : repli sur le lien d'origine, comme sur le site.
      }
    }
    return renderTemplate(custom || defaultTemplateBody(key), messageLinkVariables(variables, baseUrl))
  }
}

export async function readMessageRenderer(db: Firestore): Promise<MessageRenderer> {
  return messageRendererFrom((await db.collection('settings').doc('messageTemplates').get()).data())
}
