/**
 * Modèles de messages dans le navigateur, connecté comme super administrateur
 * de test, sur le site local branché sur la base de dev :
 * personnalisation d'un modèle (variable ajoutée, variable inconnue signalée,
 * aperçu), enregistrement, puis retour au texte par défaut.
 *
 * `settings/messageTemplates` est partagé : le test ne touche qu'au modèle
 * « Rappel — un versement en retard », et seulement s'il n'a pas de texte
 * personnalisé sur dev. Il lui en ajoute un puis le retire : le modèle revient
 * à son état de départ (aucune entrée), même si le test échoue en route.
 */
import '../helpers/dev-env'
import { expect, test } from '@playwright/test'
import { FieldPath, FieldValue } from 'firebase-admin/firestore'
import { devAdminFirestore } from '../../tests/integration/support/admin'
import { TEST_MARKER, testName } from '../../tests/support/test-data'
import { asRole } from '../helpers/roles'

test.use({ ...asRole('superadmin'), actionTimeout: 30_000 })

const KEY = 'paymentReminderSingle'
const LABEL = 'Rappel — un versement en retard'
const settings = () => devAdminFirestore().collection('settings').doc('messageTemplates')
const storedOverride = async () => (await settings().get()).get(new FieldPath('templates', KEY)) as string | undefined

test.beforeAll(async () => {
  const current = await storedOverride()
  test.skip(current !== undefined && !current.startsWith(TEST_MARKER), `Le modèle ${KEY} est personnalisé sur dev : le test n'y touche pas.`)
})

test.afterAll(async () => {
  // Retire seulement un texte laissé par ce test.
  const current = await storedOverride()
  if (current?.startsWith(TEST_MARKER)) await settings().update(new FieldPath('templates', KEY), FieldValue.delete())
})

test('personnaliser un modèle, le prévisualiser, l’enregistrer puis revenir au texte par défaut', async ({ page }) => {
  test.setTimeout(180_000)
  const body = page.getByRole('textbox', { name: `Corps du message : ${LABEL}`, exact: true })
  const card = page.locator('[data-slot="card"]').filter({ has: body })
  const save = page.getByRole('button', { name: 'Enregistrer', exact: true })
  const custom = `${testName('Bonjour')} {{nom}}, il reste `

  await test.step('modifier le texte et ajouter une variable', async () => {
    await page.goto('/parametres-messages')
    await expect(body).toBeVisible({ timeout: 30_000 })
    const defaultText = await body.inputValue()
    expect(defaultText).not.toContain(TEST_MARKER)
    await expect(card.getByRole('button', { name: 'Texte par défaut' })).toBeDisabled()
    await expect(save).toBeDisabled()

    await body.fill(custom)
    await card.getByRole('button', { name: '{{montant}}', exact: true }).click()
    await expect(body).toHaveValue(`${custom}{{montant}}`)
    await expect(save).toBeEnabled()
  })

  await test.step('une variable inconnue est signalée', async () => {
    await body.fill(`${custom}{{montant}} {{inconnue}}`)
    await expect(card.getByText('{{inconnue}}', { exact: true })).toBeVisible()
    await body.fill(`${custom}{{montant}}`)
    await expect(card.getByText(/Variables? inconnues?/)).toHaveCount(0)
  })

  await test.step('l’aperçu remplace les variables par des données d’exemple', async () => {
    await card.getByRole('button', { name: 'Aperçu' }).click()
    const preview = card.getByText('Aperçu avec des données d’exemple').locator('..')
    await expect(preview).toContainText(testName('Bonjour'))
    await expect(preview).not.toContainText('{{nom}}')
    await expect(preview).not.toContainText('{{montant}}')
  })

  await test.step('enregistrer : seul ce modèle est personnalisé', async () => {
    await save.click()
    await expect.poll(storedOverride, { timeout: 30_000 }).toBe(`${custom}{{montant}}`)
    await expect(save).toBeDisabled({ timeout: 30_000 })

    await page.reload()
    await expect(body).toHaveValue(`${custom}{{montant}}`, { timeout: 30_000 })
    await expect(card.getByText('Personnalisé', { exact: true })).toBeVisible()
  })

  await test.step('revenir au texte par défaut et enregistrer : l’entrée disparaît', async () => {
    await card.getByRole('button', { name: 'Texte par défaut' }).click()
    await expect(body).not.toHaveValue(new RegExp(TEST_MARKER))
    await save.click()
    await expect.poll(storedOverride, { timeout: 30_000 }).toBeUndefined()
    await page.reload()
    await expect(card.getByRole('button', { name: 'Texte par défaut' })).toBeDisabled({ timeout: 30_000 })
  })
})
