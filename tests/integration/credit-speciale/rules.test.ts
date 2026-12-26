/**
 * Règles Firestore des crédits, sur la base de dev : le chargé de relance lit
 * les crédits (calendrier) mais n'écrit ni demande, ni contrat, ni versement ;
 * l'administrateur écrit toujours.
 *
 * La demande et le contrat témoins sont écrits par le SDK Admin au nom du
 * client fictif, puis supprimés.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore'
import { db } from '@/firebase/firestore'
import { TEST_RUN_ID, testName } from '../../support/test-data'
import { deleteTestDocs, devAdminFirestore } from '../support/admin'
import { TEST_CREDIT_CLIENT, ensureTestCreditClient } from '../support/fixtures'
import { signInAs, signOutTestUser } from '../support/session'

const demandId = `TEST-AUTO_REGLES_CREDIT_DEMANDE_${TEST_RUN_ID}`
const contractId = `TEST-AUTO_REGLES_CREDIT_${TEST_RUN_ID}`
const paymentId = `M1_${contractId}`
const denied = { code: 'permission-denied' }

describe('Crédits : règles d’écriture par rôle', () => {
  beforeAll(async () => {
    await ensureTestCreditClient()
    const admin = devAdminFirestore()
    const common = { clientId: TEST_CREDIT_CLIENT.id, clientFirstName: TEST_CREDIT_CLIENT.firstName, clientLastName: TEST_CREDIT_CLIENT.lastName, creditType: 'SPECIALE', amount: 100_000 }
    await admin.collection('creditDemands').doc(demandId).set({ ...common, status: 'APPROVED', cause: testName('règles'), contractId })
    await admin.collection('creditContracts').doc(contractId).set({ ...common, demandId, status: 'ACTIVE', amountPaid: 0, amountRemaining: 110_000 })
  })

  afterEach(signOutTestUser)

  afterAll(async () => {
    // Le versement et la modification que le chargé de relance tente : supprimés
    // si une règle trop large les a laissés passer.
    await deleteTestDocs('creditPayments', [paymentId])
    await deleteTestDocs('creditContracts', [contractId])
    await deleteTestDocs('creditDemands', [demandId])
  })

  describe('chargé de relance', () => {
    it('lit le contrat, comme au calendrier', async () => {
      await signInAs('relance')
      expect((await getDoc(doc(db, 'creditContracts', contractId))).get('clientId')).toBe(TEST_CREDIT_CLIENT.id)
    })

    it('ne modifie ni le contrat ni la demande', async () => {
      await signInAs('relance')
      await expect(updateDoc(doc(db, 'creditContracts', contractId), { amountPaid: 50_000 })).rejects.toMatchObject(denied)
      await expect(updateDoc(doc(db, 'creditDemands', demandId), { status: 'REJECTED' })).rejects.toMatchObject(denied)
    })

    it("n'enregistre pas de versement", async () => {
      await signInAs('relance')
      await expect(
        setDoc(doc(db, 'creditPayments', paymentId), { creditId: contractId, amount: 40_000, mode: 'cash' }),
      ).rejects.toMatchObject(denied)
    })
  })

  describe('administrateur', () => {
    it('modifie toujours le contrat', async () => {
      await signInAs('admin')
      await updateDoc(doc(db, 'creditContracts', contractId), { comment: testName('règles modifiées') })
      expect((await getDoc(doc(db, 'creditContracts', contractId))).get('comment')).toBe(testName('règles modifiées'))
    })
  })
})
