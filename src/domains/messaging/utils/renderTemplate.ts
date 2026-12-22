/**
 * Interpolation des modèles de messages : `{{variable}}` → valeur.
 *
 * Volontairement minimaliste (pas de logique conditionnelle) : les modèles sont
 * édités par des administrateurs, pas par des développeurs.
 */

export type TemplateVariables = Record<string, string | number | null | undefined>

/** Les espaces autour du nom sont tolérés : `{{ nom }}` fonctionne comme `{{nom}}`. */
const PLACEHOLDER = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g
const CIVILITY = /\{\{\s*civilite\s*\}\}/

export function messageCivility(gender?: string | null): string {
  if (typeof gender !== 'string') return ''
  switch (gender.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')) {
    case 'f':
    case 'femme':
    case 'feminin':
    case 'female':
      return 'Madame'
    case 'm':
    case 'h':
    case 'homme':
    case 'masculin':
    case 'male':
      return 'Monsieur'
    default:
      return ''
  }
}

/**
 * Remplace les variables du modèle. Une variable absente du dictionnaire est
 * remplacée par une chaîne vide plutôt que laissée telle quelle : un membre ne
 * doit jamais recevoir « {{montant}} » dans son message.
 */
export function renderTemplate(body: string, variables: TemplateVariables = {}): string {
  const title = variables.civilite
  let template = body
  if (CIVILITY.test(template)) {
    if (!title) template = template.replace(/\{\{\s*civilite\s*\}\}[ \t]*/g, '')
  } else if (title) {
    // Mode de compatibilité des textes personnalisés enregistrés avant {{civilite}}.
    const namedGreeting = /^(\s*(?:Bonjour|Bonsoir|Joyeux anniversaire))[ \t]+(?:(?:Monsieur|Madame|M\.|Mme)[ \t]+)?(?=\{\{\s*(?:nom|prenom)\s*\}\})/iu
    const shortGreeting = /^(\s*(?:Bonjour|Bonsoir))(?:[ \t]+(?:Monsieur|Madame|M\.|Mme))?[ \t]*(?=[,!]|$)/iu
    if (namedGreeting.test(template)) {
      template = template.replace(namedGreeting, '$1 {{civilite}} ')
    } else if (shortGreeting.test(template)) {
      template = template.replace(shortGreeting, '$1 {{civilite}}')
    } else if (/^\s*(?:Monsieur|Madame|M\.|Mme)(?=[ \t,])/iu.test(template)) {
      template = template.replace(/^(\s*)(?:Monsieur|Madame|M\.|Mme)(?=[ \t,])/iu, '$1{{civilite}}')
    } else {
      const recipient = variables.nom ? ' {{nom}}' : variables.prenom ? ' {{prenom}}' : ''
      template = `Bonjour {{civilite}}${recipient},\n\n${template}`
    }
  }
  return template
    .replace(PLACEHOLDER, (_match, name: string) => {
      const value = variables[name]
      return value === null || value === undefined ? '' : String(value)
    })
    .trim()
}

/** Variables réellement utilisées dans un corps de message (pour l'aperçu). */
export function extractTemplateVariables(body: string): string[] {
  const found = new Set<string>()
  for (const match of body.matchAll(PLACEHOLDER)) {
    found.add(match[1])
  }
  return [...found]
}
