import { IRepository } from '../IRepository'
import type { Placement, CommissionPaymentPlacement, EarlyExitPlacement } from '@/types/types'
import { firebaseCollectionNames } from '@/constantes/firebase-collection-names'
import { createWithFreeId } from '../shared/createWithFreeId'

const getFirestore = () => import('@/firebase/firestore')

export class PlacementRepository implements IRepository {
  constructor(private readonly firestore: typeof getFirestore = getFirestore, private readonly strict = false) {}
  readonly name = 'PlacementRepository'

  private collectionName = firebaseCollectionNames.placements || 'placements'

  /**
   * Retire les clés à valeur `undefined` : Firestore les rejette
   * (« Unsupported field value: undefined »). Les champs optionnels comme
   * `paymentMethodOther` ou `withFees` ne sont renseignés que selon le moyen
   * de paiement choisi.
   */
  private stripUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) out[k] = v
    }
    return out as Partial<T>
  }

  async create(data: Omit<Placement, 'id' | 'createdAt' | 'updatedAt'>, customId?: string): Promise<Placement> {
    const sdk = await this.firestore()
    const { doc, setDoc, db, serverTimestamp, getDoc } = sdk

    const newData = {
      ...this.stripUndefined(data as Record<string, unknown>),
      amount: Number((data as any).amount) || 0,
      rate: Number((data as any).rate) || 0,
      periodMonths: Number((data as any).periodMonths) || 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }

    // ID lisible fourni : jamais écrasé si un placement du même membre a été
    // créé la même minute (ses commissions resteraient sous l'ancien dossier).
    let placementId: string
    if (customId) {
      placementId = await createWithFreeId(sdk, db, this.collectionName, customId, newData)
    } else {
      placementId = `placement_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
      await setDoc(doc(db, this.collectionName, placementId), newData)
    }
    const docRef = doc(db, this.collectionName, placementId)
    
    const snap = await getDoc(docRef)
    const payload = snap.data()
    if (!payload) throw new Error('Placement introuvable après création')
    return {
      id: snap.id,
      ...(payload as any),
      createdAt: payload.createdAt?.toDate() || new Date(),
      updatedAt: payload.updatedAt?.toDate() || new Date(),
    } as Placement
  }

  async getAll(opts: { statuses?: Placement['status'][]; payoutMode?: Placement['payoutMode'] } = {}): Promise<Placement[]> {
    const { collection, getDocs, db, orderBy, query, where } = await this.firestore()
    const colRef = collection(db, this.collectionName)
    // Filtre serveur : on ne charge que le sous-ensemble utile (onglet actif,
    // remises à venir…) au lieu de toute la collection.
    const cons: any[] = []
    if (opts.statuses && opts.statuses.length > 0) cons.push(where('status', 'in', opts.statuses))
    if (opts.payoutMode) cons.push(where('payoutMode', '==', opts.payoutMode))
    cons.push(orderBy('createdAt', 'desc'))
    const q = query(colRef, ...cons)
    const snaps = await getDocs(q)
    return snaps.docs.map(docSnap => {
      const d = docSnap.data()
      return {
        id: docSnap.id,
        ...(d as any),
        amount: Number((d as any).amount) || 0,
        rate: Number((d as any).rate) || 0,
        periodMonths: Number((d as any).periodMonths) || 0,
        startDate: d.startDate?.toDate ? d.startDate.toDate() : d.startDate,
        endDate: d.endDate?.toDate ? d.endDate.toDate() : d.endDate,
        firstCommissionDate: d.firstCommissionDate?.toDate ? d.firstCommissionDate.toDate() : d.firstCommissionDate,
        nextCommissionDate: d.nextCommissionDate?.toDate ? d.nextCommissionDate.toDate() : d.nextCommissionDate,
        handoverDate: d.handoverDate?.toDate ? d.handoverDate.toDate() : d.handoverDate,
        capitalRepaidAt: d.capitalRepaidAt?.toDate ? d.capitalRepaidAt.toDate() : d.capitalRepaidAt,
        hasOverdueCommission: d.hasOverdueCommission ?? false,
        finalQuittanceDocumentId: d.finalQuittanceDocumentId,
        earlyExitQuittanceDocumentId: d.earlyExitQuittanceDocumentId,
        earlyExitAddendumDocumentId: d.earlyExitAddendumDocumentId,
        createdAt: d.createdAt?.toDate() || new Date(),
        updatedAt: d.updatedAt?.toDate() || new Date(),
      } as Placement
    })
  }

  async getById(id: string): Promise<Placement | null> {
    const { doc, getDoc, db } = await this.firestore()
    const ref = doc(db, this.collectionName, id)
    const snap = await getDoc(ref)
    if (!snap.exists()) return null
    const d = snap.data()
    return {
      id: snap.id,
      ...(d as any),
      amount: Number((d as any).amount) || 0,
      rate: Number((d as any).rate) || 0,
      periodMonths: Number((d as any).periodMonths) || 0,
      startDate: d.startDate?.toDate ? d.startDate.toDate() : d.startDate,
      endDate: d.endDate?.toDate ? d.endDate.toDate() : d.endDate,
      firstCommissionDate: d.firstCommissionDate?.toDate ? d.firstCommissionDate.toDate() : d.firstCommissionDate,
      nextCommissionDate: d?.nextCommissionDate?.toDate ? d.nextCommissionDate.toDate() : d?.nextCommissionDate,
      handoverDate: d.handoverDate?.toDate ? d.handoverDate.toDate() : d.handoverDate,
      capitalRepaidAt: d.capitalRepaidAt?.toDate ? d.capitalRepaidAt.toDate() : d.capitalRepaidAt,
      hasOverdueCommission: d.hasOverdueCommission ?? false,
      finalQuittanceDocumentId: d.finalQuittanceDocumentId,
      earlyExitQuittanceDocumentId: d.earlyExitQuittanceDocumentId,
      earlyExitAddendumDocumentId: d.earlyExitAddendumDocumentId,
      createdAt: d.createdAt?.toDate() || new Date(),
      updatedAt: d.updatedAt?.toDate() || new Date(),
    } as Placement
  }

  async update(id: string, data: Partial<Omit<Placement, 'id' | 'createdAt'>>): Promise<Placement> {
    const { doc, updateDoc, db, serverTimestamp } = await this.firestore()
    const ref = doc(db, this.collectionName, id)
    await updateDoc(ref, { ...this.stripUndefined(data as Record<string, unknown>), updatedAt: serverTimestamp() })
    const updated = await this.getById(id)
    if (!updated) throw new Error('Placement introuvable après mise à jour')
    return updated
  }

  /**
   * Supprime le placement **et ses commissions**.
   *
   * Firestore ne supprime pas les sous-collections avec le document parent :
   * effacer le seul placement laissait ses commissions orphelines, invisibles
   * mais toujours facturées en stockage et récupérables. On vide donc la
   * sous-collection d'abord.
   */
  async delete(id: string): Promise<void> {
    const { collection, doc, deleteDoc, getDocs, db } = await this.firestore()

    const commissionsRef = collection(db, `${this.collectionName}/${id}/commissions`)
    const commissions = await getDocs(commissionsRef)
    await Promise.all(commissions.docs.map((commission) => deleteDoc(commission.ref)))
    // Sortie anticipée éventuelle (sous-collection, document « current »).
    const earlyExits = await getDocs(collection(db, `${this.collectionName}/${id}/earlyExit`))
    await Promise.all(earlyExits.docs.map((exit) => deleteDoc(exit.ref)))

    await deleteDoc(doc(db, this.collectionName, id))
  }

  // Commissions
  async createCommission(placementId: string, data: Omit<CommissionPaymentPlacement, 'id' | 'createdAt' | 'updatedAt'>): Promise<CommissionPaymentPlacement> {
    const { collection, addDoc, db, serverTimestamp, getDoc } = await this.firestore()
    const colRef = collection(db, `${this.collectionName}/${placementId}/commissions`)
    const docRef = await addDoc(colRef, {
      ...this.stripUndefined(data as Record<string, unknown>),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
    const snap = await getDoc(docRef)
    const payload = snap.data()
    if (!payload) throw new Error('Commission introuvable après création')
    return {
      id: snap.id,
      ...(payload as any),
      dueDate: payload.dueDate?.toDate() || new Date(),
      paidAt: payload.paidAt?.toDate(),
      createdAt: payload.createdAt?.toDate() || new Date(),
      updatedAt: payload.updatedAt?.toDate() || new Date(),
    } as CommissionPaymentPlacement
  }

  async createCommissions(placementId: string, commissions: Omit<CommissionPaymentPlacement, 'id' | 'createdAt' | 'updatedAt'>[]): Promise<CommissionPaymentPlacement[]> {
    // Créations en parallèle (documents indépendants), en préservant l'ordre.
    return Promise.all(commissions.map((commissionData) => this.createCommission(placementId, commissionData)))
  }

  async listCommissions(placementId: string): Promise<CommissionPaymentPlacement[]> {
    const { collection, query, getDocs, db, orderBy } = await this.firestore()
    const colRef = collection(db, `${this.collectionName}/${placementId}/commissions`)
    const q = query(colRef, orderBy('dueDate', 'asc'))
    const snaps = await getDocs(q)
    return snaps.docs.map(s => {
      const d = s.data()
      return {
        id: s.id,
        ...(d as any),
        dueDate: d.dueDate?.toDate() || new Date(),
        paidAt: d.paidAt?.toDate(),
        paymentRecordedAt: d.paymentRecordedAt?.toDate?.() || d.paymentRecordedAt,
        createdAt: d.createdAt?.toDate() || new Date(),
        updatedAt: d.updatedAt?.toDate() || new Date(),
      } as CommissionPaymentPlacement
    })
  }

  async updateCommission(placementId: string, commissionId: string, data: Partial<CommissionPaymentPlacement>): Promise<CommissionPaymentPlacement> {
    const { doc, updateDoc, db, serverTimestamp, getDoc } = await this.firestore()
    const ref = doc(db, `${this.collectionName}/${placementId}/commissions`, commissionId)
    await updateDoc(ref, { ...this.stripUndefined(data as Record<string, unknown>), updatedAt: serverTimestamp() })
    const snap = await getDoc(ref)
    if (!snap.exists()) throw new Error('Commission introuvable')
    const d = snap.data()
    return {
      id: snap.id,
      ...(d as any),
      dueDate: d.dueDate?.toDate() || new Date(),
      paidAt: d.paidAt?.toDate(),
      paymentRecordedAt: d.paymentRecordedAt?.toDate?.() || d.paymentRecordedAt,
      createdAt: d.createdAt?.toDate() || new Date(),
      updatedAt: d.updatedAt?.toDate() || new Date(),
    } as CommissionPaymentPlacement
  }

  // Retrait anticipé
  async getEarlyExit(placementId: string): Promise<EarlyExitPlacement | null> {
    const { doc, getDoc, db } = await this.firestore()
    const ref = doc(db, `${this.collectionName}/${placementId}/earlyExit`, 'current')
    const snap = await getDoc(ref)
    if (!snap.exists()) return null
    const d = snap.data()
    return {
      id: snap.id,
      ...(d as any),
      requestedAt: d.requestedAt?.toDate() || new Date(),
      validatedAt: d.validatedAt?.toDate(),
      paymentDate: d.paymentDate?.toDate?.() || d.paymentDate,
      createdAt: d.createdAt?.toDate() || new Date(),
      updatedAt: d.updatedAt?.toDate() || new Date(),
    } as EarlyExitPlacement
  }

  async saveEarlyExit(placementId: string, data: Omit<EarlyExitPlacement, 'id' | 'createdAt' | 'updatedAt'>): Promise<EarlyExitPlacement> {
    const { doc, setDoc, db, serverTimestamp, getDoc } = await this.firestore()
    const ref = doc(db, `${this.collectionName}/${placementId}/earlyExit`, 'current')
    await setDoc(ref, {
      ...this.stripUndefined(data as Record<string, unknown>),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
    const snap = await getDoc(ref)
    const d = snap.data()
    if (!d) throw new Error('Early exit introuvable')
    return {
      id: snap.id,
      ...(d as any),
      requestedAt: d.requestedAt?.toDate() || new Date(),
      validatedAt: d.validatedAt?.toDate(),
      paymentDate: d.paymentDate?.toDate?.() || d.paymentDate,
      createdAt: d.createdAt?.toDate() || new Date(),
      updatedAt: d.updatedAt?.toDate() || new Date(),
    } as EarlyExitPlacement
  }
}
