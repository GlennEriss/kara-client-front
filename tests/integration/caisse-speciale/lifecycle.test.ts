/**
 * Caisse spéciale contre la base de dev, avec les vraies règles Firestore,
 * connecté comme administrateur de test. Tout ce qui est au nom de l'épargnant
 * fictif 9996.MK.010100 est supprimé avant et après.
 *
 * Parcours : demande → acceptation, qui crée aussitôt le contrat (échéancier
 * pré-généré) → versement de la 1re échéance ; plus les décisions et les
 * identifiants.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ServiceFactory } from '@/factories/ServiceFactory'
import { pay } from '@/services/caisse/mutations'
import type { CaisseSpecialeDemand } from '@/types/types'
import { testName } from '../../support/test-data'
import { devAdminFirestore } from '../support/admin'
import { TEST_CAISSE_MEMBER, ensureTestCaisseMember, purgeTestCaisseMember } from '../support/fixtures'
import { signInAs, signOutTestUser } from '../support/session'

const service = ServiceFactory.getCaisseSpecialeService()
let adminId = ''

const today = () => {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

async function newDemand(overrides: Partial<CaisseSpecialeDemand> = {}) {
  await ensureTestCaisseMember()
  return service.createDemand({
    memberId: TEST_CAISSE_MEMBER.id,
    contractType: 'INDIVIDUAL',
    caisseType: 'STANDARD',
    monthlyAmount: 10_000,
    monthsPlanned: 12,
    desiredDate: today(),
    cause: testName('demande de caisse spéciale'),
    status: 'PENDING',
    ...overrides,
  } as Omit<CaisseSpecialeDemand, 'id' | 'createdAt' | 'updatedAt'>, adminId)
}

/** L'acceptation convertit la demande : elle renvoie la demande avec son contrat. */
async function newContract(overrides: Partial<CaisseSpecialeDemand> = {}) {
  const demand = await newDemand(overrides)
  const accepted = await service.approveDemand(demand.id, adminId, testName('acceptation'))
  return { demand, contractId: accepted!.contractId! }
}

const contractRef = (id: string) => devAdminFirestore().collection('caisseContracts').doc(id)
const paymentsOf = async (id: string) =>
  (await contractRef(id).collection('payments').orderBy('dueMonthIndex').get()).docs.map((d) => ({ id: d.id, ...d.data() }) as Record<string, any>)

const payMonth = (contractId: string, dueMonthIndex: number, amount = 10_000) =>
  pay({ contractId, dueMonthIndex, memberId: TEST_CAISSE_MEMBER.id, amount, paidAt: new Date(), time: '10:00', mode: 'cash' })

/** Le versement relance le recalcul du contrat en arrière-plan : on attend qu'il ait écrit. */
async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 2_000))
}

describe('Caisse spéciale : parcours sur la base de dev', () => {
  beforeAll(async () => {
    await purgeTestCaisseMember()
    adminId = (await signInAs('admin')).uid
  })

  afterAll(async () => {
    await settle()
    await signOutTestUser()
    await purgeTestCaisseMember()
    expect(await purgeTestCaisseMember()).toEqual({ csContracts: 0, csDemands: 0, ciContracts: 0, ciDemands: 0 })
  })

  it('crée la demande en attente au nom de l’épargnant', async () => {
    const demand = await newDemand()
    expect(demand.id).toMatch(/^MK_DEMANDE_CS_9996_\d{6}_\d{4}/)
    expect(demand.status).toBe('PENDING')
    expect(demand.memberId).toBe(TEST_CAISSE_MEMBER.id)
  })

  it('crée le contrat à l’acceptation, avec son échéancier complet', async () => {
    const { demand, contractId } = await newContract()
    expect(contractId).toMatch(/^MK_CS_STANDARD_9996\.MK\.010100_\d{6}_\d{4}/)
    const stored = await contractRef(contractId).get()
    expect(stored.get('memberId')).toBe(TEST_CAISSE_MEMBER.id)
    expect(stored.get('monthlyAmount')).toBe(10_000)
    expect(stored.get('settingsVersion')).toBeTruthy()
    const payments = await paymentsOf(contractId)
    expect(payments).toHaveLength(12)
    expect(payments.every((p) => p.status === 'DUE')).toBe(true)
    expect((await service.getDemandById(demand.id))).toMatchObject({ status: 'CONVERTED', contractId })
    const member = await devAdminFirestore().collection('users').doc(TEST_CAISSE_MEMBER.id).get()
    expect(member.get('caisseContractIds')).toContain(contractId)
  })

  it('enregistre le versement de la 1re échéance et avance le contrat', async () => {
    const { contractId } = await newContract()
    await payMonth(contractId, 0)
    await settle()
    const [first] = await paymentsOf(contractId)
    expect(first.status).toBe('PAID')
    expect(first.contribs).toHaveLength(1)
    const stored = await contractRef(contractId).get()
    expect(stored.get('nominalPaid')).toBe(10_000)
    expect(stored.get('currentMonthIndex')).toBe(1)
    expect(stored.get('status')).toBe('ACTIVE')
  })

  it('refuse un second versement sur une échéance standard déjà payée', async () => {
    const { contractId } = await newContract()
    await payMonth(contractId, 0)
    await settle()
    await expect(payMonth(contractId, 0)).rejects.toThrow('déjà payée')
    const [first] = await paymentsOf(contractId)
    expect(first.contribs).toHaveLength(1)
    expect((await contractRef(contractId).get()).get('nominalPaid')).toBe(10_000)
  })

  it('ne refuse qu’une demande en attente, et ne réouvre qu’une demande refusée', async () => {
    const { demand: converted } = await newContract()
    await expect(service.rejectDemand(converted.id, adminId, testName('refus'))).rejects.toThrow('en attente')
    expect((await service.getDemandById(converted.id))?.status).toBe('CONVERTED')

    const pending = await newDemand()
    await expect(service.reopenDemand(pending.id, adminId, testName('réouverture'))).rejects.toThrow('refusées')
    await service.rejectDemand(pending.id, adminId, testName('refus'))
    await expect(service.approveDemand(pending.id, adminId, testName('acceptation'))).rejects.toThrow('en attente')
    expect((await service.reopenDemand(pending.id, adminId, testName('réouverture')))?.status).toBe('PENDING')
  })

  it('garde deux demandes et deux contrats distincts créés la même minute', async () => {
    const [a, b] = [await newDemand({ monthlyAmount: 10_000 }), await newDemand({ monthlyAmount: 20_000 })]
    expect(a.id).not.toBe(b.id)
    expect((await service.getDemandById(a.id))?.monthlyAmount).toBe(10_000)

    const first = (await service.approveDemand(a.id, adminId, testName('acceptation')))!.contractId!
    const second = (await service.approveDemand(b.id, adminId, testName('acceptation')))!.contractId!
    expect(first).not.toBe(second)
    expect((await contractRef(first).get()).get('monthlyAmount')).toBe(10_000)
    expect((await contractRef(second).get()).get('monthlyAmount')).toBe(20_000)
    expect(await paymentsOf(first)).toHaveLength(12)
    expect(await paymentsOf(second)).toHaveLength(12)
  })
})
