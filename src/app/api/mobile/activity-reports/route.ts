import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { mobileJson, requireMobileCaller } from '@/domains/mobile/server/access'
import { createAdminServices } from '@/domains/mobile-admin/server/context'
import { activityReportNotification, filterActivityReports } from '@/domains/activity-reports/model'
import {
  activityReportFiltersFrom,
  activityReportsPage,
  readActivityReports,
  writeActivityReport,
} from '@/domains/activity-reports/server'

export const runtime = 'nodejs'

/**
 * Rapports d'activité de l'app : chaque admin lit et écrit les siens, le
 * super administrateur lit ceux de tous. `format=pdf` exporte la sélection.
 */
export async function GET(request: NextRequest) {
  const caller = await requireMobileCaller(request)
  if (caller instanceof NextResponse) return caller
  if (caller.mustChangePassword) return mobileJson({ error: 'Choisissez votre mot de passe personnel avant de continuer.' }, 403)
  try {
    const services = createAdminServices(caller)
    const reader = { uid: caller.claims.uid, isSuperAdmin: caller.access.isSuperAdmin }
    const params = request.nextUrl.searchParams
    const filters = activityReportFiltersFrom(params, reader)
    const reports = await readActivityReports(services.db, reader)
    if (params.get('format') === 'pdf') {
      const id = params.get('id')
      const selected = id ? reports.filter((report) => report.id === id) : filterActivityReports(reports, filters)
      if (!selected.length) return mobileJson({ error: 'Aucun rapport à exporter.' }, 404)
      const [{ buildActivityReportsPdf }, { brandLogoFromFile }] = await Promise.all([
        import('@/domains/activity-reports/pdf'),
        import('@/lib/pdf/brand-pdf-server'),
      ])
      const pdf = await buildActivityReportsPdf(selected.slice(0, 300), {
        subtitle: id ? selected[0].authorName : 'Sélection de rapports',
        logo: await brandLogoFromFile(),
      })
      return mobileJson({
        base64: Buffer.from(pdf.output('arraybuffer')).toString('base64'),
        mime: 'application/pdf',
        filename: id ? `rapport-activite-${selected[0].periodType}-${selected[0].periodStart}.pdf` : 'LE-KARA-rapports-activite.pdf',
      })
    }
    const page = Math.min(500, Math.max(1, Number(params.get('page')) || 1))
    return mobileJson(activityReportsPage(reports, filters, reader, page))
  } catch (error) {
    console.error('[mobile] rapports d’activité', error)
    return mobileJson({ error: 'Impossible de charger les rapports. Réessayez.' }, 503)
  }
}

const saveSchema = z
  .object({
    periodType: z.string().max(10),
    date: z.string().max(10),
    sections: z.record(z.string(), z.string().max(4000)),
  })
  .strict()

export async function POST(request: NextRequest) {
  const caller = await requireMobileCaller(request)
  if (caller instanceof NextResponse) return caller
  if (caller.mustChangePassword) return mobileJson({ error: 'Choisissez votre mot de passe personnel avant de continuer.' }, 403)
  let input: z.infer<typeof saveSchema>
  try {
    input = saveSchema.parse(await request.json())
  } catch {
    return mobileJson({ error: 'Rapport invalide.' }, 400)
  }
  try {
    const services = createAdminServices(caller)
    const authorName = String(caller.claims.name || caller.claims.email || 'Administrateur')
    const { report, created } = await writeActivityReport(services.db, {
      ...input,
      authorId: caller.claims.uid,
      authorEmail: caller.claims.email || undefined,
      authorName,
    })
    await services
      .audit({
        adminName: authorName,
        action: created ? 'create' : 'update',
        module: 'rapports-activite',
        targetId: report.id,
        description: `${created ? 'Envoi' : 'Modification'} du rapport d’activité`,
        source: 'mobile-native',
      })
      .catch(() => {})
    // Le super admin est prévenu au premier envoi seulement.
    if (created) await services.notifications.createNotification(activityReportNotification(report)).catch(() => {})
    return mobileJson({ success: true, created, id: report.id })
  } catch (error) {
    return mobileJson({ error: error instanceof Error ? error.message : 'Le rapport n’a pas pu être enregistré.' }, 400)
  }
}
