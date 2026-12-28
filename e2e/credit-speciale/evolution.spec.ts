/**
 * Crédit spécial — faire évoluer un contrat en cours (augmentation, bascule en
 * partie fixe), dans le navigateur, connecté comme super administrateur de
 * test, sur la base de dev.
 *
 * Chaque test prépare son propre contrat signé au nom du client fictif
 * 9997.MK.010100 (100 000 FCFA, 40 000 par mois) et n'ouvre que sa fiche.
 * Tout ce qui est à son nom est supprimé avant et après. Une action seule :
 * pnpm e2e credit-speciale augmentation
 */
import '../helpers/dev-env'
import { expect, test, type Page } from '@playwright/test'
import { ensureTestCreditClient, purgeTestCreditClient } from '../../tests/integration/support/fixtures'
import { testName } from '../../tests/support/test-data'
import { createCreditSpecialeContract, creditContractRef, isoDay } from '../helpers/credit'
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

async function openActions(page: Page, contractId: string) {
  await page.goto(`/credit-speciale/contrats/${contractId}`)
  await expect(page.getByText('Échéance 1', { exact: true }).first()).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Actions' }).click()
}

test('augmenter le crédit : un nouveau cycle de 150 000 FCFA dans le même contrat', { tag: ['@augmentation'] }, async ({ page }) => {
  test.setTimeout(180_000)
  const { contract } = await createCreditSpecialeContract()
  await openActions(page, contract.id)
  await page.getByRole('menuitem', { name: 'Augmenter le crédit' }).click()
  const dialog = page.getByRole('dialog', { name: 'Augmentation de crédit' })
  const next = dialog.getByRole('button', { name: 'Suivant' })

  await test.step('éligibilité', async () => {
    await expect(dialog).toContainText('Ce contrat est éligible à une augmentation de crédit.')
    await next.click()
  })

  const cause = testName('achat de marchandises supplémentaires')
  await test.step('montant et motif (10 caractères au moins)', async () => {
    await dialog.getByRole('spinbutton', { name: 'Montant supplémentaire demandé *' }).fill('50000')
    await dialog.getByRole('textbox', { name: /Motif de l'augmentation/ }).fill('court')
    await expect(next).toBeDisabled()
    await dialog.getByRole('textbox', { name: /Motif de l'augmentation/ }).fill(cause)
    await expect(dialog).toContainText(/Nouveau capital total :\s*150\s000 FCFA/)
    await next.click()
  })

  await test.step('simulation du nouveau cycle', async () => {
    await expect(dialog.getByRole('spinbutton', { name: 'Montant emprunté (FCFA)' })).toHaveValue('150000')
    await dialog.getByRole('spinbutton', { name: 'Mensualité souhaitée (FCFA)' }).fill('60000')
    await dialog.getByRole('textbox', { name: 'Date du premier versement' }).fill(isoDay(31))
    await dialog.getByRole('button', { name: 'Calculer la simulation' }).click()
    // Le calcul ne doit pas ramener l'assistant au début.
    await expect(next).toBeEnabled({ timeout: 30_000 })
    await next.click()
  })

  await test.step('contact d’urgence « Contact inconnu »', async () => {
    await dialog.getByRole('button', { name: 'Contact inconnu' }).click()
    await expect(next).toBeEnabled({ timeout: 30_000 })
    await next.click()
  })

  await test.step('confirmation', async () => {
    await expect(dialog).toContainText(/Nouveau cycle :\s*150\s000 FCFA/)
    await expect(dialog).toContainText(/Nouvelle mensualité :\s*60\s000 FCFA/)
    await expect(dialog).toContainText(cause)
    await dialog.getByRole('button', { name: "Valider l'augmentation" }).click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })
  })

  await expect.poll(async () => (await creditContractRef(contract.id).get()).get('rajoutEffectue'), { timeout: 30_000 }).toBe(true)
  const updated = (await creditContractRef(contract.id).get()).data()!
  expect(updated).toMatchObject({ amount: 150_000, rajoutAmount: 50_000, monthlyPaymentAmount: 60_000, amountPaid: 0 })
  expect(updated.creditCycles).toHaveLength(2)
  // Nouveau cycle : un nouveau contrat signé est exigé.
  expect(updated.signedContractUrl).toBe('')
})

test('basculer le crédit en partie fixe', { tag: ['@bascule-fixe'] }, async ({ page }) => {
  test.setTimeout(150_000)
  const { contract } = await createCreditSpecialeContract()
  await openActions(page, contract.id)
  await page.getByRole('menuitem', { name: /Basculer en (partie )?fixe/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Basculer en partie fixe' })
  const reason = testName('rééchelonnement décidé par l’administration')
  await dialog.getByRole('textbox', { name: /Raison du basculement/ }).fill(reason)
  await dialog.getByRole('button', { name: 'Confirmer le basculement' }).click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })

  await expect.poll(async () => (await creditContractRef(contract.id).get()).get('fixedTransitionMode'), { timeout: 30_000 }).toBe('MANUAL')
  expect((await creditContractRef(contract.id).get()).data()).toMatchObject({ fixedTransitionReason: reason, fixedTransitionStartMonth: 1 })
  // Une fois en partie fixe, le menu ne propose plus la bascule.
  await page.reload()
  await page.getByRole('button', { name: 'Actions' }).click()
  await expect(page.getByRole('menuitem', { name: /Basculer en (partie )?fixe/ })).toHaveCount(0)
})
