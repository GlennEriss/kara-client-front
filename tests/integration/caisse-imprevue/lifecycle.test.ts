/**
 * Caisse imprévue contre la base de dev, avec les vraies règles Firestore,
 * connecté comme administrateur de test. Tout ce qui est au nom de l'épargnant
 * fictif 9996.MK.010100 est supprimé avant et après.
 *
 * Parcours : demande → acceptation → contrat → versement mensuel →
 * suppression d'un versement → suppression du contrat avec sa demande.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ServiceFactory } from '@/factories/ServiceFactory'
import { CaisseImprevueService as CIDemandService } from '@/domains/financial/caisse-imprevue/services/CaisseImprevueService'
import type { CreateCaisseImprevueDemandInput } from '@/domains/financial/caisse-imprevue/entities/demand.types'
import { UNKNOWN_USER_MATRICULE } from '@/domains/financial/caisse-imprevue/import/unknownUser'
import { testName } from '../../support/test-data'
import { devAdminFirestore } from '../support/admin'
import { TEST_CAISSE_MEMBER, ensureTestCaisseMember, purgeTestCaisseMember } from '../support/fixtures'
import { signInAs, signOutTestUser } from '../support/session'

const demands = CIDemandService.getInstance()
const versements = ServiceFactory.getCaisseImprevueService()
let adminId = ''
let forfait: { id: string; code: string; label?: string; amountPerMonth: number; durationInMonths: number }

const today = () => {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

const proof = () => new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'preuve-test-auto.png', { type: 'image/png' })

type EmergencyContact = CreateCaisseImprevueDemandInput['emergencyContact']

async function newDemand(emergencyContact?: EmergencyContact) {
  await ensureTestCaisseMember()
  return demands.createDemand({
    memberId: TEST_CAISSE_MEMBER.id,
    memberFirstName: TEST_CAISSE_MEMBER.firstName,
    memberLastName: TEST_CAISSE_MEMBER.lastName,
    memberMatricule: TEST_CAISSE_MEMBER.matricule,
    memberContacts: [...TEST_CAISSE_MEMBER.contacts],
    cause: testName('demande de caisse imprévue'),
    subscriptionCIID: forfait.id,
    subscriptionCICode: forfait.code,
    subscriptionCILabel: forfait.label,
    subscriptionCIAmountPerMonth: forfait.amountPerMonth,
    subscriptionCINominal: forfait.amountPerMonth * forfait.durationInMonths,
    subscriptionCIDuration: forfait.durationInMonths,
    paymentFrequency: 'MONTHLY',
    desiredStartDate: today(),
    emergencyContact: emergencyContact ?? { lastName: 'Contact TEST-AUTO', phone1: '+24107999913', relationship: 'Ami', typeId: 'CNI', idNumber: 'TEST-AUTO-001' },
    createdBy: adminId,
  } as CreateCaisseImprevueDemandInput, adminId)
}

async function newContract() {
  const demand = await newDemand()
  await demands.acceptDemand(demand.id, { reason: testName('acceptation') }, adminId)
  const { contractId } = await demands.createContractFromDemand(demand.id, adminId)
  return { demand, contractId }
}

const contractRef = (id: string) => devAdminFirestore().collection('contractsCI').doc(id)
const monthOf = async (contractId: string, monthIndex: number) => (await contractRef(contractId).collection('payments').doc(`month-${monthIndex}`).get()).data()

const deposit = (contractId: string, monthIndex: number, amount: number) =>
  versements.createVersement(contractId, monthIndex, { date: today(), time: '10:00', amount, mode: 'cash' }, proof(), adminId)

describe('Caisse imprévue : parcours sur la base de dev', () => {
  beforeAll(async () => {
    await purgeTestCaisseMember()
    adminId = (await signInAs('admin')).uid
    const subscriptions = await devAdminFirestore().collection('subscriptionsCI').where('status', '==', 'ACTIVE').get()
    const found = subscriptions.docs.find((d) => d.get('paymentFrequency') !== 'DAILY')
    if (!found) throw new Error('Aucun forfait Caisse imprévue actif sur la base de dev')
    forfait = { id: found.id, code: found.get('code'), label: found.get('label'), amountPerMonth: found.get('amountPerMonth'), durationInMonths: found.get('durationInMonths') }
  })

  afterAll(async () => {
    await signOutTestUser()
    await purgeTestCaisseMember()
    expect(await purgeTestCaisseMember()).toEqual({ csContracts: 0, csDemands: 0, ciContracts: 0, ciDemands: 0 })
  })

  it('crée la demande en attente au nom de l’épargnant', async () => {
    const demand = await newDemand()
    expect(demand.id).toMatch(/^MK_DEMANDE_CI_/)
    expect(demand.status).toBe('PENDING')
    expect(demand.memberId).toBe(TEST_CAISSE_MEMBER.id)
  })

  it('accepte le contact d’urgence INCONNU, sans lien de parenté ni pièce', async () => {
    const demand = await newDemand({
      memberId: UNKNOWN_USER_MATRICULE, lastName: 'INCONNU(E)', firstName: 'INCONNU(E)', phone1: '+24106600000',
    } as EmergencyContact)
    expect(demand.status).toBe('PENDING')
  })

  it('refuse un contact d’urgence connu sans pièce d’identité', async () => {
    await expect(newDemand({ lastName: 'Contact TEST-AUTO', phone1: '+24107999913', relationship: 'Ami' } as EmergencyContact))
      .rejects.toThrow(/permission/i)
  })

  it('crée le contrat actif depuis la demande acceptée', async () => {
    const { demand, contractId } = await newContract()
    const stored = await contractRef(contractId).get()
    expect(stored.get('status')).toBe('ACTIVE')
    expect(stored.get('id')).toBe(contractId)
    expect(stored.get('demandId')).toBe(demand.id)
    expect(stored.get('subscriptionCIAmountPerMonth')).toBe(forfait.amountPerMonth)
    expect(await demands.getDemandById(demand.id)).toMatchObject({ status: 'CONVERTED', contractId })
  })

  it('enregistre un versement mensuel complet', async () => {
    const { contractId } = await newContract()
    await deposit(contractId, 0, forfait.amountPerMonth)
    const month = await monthOf(contractId, 0)
    expect(month?.status).toBe('PAID')
    expect(month?.accumulatedAmount).toBe(forfait.amountPerMonth)
    expect(month?.versements).toHaveLength(1)
  })

  it('distingue deux versements saisis la même minute : supprimer l’un garde l’autre', async () => {
    const { contractId } = await newContract()
    await deposit(contractId, 0, 4_000)
    await deposit(contractId, 0, 3_000)
    const month = await monthOf(contractId, 0)
    const ids = (month?.versements ?? []).map((v: { id: string }) => v.id)
    expect(ids).toHaveLength(2)
    expect(new Set(ids).size).toBe(2)
    expect(month?.accumulatedAmount).toBe(7_000)

    await versements.deleteVersement(contractId, 0, ids[1], adminId)
    const after = await monthOf(contractId, 0)
    expect(after?.versements.map((v: { id: string; amount: number }) => [v.id, v.amount])).toEqual([[ids[0], 4_000]])
    expect(after?.accumulatedAmount).toBe(4_000)
  })

  it('supprime le contrat avec ses versements et sa demande', async () => {
    const { demand, contractId } = await newContract()
    await deposit(contractId, 0, forfait.amountPerMonth)
    await demands.deleteContractCI(contractId, adminId)
    expect((await contractRef(contractId).get()).exists).toBe(false)
    expect((await contractRef(contractId).collection('payments').get()).size).toBe(0)
    expect((await devAdminFirestore().collection('caisseImprevueDemands').doc(demand.id).get()).exists).toBe(false)
  })

  it('ne décide qu’une demande en attente, et ne réouvre qu’une demande refusée', async () => {
    const { demand: converted } = await newContract()
    await expect(demands.rejectDemand(converted.id, { reason: testName('refus') }, adminId)).rejects.toThrow('CONVERTED')

    const pending = await newDemand()
    await expect(demands.reopenDemand(pending.id, { reason: testName('réouverture') }, adminId)).rejects.toThrow('PENDING')
    await demands.rejectDemand(pending.id, { reason: testName('refus') }, adminId)
    await expect(demands.acceptDemand(pending.id, { reason: testName('acceptation') }, adminId)).rejects.toThrow('REJECTED')
  })

  it('garde deux demandes et deux contrats distincts créés la même minute', async () => {
    const [a, b] = [await newDemand(), await newDemand()]
    expect(a.id).not.toBe(b.id)
    for (const demand of [a, b]) await demands.acceptDemand(demand.id, { reason: testName('acceptation') }, adminId)
    const first = (await demands.createContractFromDemand(a.id, adminId)).contractId
    const second = (await demands.createContractFromDemand(b.id, adminId)).contractId
    expect(first).not.toBe(second)
    expect((await contractRef(first).get()).get('demandId')).toBe(a.id)
    expect((await contractRef(second).get()).get('demandId')).toBe(b.id)
    expect((await contractRef(second).get()).get('id')).toBe(second)
  })
})
