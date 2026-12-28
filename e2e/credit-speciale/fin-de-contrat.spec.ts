/**
 * Crédit spécial — la fin d'un contrat, dans le navigateur, connecté comme
 * super administrateur de test, sur la base de dev : procès-verbal de
 * liquidation, quittance signée et clôture d'un contrat soldé, clôture en perte.
 *
 * Chaque test prépare son propre contrat signé au nom du client fictif
 * 9997.MK.010100 (soldé par le code de l'application quand il le faut) et
 * n'ouvre que sa fiche. Tout ce qui est à son nom est supprimé avant et après.
 * Une action seule : pnpm e2e credit-speciale cloture
 */
import '../helpers/dev-env'
import { expect, test, type Page } from '@playwright/test'
import { ensureTestCreditClient, purgeTestCreditClient } from '../../tests/integration/support/fixtures'
import { testName } from '../../tests/support/test-data'
import { createCreditSpecialeContract, creditContractRef, isoDay, payOffCreditContract } from '../helpers/credit'
import { asRole } from '../helpers/roles'

test.use({ ...asRole('superadmin'), actionTimeout: 30_000 })

test.beforeEach(async () => {
  await purgeTestCreditClient()
  await ensureTestCreditClient()
})
test.afterAll(async () => {
  await purgeTestCreditClient()
  expect(await purgeTestCreditClient()).toEqual({ contracts: 0, demands: 0 })
})

const statusOf = async (id: string) => (await creditContractRef(id).get()).get('status')

/** Contrat soldé : chaque échéance versée jusqu'à un reste dû nul, il passe « remboursé ». */
async function dischargedContract() {
  const { contract } = await createCreditSpecialeContract()
  await payOffCreditContract(contract.id)
  await expect.poll(() => statusOf(contract.id), { timeout: 30_000 }).toBe('DISCHARGED')
  return contract
}

async function openContract(page: Page, contractId: string) {
  await page.goto(`/credit-speciale/contrats/${contractId}`)
  await expect(page.getByText(contractId).first()).toBeVisible({ timeout: 30_000 })
}

test('contrat soldé : procès-verbal de liquidation, quittance signée, clôture', { tag: ['@proces-verbal', '@quittance', '@cloture'] }, async ({ page }) => {
  test.setTimeout(240_000)
  const contract = await dischargedContract()
  await openContract(page, contract.id)

  await test.step('générer et télécharger le procès-verbal de liquidation', async () => {
    await page.getByRole('button', { name: 'Générer le procès-verbal de liquidation' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('Procès-verbal de liquidation du crédit', { timeout: 30_000 })
    const download = page.waitForEvent('download', { timeout: 60_000 })
    await dialog.getByRole('button', { name: /Télécharger PDF/ }).first().click()
    expect((await download).suggestedFilename()).toMatch(/\.pdf$/)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  })

  await test.step('téléverser la quittance signée (remboursement en espèces)', async () => {
    await page.getByRole('button', { name: 'Téléverser la quittance signée' }).click()
    const dialog = page.getByRole('dialog', { name: 'Téléverser la quittance signée' })
    await expect(dialog.getByRole('combobox').first()).toContainText('Espèce')
    await dialog.locator('#repaidAtDate').fill(isoDay(0))
    await dialog.locator('#repaidAtTime').fill('10:00')
    await dialog.locator('#comment').fill(testName('quittance remise au guichet'))
    await dialog.locator('input[type="file"]').setInputFiles({
      name: 'quittance-signee-TEST-AUTO.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'),
    })
    await dialog.getByRole('button', { name: 'Enregistrer le remboursement et téléverser' }).click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
    await expect.poll(async () => (await creditContractRef(contract.id).get()).get('signedQuittanceUrl'), { timeout: 30_000 }).toBeTruthy()
  })

  await test.step('clôturer : motif obligatoire, puis confirmation', async () => {
    await page.getByRole('button', { name: 'Clôturer le contrat' }).click()
    const dialog = page.getByRole('dialog', { name: 'Clôturer le contrat' })
    await dialog.locator('#motifCloture').fill(testName('quittance signée reçue et archivée'))
    await dialog.getByRole('button', { name: 'Clôturer le contrat' }).click()
    const confirm = page.getByRole('dialog', { name: 'Confirmer la clôture' })
    await confirm.getByRole('button', { name: 'Confirmer la clôture' }).click()
    await expect(confirm).toBeHidden({ timeout: 60_000 })
    await expect.poll(() => statusOf(contract.id), { timeout: 30_000 }).toBe('CLOSED')
  })

  // Clôturé : plus aucun dépôt de quittance ni versement possible.
  await page.reload()
  await expect(page.getByRole('button', { name: 'Téléverser la quittance signée' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Modifier', exact: true })).toHaveCount(0)
})

test('clôturer en perte un contrat non remboursé, puis enregistrer une récupération', { tag: ['@perte', '@recuperation'] }, async ({ page }) => {
  test.setTimeout(180_000)
  const { contract } = await createCreditSpecialeContract()
  await openContract(page, contract.id)

  await test.step('clôturer en perte : motif et confirmation obligatoires', async () => {
    await page.getByRole('button', { name: 'Clôturer en perte' }).click()
    const dialog = page.getByRole('dialog', { name: 'Clôturer le contrat en perte' })
    const submit = dialog.getByRole('button', { name: 'Clôturer en perte' })
    await dialog.locator('#write-off-motif').fill(testName('membre injoignable depuis 4 mois'))
    await expect(submit).toBeDisabled()
    await dialog.getByRole('checkbox').check()
    await submit.click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
    await expect.poll(() => statusOf(contract.id), { timeout: 30_000 }).toBe('WRITTEN_OFF')
    expect((await creditContractRef(contract.id).get()).get('writeOff')).toMatchObject({ amountRemaining: 110_000 })
  })

  await test.step('enregistrer une récupération de 20 000 FCFA', async () => {
    await page.getByRole('button', { name: 'Enregistrer une récupération' }).click()
    const dialog = page.getByRole('dialog', { name: 'Enregistrer une récupération' })
    await dialog.locator('#recovery-amount').fill('20000')
    await dialog.locator('#recovery-date').fill(isoDay(0))
    await dialog.locator('#recovery-comment').fill(testName('récupération partielle'))
    await dialog.getByRole('button', { name: 'Enregistrer', exact: true }).click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
    await expect
      .poll(async () => (await creditContractRef(contract.id).get()).get('writeOffRecoveries') ?? [], { timeout: 30_000 })
      .toEqual([expect.objectContaining({ amount: 20_000 })])
  })
})
