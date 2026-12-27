/**
 * Placements contre la base de dev, avec les vraies règles Firestore, connecté
 * comme administrateur de test. Chaque test supprime ce qu'il a créé.
 *
 * Parcours : demande → acceptation → conversion (1re commission choisie) →
 * contrat signé téléversé (le placement devient actif et son échéancier est
 * créé) → versement d'une commission → garde-fous de suppression →
 * suppression en cascade.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ServiceFactory } from '@/factories/ServiceFactory'
import type { PlacementDemand } from '@/types/types'
import { testName } from '../../support/test-data'
import { deleteContractDocuments, deleteDocDeep, deleteTraces, devAdminFirestore } from '../support/admin'
import { TEST_BENEFACTOR, ensureTestBenefactor } from '../support/fixtures'
import { signInAs, signOutTestUser } from '../support/session'

const service = ServiceFactory.getPlacementService()
const createdDemands = new Set<string>()
const createdPlacements = new Set<string>()
let adminId = ''

/** Date civile (AAAA-MM-JJ) décalée de `days` jours par rapport à aujourd'hui. */
const civilDate = (days: number) => {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toISOString().slice(0, 10)
}

async function newDemand(overrides: Partial<PlacementDemand> = {}) {
  const benefactor = await ensureTestBenefactor()
  const demand = await service.createDemand(
    {
      benefactorId: benefactor.id,
      amount: 500_000,
      rate: 5,
      periodMonths: 3,
      payoutMode: 'MonthlyCommission_CapitalEnd',
      desiredDate: civilDate(0),
      cause: testName('demande de placement'),
      status: 'PENDING',
      createdBy: adminId,
      ...overrides,
    } as Omit<PlacementDemand, 'id' | 'createdAt' | 'updatedAt'>,
    adminId,
  )
  createdDemands.add(demand.id)
  return demand
}

/** Faux PDF de contrat signé, suffisant pour le téléversement. */
const signedContract = () => new File(['%PDF-1.4\n% TEST-AUTO contrat signé\n%%EOF'], 'contrat-test-auto.pdf', { type: 'application/pdf' })

/** Demande acceptée puis convertie : le placement est un brouillon sans échéancier. */
async function newDraftPlacement(firstCommissionDate?: string) {
  const demand = await newDemand()
  await service.approveDemand(demand.id, adminId, testName('acceptation'))
  const result = await service.convertDemandToPlacement(demand.id, adminId, firstCommissionDate ? ({ firstCommissionDate } as never) : undefined)
  if (!result) throw new Error('Conversion sans résultat')
  createdPlacements.add(result.placement.id)
  return result
}

/** Placement actif : contrat signé téléversé, échéancier généré. */
async function newPlacement(firstCommissionDate?: string) {
  const result = await newDraftPlacement(firstCommissionDate)
  const { placement } = await service.uploadPlacementDocument(signedContract(), result.placement.id, result.placement.benefactorId, 'PLACEMENT_CONTRACT', adminId)
  return { ...result, placement }
}

describe('Placements : parcours complet sur la base de dev', () => {
  beforeAll(async () => {
    adminId = (await signInAs('admin')).uid
  })

  afterAll(async () => {
    const db = devAdminFirestore()
    for (const id of createdPlacements) {
      await deleteContractDocuments(id)
      await deleteDocDeep('placements', id)
    }
    for (const id of createdDemands) await db.collection('placementDemands').doc(id).delete()
    await deleteTraces([...createdPlacements, ...createdDemands])
    await signOutTestUser()

    // Rien ne doit rester au nom du bienfaiteur fictif.
    const [placements, demands] = await Promise.all([
      db.collection('placements').where('benefactorId', '==', TEST_BENEFACTOR.id).get(),
      db.collection('placementDemands').where('benefactorId', '==', TEST_BENEFACTOR.id).get(),
    ])
    expect([...placements.docs, ...demands.docs].map((d) => d.id)).toEqual([])
  })

  it('crée une demande en attente au nom du bienfaiteur', async () => {
    const demand = await newDemand()
    expect(demand.status).toBe('PENDING')
    expect(demand.id).toMatch(/^MK_DEMANDE_PL_9998_\d{6}_\d{4}$/)
    expect(demand.benefactorName).toBe('Bienfaiteur TEST-AUTO')
    expect(demand.createdBy).toBe(adminId)
  })

  it('refuse de convertir une demande qui n’est pas acceptée', async () => {
    const demand = await newDemand()
    await expect(service.convertDemandToPlacement(demand.id, adminId)).rejects.toThrow('doit être acceptée')
  })

  it('convertit une demande acceptée en brouillon, sans échéancier avant le contrat signé', async () => {
    const { demand, placement } = await newDraftPlacement()
    expect(demand.status).toBe('CONVERTED')
    expect(demand.placementId).toBe(placement.id)
    expect(placement.status).toBe('Draft')
    expect(await service.listCommissions(placement.id)).toHaveLength(0)
  })

  it('active le placement au contrat signé et génère l’échéancier depuis la 1re commission choisie', async () => {
    const firstCommission = civilDate(45)
    const { placement } = await newPlacement(firstCommission)
    expect(placement.status).toBe('Active')

    const commissions = (await service.listCommissions(placement.id)).sort((a, b) => +new Date(a.dueDate) - +new Date(b.dueDate))
    expect(commissions).toHaveLength(3)
    // 500 000 FCFA à 5 % par mois : 25 000 FCFA par commission.
    expect(commissions.every((c) => c.amount === 25_000 && c.status === 'Due')).toBe(true)
    const days = commissions.map((c) => new Date(c.dueDate).getDate())
    expect(new Set(days).size).toBe(1) // le même jour chaque mois
    expect(new Date(commissions[0].dueDate).toISOString().slice(0, 10)).toBe(firstCommission)
  })

  it('refuse de convertir deux fois la même demande', async () => {
    const { demand } = await newPlacement()
    await expect(service.convertDemandToPlacement(demand.id, adminId)).rejects.toThrow()
  })

  it('enregistre le versement d’une commission et bloque alors la suppression', async () => {
    const { placement } = await newPlacement()
    const [first] = await service.listCommissions(placement.id)
    const paid = await service.payCommission(placement.id, first.id, {}, adminId)
    expect(paid.status).toBe('Paid')
    expect(paid.paidAmount).toBe(first.amount)

    await expect(service.deletePlacement(placement.id, adminId)).rejects.toThrow()
    expect(await service.getPlacement(placement.id)).not.toBeNull()
  })

  it('supprime un placement sans versement, avec son échéancier, son contrat et sa demande', async () => {
    const { demand, placement } = await newPlacement()
    await service.deletePlacement(placement.id, adminId)
    const documents = await devAdminFirestore().collection('documents').where('contractId', '==', placement.id).get()
    expect(documents.empty).toBe(true)

    expect(await service.getPlacement(placement.id)).toBeNull()
    expect(await service.getDemandById(demand.id)).toBeNull()
    const commissions = await devAdminFirestore().collection('placements').doc(placement.id).collection('commissions').get()
    expect(commissions.empty).toBe(true)
  })

  it('ne réouvre qu’une demande refusée', async () => {
    const demand = await newDemand()
    await expect(service.reopenDemand(demand.id, adminId, testName('réouverture'))).rejects.toThrow('refusées')
    await service.rejectDemand(demand.id, adminId, testName('refus'))
    const reopened = await service.reopenDemand(demand.id, adminId, testName('réouverture'))
    expect(reopened?.status).toBe('PENDING')
  })

  it('ne décide qu’une demande en attente', async () => {
    const pending = await newDemand()
    await service.approveDemand(pending.id, adminId, testName('acceptation'))
    await expect(service.approveDemand(pending.id, adminId, testName('acceptation'))).rejects.toThrow('en attente')
    await expect(service.rejectDemand(pending.id, adminId, testName('refus'))).rejects.toThrow('en attente')

    const { demand: converted } = await newDraftPlacement()
    await expect(service.approveDemand(converted.id, adminId, testName('acceptation'))).rejects.toThrow('en attente')
    await expect(service.rejectDemand(converted.id, adminId, testName('refus'))).rejects.toThrow('en attente')
    expect((await service.getDemandById(converted.id))?.status).toBe('CONVERTED')
  })

  it('refuse un mode de versement inconnu, sans rien écrire', async () => {
    const before = await devAdminFirestore().collection('placementDemands').where('benefactorId', '==', TEST_BENEFACTOR.id).count().get()
    await expect(newDemand({ payoutMode: 'MonthlyCommission' as never })).rejects.toThrow('Mode de versement inconnu')
    const after = await devAdminFirestore().collection('placementDemands').where('benefactorId', '==', TEST_BENEFACTOR.id).count().get()
    expect(after.data().count).toBe(before.data().count)
  })

  it('garde un taux de 0 % choisi à la conversion', async () => {
    const demand = await newDemand()
    await service.approveDemand(demand.id, adminId, testName('acceptation'))
    const result = await service.convertDemandToPlacement(demand.id, adminId, { rate: 0 })
    if (!result) throw new Error('Conversion sans résultat')
    createdPlacements.add(result.placement.id)
    expect(result.placement.rate).toBe(0)
    expect((await service.getPlacement(result.placement.id))?.rate).toBe(0)
  })

  it('garde deux demandes distinctes créées la même minute pour le même bienfaiteur', async () => {
    const [a, b] = [await newDemand({ amount: 100_000 }), await newDemand({ amount: 200_000 })]
    expect(a.id).not.toBe(b.id)
    expect((await service.getDemandById(a.id))?.amount).toBe(100_000)
  })
})
