/**
 * Crédit fixe et crédit aide contre la base de dev, avec les vraies règles
 * Firestore, connecté comme administrateur de test. Tout ce qui est au nom du
 * client fictif 9997.MK.010100 est supprimé avant et après.
 *
 * Fixe : intérêt unique, versements tout en capital, contrat soldé au dernier franc.
 * Aide : au plus 5 % et 3 échéances ; un reste dû à la dernière échéance prévue
 * transforme le contrat, puis une demande de reprise le bascule en crédit spécial.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CreditType } from '@/types/types'
import { CONTRACT_LOCKED_MESSAGE } from '@/utils/contract-lock'
import { testName } from '../../support/test-data'
import { creditService, dayFromNow, newCreditDemand, payInstallment, signedContract, waitForReceipt } from '../support/credit'
import { purgeTestCreditClient } from '../support/fixtures'
import { signInAs, signOutTestUser } from '../support/session'

const service = creditService()
let adminId = ''

interface Terms { amount: number; interestRate: number; duration: number; totalAmount?: number }

async function approvedDemand(creditType: CreditType, amount: number) {
  const demand = await newCreditDemand(adminId, { creditType, amount, monthlyPaymentAmount: Math.round(amount / 2) })
  await service.updateDemandStatus(demand.id, 'APPROVED', adminId, testName('approbation'), amount)
  return demand
}

/** Contrat depuis la simulation proposée (montant, durée, taux), comme le web. */
async function contractFor(demandId: string, creditType: CreditType, terms: Terms) {
  const firstPaymentDate = dayFromNow(30)
  const simulation = await service.calculateProposedSimulation(terms.amount, terms.duration, terms.interestRate, firstPaymentDate, creditType)
  return service.createContractFromDemand(demandId, adminId, {
    amount: simulation.amount,
    interestRate: simulation.interestRate,
    monthlyPaymentAmount: simulation.monthlyPayment,
    duration: simulation.duration,
    firstPaymentDate,
    totalAmount: terms.totalAmount ?? simulation.totalAmount,
    disbursementPaymentMode: 'cash',
    disbursementLocation: 'Agence de test TEST-AUTO',
    disbursementDate: dayFromNow(0),
  })
}

async function activeContract(creditType: CreditType, terms: Terms) {
  const demand = await approvedDemand(creditType, terms.amount)
  const created = await contractFor(demand.id, creditType, terms)
  return { demand, contract: await service.uploadSignedContract(created.id, signedContract(), adminId) }
}

async function pay(creditId: string, month: number, amount: number) {
  const payment = await payInstallment(adminId, creditId, month, amount)
  await waitForReceipt(payment.id)
  return payment
}

/** Aide de 100 000 à 5 % sur 2 échéances, payée 30 000 + 30 000 : 45 000 restent dus. */
async function transformedAide() {
  const { contract } = await activeContract('AIDE', { amount: 100_000, interestRate: 5, duration: 2 })
  await pay(contract.id, 1, 30_000)
  await pay(contract.id, 2, 30_000)
  return (await service.getContractById(contract.id))!
}

describe('Crédit fixe et crédit aide : parcours sur la base de dev', () => {
  beforeAll(async () => {
    await purgeTestCreditClient()
    adminId = (await signInAs('admin')).uid
  })

  afterAll(async () => {
    await signOutTestUser()
    await purgeTestCreditClient()
    expect(await purgeTestCreditClient()).toEqual({ contracts: 0, demands: 0 })
  })

  describe('crédit fixe', () => {
    it('crée demande et contrat avec leurs préfixes et un intérêt unique', async () => {
      const demand = await approvedDemand('FIXE', 100_000)
      expect(demand.id).toMatch(/^MK_DEMANDE_CF_9997_\d{6}_\d{4}/)
      const contract = await contractFor(demand.id, 'FIXE', { amount: 100_000, interestRate: 20, duration: 4 })
      expect(contract.id).toMatch(/^MK_CF_9997_\d{6}_\d{4}/)
      expect(contract.creditType).toBe('FIXE')
      expect(contract.totalAmount).toBe(120_000)
      expect(contract.amountRemaining).toBe(120_000)
      expect(contract.duration).toBe(4)
    })

    it('impute tout versement au capital, puis solde le contrat au dernier franc', async () => {
      const { contract } = await activeContract('FIXE', { amount: 100_000, interestRate: 20, duration: 4 })
      const first = await pay(contract.id, 1, 30_000)
      expect(first.interestAmount).toBe(0)
      expect(first.principalAmount).toBe(30_000)
      let stored = await service.getContractById(contract.id)
      expect(stored?.status).toBe('PARTIAL')
      expect(stored?.amountRemaining).toBe(90_000)

      await pay(contract.id, 2, 90_000)
      stored = await service.getContractById(contract.id)
      expect(stored?.status).toBe('DISCHARGED')
      expect(stored?.amountRemaining).toBe(0)
      expect(stored?.dischargedAt).toBeTruthy()
      expect(stored?.nextDueAt).toBeFalsy()
    })

    it('refuse un total qui ne suit pas le taux, sans créer de contrat', async () => {
      const demand = await approvedDemand('FIXE', 100_000)
      await expect(contractFor(demand.id, 'FIXE', { amount: 100_000, interestRate: 20, duration: 4, totalAmount: 100_000 })).rejects.toThrow('Le total à rembourser doit être')
      expect((await service.getDemandById(demand.id))?.contractId).toBeFalsy()
    })

    it('n’ouvre pas de reprise en crédit spécial pour un crédit fixe', async () => {
      const { contract } = await activeContract('FIXE', { amount: 50_000, interestRate: 10, duration: 2 })
      await expect(service.createTakeoverDemand(contract.id, adminId)).rejects.toThrow('Transformé')
    })
  })

  describe('crédit aide', () => {
    it('refuse plus de 5 % ou plus de 3 échéances à la création du contrat', async () => {
      const demand = await approvedDemand('AIDE', 100_000)
      const base = { amount: 100_000, monthlyPaymentAmount: 35_000, firstPaymentDate: dayFromNow(30), disbursementPaymentMode: 'cash' as const, disbursementDate: dayFromNow(0) }
      await expect(service.createContractFromDemand(demand.id, adminId, { ...base, interestRate: 6, duration: 3, totalAmount: 106_000 })).rejects.toThrow('entre 0 et 5 %')
      await expect(service.createContractFromDemand(demand.id, adminId, { ...base, interestRate: 5, duration: 4, totalAmount: 105_000 })).rejects.toThrow('de 1 à 3 échéances')
      expect((await service.getDemandById(demand.id))?.contractId).toBeFalsy()
    })

    it('se transforme quand il reste dû à la dernière échéance prévue, puis se verrouille', async () => {
      const contract = await transformedAide()
      expect(contract.id).toMatch(/^MK_CA_9997_/)
      expect(contract.status).toBe('TRANSFORMED')
      expect(contract.amountPaid).toBe(60_000)
      expect(contract.amountRemaining).toBe(45_000)
      expect(contract.transformedAt).toBeTruthy()
      expect(contract.nextDueAt).toBeFalsy()
      await expect(payInstallment(adminId, contract.id, 3, 45_000)).rejects.toThrow(CONTRACT_LOCKED_MESSAGE)
    })

    it('bascule le reste dû en crédit spécial, puis rouvre la bascule si ce contrat est supprimé', async () => {
      const aide = await transformedAide()

      const takeover = await service.createTakeoverDemand(aide.id, adminId)
      expect(takeover.creditType).toBe('SPECIALE')
      expect(takeover.amount).toBe(45_000)
      expect(takeover.takeover).toMatchObject({ sourceContractId: aide.id, sourceCreditType: 'AIDE', amount: 45_000 })
      expect((await service.getContractById(aide.id))?.takeoverDemandId).toBe(takeover.id)
      await expect(service.createTakeoverDemand(aide.id, adminId)).rejects.toThrow('déjà en cours')

      await service.updateDemandStatus(takeover.id, 'APPROVED', adminId, testName('approbation reprise'), 45_000)
      const firstPaymentDate = dayFromNow(30)
      const terms = { interestRate: 10, monthlyPaymentAmount: 20_000, duration: 3, firstPaymentDate, totalAmount: 49_500 }
      await expect(service.createContractFromDemand(takeover.id, adminId, { ...terms, amount: 40_000 })).rejects.toThrow('égal au reste dû')

      const special = await service.createContractFromDemand(takeover.id, adminId, { ...terms, amount: 45_000 })
      expect(special.creditType).toBe('SPECIALE')
      expect(special.parentContractId).toBe(aide.id)
      const linked = await service.getContractById(aide.id)
      expect(linked?.takeoverContractId).toBe(special.id)
      expect(linked?.takeoverAt).toBeTruthy()
      await expect(service.createTakeoverDemand(aide.id, adminId)).rejects.toThrow('déjà été repris')

      await service.deleteContract(special.id, adminId)
      const reopened = await service.getContractById(aide.id)
      expect(reopened?.status).toBe('TRANSFORMED')
      expect(reopened?.takeoverContractId).toBeFalsy()
      expect(reopened?.takeoverDemandId).toBeFalsy()
      expect(await service.getDemandById(takeover.id)).toBeNull()
    })
  })
})
