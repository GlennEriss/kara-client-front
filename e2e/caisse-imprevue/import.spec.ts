/**
 * Caisse imprévue — import Excel (« Import Caisse Imprévue »), dans le
 * navigateur, connecté comme super administrateur de test, sur la base de dev :
 * analyse d'un classeur, vérification des écarts (sans écrire), import, puis
 * « Supprimer cet import ».
 *
 * Le classeur est fabriqué par le test : une seule ligne, l'épargnant fictif
 * 9996.MK.010100, sous un nom de fichier propre au passage (l'annulation ne
 * vise que ce fichier). Les boutons de maintenance globale de la page
 * (rattacher à INCONNU, migrer l'UID admin, corriger les dates) ne sont jamais
 * cliqués. Une action seule : pnpm e2e caisse-imprevue import
 */
import '../helpers/dev-env'
import { expect, test } from '@playwright/test'
import * as XLSX from 'xlsx'
import { devAdminFirestore } from '../../tests/integration/support/admin'
import { TEST_CAISSE_MEMBER, ensureTestCaisseMember, purgeTestCaisseMember } from '../../tests/integration/support/fixtures'
import { TEST_RUN_ID } from '../../tests/support/test-data'
import { asRole } from '../helpers/roles'

test.use({ ...asRole('superadmin'), actionTimeout: 30_000 })

const SHEET = 'GESTION ENTRAIDE ACTIF'
const FILE_NAME = `import-caisse-imprevue-TEST-AUTO-${TEST_RUN_ID}.xlsx`

/**
 * Feuille « GESTION ENTRAIDE ACTIF » au format positionnel du classeur
 * « GESTION MEMBRES LE KARA » : contrat B (20 000 FCFA), début le 15/01/2026,
 * M1 et M2 payés.
 */
function workbook() {
  const header: unknown[] = []
  header[1] = 'MATRICULE'; header[3] = 'NOM'; header[4] = 'PRENOM'; header[10] = 'CATEGORIE'; header[11] = 'MONTANT'
  const row: unknown[] = []
  row[1] = TEST_CAISSE_MEMBER.matricule; row[2] = 'TEST-AUTO'
  row[3] = TEST_CAISSE_MEMBER.lastName; row[4] = TEST_CAISSE_MEMBER.firstName; row[5] = TEST_CAISSE_MEMBER.contacts[0]
  row[7] = new Date(2026, 0, 15); row[10] = 'B'; row[11] = 20000; row[13] = 2; row[14] = 10
  // M1 : échéance, date de remise, montant, heure, moyen.
  row[17] = new Date(2026, 0, 15); row[18] = new Date(2026, 0, 15); row[19] = 20000; row[20] = '10:00'; row[21] = 'ESPECE'
  // M2.
  row[24] = new Date(2026, 1, 15); row[25] = new Date(2026, 1, 16); row[26] = 20000; row[27] = '11:00'; row[28] = 'AIRTEL MONEY'
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['GESTION MEMBRES LE KARA — TEST-AUTO'], [], header, row]), SHEET)
  return Buffer.from(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }))
}

const importedContracts = async () =>
  (await devAdminFirestore().collection('contractsCI').where('memberId', '==', TEST_CAISSE_MEMBER.id).get()).docs

test.beforeEach(async () => {
  await purgeTestCaisseMember()
  await ensureTestCaisseMember()
})
test.afterAll(async () => {
  await purgeTestCaisseMember()
  expect(await purgeTestCaisseMember()).toEqual({ csContracts: 0, csDemands: 0, ciContracts: 0, ciDemands: 0 })
})

test('analyser un classeur, importer le contrat puis supprimer l’import', { tag: ['@import'] }, async ({ page }) => {
  test.setTimeout(240_000)
  await page.goto('/import-caisse-imprevue')
  await expect(page.getByRole('heading', { name: 'Import Excel — Caisse Imprévue' })).toBeVisible({ timeout: 30_000 })

  await test.step('analyser la feuille des contrats actifs', async () => {
    await page.locator('input[type="file"]').first().setInputFiles({ name: FILE_NAME, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: workbook() })
    await page.getByRole('combobox').first().click()
    await page.getByRole('option', { name: SHEET }).click()
    await page.getByRole('button', { name: 'Analyser' }).click()
    await expect(page.getByText('1 ligne(s) de données · 1 importable(s)')).toBeVisible({ timeout: 30_000 })
    const line = page.getByRole('row').filter({ hasText: TEST_CAISSE_MEMBER.matricule })
    await expect(line).toContainText('Actif')
    await expect(line).toContainText('2/12')
    await expect(line).toContainText('Existant')
  })

  await test.step('vérifier les écarts avec la base, sans rien écrire', async () => {
    await page.getByRole('button', { name: 'Vérifier les écarts' }).click()
    await page.waitForTimeout(3000)
    expect(await importedContracts()).toHaveLength(0)
  })

  await test.step('importer le contrat', async () => {
    await page.getByRole('button', { name: 'Importer 1 contrat(s)' }).click()
    const confirm = page.getByRole('alertdialog')
    if (await confirm.isVisible({ timeout: 3000 }).catch(() => false)) {
      await confirm.getByRole('button', { name: /Importer|Confirmer|Continuer/ }).last().click()
    }
    await expect.poll(async () => (await importedContracts()).length, { timeout: 60_000 }).toBe(1)
  })

  const [contract] = await importedContracts()
  expect(contract.data()).toMatchObject({ status: 'ACTIVE', subscriptionCICode: 'B', subscriptionCIAmountPerMonth: 20000 })
  expect(JSON.stringify(contract.data())).toContain(FILE_NAME)
  const payments = await contract.ref.collection('payments').get()
  expect(payments.docs.filter((d) => d.get('status') === 'PAID')).toHaveLength(2)

  await test.step('« Supprimer cet import » retire ce que l’import a créé', async () => {
    page.once('dialog', (alert) => alert.accept())
    await page.getByRole('button', { name: 'Supprimer cet import' }).click()
    const confirm = page.getByRole('alertdialog', { name: 'Supprimer cet import ?' })
    await expect(confirm).toContainText(FILE_NAME)
    await confirm.getByRole('button', { name: /Supprimer/ }).last().click()
    await expect.poll(async () => (await importedContracts()).length, { timeout: 60_000 }).toBe(0)
  })
  // Le membre de test, déjà présent avant l'import, est toujours là.
  expect((await devAdminFirestore().collection('users').doc(TEST_CAISSE_MEMBER.id).get()).exists).toBe(true)
})
