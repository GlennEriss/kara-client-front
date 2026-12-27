/**
 * Parcours complet d'un placement dans le navigateur, connecté comme super
 * administrateur de test, sur le site local branché sur la base de dev :
 * nouvelle demande → acceptation → création du placement (brouillon) →
 * contrat signé téléversé → placement actif avec son échéancier.
 *
 * Les administrateurs n'ont que les permissions données par le super admin ;
 * le compte de test « Administrateur » n'en a aucune, d'où le super admin.
 *
 * Le bienfaiteur fictif 9998.MK.010100 sert de témoin : avant et après le
 * parcours, tout ce qui est à son nom est supprimé.
 */
import '../helpers/dev-env'
import { expect, test, type Page } from '@playwright/test'
import { devAdminFirestore } from '../../tests/integration/support/admin'
import { TEST_BENEFACTOR, ensureTestBenefactor, purgeTestBenefactorPlacements } from '../../tests/integration/support/fixtures'
import { testName } from '../../tests/support/test-data'
import { asRole } from '../helpers/roles'

test.describe.configure({ mode: 'serial' })

/** Identifiant du seul document de `collection` au nom du bienfaiteur de test. */
async function onlyIdFor(collection: 'placementDemands' | 'placements') {
  let ids: string[] = []
  await expect
    .poll(async () => {
      const snap = await devAdminFirestore().collection(collection).where('benefactorId', '==', TEST_BENEFACTOR.id).get()
      ids = snap.docs.map((d) => d.id)
      return ids.length
    }, { timeout: 30_000 })
    .toBe(1)
  return ids[0]
}

const signedContract = () => ({
  name: 'contrat-signe.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'),
})

async function chooseOption(page: Page, trigger: ReturnType<Page['getByRole']>, option: string) {
  await trigger.click()
  await page.getByRole('option', { name: option }).click()
}

test.beforeAll(async () => {
  await purgeTestBenefactorPlacements()
  await ensureTestBenefactor()
})

test.afterAll(async () => {
  await purgeTestBenefactorPlacements()
  const left = await purgeTestBenefactorPlacements()
  expect(left).toEqual({ placements: 0, demands: 0 })
})

test.describe('chargé de relance', () => {
  test.use(asRole('relance'))

  test("n'ouvre ni les placements ni les demandes", async ({ page }) => {
    for (const path of ['/placements', '/placements/demandes', '/placements/demandes/add']) {
      await page.goto(path)
      // Renvoyé vers sa page d'accueil, le calendrier.
      await expect(page).toHaveURL(/\/calendrier$/, { timeout: 30_000 })
    }
  })
})

test.describe('super administrateur', () => {
  test.use(asRole('superadmin'))

  test('demande, acceptation, placement, contrat et échéancier', async ({ page }) => {
    test.setTimeout(240_000)

    await test.step('créer la demande pour le bienfaiteur de test', async () => {
      await page.goto('/placements/demandes/add')
      await page.getByPlaceholder('Nom, prénom ou matricule...').first().fill(TEST_BENEFACTOR.matricule)
      await page.getByText(`Matricule: ${TEST_BENEFACTOR.matricule}`).click()
      await expect(page.getByText('Bienfaiteur TEST-AUTO sélectionné')).toBeVisible()

      await page.getByLabel('Montant du placement (FCFA)').fill('500000')
      await page.getByLabel('Taux de commission (%)').fill('5')
      await page.getByLabel('Durée prévue (mois)').fill('3')
      await page.getByLabel('Cause / Motif (optionnel)').fill(testName('parcours placement'))
      await page.getByRole('button', { name: 'Créer la demande' }).click()
      await expect(page).toHaveURL(/\/placements\/demandes(\?.*)?$/, { timeout: 30_000 })
    })

    const demandId = await onlyIdFor('placementDemands')
    expect(demandId).toMatch(/^MK_DEMANDE_PL_9998_/)

    await test.step('accepter la demande', async () => {
      await page.goto(`/placements/demandes?search=${encodeURIComponent(demandId)}`)
      await page.getByRole('button', { name: 'Accepter' }).first().click()
      const dialog = page.getByRole('dialog')
      await dialog.locator('#reason').fill('Dossier complet, demande acceptée par le test.')
      await dialog.getByRole('button', { name: 'Accepter' }).click()
      await expect(dialog).toBeHidden({ timeout: 30_000 })
      await expect
        .poll(async () => (await devAdminFirestore().collection('placementDemands').doc(demandId).get()).get('status'))
        .toBe('APPROVED')
    })

    await test.step('créer le placement : brouillon sans échéancier', async () => {
      await page.getByRole('button', { name: 'Créer le placement' }).first().click()
      const dialog = page.getByRole('dialog')
      await chooseOption(page, dialog.getByRole('combobox'), 'Espèce')
      await dialog.locator('#handover-location').fill('Agence de test TEST-AUTO')
      await expect(dialog.getByTestId('first-commission-date')).not.toHaveValue('')
      await dialog.getByRole('button', { name: 'Créer le placement' }).click()
      await expect(page).toHaveURL(/\/placements(\?.*)?$/, { timeout: 30_000 })
    })

    const placementId = await onlyIdFor('placements')
    expect(placementId).toMatch(/^MK_BF_9998010100_\d{6}_\d{4}/)
    const placementRef = devAdminFirestore().collection('placements').doc(placementId)
    expect((await placementRef.get()).get('status')).toBe('Draft')
    expect((await placementRef.collection('commissions').get()).size).toBe(0)

    await test.step('téléverser le contrat signé : le placement devient actif', async () => {
      await page.goto(`/placements/${placementId}`)
      await expect(page.getByText('Brouillon').first()).toBeVisible({ timeout: 30_000 })
      await page.getByRole('button', { name: 'Téléverser le contrat' }).click()
      const dialog = page.getByRole('dialog')
      await dialog.locator('#file-upload').setInputFiles(signedContract())
      await dialog.getByRole('button', { name: 'Téléverser' }).click()
      await expect(dialog).toBeHidden({ timeout: 60_000 })
      await expect(page.getByText('Actif').first()).toBeVisible({ timeout: 30_000 })
    })

    await test.step('échéancier : 3 commissions de 25 000 FCFA', async () => {
      await expect.poll(async () => (await placementRef.collection('commissions').get()).size, { timeout: 30_000 }).toBe(3)
      const amounts = (await placementRef.collection('commissions').get()).docs.map((d) => d.get('amount'))
      expect(amounts).toEqual([25_000, 25_000, 25_000])

      await page.getByRole('button', { name: 'Tableau', exact: true }).click()
      const rows = page.locator('table tbody tr')
      await expect(rows).toHaveCount(3)
      await expect(rows.filter({ hasText: /25\s000/ })).toHaveCount(3)
    })
  })
})
