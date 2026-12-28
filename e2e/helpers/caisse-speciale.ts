/**
 * Préparation rapide des dossiers de caisse spéciale pour les parcours : les
 * demandes et contrats sont créés par le code de l'application, connecté comme
 * administrateur de test (vraies règles Firestore), au nom de l'épargnant
 * fictif 9996.MK.010100. Le parcours n'utilise ensuite que l'écran.
 *
 * À importer après '../helpers/dev-env'.
 */
import { expect } from '@playwright/test'
import { ServiceFactory } from '@/factories/ServiceFactory'
import { CaisseContractsService } from '@/domains/financial/caisse-speciale/contrats/services/CaisseContractsService'
import { pay } from '@/services/caisse/mutations'
import { recomputeNow } from '@/services/caisse/readers'
import type { CaisseSpecialeDemand } from '@/types/types'
import { devAdminFirestore } from '../../tests/integration/support/admin'
import { TEST_CAISSE_MEMBER, ensureTestCaisseMember } from '../../tests/integration/support/fixtures'
import { signInAs, signOutTestUser } from '../../tests/integration/support/session'
import { testName } from '../../tests/support/test-data'
import { pngImage, signedContractPdf, todayISO } from './caisse-imprevue'

export { pngImage, todayISO }

/** Contact d'urgence « Contact inconnu », tel que l'enregistre le formulaire. */
const UNKNOWN_CONTACT = {
  lastName: 'INCONNU(E)',
  firstName: 'INCONNU(E)',
  phone1: '',
  phone2: '',
  relationship: '',
  idNumber: '',
  typeId: '',
  documentPhotoUrl: '',
  memberId: '2548.MK.290126',
}

async function asAdmin<T>(work: (adminId: string) => Promise<T>) {
  const admin = await signInAs('admin')
  try {
    return await work(admin.uid)
  } finally {
    await signOutTestUser()
  }
}

/** Demande en attente (standard, 10 000 FCFA sur 12 mois), comme « Nouvelle demande ». */
export async function createCSDemand(overrides: Partial<CaisseSpecialeDemand> = {}) {
  await ensureTestCaisseMember()
  return asAdmin((adminId) =>
    ServiceFactory.getCaisseSpecialeService().createDemand({
      memberId: TEST_CAISSE_MEMBER.id,
      contractType: 'INDIVIDUAL',
      caisseType: 'STANDARD',
      monthlyAmount: 10_000,
      monthsPlanned: 12,
      desiredDate: todayISO(),
      cause: testName('demande de caisse spéciale'),
      emergencyContact: UNKNOWN_CONTACT,
      status: 'PENDING',
      ...overrides,
    } as Omit<CaisseSpecialeDemand, 'id' | 'createdAt' | 'updatedAt'>, adminId),
  )
}

/**
 * Contrat de caisse spéciale : l'acceptation de la demande le crée aussitôt
 * (brouillon, échéancier complet). Avec `signed`, le PDF signé est déposé.
 */
export async function createCSContract({ signed = true, ...overrides }: Partial<CaisseSpecialeDemand> & { signed?: boolean } = {}) {
  const demand = await createCSDemand(overrides)
  return asAdmin(async (adminId) => {
    const accepted = await ServiceFactory.getCaisseSpecialeService().approveDemand(demand.id, adminId, testName('acceptation'))
    const contractId = accepted!.contractId!
    if (signed) {
      const pdf = signedContractPdf()
      const file = new File([pdf.buffer], 'contrat-caisse-signe.pdf', { type: pdf.mimeType })
      await CaisseContractsService.getInstance().uploadContractPdf({
        contractId,
        file,
        originalFileName: file.name,
        fileSize: file.size,
        uploadedBy: adminId,
      })
    }
    return { demandId: demand.id, contractId }
  })
}

/**
 * Versements en espèces des mois `from` à `from + count - 1` (index à partir de 0).
 * `paidAt` fixe la date et l'heure du versement (maintenant par défaut).
 */
export async function payCSMonths(contractId: string, count: number, from = 0, amount = 10_000, paidAt = new Date()) {
  const time = `${String(paidAt.getHours()).padStart(2, '0')}:${String(paidAt.getMinutes()).padStart(2, '0')}`
  await asAdmin(async () => {
    for (let month = from; month < from + count; month++) {
      await pay({ contractId, dueMonthIndex: month, memberId: TEST_CAISSE_MEMBER.id, amount, paidAt, time, mode: 'cash' })
    }
    // Le versement relance ce recalcul sans l'attendre : on le fait ici, encore connecté.
    await recomputeNow(contractId)
  })
  await expect.poll(async () => (await csContractRef(contractId).get()).get('nominalPaid'), { timeout: 30_000 }).toBeGreaterThanOrEqual(count * amount)
}

export const csContractRef = (id: string) => devAdminFirestore().collection('caisseContracts').doc(id)
export const csDemandRef = (id: string) => devAdminFirestore().collection('caisseSpecialeDemands').doc(id)
export const csPayments = async (contractId: string) =>
  (await csContractRef(contractId).collection('payments').orderBy('dueMonthIndex').get()).docs.map((d) => ({ id: d.id, ...d.data() }) as Record<string, any>)
