import { renderRefundPreparationPdf, refundPdfInput } from './refund-request-pdf'
import { formatForfaitCI } from '@/utils/caisse-imprevue-utils'
import { countElapsedCaisseInstallments } from '@/services/caisse/contractDates'
import type { CreditContract } from '@/types/types'
import { businessWallTime, withBusinessDates } from '@/domains/mobile/server/calendar-dates'
import { getCreditContractElapsedInstallments } from '@/services/credit-speciale/creditContractDates'
import { settingsExportRow, settingsRow } from './settings-presentation'
/* eslint-disable no-restricted-imports -- Adaptateur temporaire vers les règles métier et modèles officiels existants. */
import { financeAttachmentPath } from './attachment-path'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { z } from 'zod'
import { NextResponse, type NextRequest } from 'next/server'
import { mobileJson } from '@/domains/mobile/server/access'
import { canWithAccess } from '@/domains/auth/access-policy'
import { adminApp } from '@/firebase/admin'
import { getStorage } from 'firebase-admin/storage'
import { requireFinanceCaller, financePermissionPrefix } from './authorization'
import { generateContractDocument } from './contract-pdf'
import { createFinanceServices } from './services'
import { financeContractDetail, listFinanceRows } from './read-model'
import { financeListSchema } from './list-query'
import { presentedContracts } from './presentation'
import { caisseContractExportRows } from './caisse-export'
import { caisseContractListPdfContent, type ExportCell } from '@/lib/exports/caisse-contract-export'
import { financeModules, identifier } from '../actions'
import { generateSingleVersementPDF } from '@/services/caisse/versementPdfExport'
import { generateSingleVersementCIPDF } from '@/services/caisse-imprevue/generateSingleVersementCIPDF'
import { generateFactureCreditSpecialPDF } from '@/services/credit-speciale/factureCreditSpecialPdfExport'
import {
  buildCreditSpecialFactureData,
  buildCreditSpecialFacturePage1Data,
} from '@/services/credit-speciale/creditSpecialeFactureHelpers'
import type { FinancePdfDelivery } from '@/services/finance-pdf-delivery'
const schema = z
  .object({
    type: z.enum([
      'receipt',
      'document',
      'attachment',
      'export',
      'contract',
      'refund-template',
      'quittance',
    ]),
    id: identifier.optional(),
    url: z.string().url().max(4000).optional(),
    kind: z.enum(['contracts', 'demands', 'settings']).optional(),
    format: z.enum(['pdf', 'excel']).optional(),
    blank: z.enum(['true', 'false']).optional(),
    filters: z.string().max(4000).optional(),
  })
  .strict()
const FINANCE_EXPORT_MODULE_LABELS: Record<(typeof financeModules)[number], string> = {
  'caisse-speciale': 'Caisse Spéciale',
  'caisse-imprevue': 'Caisse Imprévue',
  'credit-speciale': 'Crédit spéciale',
  'credit-fixe': 'Crédit fixe',
  'caisse-aide': "Caisse d'aide",
}
const FINANCE_EXPORT_KIND_LABELS: Record<'contracts' | 'demands' | 'settings', string> = {
  contracts: 'Contrats',
  demands: 'Demandes',
  settings: 'Paramètres',
}
export async function getFinanceFile(
  request: NextRequest,
  moduleValue: string,
  entityId: string,
) {
  const module = z.enum(financeModules).safeParse(moduleValue),
    id = identifier.safeParse(entityId)
  if (!module.success || !id.success)
    return mobileJson({ error: 'Document inconnu.' }, 404)
  const caller = await requireFinanceCaller(request, module.data)
  if (caller instanceof NextResponse) return caller
  const query = schema.safeParse(
    Object.fromEntries(request.nextUrl.searchParams),
  )
  if (!query.success) return mobileJson({ error: 'Document invalide.' }, 400)
  if (
    !canWithAccess(
      caller.access,
      query.data.type === 'export'
        ? `${financePermissionPrefix(module.data)}.export`
        : 'documents.download',
    )
  )
    return mobileJson(
      { error: 'Vous ne pouvez pas télécharger ce document.' },
      403,
    )
  try {
    const services = createFinanceServices(caller)
    let output: { base64: string; mime: string; filename: string } | undefined
    const deliver: FinancePdfDelivery['deliver'] = (doc, filename) => {
      output = {
        base64: Buffer.from(doc.output('arraybuffer')).toString('base64'),
        mime: 'application/pdf',
        filename,
      }
    }
    if (query.data.type === 'attachment') {
      const detail = await financeContractDetail(services, module.data, id.data)
      const bucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || ''
      if (!adminApp) throw new Error('Stockage indisponible.')
      const path = financeAttachmentPath(detail, query.data.url, bucketName)
      const file = getStorage(adminApp).bucket(bucketName).file(path)
      const [metadata] = await file.getMetadata()
      if (
        Number(metadata.size) > 20 * 1024 * 1024 ||
        !['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(
          metadata.contentType || '',
        )
      )
        throw new Error('Format ou taille non pris en charge.')
      const [buffer] = await file.download()
      return mobileJson({
        base64: buffer.toString('base64'),
        mime: metadata.contentType,
        filename: path.split('/').pop() || 'document-LE-KARA',
      })
    }
    if (['contract', 'quittance'].includes(query.data.type))
      return mobileJson(
        await generateContractDocument(
          services,
          module.data,
          id.data,
          query.data.type === 'quittance',
          query.data.blank === 'true',
        ),
      )
    if (query.data.type === 'refund-template') {
      if (module.data !== 'caisse-speciale' && module.data !== 'caisse-imprevue') {
        return mobileJson({ error: 'Cette section ne propose pas de demande de remboursement.' }, 400)
      }
      const input = refundPdfInput.parse(JSON.parse(query.data.filters || '{}'))
      const detail = await financeContractDetail(services, module.data, id.data)
      const record = detail.record
      const cs = module.data === 'caisse-speciale'
      const member = record.memberId ? await services.members.getMemberById(record.memberId) : null
      const nominal = cs
        ? Number(record.nominalPaid || 0)
        : detail.payments.reduce((sum: number, payment: { accumulatedAmount?: number }) => sum + Number(payment.accumulatedAmount || 0), 0)
      const quote = input.refundType === 'FINAL' && cs ? await services.cs.getFinalRefundQuote(id.data) : null
      const amount = input.refundType === 'FINAL' ? (quote ? quote.amountNominal + quote.amountBonus : nominal) : input.amount
      if (!amount || (input.refundType === 'EARLY' && amount > nominal)) {
        throw new Error('Le montant demandé doit être compris dans le total des versements.')
      }
      return mobileJson(await renderRefundPreparationPdf({
        productLabel: cs ? 'Caisse Spéciale' : 'Caisse Imprévue',
        member: {
          ...member,
          lastName: member?.lastName || record.memberLastName || record.memberName,
          firstName: member?.firstName || record.memberFirstName,
          matricule: member?.matricule || record.memberId || record.groupeId,
        },
        contract: {
          id: id.data,
          formula: record.caisseType || formatForfaitCI(record.subscriptionCICode, record.subscriptionCILabel),
          durationMonths: record.monthsPlanned || record.subscriptionCIDuration,
          startDate: record.contractStartAt || record.firstPaymentDate,
          endDate: record.contractEndAt,
        },
      }, input, amount))
    }
    if (query.data.type === 'export') {
      if (
        query.data.kind === 'settings' &&
        !canWithAccess(
          caller.access,
          `${financePermissionPrefix(module.data)}.settings`,
        )
      )
        return mobileJson({ error: 'Accès aux paramètres refusé.' }, 403)
      const kind = query.data.kind || 'contracts'
      const selection = financeListSchema.omit({ limit: true }).parse({
        ...(query.data.filters ? JSON.parse(query.data.filters) : {}),
        kind,
        page: 1,
      })
      const fullSelection = { ...selection, cursor: undefined, limit: 1 }
      const result = kind === 'contracts'
        ? await presentedContracts(services, module.data, fullSelection, true)
        : await listFinanceRows(services, module.data, fullSelection, true)
      const exportDate = businessWallTime(new Date())
      // Contrats de caisse : colonnes demandées par l'administration, identiques au site.
      const caisseModule =
        kind === 'contracts' && (module.data === 'caisse-speciale' || module.data === 'caisse-imprevue')
          ? module.data
          : null
      const rows: Record<string, unknown>[] = caisseModule
        ? await caisseContractExportRows(services, caisseModule, result.items)
        : result.items.map((row) =>
        kind === 'settings'
          ? settingsExportRow(module.data, settingsRow(module.data, row))
          : {
              Référence: row.id,
              Membre: row.memberName,
              Statut: row.status || '',
              ...(module.data === 'credit-speciale' && kind === 'contracts' ? { 'Échéances passées (tous cycles)': getCreditContractElapsedInstallments(withBusinessDates(row) as CreditContract) } : {}),
              Montant:
                row.monthlyAmount ||
                row.amount ||
                row.subscriptionCIAmountPerMonth ||
                row.amountPerMonth ||
                0,
              ...(module.data === 'caisse-speciale' && kind === 'contracts'
                ? { 'Échéances passées': countElapsedCaisseInstallments(withBusinessDates({
                    contractStartAt: row.contractStartAt,
                    firstPaymentDate: row.firstPaymentDate,
                    monthsPlanned: row.monthsPlanned,
                    caisseType: row.caisseType,
                  }) as Parameters<typeof countElapsedCaisseInstallments>[0], exportDate) }
                : {}),
            },
      )
      if (query.data.format === 'excel') {
        const { Workbook } = await import('exceljs')
        const workbook = new Workbook(),
          sheet = workbook.addWorksheet('LE KARA')
        sheet.columns = Object.keys(rows[0] || { Référence: '' }).map(
          (key) => ({ header: key, key, width: 30 }),
        )
        rows.forEach((row) => sheet.addRow(row))
        sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
        sheet.getRow(1).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF234D65' },
        }
        output = {
          base64: Buffer.from(await workbook.xlsx.writeBuffer()).toString(
            'base64',
          ),
          mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          filename: `LE-KARA-${module.data}-${kind}.xlsx`,
        }
      } else {
        // Même design que l'export de la liste des membres sur le site.
        const { createBrandedListPdf } = await import('@/lib/pdf/brand-pdf')
        const { brandLogoFromFile } = await import('@/lib/pdf/brand-pdf-server')
        const logo = await brandLogoFromFile()
        const doc = caisseModule
          ? await createBrandedListPdf({
              ...caisseContractListPdfContent(caisseModule, rows as Array<Record<string, ExportCell>>),
              logo,
            })
          : await createBrandedListPdf({
              title: `${FINANCE_EXPORT_MODULE_LABELS[module.data]} · ${FINANCE_EXPORT_KIND_LABELS[kind]}`,
              lines: [`${rows.length} ligne(s) exportée(s)`],
              cards: [{ label: FINANCE_EXPORT_KIND_LABELS[kind], value: String(rows.length), tone: 'info' }],
              headers: Object.keys(rows[0] || { Référence: '' }),
              rows: rows.map((row) =>
                Object.values(row).map((value) =>
                  value === null || value === undefined ? '' : String(value),
                ),
              ),
              logo,
              orientation: Object.keys(rows[0] || {}).length > 6 ? 'landscape' : 'portrait',
            })
        await deliver(doc, `LE-KARA-${module.data}-${kind}.pdf`)
      }
    } else if (query.data.type === 'document') {
      const detail: any = await financeContractDetail(
        services,
        module.data,
        id.data,
      )
      let document = detail.documents.find(
        (row: any) => row.id === query.data.id,
      )
      if (
        !document &&
        [
          detail.record.contractStartId,
          detail.record.signedContractDocumentId,
          detail.record.memberSignedDocumentId,
          detail.record.finalRefundDocumentId,
          detail.record.earlyRefundDocumentId,
        ]
          .filter(Boolean)
          .includes(query.data.id)
      ) {
        document = await services.documents.getDocumentById(query.data.id!)
      }
      if (!document?.path)
        return mobileJson(
          { error: 'Document introuvable dans ce contrat.' },
          404,
        )
      if (!adminApp) throw new Error('Stockage indisponible')
      const file = getStorage(adminApp)
        .bucket(process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET)
        .file(document.path)
      const [metadata] = await file.getMetadata()
      if (Number(metadata.size) > 20 * 1024 * 1024)
        return mobileJson({ error: 'Le document dépasse 20 Mo.' }, 400)
      const [buffer] = await file.download()
      output = {
        base64: buffer.toString('base64'),
        mime: metadata.contentType || 'application/pdf',
        filename:
          document.originalFileName || `document-LE-KARA-${document.id}.pdf`,
      }
    } else {
      if (!query.data.id)
        return mobileJson({ error: 'Sélectionnez un versement.' }, 400)
      const detail: any = await financeContractDetail(
        services,
        module.data,
        id.data,
      )
      const payment = detail.payments.find(
        (row: any) => row.id === query.data.id,
      )
      if (!payment) return mobileJson({ error: 'Versement introuvable.' }, 404)
      const names = new Map<string, string>()
      const adminIds = [
        ...new Set<string>(
          [
            payment.updatedBy,
            payment.createdBy,
            ...(payment.versements || payment.contribs || []).map(
              (row: any) => row.createdBy,
            ),
          ].filter(Boolean),
        ),
      ]
      await Promise.all(
        adminIds.map(async (uid) => {
          const admin = await services.admins.getAdminById(uid)
          names.set(
            uid,
            `${admin?.firstName || ''} ${admin?.lastName || ''}`.trim() || uid,
          )
        }),
      )
      let logo: FinancePdfDelivery['logo'] = null
      try {
        const buffer = await readFile(
          resolve(
            process.cwd(),
            'public/assets/caisse-speciale/caissesp-logo.png',
          ),
        )
        // Le logo local est un PNG : ses dimensions sont dans l’en-tête IHDR.
        // Évite une dépendance native pour la seule lecture de ce fichier fixe.
        if (
          buffer.length < 24 ||
          !buffer
            .subarray(0, 8)
            .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
          buffer.toString('ascii', 12, 16) !== 'IHDR'
        )
          throw new Error('Logo PNG invalide')
        logo = {
          dataUrl: `data:image/png;base64,${buffer.toString('base64')}`,
          width: buffer.readUInt32BE(16),
          height: buffer.readUInt32BE(20),
        }
      } catch {
        /* Les reçus restent disponibles si le logo ne peut pas être chargé. */
      }
      const delivery = { logo, deliver }
      if (module.data === 'caisse-speciale')
        await generateSingleVersementPDF(
          {
            contract: detail.record,
            contractId: id.data,
            member: detail.member,
            group: detail.group,
            payments: detail.payments,
            payment,
            getAdminDisplayName: (uid) => names.get(uid) || 'Administrateur',
          },
          delivery,
        )
      else if (module.data === 'caisse-imprevue') {
        const member = await services.members.getMemberById(
          detail.record.memberId,
        )
        await generateSingleVersementCIPDF(
          detail.record,
          payment,
          {
            contractId: id.data,
            member,
            getAdminDisplayName: (uid) =>
              names.get(uid || '') || 'Administrateur',
          },
          delivery,
        )
      } else {
        const member = await services.members.getMemberById(
          detail.record.clientId,
        )
        await generateFactureCreditSpecialPDF(
          {
            factureData: buildCreditSpecialFactureData({
              contract: detail.record,
              payment,
            }),
            page1Data: buildCreditSpecialFacturePage1Data(
              detail.record,
              member,
            ),
          },
          delivery,
        )
      }
    }
    if (!output) throw new Error('Document non généré')
    return mobileJson(output)
  } catch {
    return mobileJson(
      { error: 'Le document n’a pas pu être généré. Réessayez.' },
      503,
    )
  }
}
