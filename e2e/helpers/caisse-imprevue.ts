/**
 * Préparation rapide des dossiers de caisse imprévue pour les parcours : les
 * demandes et contrats sont créés par le code de l'application, connecté comme
 * administrateur de test (vraies règles Firestore), au nom de l'épargnant
 * fictif 9996.MK.010100. Le parcours n'utilise ensuite que l'écran.
 *
 * À importer après '../helpers/dev-env'.
 */
import { expect, type Page } from '@playwright/test'
import { ServiceFactory } from '@/factories/ServiceFactory'
import { CaisseImprevueService as CIDemandService } from '@/domains/financial/caisse-imprevue/services/CaisseImprevueService'
import type { CreateCaisseImprevueDemandInput } from '@/domains/financial/caisse-imprevue/entities/demand.types'
import { UNKNOWN_USER_MATRICULE } from '@/domains/financial/caisse-imprevue/import/unknownUser'
import { devAdminFirestore } from '../../tests/integration/support/admin'
import { TEST_CAISSE_MEMBER, ensureTestCaisseMember } from '../../tests/integration/support/fixtures'
import { signInAs, signOutTestUser } from '../../tests/integration/support/session'
import { testName } from '../../tests/support/test-data'

export type Forfait = { id: string; code: string; label: string; amountPerMonth: number; durationInMonths: number; supportMin: number; supportMax: number }
export type Frequency = 'MONTHLY' | 'DAILY'

/** Date du jour au format AAAA-MM-JJ (heure locale). */
export const todayISO = () => {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export const signedContractPdf = () => ({
  name: 'contrat-ci-signe.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'),
})

/** Image PNG de 1 × 1 pixel : preuves et pièces doivent être de vraies images. */
export const pngImage = (name = 'image-test.png') => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  ),
})

/** Forfait actif de la base de dev : « Forfait B » s'il existe, sinon le premier. */
export async function testForfait(): Promise<Forfait> {
  const snap = await devAdminFirestore().collection('subscriptionsCI').where('status', '==', 'ACTIVE').get()
  const docs = snap.docs.filter((d) => d.get('label') && d.get('amountPerMonth') > 0 && !String(d.get('label')).startsWith('TEST-AUTO'))
  const found = docs.find((d) => d.get('label') === 'Forfait B') ?? docs[0]
  if (!found) throw new Error('Aucun forfait Caisse imprévue actif sur la base de dev')
  return { id: found.id, code: found.get('code'), label: found.get('label'), amountPerMonth: found.get('amountPerMonth'), durationInMonths: found.get('durationInMonths'), supportMin: found.get('supportMin') ?? 0, supportMax: found.get('supportMax') ?? 0 }
}

/** Demande en attente, créée comme le formulaire « Créer une demande ». */
export async function createCIDemand(forfait: Forfait, frequency: Frequency = 'MONTHLY', cause = testName('demande de caisse imprévue')) {
  await ensureTestCaisseMember()
  const admin = await signInAs('admin')
  try {
    return await CIDemandService.getInstance().createDemand({
      memberId: TEST_CAISSE_MEMBER.id,
      memberFirstName: TEST_CAISSE_MEMBER.firstName,
      memberLastName: TEST_CAISSE_MEMBER.lastName,
      memberMatricule: TEST_CAISSE_MEMBER.matricule,
      memberContacts: [...TEST_CAISSE_MEMBER.contacts],
      cause,
      subscriptionCIID: forfait.id,
      subscriptionCICode: forfait.code,
      subscriptionCILabel: forfait.label,
      subscriptionCIAmountPerMonth: forfait.amountPerMonth,
      subscriptionCINominal: forfait.amountPerMonth * forfait.durationInMonths,
      subscriptionCIDuration: forfait.durationInMonths,
      // Recopiés du forfait par l'étape 2 du formulaire.
      subscriptionCISupportMin: forfait.supportMin,
      subscriptionCISupportMax: forfait.supportMax,
      paymentFrequency: frequency,
      desiredStartDate: todayISO(),
      emergencyContact: { memberId: UNKNOWN_USER_MATRICULE, lastName: 'INCONNU(E)', firstName: 'INCONNU(E)', phone1: '+24106600000' },
      createdBy: admin.uid,
    } as CreateCaisseImprevueDemandInput, admin.uid)
  } finally {
    await signOutTestUser()
  }
}

/**
 * Contrat actif avec son contrat signé déjà téléversé : la fiche complète
 * s'ouvre directement (échéancier, aides, remboursements).
 */
export async function createSignedCIContract(forfait: Forfait, frequency: Frequency = 'MONTHLY') {
  const demand = await createCIDemand(forfait, frequency)
  const admin = await signInAs('admin')
  try {
    const demands = CIDemandService.getInstance()
    await demands.acceptDemand(demand.id, { reason: testName('acceptation') }, admin.uid)
    const { contractId } = await demands.createContractFromDemand(demand.id, admin.uid)
    const pdf = signedContractPdf()
    const file = new File([pdf.buffer], pdf.name, { type: pdf.mimeType })
    await ServiceFactory.getCaisseImprevueService().uploadContractDocument(file, contractId, TEST_CAISSE_MEMBER.id, admin.uid)
    return { demandId: demand.id, contractId }
  } finally {
    await signOutTestUser()
  }
}

export const ciContractRef = (id: string) => devAdminFirestore().collection('contractsCI').doc(id)
export const ciDemandRef = (id: string) => devAdminFirestore().collection('caisseImprevueDemands').doc(id)
export const ciMonth = async (contractId: string, monthIndex: number) =>
  (await ciContractRef(contractId).collection('payments').doc(`month-${monthIndex}`).get()).data()

export const EMERGENCY_PHOTO_NAME = 'piece-contact-TEST-AUTO.png'

/**
 * Remplit « Nouvelle demande » pour le membre de test et l'envoie. Contact
 * « inconnu » (bouton dédié) ou « complet » (saisi à la main, photo de pièce
 * comprise : le fichier déposé garde le nom EMERGENCY_PHOTO_NAME).
 */
export async function submitNewDemand(
  page: Page,
  { forfait, frequency = 'MONTHLY', cause, contact = 'inconnu' }: { forfait: Forfait; frequency?: Frequency; cause: string; contact?: 'inconnu' | 'complet' },
) {
  await page.goto('/caisse-imprevue/demandes/add')
  await page.getByPlaceholder('Rechercher par nom, prénom ou matricule...').fill(TEST_CAISSE_MEMBER.matricule)
  await page.getByText(TEST_CAISSE_MEMBER.matricule).first().click()
  await page.getByRole('textbox', { name: 'Motif de la demande *' }).fill(cause)
  await page.getByRole('button', { name: 'Suivant' }).click()

  await page.getByRole('heading', { name: forfait.label, exact: true }).click()
  await page.getByRole('heading', { name: frequency === 'DAILY' ? 'Quotidien' : 'Mensuel', exact: true }).click()
  await page.getByRole('textbox', { name: 'Sélectionnez une date' }).fill(todayISO())
  await page.getByRole('button', { name: 'Suivant' }).click()

  if (contact === 'inconnu') {
    await page.getByRole('button', { name: 'Contact inconnu' }).click()
    await expect(page.getByText('Membre sélectionné')).toBeVisible({ timeout: 30_000 })
  } else {
    await page.getByRole('textbox', { name: 'Nom de famille' }).fill('Contact TEST-AUTO')
    await page.getByRole('textbox', { name: 'Prénom (optionnel)' }).fill('Urgence')
    // Le champ met en forme le numéro au fil de la frappe : fill perd des chiffres.
    await page.getByRole('textbox', { name: 'XX XX XX XX' }).first().pressSequentially('77999915')
    await page.getByRole('combobox').filter({ hasText: 'Sélectionner le lien de parenté' }).click()
    await page.getByRole('option', { name: 'Ami', exact: true }).click()
    await page.getByRole('combobox').filter({ hasText: 'Type de pièce' }).click()
    await page.getByRole('option', { name: 'CNI', exact: true }).click()
    await page.getByRole('textbox', { name: 'Ex: 123456789' }).fill('TEST-AUTO-CNI-001')
    await page.locator('input[type="file"]').setInputFiles(pngImage(EMERGENCY_PHOTO_NAME))
    await expect(page.getByText('Photo uploadée avec succès!')).toBeVisible({ timeout: 60_000 })
  }
  await page.getByRole('button', { name: 'Créer la demande' }).click()
}

/** Identifiant de la seule demande ou du seul contrat au nom du membre de test. */
export async function onlyTestMemberDoc(collection: 'caisseImprevueDemands' | 'contractsCI') {
  let ids: string[] = []
  await expect
    .poll(async () => {
      const snap = await devAdminFirestore().collection(collection).where('memberId', '==', TEST_CAISSE_MEMBER.id).get()
      ids = snap.docs.map((d) => d.id)
      return ids.length
    }, { timeout: 30_000 })
    .toBe(1)
  return ids[0]
}

/**
 * Enregistre les versements des mois `fromMonth` à `fromMonth + count - 1`
 * (index à partir de 0) en espèces, comme la fenêtre « Versement pour le mois ».
 */
export async function payCIMonths(contractId: string, amount: number, count: number, fromMonth = 0) {
  const admin = await signInAs('admin')
  try {
    const service = ServiceFactory.getCaisseImprevueService()
    const image = pngImage('preuve-TEST-AUTO.png')
    for (let monthIndex = fromMonth; monthIndex < fromMonth + count; monthIndex++) {
      const proof = new File([image.buffer], image.name, { type: image.mimeType })
      await service.createVersement(contractId, monthIndex, { date: todayISO(), time: '10:00', amount, mode: 'cash' }, proof, admin.uid)
    }
  } finally {
    await signOutTestUser()
  }
}
