import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { adminFirestore } from '@/firebase/adminFirestore'
import { requireAdminCaller } from '@/domains/auth/server/requireAdminCaller'
import { MAX_SUBSCRIPTION_AMOUNT, MAX_SUBSCRIPTION_TEXT_LENGTH } from '@/domains/memberships/subscription-pricing/model'
import {
  readMemberCharityContributionDates,
  readSubscriptionPricing,
  writeSubscriptionPricing,
} from '@/domains/memberships/subscription-pricing/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'private, no-store' }

/**
 * Tarifs du renouvellement et dates des dons confirmés aux œuvres de charité
 * de chaque membre : le site calcule le montant de chaque relance avant le clic
 * (WhatsApp doit s'ouvrir dans le geste de l'administrateur).
 */
export async function GET(request: NextRequest) {
  const caller = await requireAdminCaller(request, { permission: 'members.view' })
  if (caller instanceof NextResponse) return caller
  if (!adminFirestore) return NextResponse.json({ error: 'Service indisponible' }, { status: 503, headers: noStore })
  try {
    const [pricing, contributions] = await Promise.all([
      readSubscriptionPricing(adminFirestore),
      readMemberCharityContributionDates(adminFirestore),
    ])
    return NextResponse.json(
      {
        pricing,
        contributions: Object.fromEntries([...contributions].map(([memberId, dates]) => [memberId, dates.map((date) => date.toISOString())])),
      },
      { headers: noStore },
    )
  } catch (error) {
    console.error('[subscription-pricing] lecture', error)
    return NextResponse.json({ error: 'Impossible de calculer les montants' }, { status: 503, headers: noStore })
  }
}

const amount = z.number().int().min(0).max(MAX_SUBSCRIPTION_AMOUNT)
const text = z.string().trim().min(1).max(MAX_SUBSCRIPTION_TEXT_LENGTH)
const pricingSchema = z
  .object({ withCharity: amount, withoutCharity: amount, withCharityText: text, withoutCharityText: text })
  .strict()

/** Le super admin règle les deux montants et le texte de {{tarif}} pour chaque cas. */
export async function PUT(request: NextRequest) {
  const caller = await requireAdminCaller(request, { superAdmin: true })
  if (caller instanceof NextResponse) return caller
  if (!adminFirestore) return NextResponse.json({ error: 'Service indisponible' }, { status: 503, headers: noStore })
  const parsed = pricingSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: `Saisissez des montants entiers en FCFA (entre 0 et 10 000 000) et les deux textes (${MAX_SUBSCRIPTION_TEXT_LENGTH} caractères au plus).` }, { status: 400, headers: noStore })
  }
  try {
    const name = String(caller.claims.name || caller.claims.email || 'Super admin')
    await writeSubscriptionPricing(adminFirestore, parsed.data, { id: caller.claims.uid, name })
    return NextResponse.json({ pricing: parsed.data }, { headers: noStore })
  } catch (error) {
    console.error('[subscription-pricing] écriture', error)
    return NextResponse.json({ error: 'Enregistrement impossible. Réessayez.' }, { status: 503, headers: noStore })
  }
}
