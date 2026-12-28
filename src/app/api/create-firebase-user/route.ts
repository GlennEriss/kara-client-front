import { NextResponse } from 'next/server'

/**
 * Ancienne approbation d'adhésion, désactivée : elle créait le membre sans
 * vérifier ni le statut ni le paiement de la demande, et contournait la Cloud
 * Function `approveMembershipRequest` (approbation unique, fiche membre
 * préservée, identifiants valides). L'approbation passe par cette fonction.
 */
export async function POST() {
  return NextResponse.json(
    { error: 'Cette approbation est désactivée : utilisez le bouton Approuver de la demande d’adhésion.' },
    { status: 410 },
  )
}
