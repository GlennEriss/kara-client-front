/**
 * Règles Firestore des caisses spéciale et imprévue, sur la base de dev : le
 * chargé de relance lit les contrats (calendrier) mais n'écrit ni contrat, ni
 * échéance, ni demande ; l'administrateur écrit toujours.
 *
 * Les contrats et demandes témoins sont écrits par le SDK Admin au nom de
 * l'épargnant fictif, puis supprimés.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore'
import { db } from '@/firebase/firestore'
import { TEST_RUN_ID, testName } from '../../support/test-data'
import { deleteDocDeep, deleteTestDocs, devAdminFirestore } from '../support/admin'
import { TEST_CAISSE_MEMBER, ensureTestCaisseMember } from '../support/fixtures'
import { signInAs, signOutTestUser } from '../support/session'

const csContractId = `TEST-AUTO_REGLES_CS_${TEST_RUN_ID}`
const csDemandId = `TEST-AUTO_REGLES_CS_DEMANDE_${TEST_RUN_ID}`
const ciContractId = `TEST-AUTO_REGLES_CI_${TEST_RUN_ID}`
const ciDemandId = `TEST-AUTO_REGLES_CI_DEMANDE_${TEST_RUN_ID}`
const denied = { code: 'permission-denied' }

describe('Caisses : règles d’écriture par rôle', () => {
  beforeAll(async () => {
    await ensureTestCaisseMember()
    const admin = devAdminFirestore()
    const member = { memberId: TEST_CAISSE_MEMBER.id }
    await admin.collection('caisseContracts').doc(csContractId).set({ ...member, caisseType: 'STANDARD', monthlyAmount: 10_000, status: 'ACTIVE', nominalPaid: 0 })
    await admin.collection('caisseContracts').doc(csContractId).collection('payments').doc('month-0').set({ dueMonthIndex: 0, status: 'DUE', amount: 10_000 })
    await admin.collection('caisseSpecialeDemands').doc(csDemandId).set({ ...member, status: 'PENDING', caisseType: 'STANDARD', monthlyAmount: 10_000, cause: testName('règles') })
    await admin.collection('contractsCI').doc(ciContractId).set({ ...member, id: ciContractId, status: 'ACTIVE', subscriptionCIAmountPerMonth: 10_000 })
    await admin.collection('caisseImprevueDemands').doc(ciDemandId).set({ ...member, status: 'PENDING', cause: testName('règles') })
  })

  afterEach(signOutTestUser)

  afterAll(async () => {
    await deleteDocDeep('caisseContracts', csContractId)
    await deleteDocDeep('contractsCI', ciContractId)
    await deleteTestDocs('caisseSpecialeDemands', [csDemandId])
    await deleteTestDocs('caisseImprevueDemands', [ciDemandId])
  })

  describe('chargé de relance', () => {
    it('lit les contrats des deux caisses, comme au calendrier', async () => {
      await signInAs('relance')
      expect((await getDoc(doc(db, 'caisseContracts', csContractId))).get('memberId')).toBe(TEST_CAISSE_MEMBER.id)
      expect((await getDoc(doc(db, 'contractsCI', ciContractId))).get('memberId')).toBe(TEST_CAISSE_MEMBER.id)
    })

    it('ne modifie ni les contrats ni les échéances', async () => {
      await signInAs('relance')
      await expect(updateDoc(doc(db, 'caisseContracts', csContractId), { nominalPaid: 10_000 })).rejects.toMatchObject(denied)
      await expect(updateDoc(doc(db, 'caisseContracts', csContractId, 'payments', 'month-0'), { status: 'PAID' })).rejects.toMatchObject(denied)
      await expect(updateDoc(doc(db, 'contractsCI', ciContractId), { totalMonthsPaid: 1 })).rejects.toMatchObject(denied)
      await expect(
        setDoc(doc(db, 'contractsCI', ciContractId, 'payments', 'month-0'), { monthIndex: 0, status: 'PAID', accumulatedAmount: 10_000 }),
      ).rejects.toMatchObject(denied)
    })

    it('ne décide pas des demandes', async () => {
      await signInAs('relance')
      await expect(updateDoc(doc(db, 'caisseSpecialeDemands', csDemandId), { status: 'REJECTED' })).rejects.toMatchObject(denied)
      await expect(updateDoc(doc(db, 'caisseImprevueDemands', ciDemandId), { status: 'REJECTED' })).rejects.toMatchObject(denied)
    })
  })

  describe('administrateur', () => {
    it('modifie toujours les contrats', async () => {
      await signInAs('admin')
      await updateDoc(doc(db, 'caisseContracts', csContractId), { comment: testName('règles modifiées') })
      await updateDoc(doc(db, 'contractsCI', ciContractId), { comment: testName('règles modifiées') })
      expect((await getDoc(doc(db, 'caisseContracts', csContractId))).get('comment')).toBe(testName('règles modifiées'))
    })
  })
})
