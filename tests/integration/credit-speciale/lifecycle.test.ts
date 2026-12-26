/**
 * Crédit spécial contre la base de dev, avec les vraies règles Firestore,
 * connecté comme administrateur de test. Tout ce qui est au nom du client
 * fictif 9997.MK.010100 est supprimé avant et après.
 *
 * Parcours : demande → approbation → contrat depuis la simulation → contrat
 * signé (le contrat devient actif) → versement de la 1re échéance →
 * suppression du versement → suppression du contrat en cascade.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ServiceFactory } from '@/factories/ServiceFactory'
import type { CreditDemand } from '@/types/types'
import { testName } from '../../support/test-data'
import { devAdminFirestore } from '../support/admin'
import { TEST_CREDIT_CLIENT, ensureTestCreditClient, purgeTestCreditClient } from '../support/fixtures'
import { signInAs, signOutTestUser } from '../support/session'

const service = ServiceFactory.getCreditSpecialeService()
let adminId = ''

/** Date civile décalée de `days` jours, à midi (pas de bascule de jour). */
const dayFromNow = (days: number) => {
  const date = new Date()
  date.setDate(date.getDate() + days)
  date.setHours(12, 0, 0, 0)
  return date
}

const signedContract = () => new File(['%PDF-1.4\n% TEST-AUTO contrat signé\n%%EOF'], 'contrat-credit-test-auto.pdf', { type: 'application/pdf' })

async function newDemand(overrides: Partial<CreditDemand> = {}) {
  const client = await ensureTestCreditClient()
  return service.createDemand({
    clientId: client.id,
    clientFirstName: client.firstName,
    clientLastName: client.lastName,
    clientContacts: [...client.contacts],
    creditType: 'SPECIALE',
    amount: 100_000,
    monthlyPaymentAmount: 40_000,
    desiredDate: dayFromNow(0).toISOString().slice(0, 10),
    cause: testName('demande de crédit spécial'),
    status: 'PENDING',
    guarantorIsMember: false,
    guarantorFirstName: 'Garant',
    guarantorLastName: 'TEST-AUTO',
    guarantorRelation: 'Ami',
    createdBy: adminId,
    ...overrides,
  } as Omit<CreditDemand, 'id' | 'createdAt' | 'updatedAt'>)
}

/** Demande approuvée puis contrat créé depuis la simulation standard : en attente de signature. */
async function newPendingContract() {
  const demand = await newDemand()
  await service.updateDemandStatus(demand.id, 'APPROVED', adminId, testName('approbation'), 100_000, 40_000)
  const firstPaymentDate = dayFromNow(30)
  const simulation = await service.calculateStandardSimulation(100_000, 10, 40_000, firstPaymentDate, 'SPECIALE')
  const contract = await service.createContractFromDemand(demand.id, adminId, {
    amount: 100_000,
    interestRate: 10,
    monthlyPaymentAmount: simulation.monthlyPayment,
    duration: simulation.duration,
    firstPaymentDate,
    totalAmount: simulation.totalAmount,
    disbursementPaymentMode: 'cash',
    disbursementLocation: 'Agence de test TEST-AUTO',
    disbursementDate: dayFromNow(0),
  })
  return { demand, contract, simulation }
}

async function newActiveContract() {
  const created = await newPendingContract()
  const contract = await service.uploadSignedContract(created.contract.id, signedContract(), adminId)
  return { ...created, contract }
}

const payFirstInstallment = (creditId: string, amount: number) =>
  service.createPayment(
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
    1,
  )

/**
 * Le versement lance en arrière-plan pénalités, score et reçu PDF. On attend le
 * reçu pour que rien ne s'écrive encore après les vérifications et le ménage.
 */
async function waitForReceipt(paymentId: string) {
  const ref = devAdminFirestore().collection('creditPayments').doc(paymentId)
  for (let attempt = 0; attempt < 40; attempt++) {
    if ((await ref.get()).get('receiptUrl')) return
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
}

describe('Crédit spécial : parcours complet sur la base de dev', () => {
  beforeAll(async () => {
    await purgeTestCreditClient()
    adminId = (await signInAs('admin')).uid
  })

  afterAll(async () => {
    await signOutTestUser()
    await purgeTestCreditClient()
    expect(await purgeTestCreditClient()).toEqual({ contracts: 0, demands: 0 })
  })

  it('crée une demande en attente au nom du client', async () => {
    const demand = await newDemand()
    expect(demand.status).toBe('PENDING')
    expect(demand.id).toMatch(/^MK_DEMANDE_CSP_9997_\d{6}_\d{4}$/)
    expect(demand.clientId).toBe(TEST_CREDIT_CLIENT.id)
  })

  it('refuse de créer un contrat pour une demande non approuvée', async () => {
    const demand = await newDemand()
    await expect(
      service.createContractFromDemand(demand.id, adminId, {
        amount: 100_000, interestRate: 10, monthlyPaymentAmount: 40_000, duration: 3, firstPaymentDate: dayFromNow(30), totalAmount: 110_000,
      }),
    ).rejects.toThrow('approuvée')
  })

  it('crée le contrat en attente de signature, relié à sa demande', async () => {
    const { demand, contract, simulation } = await newPendingContract()
    expect(contract.status).toBe('PENDING')
    expect(contract.demandId).toBe(demand.id)
    expect(contract.amountPaid).toBe(0)
    expect(contract.amountRemaining).toBe(110_000)
    expect(contract.duration).toBe(simulation.duration)
    expect((await service.getDemandById(demand.id))?.contractId).toBe(contract.id)
  })

  it('refuse un second contrat pour la même demande', async () => {
    const { demand } = await newPendingContract()
    await expect(
      service.createContractFromDemand(demand.id, adminId, {
        amount: 100_000, interestRate: 10, monthlyPaymentAmount: 40_000, duration: 3, firstPaymentDate: dayFromNow(30), totalAmount: 110_000,
      }),
    ).rejects.toThrow('déjà été créé')
  })

  it('active le contrat au contrat signé', async () => {
    const { contract } = await newActiveContract()
    expect(contract.status).toBe('ACTIVE')
    expect(contract.signedContractUrl).toBeTruthy()
    const documents = await devAdminFirestore().collection('documents').where('contractId', '==', contract.id).get()
    expect(documents.docs.map((d) => d.get('type'))).toContain('CREDIT_SPECIALE_CONTRACT_SIGNED')
  })

  it('enregistre le versement de la 1re échéance et met à jour le reste dû', async () => {
    const { contract } = await newActiveContract()
    const payment = await payFirstInstallment(contract.id, contract.monthlyPaymentAmount)
    await waitForReceipt(payment.id)
    expect(payment.id).toBe(`M1_${contract.id}`)

    const updated = await service.getContractById(contract.id)
    expect(updated?.amountPaid).toBe(contract.monthlyPaymentAmount)
    expect(updated?.amountRemaining).toBeLessThan(contract.amountRemaining)
  })

  it('ne remplace pas un versement déjà enregistré sur la même échéance', async () => {
    const { contract } = await newActiveContract()
    const first = await payFirstInstallment(contract.id, contract.monthlyPaymentAmount)
    await waitForReceipt(first.id)
    await expect(payFirstInstallment(contract.id, 1_000)).rejects.toThrow('déjà enregistré')
    const stored = await devAdminFirestore().collection('creditPayments').doc(first.id).get()
    expect(stored.get('amount')).toBe(contract.monthlyPaymentAmount)
  })

  it('supprime un versement et rend le montant au reste dû', async () => {
    const { contract } = await newActiveContract()
    const payment = await payFirstInstallment(contract.id, contract.monthlyPaymentAmount)
    await waitForReceipt(payment.id)
    await service.deletePayment(payment.id, adminId)

    expect((await devAdminFirestore().collection('creditPayments').doc(payment.id).get()).exists).toBe(false)
    const updated = await service.getContractById(contract.id)
    expect(updated?.amountPaid).toBe(0)
  })

  it('supprime le contrat avec ses versements, ses documents et sa demande', async () => {
    const { demand, contract } = await newActiveContract()
    const payment = await payFirstInstallment(contract.id, contract.monthlyPaymentAmount)
    await waitForReceipt(payment.id)

    await service.deleteContract(contract.id, adminId)

    const db = devAdminFirestore()
    expect(await service.getContractById(contract.id)).toBeNull()
    expect(await service.getDemandById(demand.id)).toBeNull()
    expect((await db.collection('creditPayments').where('creditId', '==', contract.id).get()).size).toBe(0)
    expect((await db.collection('creditPenalties').where('creditId', '==', contract.id).get()).size).toBe(0)
    expect((await db.collection('documents').where('contractId', '==', contract.id).get()).size).toBe(0)
  })

  it('ne change le statut d’une demande que depuis le bon statut', async () => {
    const rejected = await newDemand()
    await service.updateDemandStatus(rejected.id, 'REJECTED', adminId, testName('rejet'))
    await expect(service.updateDemandStatus(rejected.id, 'APPROVED', adminId, testName('approbation'), 100_000)).rejects.toThrow('en attente')

    const approved = await newDemand()
    await service.updateDemandStatus(approved.id, 'APPROVED', adminId, testName('approbation'), 100_000)
    await expect(service.updateDemandStatus(approved.id, 'PENDING', adminId, `Réouverture: ${testName('réouverture')}`)).rejects.toThrow('rejetées')

    const reopened = await service.updateDemandStatus(rejected.id, 'PENDING', adminId, `Réouverture: ${testName('réouverture')}`)
    expect(reopened?.status).toBe('PENDING')
  })

  it('ne change plus le statut d’une demande qui a son contrat', async () => {
    const { demand } = await newPendingContract()
    await expect(service.updateDemandStatus(demand.id, 'REJECTED', adminId, testName('rejet'))).rejects.toThrow('déjà son contrat')
    expect((await service.getDemandById(demand.id))?.status).toBe('APPROVED')
  })

  it('garde deux demandes distinctes créées la même minute pour le même client', async () => {
    const [a, b] = [await newDemand({ amount: 50_000 }), await newDemand({ amount: 60_000 })]
    expect(a.id).not.toBe(b.id)
    expect((await service.getDemandById(a.id))?.amount).toBe(50_000)
  })
})
