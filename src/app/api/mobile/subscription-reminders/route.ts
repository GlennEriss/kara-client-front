import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { mobileJson } from '@/domains/mobile/server/access'
import { adminAccess } from '@/domains/mobile-admin/server/gateway'
import { readRows } from '@/domains/mobile-admin/server/read-model'
import { canWithAccess } from '@/domains/auth/access-policy'
import type { MemberWithSubscription } from '@/db/member.db'
import { subscriptionReminderTarget } from '@/domains/memberships/subscription-reminders/model'
import {
  readReminderMessageRenderer,
  readRenewalQuoter,
  readSubscriptionReminders,
  subscriptionRemindersPage,
  writeSubscriptionReminder,
} from '@/domains/memberships/subscription-reminders/server'

export const runtime = 'nodejs'

const FORBIDDEN = 'Vos accès ne permettent pas de relancer les membres.'

async function access(request: NextRequest) {
  const context = await adminAccess(request, 'members')
  if (context instanceof NextResponse) return context
  if (!canWithAccess(context.caller.access, 'members.view')) return mobileJson({ error: FORBIDDEN }, 403)
  return context
}

const listSchema = z.object({
  kind: z.enum(['expiring', 'expired']).default('expiring'),
  filter: z.enum(['todo', 'done', 'all']).default('todo'),
  search: z.string().max(100).optional(),
  memberId: z.string().max(128).optional(),
})

/**
 * Suivi des relances d'abonnement : membres dont l'abonnement expire bientôt
 * ou a expiré, qui a été relancé, quand et par qui, avec le message prêt.
 */
export async function GET(request: NextRequest) {
  const context = await access(request)
  if (context instanceof NextResponse) return context
  const parsed = listSchema.safeParse(Object.fromEntries(request.nextUrl.searchParams))
  if (!parsed.success) return mobileJson({ error: 'Filtres invalides.' }, 400)
  try {
    const { module, caller, services } = context
    const dataset = module.datasets.find((item) => item.key === 'members') ?? module.datasets[0]
    const [members, reminders, render, quoteFor] = await Promise.all([
      readRows(services, module, dataset, caller),
      readSubscriptionReminders(services.db),
      readReminderMessageRenderer(services.db),
      readRenewalQuoter(services.db),
    ])
    return mobileJson(subscriptionRemindersPage(members as MemberWithSubscription[], reminders, parsed.data, render, quoteFor))
  } catch (error) {
    console.error('[mobile] relances d’abonnement', error)
    return mobileJson({ error: 'Impossible de charger les relances. Réessayez.' }, 503)
  }
}

const recordSchema = z.object({ memberId: z.string().min(1).max(128) }).strict()

/** Enregistre la relance au moment où l'admin ouvre WhatsApp. */
export async function POST(request: NextRequest) {
  const context = await access(request)
  if (context instanceof NextResponse) return context
  let input: z.infer<typeof recordSchema>
  try {
    input = recordSchema.parse(await request.json())
  } catch {
    return mobileJson({ error: 'Relance invalide.' }, 400)
  }
  try {
    const { caller, services } = context
    const member = await services.memberDatabase.getMemberWithSubscription(input.memberId)
    if (!member) return mobileJson({ error: 'Membre introuvable.' }, 404)
    const target = subscriptionReminderTarget(member)
    if (!target || member.isActive === false)
      return mobileJson({ error: 'Ce membre n’a pas d’abonnement à relancer.' }, 400)
    if (!target.phone) return mobileJson({ error: 'Aucun numéro de téléphone pour ce membre.' }, 400)
    const sentByName = String(caller.claims.name || caller.claims.email || 'Administrateur')
    const id = await writeSubscriptionReminder(services.db, { ...target, sentBy: caller.claims.uid, sentByName })
    await services
      .audit({
        adminName: sentByName,
        action: 'other',
        module: 'members',
        moduleLabel: 'Membres',
        targetType: 'membre',
        targetId: member.id,
        description: `Relance WhatsApp de l’abonnement de ${target.memberName || member.matricule || member.id} (${target.kind === 'expired' ? 'expiré' : 'expire bientôt'})`,
        metadata: { subscriptionEnd: target.subscriptionEnd, kind: target.kind },
        source: 'mobile-native',
      })
      .catch(() => {})
    return mobileJson({ success: true, id })
  } catch (error) {
    console.error('[mobile] enregistrement d’une relance', error)
    return mobileJson({ error: 'La relance n’a pas pu être enregistrée.' }, 503)
  }
}
