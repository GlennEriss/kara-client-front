/**
 * Règles Firestore des placements et des demandes, sur la base de dev :
 * - lecture : les admins, et le bienfaiteur pour ses seuls dossiers ; aucun
 *   autre compte connecté ;
 * - écriture : les admins, sauf le chargé de relance, qui ne voit les
 *   placements qu'au calendrier, en lecture.
 *
 * Le placement et la demande témoins sont écrits par le SDK Admin au nom du
 * bienfaiteur fictif, puis supprimés.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore'
import { db } from '@/firebase/firestore'
import { TEST_RUN_ID, testName } from '../../support/test-data'
import { deleteTestDocs, devAdminFirestore } from '../support/admin'
import { TEST_BENEFACTOR, ensureTestBenefactor } from '../support/fixtures'
import { signInAs, signOutTestUser } from '../support/session'

const placementId = `TEST-AUTO_REGLES_${TEST_RUN_ID}`
const demandId = `TEST-AUTO_REGLES_DEMANDE_${TEST_RUN_ID}`
const denied = { code: 'permission-denied' }

const placementRef = () => doc(db, 'placements', placementId)
const demandRef = () => doc(db, 'placementDemands', demandId)
const benefactorPlacements = () => query(collection(db, 'placements'), where('benefactorId', '==', TEST_BENEFACTOR.id))

describe('Placements : règles de lecture et d’écriture par rôle', () => {
  beforeAll(async () => {
    await ensureTestBenefactor()
    const admin = devAdminFirestore()
    const common = { benefactorId: TEST_BENEFACTOR.id, amount: 100_000, rate: 5, periodMonths: 1, payoutMode: 'CapitalPlusCommission_End', cause: testName('règles') }
    await admin.collection('placements').doc(placementId).set({ ...common, status: 'Draft' })
    await admin.collection('placementDemands').doc(demandId).set({ ...common, status: 'PENDING' })
  })

  afterEach(signOutTestUser)

  afterAll(async () => {
    await deleteTestDocs('placements', [placementId])
    // La demande que le chargé de relance tente de créer : supprimée si une
    // règle trop large l'a laissée passer.
    await deleteTestDocs('placementDemands', [demandId, `${demandId}_RELANCE`])
  })

  describe('chargé de relance', () => {
    it('lit le placement, comme au calendrier', async () => {
      await signInAs('relance')
      expect((await getDoc(placementRef())).get('benefactorId')).toBe(TEST_BENEFACTOR.id)
    })

    it('ne modifie pas le placement', async () => {
      await signInAs('relance')
      await expect(updateDoc(placementRef(), { rate: 9 })).rejects.toMatchObject(denied)
    })

    it('ne crée ni ne modifie de demande', async () => {
      await signInAs('relance')
      await expect(updateDoc(demandRef(), { status: 'APPROVED' })).rejects.toMatchObject(denied)
      await expect(
        setDoc(doc(db, 'placementDemands', `${demandId}_RELANCE`), { benefactorId: TEST_BENEFACTOR.id, status: 'PENDING' }),
      ).rejects.toMatchObject(denied)
    })
  })

  describe('compte connecté sans droit sur ce bienfaiteur', () => {
    it('ne lit ni le placement ni la demande', async () => {
      await signInAs('assurances')
      await expect(getDoc(placementRef())).rejects.toMatchObject(denied)
      await expect(getDoc(demandRef())).rejects.toMatchObject(denied)
    })

    it('ne liste pas les placements du bienfaiteur', async () => {
      await signInAs('assurances')
      await expect(getDocs(benefactorPlacements())).rejects.toMatchObject(denied)
    })
  })

  describe('administrateur', () => {
    it('lit et modifie toujours le placement', async () => {
      await signInAs('admin')
      expect((await getDocs(benefactorPlacements())).docs.map((d) => d.id)).toContain(placementId)
      await updateDoc(placementRef(), { cause: testName('règles modifiées') })
      expect((await getDoc(placementRef())).get('cause')).toBe(testName('règles modifiées'))
    })
  })
})
