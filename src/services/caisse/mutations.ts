import { earlyWithdrawalDraftDetails, matchesEarlyWithdrawalDraft, type EarlyWithdrawalDraft } from './early-withdrawal-draft'
import { createContract, getContract, updateContract } from '@/db/caisse/contracts.db'

import { assertContractUnlocked, isCaisseSpecialeContractLocked } from '@/utils/contract-lock'

import { addPayment, listPayments, updatePayment } from '@/db/caisse/payments.db'

import { addRefund, listRefunds, updateRefund, deleteRefund } from '@/db/caisse/refunds.db'

import { getActiveSettings } from '@/db/caisse/settings.db'

import { computeDueWindow, computePenalty, computeNextDueAt } from './engine'

import { computeContractBonusFromPayments, sumContractNominalPaid, sumContractPenalties } from './bonus'

import { caisseSpecialeFinalRefundEligibility } from '@/services/refunds/final-refund-policy'
import { computeContractEndAt, computeDueAt } from './contractDates'

import { createFile } from '@/db/upload-image.db'

import { compressImage, IMAGE_COMPRESSION_PRESETS } from '@/lib/utils'

import { auth } from '@/firebase/auth'

import { resolveIsSuperAdmin } from '@/hooks/useIsSuperAdmin'

import { logAdminAction } from '@/services/audit/auditLog'

import { finalizeRefundHandover } from '@/services/refunds/finalizeRefundHandover'

import { addDays } from 'date-fns'

import { EARLY_REFUND_PAYOUT_DAYS } from '@/utils/refund-payout'

import { addCaisseContractToUser } from '@/db/member.db'

import { deleteObject, ref } from '@/firebase/storage'

import { getStorageInstance } from '@/firebase/storage'

import type { GroupPaymentContribution } from './types'

import { EmergencyContact } from '@/schemas/emergency-contact.schema'

import type { PaymentMode } from '@/types/types'

import { generateAllDemandSearchableTexts } from '@/utils/demandSearchableText'

import { getGroupById } from '@/db/group.db'

import { getAdminById } from '@/db/admin.db'
const browserCaissePorts = {
submitPreparedEarlyWithdrawal: async (...args: Parameters<typeof import('@/db/caisse/early-withdrawal-draft.db').submitPreparedEarlyWithdrawal>) => (await import('@/db/caisse/early-withdrawal-draft.db')).submitPreparedEarlyWithdrawal(...args), createContract, getContract, updateContract, addPayment, listPayments, updatePayment, addRefund, listRefunds, updateRefund, deleteRefund, getActiveSettings, createFile, compressImage, auth, resolveIsSuperAdmin, logAdminAction, finalizeRefundHandover, addCaisseContractToUser, deleteObject, ref, getStorageInstance, getGroupById, getAdminById,
getMemberWithSubscription: async (...args: Parameters<typeof import('@/db/member.db').getMemberWithSubscription>) => (await import('@/db/member.db')).getMemberWithSubscription(...args),
uploadSignedContract: async (...args: Parameters<typeof import('@/db/upload-file.db').uploadSignedContract>) => (await import('@/db/upload-file.db')).uploadSignedContract(...args),
addCaisseContractToEntity: async (...args: Parameters<typeof import('@/db/member.db').addCaisseContractToEntity>) => (await import('@/db/member.db')).addCaisseContractToEntity(...args),
recomputeNow: async (...args: Parameters<typeof import('@/services/caisse/readers').recomputeNow>) => (await import('@/services/caisse/readers')).recomputeNow(...args)
}
export type CaisseMutationPorts = typeof browserCaissePorts
export function createCaisseMutations(overrides: Partial<CaisseMutationPorts> = {}) {
const { submitPreparedEarlyWithdrawal, createContract, getContract, updateContract, addPayment, listPayments, updatePayment, addRefund, listRefunds, updateRefund, getActiveSettings, createFile, compressImage, auth, resolveIsSuperAdmin, logAdminAction, finalizeRefundHandover, addCaisseContractToUser, deleteObject, ref, getStorageInstance, getGroupById, getAdminById, getMemberWithSubscription, uploadSignedContract, addCaisseContractToEntity, recomputeNow } = { ...browserCaissePorts, ...overrides }


/** Retire les clés à valeur `undefined` (Firestore rejette `undefined`). */
function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) out[k] = v
  return out as T
}


/** Journalise une action versement CS (best-effort, n'attend pas la promesse). */
function logCsVersementAction(action: 'payment' | 'update', contractId: string, description: string) {
  void logAdminAction({
    adminId: auth?.currentUser?.uid || 'inconnu',
    adminName: auth?.currentUser?.displayName?.trim() || auth?.currentUser?.email || 'Administrateur',
    adminEmail: auth?.currentUser?.email || undefined,
    action,
    module: 'caisseSpeciale',
    moduleLabel: 'Caisse Spéciale',
    targetType: 'versement',
    targetId: contractId,
    description,
  })
}


// Fonction utilitaire pour générer un ID de contribution personnalisé
function generateContributionId(memberId: string, paidAt: Date): string {
  const date = paidAt.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit'
  }).replace(/\//g, '')

  const time = paidAt.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).replace(/:/g, '')

  return `MK_CS_P_${memberId}_${date}_${time}`
}


async function subscribe(input: {
  memberId?: string;
  groupeId?: string;
  monthlyAmount: number;
  monthsPlanned: number;
  caisseType: any;
  firstPaymentDate: string;
  contractPdf?: File;
  emergencyContact?: EmergencyContact;
  settingsVersion?: string;
  createdBy?: string;
  /** Attributs de recherche (ex. issus d'une demande convertie). Si fournis, ils sont utilisés tels quels. */
  searchableText?: string;
  searchableTextFirstNameFirst?: string;
  searchableTextMatriculeFirst?: string;
}) {
  // Validation : doit avoir soit memberId soit groupeId, mais pas les deux
  if (!input.memberId && !input.groupeId) {
    throw new Error('Doit spécifier soit memberId soit groupeId')
  }
  if (input.memberId && input.groupeId) {
    throw new Error('Ne peut pas avoir à la fois memberId et groupeId')
  }

  // Déterminer le type de contrat
  const contractType = input.memberId ? 'INDIVIDUAL' : 'GROUP'

  const settings = await getActiveSettings(input.caisseType)
  const settingsVersion = input.settingsVersion ?? settings?.id

  // Récupérer le matricule du membre si c'est un contrat individuel
  let memberMatricule = '0000' // Fallback par défaut
  let memberLastName = ''
  let memberFirstName = ''
  let groupName = ''
  if (input.memberId) {
    try {

      const member = await getMemberWithSubscription(input.memberId)
      memberMatricule = member?.matricule || '0000'
      memberLastName = member?.lastName || ''
      memberFirstName = member?.firstName || ''
    } catch {
      // Impossible de récupérer le matricule du membre - continue sans
    }
  } else if (input.groupeId) {
    // Pour les contrats de groupe, utiliser un matricule générique
    memberMatricule = 'GRP' + input.groupeId.slice(-3).padStart(3, '0')
    try {
      const group = await getGroupById(input.groupeId)
      groupName = group?.name || group?.label || ''
    } catch {
      // Impossible de récupérer le nom du groupe - continue sans
    }
  }

  // Calculer la date de début et la prochaine échéance AVANT la création du contrat
  const startDate = input.firstPaymentDate ? new Date(input.firstPaymentDate) : new Date()
  // Pour un nouveau contrat (currentMonthIndex=0), nextDueAt = première échéance = startDate
  const nextDueAt = new Date(startDate)
  const contractEndAt = computeContractEndAt(startDate, input.monthsPlanned, input.caisseType)

  // Attributs de recherche : utiliser ceux fournis (ex. demande convertie) ou les générer depuis le membre/groupe
  const searchableTexts =
    input.searchableText != null &&
    input.searchableTextFirstNameFirst != null &&
    input.searchableTextMatriculeFirst != null
      ? (() => {
          const normalized = (input.searchableText || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
          const words = normalized.split(/\s+/).filter(Boolean)
          return {
            searchableText: input.searchableText,
            searchableTextFirstNameFirst: input.searchableTextFirstNameFirst,
            searchableTextMatriculeFirst: input.searchableTextMatriculeFirst,
            searchableWords: [...new Set(words)],
          }
        })()
      : generateAllDemandSearchableTexts(
          groupName || memberLastName,
          groupName ? '' : memberFirstName,
          memberMatricule
        )

  const cleanData: any = {
    contractType,
    monthlyAmount: input.monthlyAmount,
    monthsPlanned: input.monthsPlanned,
    caisseType: input.caisseType,
    firstPaymentDate: input.firstPaymentDate,
    memberMatricule, // Ajouter le matricule pour la génération d'ID
    contractStartAt: startDate, // Requis pour computeNextDueAt et affichage "Prochaine échéance"
    nextDueAt, // Prochaine date d'échéance (premier versement pour un contrat neuf)
    ...(contractEndAt ? { contractEndAt } : {}), // Connue dès la création : début + durée
    ...searchableTexts,
    ...(settingsVersion ? { settingsVersion } : {}),
    ...(input.emergencyContact ? { emergencyContact: input.emergencyContact } : {}),
    ...(input.createdBy ? { createdBy: input.createdBy } : {}),
  }

  // Ajouter seulement les champs non-undefined
  if (input.memberId) {
    cleanData.memberId = input.memberId
  }
  if (input.groupeId) {
    cleanData.groupeId = input.groupeId
  }

  console.log('🧹 Données nettoyées pour Firestore:', cleanData)

  const id = await createContract(cleanData)

  // Téléverser le PDF du contrat signé si fourni
  if (input.contractPdf) {
    try {
      console.log('📄 Téléversement du contrat PDF signé...')

      const pdfData = await uploadSignedContract(input.contractPdf, id)

      // Mettre à jour le contrat avec les informations du PDF

      await updateContract(id, {
        contractPdf: {
          url: pdfData.url,
          path: pdfData.path,
          uploadedAt: new Date(),
          originalFileName: input.contractPdf.name,
          fileSize: input.contractPdf.size
        }
      })

      console.log('✅ Contrat PDF téléversé et enregistré avec succès')
    } catch {
      // Ne pas faire échouer la création du contrat si le PDF échoue
      console.warn('⚠️ Le contrat a été créé mais le PDF n\'a pas pu être téléversé')
    }
  }

  // Pré-générer les paiements DUE avec dueAt calculé (startDate déjà calculé ci-dessus)
  for (let i = 0; i < input.monthsPlanned; i++) {
    // Journalier : dueAt = dernier jour de la période de 30 jours (période 0 =
    // startDate..startDate+29). Sinon : i mois après le début.
    const dueDate = computeDueAt(startDate, i, input.caisseType) as Date
    await addPayment(id, {
      dueMonthIndex: i,
      amount: input.monthlyAmount,
      status: 'DUE',
      dueAt: dueDate,
      memberId: input.memberId || input.groupeId || 'UNKNOWN' // Passer l'ID pour générer l'ID personnalisé
    })
  }

  // Associer au membre ou au groupe selon le type
  if (contractType === 'INDIVIDUAL' && input.memberId) {
    await addCaisseContractToUser(input.memberId, id)
  } else if (contractType === 'GROUP' && input.groupeId) {

    await addCaisseContractToEntity(input.groupeId, id, 'GROUP')
  }

  return id
}


function getContractStartDate(contract: any): Date | null {
  const raw = contract?.contractStartAt ?? contract?.firstPaymentDate
  if (!raw) return null
  const d = typeof raw?.toDate === 'function' ? raw.toDate() : new Date(raw)
  return isNaN(d.getTime()) ? null : d
}


async function pay(input: { contractId: string; dueMonthIndex: number; memberId: string; amount?: number; file?: File; paidAt?: Date; time?: string; mode?: PaymentMode; withFees?: boolean; paymentMethodOther?: string; agentRecouvrementId?: string }) {
  const contract = await getContract(input.contractId)
  if (!contract) throw new Error('Contrat introuvable')
  assertContractUnlocked(isCaisseSpecialeContractLocked(contract.status))
  const [settings, payments] = await Promise.all([
    getActiveSettings((contract as any).caisseType),
    listPayments(input.contractId),
  ])
  let payment = payments.find((p: any) => Number(p.dueMonthIndex) === Number(input.dueMonthIndex))

  // Les contrats importés ou créés avant la pré-génération de l'échéancier
  // n'ont un document que pour les mois déjà payés. Les écrans reconstituent
  // les mois manquants ; on crée donc l'échéance à la volée au moment du
  // paiement, quel que soit le type de caisse.
  if (!payment) {
    const startDate = getContractStartDate(contract)
    const monthsPlanned = (contract as any).monthsPlanned ?? 12
    const dueDate = computeDueAt(startDate, input.dueMonthIndex, (contract as any).caisseType)
    if (dueDate && input.dueMonthIndex >= 0 && input.dueMonthIndex < monthsPlanned) {
      const newPaymentId = await addPayment(input.contractId, {
        dueMonthIndex: input.dueMonthIndex,
        amount: contract.monthlyAmount,
        status: 'DUE',
        dueAt: dueDate,
        memberId: input.memberId,
      })
      payment = {
        id: newPaymentId,
        dueMonthIndex: input.dueMonthIndex,
        dueAt: dueDate,
        accumulatedAmount: 0,
        status: 'DUE',
        contribs: [],
      }
    }
  }

  if (!payment) throw new Error('Échéance introuvable')
  // Caisse standard : la mensualité est fixe, une échéance réglée ne reçoit plus
  // de versement, il serait compté deux fois (le numéro du mois se saisit
  // librement sur mobile). Libre et journalière cumulent leurs dépôts.
  const fixedMonthly = ['STANDARD', 'STANDARD_CHARITABLE'].includes((contract as any).caisseType || 'STANDARD')
  if (fixedMonthly && payment.status === 'PAID') {
    throw new Error(`L'échéance M${Number(input.dueMonthIndex) + 1} est déjà payée : corrigez sa contribution au lieu d'en ajouter une.`)
  }

  const now = input.paidAt ? new Date(input.paidAt) : new Date()
  const actualToday = new Date() // Date actuelle réelle
  actualToday.setHours(0, 0, 0, 0)
  now.setHours(0, 0, 0, 0)

  // Si pas de dueAt (premier paiement avant start), considérer dueAt = now pour éviter pénalité
  const dueAt = payment.dueAt ? (typeof (payment.dueAt as any)?.toDate === 'function' ? (payment.dueAt as any).toDate() : new Date(payment.dueAt)) : now

  // Ne calculer les pénalités que si le versement n'est pas pour une date future
  let window: 'LATE_NO_PENALTY' | 'LATE_WITH_PENALTY' | 'DEFAULTED_AFTER_J12' = 'LATE_NO_PENALTY'
  let delayDays = 0

  if (now <= actualToday) {
    // Le versement est pour aujourd'hui ou dans le passé : calculer les pénalités normalement
    const result = computeDueWindow(dueAt, now)
    window = result.window
    delayDays = result.delayDays
  }
  // Sinon (versement futur), pas de pénalités : window reste 'LATE_NO_PENALTY' et delayDays reste 0

  // Désactivé temporairement : résiliation du contrat quand le paiement est en retard de plus de 12 jours.
  // On réactivera cette logique plus tard (enregistrement des anciennes données en cours).
  // if (delayDays > 12) {
  //   // Refus et résiliation
  //   await updatePayment(input.contractId, payment.id, { status: 'REFUSED' })
  //   await updateContract(input.contractId, { status: 'RESCINDED' })
  //   return { status: 'RESCINDED' }
  // }

  let proofUrl: string | undefined
  if (input.file) {
    console.log('🔍 [pay] Début upload image:', {
      fileName: input.file.name,
      fileSize: input.file.size,
      fileType: input.file.type
    })

    const location = `caisse/${input.contractId}/payments/${payment.id}`
    console.log('📁 [pay] Location:', location)

    // compresser en WebP
    const dataUrl = await compressImage(input.file, IMAGE_COMPRESSION_PRESETS.document)
    // convertir dataUrl -> File
    const res = await fetch(dataUrl)
    const blob = await res.blob()
    // Générer un nom de fichier unique avec timestamp
    const uniqueFileName = `${Date.now()}_proof.webp`
    console.log('📝 [pay] Nom de fichier généré:', uniqueFileName)

    const webpFile = new File([blob], uniqueFileName, { type: 'image/webp' })
    const uploaded = await createFile(webpFile as any, input.memberId, location)
    proofUrl = uploaded.url
    console.log('✅ [pay] Image uploadée avec succès:', {
      fileName: uniqueFileName,
      url: proofUrl,
      paymentId: payment.id
    })
  }

  // Gestion des montants selon type
  const type = (contract as any).caisseType || 'STANDARD'
  const isLibreType = type === 'LIBRE' || type === 'LIBRE_CHARITABLE'
  const targetForMonth = isLibreType ? Math.max(100000, payment.targetAmount || 0) : contract.monthlyAmount
  let newAccumulated = payment.accumulatedAmount || 0
  if (typeof input.amount === 'number' && input.amount > 0) {
    newAccumulated += input.amount
  }

  let penalty = 0
  if (window === 'LATE_WITH_PENALTY') {
    // La pénalité se calcule sur le montant du versement en retard.
    const penaltyBase = typeof input.amount === 'number' && input.amount > 0 ? input.amount : contract.monthlyAmount
    penalty = computePenalty(penaltyBase, delayDays, settings as any)
  }

  // Construire updates du paiement
  const paymentUpdates: any = {
    penaltyApplied: penalty || 0,
    penaltyDays: delayDays > 0 ? delayDays : 0, // Nombre de jours de retard
    proofUrl: proofUrl || payment.proofUrl,
    updatedAt: new Date(),
    updatedBy: (auth?.currentUser?.uid) || input.memberId,
    // Enregistrer les informations de paiement
    time: input.time,
    mode: input.mode,
    ...((input.mode === 'airtel_money' || input.mode === 'mobicash') && input.withFees !== undefined
      ? { withFees: input.withFees }
      : {}),
    ...(input.mode === 'other' && input.paymentMethodOther?.trim()
      ? { paymentMethodOther: input.paymentMethodOther.trim() }
      : {}),
  }
  if (typeof input.amount === 'number' && input.amount > 0) {
    paymentUpdates.accumulatedAmount = newAccumulated
    // Pour les contrats LIBRE, amount représente le montant total accumulé versé
    // Pour les contrats STANDARD, amount reste égal au montant mensuel
    if (isLibreType) {
      paymentUpdates.amount = newAccumulated
    } else {
      // Pour STANDARD et JOURNALIERE, amount = montant mensuel (fixe)
      paymentUpdates.amount = contract.monthlyAmount
    }
    const contrib = {
      id: generateContributionId(input.memberId, now), // ID personnalisé au format MK_CS_P_memberId_DATE_HEURE
      amount: input.amount,
      paidAt: now,
      proofUrl: proofUrl || undefined,
      time: input.time,
      mode: input.mode,
      ...((input.mode === 'airtel_money' || input.mode === 'mobicash') && input.withFees !== undefined
        ? { withFees: input.withFees }
        : {}),
      ...(input.mode === 'other' && input.paymentMethodOther?.trim()
        ? { paymentMethodOther: input.paymentMethodOther.trim() }
        : {}),
      memberId: input.memberId, // Ajouter l'ID du membre du groupe
      penalty: penalty || 0, // Montant de la pénalité pour cette contribution
      penaltyDays: delayDays > 0 ? delayDays : 0, // Jours de retard pour cette contribution
      ...(input.agentRecouvrementId && { agentRecouvrementId: input.agentRecouvrementId }),
      createdAt: new Date()
    }
    console.log('💾 [pay] Contribution créée:', {
      id: contrib.id,
      proofUrl: contrib.proofUrl,
      amount: contrib.amount,
      hasProof: !!contrib.proofUrl
    })
    const existing = Array.isArray(payment.contribs) ? payment.contribs : []
    paymentUpdates.contribs = [...existing, stripUndefined(contrib)] // Firestore refuse undefined, même imbriqué (versement sans preuve)
    console.log('📦 [pay] Total contribs après ajout:', paymentUpdates.contribs.length)
  }
  // Statut payé si objectif atteint
  const reached =
    newAccumulated >= targetForMonth ||
    type === 'STANDARD' ||
    type === 'STANDARD_CHARITABLE'
  if (reached) {
    paymentUpdates.status = 'PAID'
    paymentUpdates.paidAt = now
    // Le bonus est global au contrat ; aucun bonus mensuel n'est ajouté ici.
    // Pour les contrats individuels, stocker l'agent au niveau du paiement pour l'affichage
    if (input.agentRecouvrementId) {
      paymentUpdates.agentRecouvrementId = input.agentRecouvrementId
    }
  }
  await updatePayment(input.contractId, payment.id, paymentUpdates)
  console.log('✅ [pay] Payment mis à jour dans Firestore:', {
    contractId: input.contractId,
    paymentId: payment.id,
    contribsCount: paymentUpdates.contribs?.length || 0,
    status: paymentUpdates.status
  })

  const isFirstPayment = !contract.contractStartAt
  const contractStartAt = isFirstPayment ? now : contract.contractStartAt
  // Backfill des dueAt si premier paiement
  if (isFirstPayment) {
    for (let i = 0; i < payments.length; i++) {
      const due = computeDueAt(contractStartAt, i, type) as Date
      await updatePayment(input.contractId, payments[i].id, { dueAt: due })
    }
  }
  // Repartir des versements réels : les acomptes sont inclus et un ancien
  // cumul de contrat ne se propage pas dans le bonus recalculé.
  const currentPayments = await listPayments(input.contractId)
  const updated = {
    nominalPaid: sumContractNominalPaid(currentPayments),
    penaltiesTotal: sumContractPenalties(currentPayments),
    contractStartAt,
    updatedAt: new Date(),
    updatedBy: (auth?.currentUser?.uid) || input.memberId,
  } as any

  updated.bonusAccrued = computeContractBonusFromPayments(
    { ...contract, ...updated }, currentPayments, settings as any,
  ).amount

  // Si on connaît le start, (re)calculer la fin
  const recomputedEndAt = computeContractEndAt(contractStartAt, contract.monthsPlanned, type)
  if (recomputedEndAt) updated.contractEndAt = recomputedEndAt

  // Avancer le mois courant si on paye l’échéance courante
  const newCurrentIdx = Math.max(contract.currentMonthIndex || 0, payment.dueMonthIndex + 1)
  updated.currentMonthIndex = newCurrentIdx
  const nextDueAt = computeNextDueAt({ ...contract, ...updated } as any)
  updated.nextDueAt = nextDueAt

  // Statut
  let status = 'ACTIVE'
  if (window === 'LATE_WITH_PENALTY') status = 'LATE_WITH_PENALTY'
  if (window === 'LATE_NO_PENALTY') status = 'LATE_NO_PENALTY'
  updated.status = status

  await updateContract(input.contractId, updated)

  // Recalculer le statut du contrat après le paiement
  void recomputeNow(input.contractId)
    .catch((error) => {
      console.warn('[pay] Recalcul différé du contrat échoué:', error)
    })

  logCsVersementAction(
    'payment',
    input.contractId,
    `Enregistrement d'un versement de caisse spéciale${typeof input.amount === 'number' ? ` de ${input.amount.toLocaleString('fr-FR')} FCFA` : ''}`,
  )

  return { status, penalty, bonus: updated.bonusAccrued, nextDueAt }
}


async function getFinalRefundQuote(contractId: string) {
  const c = await getContract(contractId)
  if (!c) throw new Error('Contrat introuvable')
  assertContractUnlocked(isCaisseSpecialeContractLocked(c.status))
  const payments = await listPayments(contractId)
  const eligibility = caisseSpecialeFinalRefundEligibility(c, payments)
  if (!eligibility.eligible) {
    throw new Error(eligibility.totalPaid <= 0 ? 'Aucune cotisation à rembourser pour ce contrat' : 'Le remboursement final est disponible au terme du contrat ou lorsque toutes les échéances sont payées')
  }
  // Vérifier qu'aucun remboursement final n'existe déjà (idempotence)
  const refunds = await listRefunds(contractId)
  const hasFinal = refunds.some((r: any) => r.type === 'FINAL' && r.status !== 'ARCHIVED')
  if (hasFinal || c.status === 'FINAL_REFUND_PENDING' || c.status === 'CLOSED') {
    throw new Error('Un remboursement final est déjà en cours ou a été traité pour ce contrat')
  }
  const amountNominal = eligibility.totalPaid
  const settings = await getActiveSettings((c as any).caisseType)
  // Même règle que le retrait anticipé : le taux vient de min(mois écoulés,
  // mois soldés), et non de la durée planifiée. Un contrat soldé en avance ne
  // donne donc pas le taux de son dernier mois.
  const amountBonus = computeContractBonusFromPayments(
    { ...c, nominalPaid: amountNominal }, payments, settings as any,
  ).amount
  // La remise finale est exigible dès le terme du contrat. Les anciens dossiers
  // sans `contractEndAt` sont recalculés avec la même règle que l'échéancier.
  const deadlineAt =
    eligibility.endAt ?? new Date()
  return { amountNominal, amountBonus, deadlineAt, memberId: c.memberId, cStatus: c.status }
}

async function requestFinalRefund(contractId: string, reason?: string, prepared?: {
  draft?: EarlyWithdrawalDraft
  pdf: File
}) {
  const { amountNominal, amountBonus, deadlineAt, memberId, cStatus } = await getFinalRefundQuote(contractId)
  if (prepared) {
    const { draft, pdf } = prepared
    if (draft && draft.details.withdrawalAmount !== amountNominal + amountBonus) {
      throw new Error('Le montant a changé. Préparez une nouvelle version à faire signer.')
    }
    if (pdf.type !== 'application/pdf' || !pdf.size || pdf.size > 10 * 1024 * 1024) {
      throw new Error('Joignez un PDF signé de 10 Mo maximum.')
    }
    const upload = await createFile(pdf, memberId || contractId, `caisse/${contractId}/refunds/signed-documents`)
    const document = {
      id: draft?.revision ?? `${contractId}_final_refund_${Date.now()}`,
      url: upload.url,
      path: upload.path,
      uploadedAt: new Date(),
      uploadedBy: auth.currentUser?.uid || 'system',
      originalFileName: pdf.name,
      fileSize: pdf.size,
      status: 'active',
    }
    if (draft) {
      const { submitPreparedFinalRefund } = await import('@/db/caisse/early-withdrawal-draft.db')
      await submitPreparedFinalRefund(contractId, draft, {
        amountNominal, amountBonus, deadlineAt,
        reason: draft.details.reason,
        withdrawalAmount: amountNominal + amountBonus,
        documentUrl: upload.url,
        document,
      })
      return true
    }

    await addRefund(contractId, {
      type: 'FINAL', amountNominal, amountBonus, deadlineAt, status: 'PENDING', reason: reason || '',
      withdrawalAmount: amountNominal + amountBonus,
      preparedRevision: document.id,
      contractStatusBeforeSubmission: cStatus,
      documentUrl: upload.url,
      document,
    })
    await updateContract(contractId, { status: 'FINAL_REFUND_PENDING' })
    return true
  }
  await addRefund(contractId, { type: 'FINAL', amountNominal, amountBonus, deadlineAt, status: 'PENDING', reason: reason || '' })
  await updateContract(contractId, { status: 'FINAL_REFUND_PENDING' })
  return true
}


async function requestEarlyRefund(contractId: string, input?: {
  reason?: string
  withdrawalTime?: string
  withdrawalDate?: string
  withdrawalAmount?: number
  withdrawalMode?: 'cash' | 'bank_transfer' | 'airtel_money' | 'mobicash' | 'other'
  withFees?: boolean
  paymentMethodOther?: string
  withdrawalProof?: File
  documentPdf?: File
  createdBy?: string
  draftRevision?: string
}) {
  const c = await getContract(contractId)
  if (!c) throw new Error('Contrat introuvable')
  assertContractUnlocked(isCaisseSpecialeContractLocked(c.status))
  // Verrou M4: compter les paiements effectués
  const payments = await listPayments(contractId)
  const paidCount = payments.filter((p: any)=> p.status === 'PAID').length
  const allPaid = payments.length > 0 && paidCount === payments.length
  if (allPaid) {
    throw new Error('Toutes les échéances sont payées. Veuillez demander un remboursement final.')
  }
  // Nouvelle règle: disponible dès qu'il existe au moins un paiement effectué
  if (paidCount < 1) {
    throw new Error('Retrait anticipé indisponible tant qu’aucun versement n’a été effectué')
  }
  // Idempotence: une seule demande anticipée active à la fois
  const refunds = await listRefunds(contractId)
  const hasEarly = refunds.some((r: any) => r.type === 'EARLY' && r.status !== 'ARCHIVED')
  if (hasEarly || c.status === 'EARLY_REFUND_PENDING') {
    throw new Error('Une demande de retrait anticipé est déjà en cours pour ce contrat')
  }
  const amountNominal = sumContractNominalPaid(payments)
  const preparedDetails = input?.draftRevision ? earlyWithdrawalDraftDetails.parse(input) : null
  if (preparedDetails) {
    const draft = c.earlyWithdrawalDraft as EarlyWithdrawalDraft | undefined
    if (draft?.revision !== input?.draftRevision || !matchesEarlyWithdrawalDraft(preparedDetails, draft)) {
      throw new Error('La préparation a changé. Téléchargez la dernière version à faire signer.')
    }
    if (!input?.documentPdf?.size || !input.withdrawalProof?.size) {
      throw new Error('Joignez le PDF signé et le justificatif de la demande.')
    }
    if (preparedDetails.withdrawalAmount > amountNominal) {
      throw new Error('Le montant dépasse le solde actuel. Enregistrez une nouvelle version à signer.')
    }
  }
  // Même bonus global que sur la fiche et dans le calendrier : taux du mois
  // complet retenu, plafonné par les versements et les impayés.
  const settings = await getActiveSettings((c as any).caisseType)
  // Règle partagée `computeContractBonus` : min(mois écoulés, mois soldés).
  const amountBonus = computeContractBonusFromPayments(
    { ...c, nominalPaid: amountNominal }, payments, settings as any,
  ).amount
  const requestedWithdrawalDate = input?.withdrawalDate ? new Date(input.withdrawalDate) : new Date()
  const withdrawalTime =
    input?.withdrawalTime ||
    `${new Date().getHours().toString().padStart(2, '0')}:${new Date().getMinutes().toString().padStart(2, '0')}`
  const withdrawalAmount = input?.withdrawalAmount && input.withdrawalAmount > 0
    ? Math.round(input.withdrawalAmount)
    : Math.round(amountNominal || 0)
  if (withdrawalAmount <= 0 || withdrawalAmount > amountNominal) {
    throw new Error(`Le montant du retrait doit être compris entre 1 et ${amountNominal.toLocaleString('fr-FR')} FCFA (total versé).`)
  }

  let withdrawalProofUrl: string | undefined
  let withdrawalProofPath: string | undefined
  if (input?.withdrawalProof) {
    const validImageTypes = ['image/jpeg', 'image/png', 'image/webp']
    if (!validImageTypes.includes(input.withdrawalProof.type)) {
      throw new Error('La preuve du retrait doit être une image (JPEG, PNG, WebP)')
    }
    if (input.withdrawalProof.size > 20 * 1024 * 1024) {
      throw new Error('La preuve du retrait ne doit pas dépasser 20MB')
    }
    const uploadedProof = await createFile(
      input.withdrawalProof,
      c.memberId || contractId,
      `caisse/${contractId}/refunds/withdrawal-proof`
    )
    withdrawalProofUrl = uploadedProof.url
    withdrawalProofPath = uploadedProof.path
  }

  let document: any | undefined
  if (input?.documentPdf) {
    if (input.documentPdf.type !== 'application/pdf') {
      throw new Error('Le document signé doit être un PDF')
    }
    if (input.documentPdf.size > 10 * 1024 * 1024) {
      throw new Error('Le document signé ne doit pas dépasser 10MB')
    }
    const uploadedDocument = await createFile(
      input.documentPdf,
      c.memberId || contractId,
      `caisse/${contractId}/refunds/signed-documents`
    )
    const uploadedBy = input.createdBy || auth.currentUser?.uid || 'system'
    document = {
      id: `${contractId}_early_refund_doc_${Date.now()}`,
      url: uploadedDocument.url,
      path: uploadedDocument.path,
      uploadedAt: new Date(),
      uploadedBy,
      originalFileName: input.documentPdf.name,
      fileSize: input.documentPdf.size,
      status: 'active',
    }
  }

  let processedByName = input?.createdBy || auth.currentUser?.uid || 'system'
  if (input?.createdBy) {
    try {
      const admin = await getAdminById(input.createdBy)
      if (admin) {
        const fullName = `${admin.firstName || ''} ${admin.lastName || ''}`.trim()
        processedByName = fullName || input.createdBy
      }
    } catch {
      // Garder l'identifiant si profil admin indisponible
    }
  }

  const processedAt = new Date()
  const processedBy = input?.createdBy || auth.currentUser?.uid || 'system'
  const processedTime = input?.withdrawalTime || `${processedAt.getHours().toString().padStart(2, '0')}:${processedAt.getMinutes().toString().padStart(2, '0')}`

  const refundData = {
    type: 'EARLY',
    amountNominal,
    amountBonus,

    reason: input?.reason?.trim() || '',
    withdrawalAmount,
    withdrawalMode: input?.withdrawalMode,
    ...((input?.withdrawalMode === 'airtel_money' || input?.withdrawalMode === 'mobicash') && input.withFees !== undefined
      ? { withFees: input.withFees }
      : {}),
    ...(input?.withdrawalMode === 'other' && input.paymentMethodOther?.trim()
      ? { paymentMethodOther: input.paymentMethodOther.trim() }
      : {}),
    requestedWithdrawalDate,
    requestedWithdrawalTime: withdrawalTime,
    withdrawalProofUrl,
    withdrawalProofPath,
    document,
    proofUrl: withdrawalProofUrl,
    processedAt,
    processedBy,
    processedByName,
    processedTime,
  }
  if (input?.draftRevision && preparedDetails) {
    // La fiche soumise attend une validation. Le calendrier démarre à l’approbation.
    await submitPreparedEarlyWithdrawal(contractId, input.draftRevision, preparedDetails, stripUndefined(refundData))
    return true
  }

  // Demande signée hors préparation (application mobile) : même parcours que
  // sur le site. Elle attend une validation ; le délai de 30 jours ne démarre
  // qu'à l'approbation. Le contrat ne sera CLOSED qu'à la remise effective.
  if (!document?.url || !withdrawalProofUrl) {
    throw new Error('Joignez le PDF signé et le justificatif de la demande.')
  }
  await addRefund(contractId, {
    ...refundData,
    status: 'PENDING',
    preparedRevision: document.id,
    documentUrl: document.url,
    contractStatusBeforeSubmission: c.status,
    submittedBy: processedBy,
  })
  await updateContract(contractId, { status: 'EARLY_REFUND_PENDING' })
  return true
}


async function currentAdmin() {
  const id = auth.currentUser?.uid || 'system'
  try {
    const admin = await getAdminById(id)
    if (admin) return { id, name: `${admin.firstName || ''} ${admin.lastName || ''}`.trim() || id }
  } catch {
    // Ne pas bloquer l'opération si le profil admin est introuvable
  }
  return { id, name: id }
}

async function approveRefund(contractId: string, refundId: string) {
  const refunds = await listRefunds(contractId)
  const refund = refunds.find((item: any) => item.id === refundId)
  if (!refund) throw new Error('Demande introuvable')
  if (refund.status !== 'PENDING') throw new Error('Seule une demande en attente peut être approuvée')
  if ((refund.type === 'EARLY' || refund.type === 'FINAL') && !refund.document?.url && !refund.documentUrl) {
    throw new Error('Joignez le document signé avant d’approuver la demande')
  }
  const approvedAt = new Date()
  const admin = await currentAdmin()
  const payoutDueAt = addDays(approvedAt, EARLY_REFUND_PAYOUT_DAYS)
  await updateRefund(contractId, refundId, {
    status: 'APPROVED',
    approvedAt,
    approvedBy: admin.id,
    approvedByName: admin.name,
    ...(refund.type === 'EARLY' ? { payoutDueAt, deadlineAt: payoutDueAt } : {}),
  })
  return true
}

/**
 * Archive une demande non encore remise (l'historique, le PDF signé et le
 * motif sont conservés), puis recalcule le statut du contrat à partir des
 * échéances et des demandes restantes.
 */
async function archiveOpenRefund(contractId: string, refundId: string, type: 'EARLY' | 'FINAL', reason: string) {
  const motif = reason?.trim()
  if (!motif) throw new Error('Le motif est obligatoire')
  const refunds = await listRefunds(contractId)
  const r = refunds.find((x: any) => x.id === refundId)
  if (!r) throw new Error('Demande introuvable')
  if (r.type !== type) {
    throw new Error(type === 'EARLY'
      ? 'Seules les demandes de retrait anticipé sont concernées'
      : 'Seuls les remboursements finaux sont concernés')
  }
  if (r.status !== 'PENDING' && r.status !== 'APPROVED') {
    throw new Error('Seules les demandes en attente ou approuvées peuvent être annulées')
  }
  const admin = await currentAdmin()
  await updateRefund(contractId, refundId, {
    status: 'ARCHIVED',
    archivedBy: admin.id,
    archivedByName: admin.name,
    archivedAt: new Date(),
    archiveReason: motif,
  })
  await recomputeNow(contractId)
  return true
}


async function markRefundPaid(contractId: string, refundId: string, proof?: File, refundDetails?: {
  reason?: string
  withdrawalDate?: string
  withdrawalTime?: string
}) {
  if (!proof) throw new Error('La preuve de remise est obligatoire')
  const refunds = await listRefunds(contractId)
  const refund = refunds.find((item: any) => item.id === refundId)
  if (!refund) throw new Error('Demande introuvable')
  const now = new Date()
  const processedBy = auth.currentUser?.uid || 'system'
  const uploaded = await createFile(proof, contractId, `caisse/${contractId}/refunds/${refundId}`)
  await finalizeRefundHandover({
    fund: 'CS',
    contractId,
    refundId,
    adminId: processedBy,
    handoverDate: refundDetails?.withdrawalDate || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`,
    handoverTime: refundDetails?.withdrawalTime || `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`,
    paymentMode: refund.withdrawalMode || 'cash',
    paymentMethodOther: refund.paymentMethodOther,
    proofUrl: uploaded.url,
    proofPath: uploaded.path,
  })
  return true
}


/** Annule un retrait anticipé tant que les fonds n'ont pas été remis. */
async function cancelEarlyRefund(contractId: string, refundId: string, reason = 'Demande annulée depuis la fiche contrat') {
  return archiveOpenRefund(contractId, refundId, 'EARLY', reason)
}


/**
 * Refus ou annulation d'un remboursement final non encore payé. La demande est
 * archivée avec son motif (l'historique est conservé) et le statut du contrat
 * est recalculé : une nouvelle demande de remboursement final redevient possible.
 */
async function cancelFinalRefund(contractId: string, refundId: string, reason: string) {
  return archiveOpenRefund(contractId, refundId, 'FINAL', reason)
}

async function updatePaymentContribution(input: {
  contractId: string
  paymentId: string
  contributionId: string
  updates: {
    amount?: number
    time?: string
    mode?: PaymentMode
    withFees?: boolean
    paymentMethodOther?: string
    proofFile?: File
    memberId?: string
    paidAt?: Date
    /** Motif de la modification (traçabilité) */
    modificationReason?: string
    agentRecouvrementId?: string
  }
}) {
  const { contractId, paymentId, contributionId, updates } = input
  const lockedContract = await getContract(contractId)
  assertContractUnlocked(isCaisseSpecialeContractLocked(lockedContract?.status))

  // Récupérer le paiement et la contribution
  const payments = await listPayments(contractId)
  const payment = payments.find((p: any) => p.id === paymentId)
  if (!payment) throw new Error('Paiement introuvable')

  // Pour les anciens paiements (ex. Libre) sans tableau contribs, en reconstituer un à partir du paiement
  if (!payment.contribs || !Array.isArray(payment.contribs) || payment.contribs.length === 0) {
    if (payment.status === 'PAID' && (payment.amount != null || payment.accumulatedAmount != null)) {
      const contract = await getContract(contractId)
      const paidAt = payment.paidAt ? (typeof payment.paidAt?.toDate === 'function' ? payment.paidAt.toDate() : new Date(payment.paidAt)) : new Date()
      payment.contribs = [{
        id: contributionId && contributionId !== '__single__' ? contributionId : generateContributionId((contract as any)?.memberId || 'UNKNOWN', paidAt),
        amount: Number(payment.amount ?? payment.accumulatedAmount ?? 0),
        paidAt,
        time: payment.time,
        mode: payment.mode,
        proofUrl: payment.proofUrl,
        memberId: (contract as any)?.memberId,
        ...((payment as any).agentRecouvrementId && { agentRecouvrementId: (payment as any).agentRecouvrementId }),
      }]
    } else {
      throw new Error('Aucune contribution trouvée dans ce paiement')
    }
  }

  let contributionIndex = payment.contribs.findIndex((c: any) => c && (c.id === contributionId || String(c.id) === String(contributionId)))
  // Fallback : une seule contribution (STANDARD/LIBRE avec contrib.id absent ou contributionId === '__single__')
  if (contributionIndex === -1 && (payment.contribs.length === 1 || contributionId === '__single__')) {
    contributionIndex = 0
  }
  if (contributionIndex === -1) {
    throw new Error('Contribution introuvable')
  }

  const contribution = payment.contribs[contributionIndex]

  // Traitement de la nouvelle preuve si fournie
  let newProofUrl: string | undefined
  let oldProofUrl: string | undefined

  if (updates.proofFile) {
    // Sauvegarder l'ancienne URL pour suppression ultérieure
    oldProofUrl = contribution.proofUrl

    // Upload de la nouvelle image
    const location = `caisse/${contractId}/payments/${paymentId}`
    const dataUrl = await compressImage(updates.proofFile, IMAGE_COMPRESSION_PRESETS.document)
    const res = await fetch(dataUrl)
    const blob = await res.blob()
    // Générer un nom de fichier unique avec timestamp
    const uniqueFileName = `${Date.now()}_proof.webp`
    const webpFile = new File([blob], uniqueFileName, { type: 'image/webp' })
    const uploaded = await createFile(webpFile as any, contractId, location)
    newProofUrl = uploaded.url
    console.log('📸 Image modifiée uploadée:', uniqueFileName, '→', newProofUrl)
  }

  // Le montant d'un versement enregistré n'est rectifiable que sur les contrats
  // où chaque versement porte son propre montant — Libre et Journalière — et
  // seulement par un superAdmin. Sur Standard, il découle de l'échéancier : le
  // modifier fausserait cumul, statut et montant nominal payé. Corriger une
  // erreur passe alors par la suppression puis la ressaisie du versement.
  const contractForAmountRule = await getContract(contractId)
  const caisseType = (contractForAmountRule as any)?.caisseType
  // Libre et Journalière : chaque versement a un montant propre, il est donc
  // rectifiable — par un superAdmin uniquement. Standard en est exclu : son
  // montant découle de l'échéancier.
  const amountEditableTypes = ['LIBRE', 'LIBRE_CHARITABLE', 'JOURNALIERE', 'JOURNALIERE_CHARITABLE']
  const isAmountEditableContract = amountEditableTypes.includes(caisseType)
  const oldAmount = contribution.amount || 0
  const requestedAmount = updates.amount
  const wantsAmountChange = typeof requestedAmount === 'number' && requestedAmount !== oldAmount

  let newAmount = oldAmount
  if (wantsAmountChange) {
    if (!isAmountEditableContract) {
      // Silencieux et volontaire : le formulaire verrouille déjà le champ, un
      // montant reçu ici ne peut venir que d'un appel forcé.
      newAmount = oldAmount
    } else {
      // Contrôle refait côté service : l'interface masque le champ aux non
      // superAdmin, mais elle ne protège rien à elle seule.
      const isSuperAdmin = await resolveIsSuperAdmin(auth?.currentUser)
      if (!isSuperAdmin) {
        throw new Error(
          "Seul un superAdmin peut modifier le montant d'un versement enregistré."
        )
      }
      newAmount = requestedAmount
    }
  }

  const newPaidAt = updates.paidAt ?? (contribution.paidAt ? (typeof contribution.paidAt?.toDate === 'function' ? contribution.paidAt.toDate() : new Date(contribution.paidAt)) : undefined)

  // Mettre à jour la contribution
  const resolvedMode = (updates.mode || contribution.mode) as PaymentMode | undefined
  const resolvedWithFees =
    resolvedMode === 'airtel_money' || resolvedMode === 'mobicash'
      ? (updates.withFees ?? contribution.withFees)
      : undefined
  const resolvedPaymentMethodOther =
    resolvedMode === 'other'
      ? (updates.paymentMethodOther ?? contribution.paymentMethodOther)
      : undefined

  const updatedContribution = {
    ...contribution,
    amount: newAmount,
    time: updates.time || contribution.time,
    mode: resolvedMode,
    withFees: resolvedWithFees,
    paymentMethodOther: resolvedPaymentMethodOther,
    proofUrl: newProofUrl || contribution.proofUrl,
    memberId: updates.memberId || contribution.memberId, // Ajouter l'ID du membre du groupe
    ...(newPaidAt && { paidAt: newPaidAt }),
    ...(updates.agentRecouvrementId !== undefined && { agentRecouvrementId: updates.agentRecouvrementId || undefined }),
    updatedAt: new Date()
  }

  // Mettre à jour le tableau des contributions
  const updatedContribs = [...payment.contribs]
  updatedContribs[contributionIndex] = updatedContribution

  // Calculer le nouveau montant accumulé
  const newAccumulatedAmount = updatedContribs.reduce((sum: number, c: any) => sum + (Number(c.amount) || 0), 0)

  // Sérialiser les dates pour Firestore (Timestamp) afin que l'écriture persiste correctement
  const { Timestamp } = await import('firebase/firestore')
  const contribsForFirestore = updatedContribs.map((c: any) => stripUndefined({
    ...c,
    ...(c.paidAt && { paidAt: c.paidAt instanceof Date ? Timestamp.fromDate(c.paidAt) : c.paidAt }),
    ...(c.updatedAt && { updatedAt: c.updatedAt instanceof Date ? Timestamp.fromDate(c.updatedAt) : c.updatedAt }),
    ...(c.createdAt && { createdAt: c.createdAt instanceof Date ? Timestamp.fromDate(c.createdAt) : c.createdAt }),
  }))

  // Mettre à jour le paiement (contribs, amount, paidAt, time, motif)
  const paymentPayload: any = {
    contribs: contribsForFirestore,
    accumulatedAmount: newAccumulatedAmount,
    updatedAt: new Date(),
    updatedBy: auth?.currentUser?.uid || contractId
  }
  // Garder le montant et l'agent au niveau paiement en sync (affichage et préremplissage en édition)
  if (updatedContribs.length === 1) {
    paymentPayload.amount = newAmount
    paymentPayload.mode = updatedContribution.mode
    if (updatedContribution.withFees !== undefined) {
      paymentPayload.withFees = updatedContribution.withFees
    }
    paymentPayload.paymentMethodOther = updatedContribution.paymentMethodOther ?? null
    if (updates.agentRecouvrementId !== undefined) {
      paymentPayload.agentRecouvrementId = updates.agentRecouvrementId || null
    }
  }
  if (newPaidAt) {
    paymentPayload.paidAt = newPaidAt instanceof Date ? Timestamp.fromDate(newPaidAt) : newPaidAt
  }
  paymentPayload.time = updates.time ?? updatedContribution.time ?? contribution.time
  if (updates.modificationReason != null && updates.modificationReason !== '') {
    paymentPayload.modificationReason = updates.modificationReason
  }
  await updatePayment(contractId, paymentId, stripUndefined(paymentPayload))

  // Mettre à jour le contrat si nécessaire (recalculer les totaux)
  const contract = await getContract(contractId)
  if (contract) {
    const [allPayments, settings] = await Promise.all([
      listPayments(contractId),
      getActiveSettings(contract.caisseType),
    ])
    const totalNominalPaid = sumContractNominalPaid(allPayments)

    await updateContract(contractId, {
      nominalPaid: totalNominalPaid,
      bonusAccrued: computeContractBonusFromPayments(
        { ...contract, nominalPaid: totalNominalPaid }, allPayments, settings as any,
      ).amount,
      penaltiesTotal: sumContractPenalties(allPayments),
      updatedAt: new Date(),
      updatedBy: auth?.currentUser?.uid || contractId
    })
  }

  // Supprimer l'ancienne image si elle existe et qu'une nouvelle a été uploadée
  if (oldProofUrl && newProofUrl && oldProofUrl !== newProofUrl) {
    try {
      const storage = getStorageInstance()

      // Fonction pour extraire le chemin du fichier depuis l'URL Firebase
      const extractFilePathFromUrl = (url: string): string | null => {
        try {
          // URL Firebase Storage: https://firebasestorage.googleapis.com/v0/b/PROJECT/o/PATH%2FTO%2FFILE?alt=media&token=...
          const urlObj = new URL(url)
          const pathParam = urlObj.searchParams.get('o')
          if (pathParam) {
            // Décoder l'URL et extraire le chemin
            const decodedPath = decodeURIComponent(pathParam)
            return decodedPath
          }

          // Fallback: essayer d'extraire depuis le chemin de l'URL
          const pathMatch = url.match(/\/o\/([^?]+)/)
          if (pathMatch) {
            return decodeURIComponent(pathMatch[1])
          }

          return null
        } catch {
          return null
        }
      }

      const filePath = extractFilePathFromUrl(oldProofUrl)
      if (filePath) {
        const fileRef = ref(storage, filePath)
        await deleteObject(fileRef)
        console.log(`🗑️ Ancienne image supprimée: ${filePath}`)
      } else {
        console.warn('⚠️ Impossible d\'extraire le chemin du fichier depuis l\'URL:', oldProofUrl)
      }
    } catch {
      // Ne pas faire échouer la modification si la suppression échoue
    }
  }

  logCsVersementAction(
    'update',
    input.contractId,
    'Modification d\'un versement de caisse spéciale',
  )

  return true
}


/**
 * Fonction spécialisée pour les versements de groupe
 * Permet d'ajouter des contributions à un versement collectif par jour
 */
async function payGroup(input: {
  contractId: string;
  dueMonthIndex: number;
  memberId: string;
  memberName: string;
  memberMatricule: string;
  memberPhotoURL?: string;
  memberContacts?: string[];
  amount: number;
  file?: File;
  paidAt?: Date;
  time: string;
  mode: PaymentMode;
  withFees?: boolean;
  paymentMethodOther?: string;
  agentRecouvrementId?: string;
}) {
  const contract = await getContract(input.contractId)
  if (!contract) throw new Error('Contrat introuvable')
  assertContractUnlocked(isCaisseSpecialeContractLocked(contract.status))

  // Vérifier que c'est bien un contrat de groupe
  const isGroupContract = contract.contractType === 'GROUP' || (contract as any).groupeId
  if (!isGroupContract) {
    throw new Error('Cette fonction est réservée aux contrats de groupe')
  }

  const [payments, settings] = await Promise.all([
    listPayments(input.contractId),
    getActiveSettings((contract as any).caisseType),
  ])
  let payment = payments.find((p: any) => Number(p.dueMonthIndex) === Number(input.dueMonthIndex))

  // Même reprise que pour les paiements individuels : l'échéance manquante
  // est créée à la volée, tous types de caisse confondus.
  if (!payment) {
    const startDate = getContractStartDate(contract)
    const monthsPlanned = (contract as any).monthsPlanned ?? 12
    const dueDate = computeDueAt(startDate, input.dueMonthIndex, (contract as any).caisseType)
    if (dueDate && input.dueMonthIndex >= 0 && input.dueMonthIndex < monthsPlanned) {
      const newPaymentId = await addPayment(input.contractId, {
        dueMonthIndex: input.dueMonthIndex,
        amount: contract.monthlyAmount,
        status: 'DUE',
        dueAt: dueDate,
        memberId: input.memberId,
      })
      payment = {
        id: newPaymentId,
        dueMonthIndex: input.dueMonthIndex,
        dueAt: dueDate,
        accumulatedAmount: 0,
        status: 'DUE',
        groupContributions: [],
      }
    }
  }

  if (!payment) throw new Error('Échéance introuvable')

  const now = input.paidAt ? new Date(input.paidAt) : new Date()
  const actualToday = new Date() // Date actuelle réelle
  actualToday.setHours(0, 0, 0, 0)
  now.setHours(0, 0, 0, 0)

  const dueAt = payment.dueAt ? (typeof (payment.dueAt as any)?.toDate === 'function' ? (payment.dueAt as any).toDate() : new Date(payment.dueAt)) : now

  // Ne calculer les pénalités que si le versement n'est pas pour une date future
  let window: 'LATE_NO_PENALTY' | 'LATE_WITH_PENALTY' | 'DEFAULTED_AFTER_J12' = 'LATE_NO_PENALTY'
  let delayDays = 0

  if (now <= actualToday) {
    // Le versement est pour aujourd'hui ou dans le passé : calculer les pénalités normalement
    const result = computeDueWindow(dueAt, now)
    window = result.window
    delayDays = result.delayDays
  }
  // Sinon (versement futur), pas de pénalités : window reste 'LATE_NO_PENALTY' et delayDays reste 0

  // Désactivé temporairement : résiliation du contrat quand le paiement est en retard de plus de 12 jours.
  // On réactivera cette logique plus tard (enregistrement des anciennes données en cours).
  // if (delayDays > 12) {
  //   // Refus et résiliation
  //   await updatePayment(input.contractId, payment.id, { status: 'REFUSED' })
  //   await updateContract(input.contractId, { status: 'RESCINDED' })
  //   return { status: 'RESCINDED' }
  // }

  // Calculer les pénalités pour cette contribution, sur le montant versé
  let penalty = 0
  if (window === 'LATE_WITH_PENALTY') {
    penalty = computePenalty(input.amount > 0 ? input.amount : contract.monthlyAmount, delayDays, settings as any)
  }

  let proofUrl: string | undefined
  if (input.file) {
    console.log('🔍 [payGroup] Début upload image:', {
      fileName: input.file.name,
      fileSize: input.file.size,
      fileType: input.file.type,
      memberId: input.memberId
    })

    const location = `caisse/${input.contractId}/payments/${payment.id}/contributions`
    console.log('📁 [payGroup] Location:', location)

    const dataUrl = await compressImage(input.file, IMAGE_COMPRESSION_PRESETS.document)
    const res = await fetch(dataUrl)
    const blob = await res.blob()
    // Générer un nom de fichier unique avec timestamp
    const uniqueFileName = `${Date.now()}_proof.webp`
    console.log('📝 [payGroup] Nom de fichier généré:', uniqueFileName)

    const webpFile = new File([blob], uniqueFileName, { type: 'image/webp' })
    const uploaded = await createFile(webpFile as any, input.memberId, location)
    proofUrl = uploaded.url
    console.log('✅ [payGroup] Image uploadée avec succès:', {
      fileName: uniqueFileName,
      url: proofUrl,
      paymentId: payment.id
    })
  }

  // Créer la nouvelle contribution
  const newContribution: GroupPaymentContribution = {
    id: generateContributionId(input.memberId, now), // ID personnalisé au format MK_CS_P_memberId_DATE_HEURE
    memberId: input.memberId,
    memberName: input.memberName,
    memberMatricule: input.memberMatricule,
    memberFirstName: input.memberName.split(' ')[0] || '',
    memberLastName: input.memberName.split(' ').slice(1).join(' ') || '',
    memberPhotoURL: input.memberPhotoURL,
    memberContacts: input.memberContacts,
    amount: input.amount,
    time: input.time,
    mode: input.mode,
    ...((input.mode === 'airtel_money' || input.mode === 'mobicash') && input.withFees !== undefined
      ? { withFees: input.withFees }
      : {}),
    ...(input.mode === 'other' && input.paymentMethodOther?.trim()
      ? { paymentMethodOther: input.paymentMethodOther.trim() }
      : {}),
    proofUrl,
    penalty: penalty || 0, // Montant de la pénalité pour cette contribution
    penaltyDays: delayDays > 0 ? delayDays : 0, // Jours de retard pour cette contribution
    ...(input.agentRecouvrementId && { agentRecouvrementId: input.agentRecouvrementId }),
    createdAt: now,
    updatedAt: now
  }

  console.log('💾 [payGroup] Contribution créée:', {
    id: newContribution.id,
    proofUrl: newContribution.proofUrl,
    amount: newContribution.amount,
    memberName: newContribution.memberName,
    hasProof: !!newContribution.proofUrl
  })

  // Récupérer les contributions existantes ou créer un nouveau tableau
  const existingContributions = payment.groupContributions || []
  const updatedContributions = [...existingContributions, newContribution]

  // Calculer le nouveau montant total
  const newTotalAmount = updatedContributions.reduce((sum, c) => sum + c.amount, 0)

  // Mettre à jour le paiement
  const paymentUpdates: any = {
    isGroupPayment: true,
    groupContributions: updatedContributions,
    accumulatedAmount: newTotalAmount,
    penaltyApplied: (payment.penaltyApplied || 0) + penalty, // Cumuler les pénalités
    penaltyDays: delayDays > 0 ? delayDays : (payment.penaltyDays || 0), // Garder le plus récent
    updatedAt: new Date(),
    updatedBy: (auth?.currentUser?.uid) || input.memberId,
    // Enregistrer les informations de paiement (du dernier contributeur)
    time: input.time,
    mode: input.mode,
    ...((input.mode === 'airtel_money' || input.mode === 'mobicash') && input.withFees !== undefined
      ? { withFees: input.withFees }
      : {}),
    ...(input.mode === 'other' && input.paymentMethodOther?.trim()
      ? { paymentMethodOther: input.paymentMethodOther.trim() }
      : {}),
  }

  // Vérifier si l'objectif du mois est atteint
  const type = (contract as any).caisseType || 'STANDARD'
  const targetForMonth =
    type === 'LIBRE' || type === 'LIBRE_CHARITABLE'
      ? Math.max(100000, payment.targetAmount || 0)
      : contract.monthlyAmount

  if (newTotalAmount >= targetForMonth) {
    paymentUpdates.status = 'PAID'
    paymentUpdates.paidAt = now
  }

  await updatePayment(input.contractId, payment.id, paymentUpdates)
  console.log('✅ [payGroup] Payment mis à jour dans Firestore:', {
    contractId: input.contractId,
    paymentId: payment.id,
    groupContributionsCount: paymentUpdates.groupContributions?.length || 0,
    status: paymentUpdates.status
  })

  // Mettre à jour le contrat
  const isFirstPayment = !contract.contractStartAt
  const contractStartAt = isFirstPayment ? now : contract.contractStartAt
  if (isFirstPayment) {
    for (let i = 0; i < payments.length; i++) {
      const due = computeDueAt(contractStartAt, i, type) as Date
      await updatePayment(input.contractId, payments[i].id, { dueAt: due })
    }
  }

  // Calculer les totaux du contrat
  const allPayments = await listPayments(input.contractId)
  const totalNominalPaid = sumContractNominalPaid(allPayments)

  await updateContract(input.contractId, {
    nominalPaid: totalNominalPaid,
    bonusAccrued: computeContractBonusFromPayments(
      { ...contract, nominalPaid: totalNominalPaid, contractStartAt }, allPayments, settings as any,
    ).amount,
    penaltiesTotal: sumContractPenalties(allPayments),
    contractStartAt,
    updatedAt: new Date(),
    updatedBy: input.memberId
  })

  // Recalculer le statut du contrat après le paiement
  void recomputeNow(input.contractId)
    .catch((error) => {
      console.warn('[payGroup] Recalcul différé du contrat échoué:', error)
    })

  logCsVersementAction(
    'payment',
    input.contractId,
    'Enregistrement d\'une contribution de groupe (caisse spéciale)',
  )

  return {
    status: paymentUpdates.status || 'IN_PROGRESS',
    contributionId: newContribution.id,
    totalAmount: newTotalAmount
  }
}
return { subscribe, pay, getFinalRefundQuote, requestFinalRefund, requestEarlyRefund, approveRefund, markRefundPaid, cancelEarlyRefund, cancelFinalRefund, updatePaymentContribution, payGroup }
}
export const { subscribe, pay, getFinalRefundQuote, requestFinalRefund, requestEarlyRefund, approveRefund, markRefundPaid, cancelEarlyRefund, cancelFinalRefund, updatePaymentContribution, payGroup } = createCaisseMutations()
