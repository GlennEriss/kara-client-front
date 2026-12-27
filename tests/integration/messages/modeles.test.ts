/**
 * Modèles de messages sur la base de dev (`settings/messageTemplates`, partagé).
 *
 * Les tests n'écrivent que des clés fictives `TEST-AUTO_…`, jamais un vrai
 * modèle, vérifient que les vrais modèles restent identiques, puis retirent
 * leurs clés par le SDK Admin.
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { doc, getDoc, setDoc } from 'firebase/firestore'
import { FieldPath, FieldValue } from 'firebase-admin/firestore'
import { db } from '@/firebase/firestore'
import { saveMessageTemplateOverrides } from '@/domains/messaging/db/messageTemplates.db'
import { TEST_MARKER, TEST_RUN_ID } from '../../support/test-data'
import { devAdminFirestore } from '../support/admin'
import { signInAs, signOutTestUser } from '../support/session'

const keyA = `${TEST_MARKER}_${TEST_RUN_ID}_a`
const keyB = `${TEST_MARKER}_${TEST_RUN_ID}_b`
const settings = () => devAdminFirestore().collection('settings').doc('messageTemplates')
const templates = async () => ((await settings().get()).data()?.templates ?? {}) as Record<string, string>
const realTemplates = (all: Record<string, string>) =>
  Object.fromEntries(Object.entries(all).filter(([key]) => !key.startsWith(TEST_MARKER)))

describe('Modèles de messages : enregistrement sur la base de dev', () => {
  afterEach(signOutTestUser)
  afterAll(async () => {
    const snap = await settings().get()
    if (!snap.exists) return
    await settings().update(new FieldPath('templates', keyA), FieldValue.delete(), new FieldPath('templates', keyB), FieldValue.delete())
  })

  it('garde les modèles enregistrés en même temps par deux admins, sans toucher aux autres', async () => {
    const before = realTemplates(await templates())
    const admin = await signInAs('admin')
    // Deux pages chargées au même moment : chacune ne connaît que son propre changement.
    await saveMessageTemplateOverrides({ [keyA]: 'Texte A {{nom}}' }, admin.uid, {}, [keyA])
    const superAdmin = await signInAs('superadmin')
    await saveMessageTemplateOverrides({ [keyB]: 'Texte B {{nom}}' }, superAdmin.uid, {}, [keyB])

    const after = await templates()
    expect(after[keyA]).toBe('Texte A {{nom}}')
    expect(after[keyB]).toBe('Texte B {{nom}}')
    expect(realTemplates(after)).toEqual(before)
  })

  it('revient au texte par défaut quand le texte personnalisé est vidé', async () => {
    const admin = await signInAs('admin')
    await saveMessageTemplateOverrides({ [keyA]: 'Texte A' }, admin.uid, {}, [keyA])
    await saveMessageTemplateOverrides({}, admin.uid, {}, [keyA])
    expect(await templates()).not.toHaveProperty(keyA)
  })

  it('laisse le chargé de relance lire les modèles, pas les modifier', async () => {
    await signInAs('relance')
    expect((await getDoc(doc(db, 'settings', 'messageTemplates'))).exists()).toBe(true)
    await expect(setDoc(doc(db, 'settings', 'messageTemplates'), { templates: { [keyA]: 'Relance' } }, { merge: true }))
      .rejects.toMatchObject({ code: 'permission-denied' })
    expect(await templates()).not.toHaveProperty(keyA)
  })
})
