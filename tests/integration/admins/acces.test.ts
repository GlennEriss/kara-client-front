/**
 * Droits des comptes admin sur la base de dev.
 *
 * - Routes d'API sensibles : appelées ici directement (code local), avec le
 *   jeton des vrais comptes de test, comme le fait le site. Aucune n'est
 *   appelée par un compte autorisé avec une requête qui ferait quelque chose.
 * - Fiches `users` : les règles Firestore déployées sur dev empêchent un admin
 *   de s'attribuer un rôle admin (isSuperAdmin() lit ces rôles).
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'
import { deleteDoc, doc, setDoc, updateDoc } from 'firebase/firestore'
import { db } from '@/firebase/firestore'
import { POST as changeUid } from '@/app/api/admin/change-uid/route'
import { POST as importRollback } from '@/app/api/import-caisse-imprevue/rollback/route'
import { POST as legacyApprove } from '@/app/api/create-firebase-user/route'
import { POST as legacyApproveEmail } from '@/app/api/create-firebase-user-email-pwd/route'
import { POST as getUserByUid } from '@/app/api/firebase/auth/get-user/by-uid/route'
import { POST as checkPhone } from '@/app/api/check-phone/route'
import { GET as debugConfig } from '@/app/api/auth/check-user/debug/route'
import { TEST_RUN_ID, testName } from '../../support/test-data'
import { deleteTestDocs, devAdminFirestore } from '../support/admin'
import { signInAs, signOutTestUser } from '../support/session'
import type { TestRole } from '../../support/accounts'

const denied = { code: 'permission-denied' }
const memberId = `9993.MK.TEST-${TEST_RUN_ID}`
const adminLikeId = `9993.MK.TEST-ADMIN-${TEST_RUN_ID}`
const requestId = `9993.MK.TEST-DEMANDE-${TEST_RUN_ID}`
const phone = `+2410799${TEST_RUN_ID.slice(-4)}`

async function call(
  handler: (req: NextRequest) => Promise<Response>,
  path: string,
  { role, body, method = 'POST' }: { role?: TestRole; body?: unknown; method?: string } = {},
) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (role) headers.authorization = `Bearer ${await (await signInAs(role)).getIdToken()}`
  const res = await handler(new NextRequest(`http://localhost${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }))
  return { status: res.status, body: await res.json().catch(() => null) }
}

describe('Routes d’API sensibles : qui peut les appeler', () => {
  afterEach(signOutTestUser)
  afterAll(() => deleteTestDocs('membership-requests', [requestId]))

  it('réserve le changement d’UID d’un compte admin au super admin', async () => {
    expect((await call(changeUid, '/api/admin/change-uid')).status).toBe(401)
    for (const role of ['admin', 'secretary', 'relance'] as const) {
      expect((await call(changeUid, '/api/admin/change-uid', { role, body: {} })).status).toBe(403)
    }
    // Corps vide : le super admin passe la garde puis la validation refuse, sans rien migrer.
    expect((await call(changeUid, '/api/admin/change-uid', { role: 'superadmin', body: {} })).status).toBe(400)
  })

  it('refuse les outils d’import au chargé de relance', async () => {
    expect((await call(importRollback, '/api/import-caisse-imprevue/rollback', { role: 'relance', body: {} })).status).toBe(403)
  })

  it('désactive les anciennes approbations d’adhésion', async () => {
    expect((await legacyApprove()).status).toBe(410)
    expect((await legacyApproveEmail()).status).toBe(410)
  })

  it('ne donne le téléphone d’un compte ni la configuration du serveur à un anonyme', async () => {
    expect((await call(getUserByUid, '/api/firebase/auth/get-user/by-uid', { body: { uid: 'inconnu' } })).status).toBe(401)
    expect((await call(debugConfig, '/api/auth/check-user/debug', { method: 'GET' })).status).toBe(401)
    expect((await call(debugConfig, '/api/auth/check-user/debug', { method: 'GET', role: 'admin' })).status).toBe(403)
  })

  it('dit qu’un numéro est pris sans dire à qui', async () => {
    await devAdminFirestore().collection('membership-requests').doc(requestId).set({
      matricule: requestId, status: 'pending', isPaid: false,
      identity: { firstName: 'Adherent', lastName: testName('Telephone'), contacts: [phone] },
      createdAt: new Date(),
    })
    const { status, body } = await call(checkPhone, '/api/check-phone', { body: { phoneNumber: phone } })
    expect(status).toBe(200)
    expect(body).toMatchObject({ exists: true })
    expect(JSON.stringify(body)).not.toContain('Adherent')
    expect(body.details).toBeUndefined()
  })
})

describe('Fiches users : un admin ne s’attribue pas de rôle admin', () => {
  afterEach(signOutTestUser)
  afterAll(() => deleteTestDocs('users', [memberId, adminLikeId, `${memberId}-cree`]))

  it('refuse de créer ou de modifier une fiche avec un rôle admin', async () => {
    const admin = devAdminFirestore()
    await admin.collection('users').doc(memberId).set({ matricule: memberId, firstName: testName('Membre'), roles: ['Adherant'] })
    await signInAs('relance')
    await expect(setDoc(doc(db, 'users', `${memberId}-cree`), { firstName: testName('Faux'), roles: ['SuperAdmin'] })).rejects.toMatchObject(denied)
    await expect(updateDoc(doc(db, 'users', memberId), { roles: ['Adherant', 'SuperAdmin'] })).rejects.toMatchObject(denied)
    await expect(updateDoc(doc(db, 'users', memberId), { role: 'Admin' })).rejects.toMatchObject(denied)

    await signInAs('admin')
    await expect(updateDoc(doc(db, 'users', memberId), { roles: ['SuperAdmin'] })).rejects.toMatchObject(denied)
    // Les modifications ordinaires d'une fiche membre restent possibles.
    await updateDoc(doc(db, 'users', memberId), { firstName: testName('Membre modifié'), roles: ['Adherant', 'Bienfaiteur'] })
  })

  it('ne laisse pas un admin modifier ni supprimer la fiche d’un compte admin', async () => {
    await devAdminFirestore().collection('users').doc(adminLikeId).set({ matricule: adminLikeId, email: `admin-${TEST_RUN_ID}@example.test`, roles: ['Admin', 'SuperAdmin'] })
    await signInAs('admin')
    await expect(updateDoc(doc(db, 'users', adminLikeId), { email: 'autre@example.test' })).rejects.toMatchObject(denied)
    await expect(deleteDoc(doc(db, 'users', adminLikeId))).rejects.toMatchObject(denied)

    await signInAs('superadmin')
    await updateDoc(doc(db, 'users', adminLikeId), { firstName: testName('Admin') })
  })
})
