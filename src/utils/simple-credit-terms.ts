import type { CreditType } from '@/types/types'

/**
 * Conditions d'un crédit fixe ou aide : un intérêt unique sur le montant prêté,
 * un taux et une durée plafonnés. Les simulations du web et le formulaire
 * mobile appliquent les mêmes limites ; le service les revérifie à la création
 * du contrat, car le total enregistré devient le reste dû du membre.
 */
export const SIMPLE_CREDIT_LIMITS = {
  FIXE: { label: 'fixe', maxRate: 50, maxDuration: 14 },
  AIDE: { label: 'aide', maxRate: 5, maxDuration: 3 },
} as const

export interface SimpleCreditTerms {
  amount: number
  interestRate: number
  duration: number
  totalAmount: number
  customSchedule?: Array<{ month: number; amount: number }>
}

/** Total à rembourser : le montant prêté plus l'intérêt unique, arrondi au franc. */
export function simpleCreditTotal(amount: number, interestRate: number): number {
  const principal = Math.round(amount)
  return principal + Math.round(principal * (interestRate / 100))
}

const money = (value: number) => `${Math.round(value).toLocaleString('fr-FR')} FCFA`

/** Message d'erreur si les conditions sortent des limites du type, sinon null. */
export function simpleCreditTermsError(creditType: CreditType, terms: SimpleCreditTerms): string | null {
  if (creditType !== 'FIXE' && creditType !== 'AIDE') return null
  const limits = SIMPLE_CREDIT_LIMITS[creditType]

  if (!(terms.amount > 0)) return 'Le montant du crédit doit être supérieur à 0.'
  if (!(terms.interestRate >= 0) || terms.interestRate > limits.maxRate) {
    return `Le taux du crédit ${limits.label} doit être compris entre 0 et ${limits.maxRate} %.`
  }

  const scheduleMonths = (terms.customSchedule ?? []).map((entry, index) => entry.month || index + 1)
  const installments = Math.max(Number(terms.duration) || 0, ...scheduleMonths)
  if (installments < 1 || installments > limits.maxDuration) {
    return `Le crédit ${limits.label} compte de 1 à ${limits.maxDuration} échéances.`
  }

  const expected = simpleCreditTotal(terms.amount, terms.interestRate)
  // Tolérance d'un franc pour les arrondis des anciennes simulations.
  if (Math.abs(Math.round(terms.totalAmount) - expected) > 1) {
    return `Le total à rembourser doit être de ${money(expected)} : ${money(terms.amount)} plus ${terms.interestRate} % d'intérêt.`
  }
  return null
}
