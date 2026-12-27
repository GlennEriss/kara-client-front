/**
 * Outils communs aux tests d'intégration des crédits (spécial, fixe, aide).
 * Tout est au nom du client fictif 9997.MK.010100, purgé avant et après.
 */
import { ServiceFactory } from '@/factories/ServiceFactory'
import type { CreditDemand } from '@/types/types'
import { testName } from '../../support/test-data'
import { devAdminFirestore } from './admin'
import { ensureTestCreditClient } from './fixtures'

export const creditService = () => ServiceFactory.getCreditSpecialeService()

/** Date civile décalée de `days` jours, à midi (pas de bascule de jour). */
export const dayFromNow = (days: number) => {
  const date = new Date()
  date.setDate(date.getDate() + days)
  date.setHours(12, 0, 0, 0)
  return date
}

export const signedContract = () =>
  new File(['%PDF-1.4\n% TEST-AUTO contrat signé\n%%EOF'], 'contrat-credit-test-auto.pdf', { type: 'application/pdf' })

/** Demande en attente au nom du client de test, sans garant membre. */
export async function newCreditDemand(adminId: string, overrides: Partial<CreditDemand> = {}) {
  const client = await ensureTestCreditClient()
  return creditService().createDemand({
    clientId: client.id,
    clientFirstName: client.firstName,
    clientLastName: client.lastName,
    clientContacts: [...client.contacts],
    creditType: 'SPECIALE',
    amount: 100_000,
    monthlyPaymentAmount: 40_000,
    desiredDate: dayFromNow(0).toISOString().slice(0, 10),
    cause: testName(`demande de crédit ${(overrides.creditType ?? 'SPECIALE').toLowerCase()}`),
    status: 'PENDING',
    guarantorIsMember: false,
    guarantorFirstName: 'Garant',
    guarantorLastName: 'TEST-AUTO',
    guarantorRelation: 'Ami',
    createdBy: adminId,
    ...overrides,
  } as Omit<CreditDemand, 'id' | 'createdAt' | 'updatedAt'>)
}

/** Versement en espèces sur l'échéance `month`, daté d'aujourd'hui. */
export const payInstallment = (adminId: string, creditId: string, month: number, amount: number) =>
  creditService().createPayment(
    {
      creditId,
      amount,
      principalAmount: 0,
      interestAmount: 0,
      penaltyAmount: 0,
      paymentDate: dayFromNow(0),
      paymentTime: '10:00',
      mode: 'cash',
      note: 10,
      comment: testName('versement'),
      createdBy: adminId,
    },
    undefined,
    undefined,
    month,
  )

/**
 * Le versement lance en arrière-plan pénalités, score et reçu PDF. On attend le
 * reçu pour que rien ne s'écrive encore après les vérifications et le ménage.
 */
export async function waitForReceipt(paymentId: string) {
  const ref = devAdminFirestore().collection('creditPayments').doc(paymentId)
  for (let attempt = 0; attempt < 40; attempt++) {
    if ((await ref.get()).get('receiptUrl')) return
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
}
