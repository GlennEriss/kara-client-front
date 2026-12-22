/**
 * Nom d'un produit dans les messages envoyés aux clients (WhatsApp).
 *
 * Le crédit spécial y est présenté comme « Accompagnement Exceptionnel » : le
 * client ne doit jamais lire « crédit spécial ». Les écrans d'administration
 * gardent leur vocabulaire interne.
 */
type ClientProduct = { label: string; feminine: boolean }

const ACCOMPAGNEMENT: ClientProduct = { label: 'Accompagnement Exceptionnel', feminine: false }

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .trim()

const PRODUCTS: Record<string, ClientProduct> = {
  'credit speciale': ACCOMPAGNEMENT,
  'credit special': ACCOMPAGNEMENT,
  speciale: ACCOMPAGNEMENT,
  'credit fixe': { label: 'Crédit Fixe', feminine: false },
  fixe: { label: 'Crédit Fixe', feminine: false },
  'credit aide': { label: 'Crédit Aide', feminine: false },
  aide: { label: 'Crédit Aide', feminine: false },
  'caisse aide': { label: 'Crédit Aide', feminine: false },
  'caisse speciale': { label: 'Caisse Spéciale', feminine: true },
  'caisse imprevue': { label: 'Caisse Imprévue', feminine: true },
  placement: { label: 'Placement', feminine: false },
}

function clientProduct(product: string): ClientProduct {
  const known = PRODUCTS[normalize(product)]
  if (known) return known
  return { label: product, feminine: normalize(product).startsWith('caisse') }
}

/** « Accompagnement Exceptionnel », « Caisse Spéciale »… */
export function clientProductLabel(product: string): string {
  return clientProduct(product).label
}

/** « ton Accompagnement Exceptionnel », « ta Caisse Spéciale »… */
export function clientProductPossessive(product: string): string {
  const { label, feminine } = clientProduct(product)
  return `${feminine ? 'ta' : 'ton'} ${label}`
}
