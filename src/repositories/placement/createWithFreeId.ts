import type { DocumentData, DocumentReference, Firestore, Transaction } from 'firebase/firestore'

type FirestoreSdk = {
  doc: (db: Firestore, path: string, ...segments: string[]) => DocumentReference<DocumentData>
  runTransaction: <T>(db: Firestore, update: (transaction: Transaction) => Promise<T>) => Promise<T>
}

/**
 * Crée un document sous `baseId`, ou sous `baseId_2`, `baseId_3`… si cet
 * identifiant est déjà pris, et renvoie l'identifiant retenu.
 *
 * Les identifiants lisibles des placements et de leurs demandes (matricule et
 * date à la minute) se répètent quand deux dossiers du même membre sont créés
 * la même minute : un simple setDoc remplaçait alors le premier sans le dire.
 * La lecture et l'écriture se font dans une même transaction.
 */
export async function createWithFreeId(
  sdk: FirestoreSdk,
  db: Firestore,
  collectionName: string,
  baseId: string,
  data: DocumentData,
  maxAttempts = 50,
): Promise<string> {
  return sdk.runTransaction(db, async (transaction) => {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const id = attempt === 1 ? baseId : `${baseId}_${attempt}`
      const ref = sdk.doc(db, collectionName, id)
      if (!(await transaction.get(ref)).exists()) {
        transaction.set(ref, data)
        return id
      }
    }
    throw new Error(`Aucun identifiant libre pour ${baseId}`)
  })
}
