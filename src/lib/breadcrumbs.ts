/**
 * Construit les segments du breadcrumb à partir du pathname courant.
 *
 * Pattern : on enchaîne explicitement les segments pour chaque famille de routes.
 * Le dernier segment (= page courante) n'a pas de href.
 */

export type BreadcrumbSegment = {
  label: string
  href?: string
}

// === Ancres réutilisables (parents stables) ===
const TB: BreadcrumbSegment = { label: 'Tableau de bord', href: '/dashboard' }
const MEMBERS: BreadcrumbSegment = { label: 'Membres', href: '/memberships' }
const MEMBERSHIP_REQUESTS: BreadcrumbSegment = { label: "Demandes d'adhésion", href: '/membership-requests' }
const ADMINS: BreadcrumbSegment = { label: 'Administrateurs', href: '/admin' }
const AGENTS: BreadcrumbSegment = { label: 'Agents de recouvrement', href: '/admin/agents-recouvrement' }
// Les cinq sections produit sont des regroupements du menu, pas des pages : on
// les affiche sans lien. Leurs pages réelles (Contrats, Demandes, Simulation)
// portent les liens — `/caisse-speciale` et `/caisse-imprevue` SONT les listes
// de contrats, d'où les ancres ci-dessous.
const CS: BreadcrumbSegment = { label: 'Caisse spéciale' }
const CI: BreadcrumbSegment = { label: 'Caisse imprévue' }
const CREDIT_SP: BreadcrumbSegment = { label: 'Crédit spéciale' }
const CREDIT_FX: BreadcrumbSegment = { label: 'Crédit fixe' }
const CREDIT_AD: BreadcrumbSegment = { label: 'Caisse aide' }
const CS_CONTRATS: BreadcrumbSegment = { label: 'Contrats', href: '/caisse-speciale' }
const CI_CONTRATS: BreadcrumbSegment = { label: 'Contrats', href: '/caisse-imprevue' }
const PLACEMENTS: BreadcrumbSegment = { label: 'Placements', href: '/placements' }
const EVENTS: BreadcrumbSegment = { label: 'Événements', href: '/events' }
const CHARITES: BreadcrumbSegment = { label: 'Charités', href: '/bienfaiteur' }
const ASSURANCES: BreadcrumbSegment = { label: 'Assurances et prospections', href: '/vehicules' }
const PAYMENTS_HISTORY: BreadcrumbSegment = { label: 'Historique des paiements', href: '/payments-history' }
const CONTRACTS_HISTORY: BreadcrumbSegment = { label: 'Historique des contrats', href: '/contracts-history' }

/**
 * Un parent ne doit jamais pointer vers la page affichée : les sections crédit
 * n'ayant pas de page racine, leur ancre vise une sous-page (ex. Simulations),
 * et le fil produisait « Crédit spéciale → /credit-speciale/simulations » alors
 * qu'on y était déjà. On retire le lien dans ce cas, on garde le libellé.
 */
function stripSelfLinks(segments: BreadcrumbSegment[], pathname: string): BreadcrumbSegment[] {
  return segments.map((segment) =>
    segment.href === pathname ? { label: segment.label } : segment,
  )
}

export function getBreadcrumbs(pathname: string): BreadcrumbSegment[] {
  return stripSelfLinks(resolveBreadcrumbs(pathname), pathname)
}

function resolveBreadcrumbs(pathname: string): BreadcrumbSegment[] {
  // ── Dashboard ────────────────────────────────────────────────────────────
  if (pathname === '/dashboard') return [{ label: 'Tableau de bord' }]

  // ── Demandes d'adhésion ──────────────────────────────────────────────────
  if (/^\/membership-requests\/[^/]+$/.test(pathname)) {
    return [TB, MEMBERSHIP_REQUESTS, { label: 'Détails' }]
  }
  if (pathname === '/membership-requests') return [TB, { label: "Demandes d'adhésion" }]

  // ── Membres ──────────────────────────────────────────────────────────────
  if (pathname === '/memberships/add') return [TB, MEMBERS, { label: 'Nouveau membre' }]
  if (pathname === '/memberships/anniversaires') return [TB, MEMBERS, { label: 'Anniversaires' }]
  if (/^\/memberships\/update\/[^/]+$/.test(pathname)) {
    return [TB, MEMBERS, { label: 'Mise à jour' }]
  }
  if (/^\/memberships\/[^/]+\/subscriptions$/.test(pathname)) {
    const id = pathname.split('/')[2]
    return [TB, MEMBERS, { label: 'Détails', href: `/memberships/${id}` }, { label: 'Abonnements' }]
  }
  if (/^\/memberships\/[^/]+\/documents$/.test(pathname)) {
    const id = pathname.split('/')[2]
    return [TB, MEMBERS, { label: 'Détails', href: `/memberships/${id}` }, { label: 'Documents' }]
  }
  if (/^\/memberships\/[^/]+\/filleuls$/.test(pathname)) {
    const id = pathname.split('/')[2]
    return [TB, MEMBERS, { label: 'Détails', href: `/memberships/${id}` }, { label: 'Filleuls' }]
  }
  if (/^\/memberships\/[^/]+\/remunerations$/.test(pathname)) {
    const id = pathname.split('/')[2]
    return [TB, MEMBERS, { label: 'Détails', href: `/memberships/${id}` }, { label: 'Rémunérations' }]
  }
  if (/^\/memberships\/[^/]+$/.test(pathname)) {
    return [TB, MEMBERS, { label: 'Détails' }]
  }
  if (pathname === '/memberships') return [TB, { label: 'Membres' }]

  // ── Administration ───────────────────────────────────────────────────────
  if (/^\/admin\/agents-recouvrement\/[^/]+$/.test(pathname)) {
    return [TB, ADMINS, AGENTS, { label: 'Détails' }]
  }
  if (pathname === '/admin/agents-recouvrement') return [TB, ADMINS, { label: 'Agents de recouvrement' }]
  if (pathname === '/admin/relances') return [TB, ADMINS, { label: 'Journal des relances' }]
  if (pathname === '/admin/journalisation') return [TB, ADMINS, { label: 'Journalisation' }]
  if (pathname === '/admin') return [TB, { label: 'Administrateurs' }]

  // ── Caisse spéciale ──────────────────────────────────────────────────────
  if (pathname === '/caisse-speciale/demandes/nouvelle') {
    return [TB, CS, { label: 'Demandes', href: '/caisse-speciale/demandes' }, { label: 'Nouvelle demande' }]
  }
  if (/^\/caisse-speciale\/demandes\/[^/]+\/edit$/.test(pathname)) {
    const id = pathname.split('/')[3]
    return [TB, CS,
      { label: 'Demandes', href: '/caisse-speciale/demandes' },
      { label: 'Détails', href: `/caisse-speciale/demandes/${id}` },
      { label: 'Modifier' },
    ]
  }
  if (/^\/caisse-speciale\/demandes\/[^/]+$/.test(pathname)) {
    return [TB, CS, { label: 'Demandes', href: '/caisse-speciale/demandes' }, { label: 'Détails' }]
  }
  if (pathname === '/caisse-speciale/demandes') return [TB, CS, { label: 'Demandes' }]

  if (pathname === '/caisse-speciale/contrats/nouveau') {
    return [TB, CS, CS_CONTRATS, { label: 'Nouveau contrat' }]
  }
  if (/^\/caisse-speciale\/contrats\/[^/]+\/(versements|remboursements)$/.test(pathname)) {
    const [, , , contractId, sub] = pathname.split('/')
    return [TB, CS, CS_CONTRATS,
      { label: 'Détails', href: `/caisse-speciale/contrats/${contractId}` },
      { label: sub === 'versements' ? 'Versements' : 'Remboursements' },
    ]
  }
  if (/^\/caisse-speciale\/contrats\/[^/]+$/.test(pathname)) {
    return [TB, CS, CS_CONTRATS, { label: 'Détails' }]
  }
  if (pathname === '/caisse-speciale/create') return [TB, CS, { label: 'Créer' }]
  if (pathname === '/caisse-speciale/simulation') return [TB, CS, { label: 'Simulation' }]
  if (pathname === '/caisse-speciale/settings') return [TB, CS, { label: 'Paramètres' }]
  if (pathname === '/caisse-speciale') return [TB, CS, { label: 'Contrats' }]

  // ── Caisse imprévue ──────────────────────────────────────────────────────
  if (pathname === '/caisse-imprevue/demandes/add') {
    return [TB, CI, { label: 'Demandes', href: '/caisse-imprevue/demandes' }, { label: 'Créer une demande' }]
  }
  if (/^\/caisse-imprevue\/demandes\/[^/]+\/edit$/.test(pathname)) {
    const id = pathname.split('/')[3]
    return [TB, CI,
      { label: 'Demandes', href: '/caisse-imprevue/demandes' },
      { label: 'Détails', href: `/caisse-imprevue/demandes/${id}` },
      { label: 'Modifier' },
    ]
  }
  if (/^\/caisse-imprevue\/demandes\/[^/]+$/.test(pathname)) {
    return [TB, CI, { label: 'Demandes', href: '/caisse-imprevue/demandes' }, { label: 'Détails' }]
  }
  if (pathname === '/caisse-imprevue/demandes') return [TB, CI, { label: 'Demandes' }]

  if (/^\/caisse-imprevue\/contrats\/[^/]+\/(versements|aides|remboursements)$/.test(pathname)) {
    const [, , , contractId, sub] = pathname.split('/')
    const subLabel = sub === 'versements' ? 'Versements' : sub === 'aides' ? 'Aides' : 'Remboursements'
    return [TB, CI, CI_CONTRATS,
      { label: 'Détails', href: `/caisse-imprevue/contrats/${contractId}` },
      { label: subLabel },
    ]
  }
  if (/^\/caisse-imprevue\/contrats\/[^/]+$/.test(pathname)) {
    return [TB, CI, CI_CONTRATS, { label: 'Détails' }]
  }
  if (pathname === '/caisse-imprevue/create') return [TB, CI, { label: 'Créer' }]
  if (pathname === '/caisse-imprevue/settings') return [TB, CI, { label: 'Paramètres' }]
  if (pathname === '/caisse-imprevue') return [TB, CI, { label: 'Contrats' }]

  // ── Crédit spéciale ──────────────────────────────────────────────────────
  if (pathname === '/credit-speciale/demandes/add') {
    return [TB, CREDIT_SP, { label: 'Demandes', href: '/credit-speciale/demandes' }, { label: 'Créer une demande' }]
  }
  if (/^\/credit-speciale\/demandes\/[^/]+$/.test(pathname)) {
    return [TB, CREDIT_SP, { label: 'Demandes', href: '/credit-speciale/demandes' }, { label: 'Détails' }]
  }
  if (/^\/credit-speciale\/contrats\/[^/]+$/.test(pathname)) {
    return [TB, CREDIT_SP, { label: 'Contrats', href: '/credit-speciale/contrats' }, { label: 'Détails' }]
  }
  if (pathname === '/credit-speciale/demandes') return [TB, CREDIT_SP, { label: 'Demandes' }]
  if (pathname === '/credit-speciale/contrats') return [TB, CREDIT_SP, { label: 'Contrats' }]
  if (pathname === '/credit-speciale/simulations') return [TB, CREDIT_SP, { label: 'Simulations' }]

  // ── Crédit fixe ──────────────────────────────────────────────────────────
  if (/^\/credit-fixe\/demandes\/[^/]+$/.test(pathname)) {
    return [TB, CREDIT_FX, { label: 'Demandes', href: '/credit-fixe/demandes' }, { label: 'Détails' }]
  }
  if (/^\/credit-fixe\/contrats\/[^/]+$/.test(pathname)) {
    return [TB, CREDIT_FX, { label: 'Contrats', href: '/credit-fixe/contrats' }, { label: 'Détails' }]
  }
  if (pathname === '/credit-fixe/demandes') return [TB, CREDIT_FX, { label: 'Demandes' }]
  if (pathname === '/credit-fixe/contrats') return [TB, CREDIT_FX, { label: 'Contrats' }]
  if (pathname === '/credit-fixe/simulation') return [TB, CREDIT_FX, { label: 'Simulation' }]

  // ── Caisse aide ──────────────────────────────────────────────────────────
  if (/^\/credit-aide\/demandes\/[^/]+$/.test(pathname)) {
    return [TB, CREDIT_AD, { label: 'Demandes', href: '/credit-aide/demandes' }, { label: 'Détails' }]
  }
  if (/^\/credit-aide\/contrats\/[^/]+$/.test(pathname)) {
    return [TB, CREDIT_AD, { label: 'Contrats', href: '/credit-aide/contrats' }, { label: 'Détails' }]
  }
  if (pathname === '/credit-aide/demandes') return [TB, CREDIT_AD, { label: 'Demandes' }]
  if (pathname === '/credit-aide/contrats') return [TB, CREDIT_AD, { label: 'Contrats' }]
  if (pathname === '/credit-aide/simulation') return [TB, CREDIT_AD, { label: 'Simulation' }]

  // ── Placements ───────────────────────────────────────────────────────────
  if (pathname === '/placements/demandes/add') {
    return [TB, PLACEMENTS, { label: 'Demandes', href: '/placements/demandes' }, { label: 'Nouveau placement' }]
  }
  if (/^\/placements\/demandes\/[^/]+$/.test(pathname)) {
    return [TB, PLACEMENTS, { label: 'Demandes', href: '/placements/demandes' }, { label: 'Détails' }]
  }
  if (pathname === '/placements/demandes') return [TB, PLACEMENTS, { label: 'Demandes' }]
  if (/^\/placements\/[^/]+$/.test(pathname)) {
    return [TB, PLACEMENTS, { label: 'Détails' }]
  }
  if (pathname === '/placements') return [TB, { label: 'Placements' }]

  // ── Événements ───────────────────────────────────────────────────────────
  if (pathname === '/events/nouveau') return [TB, EVENTS, { label: 'Nouvel événement' }]
  if (/^\/events\/[^/]+\/edit$/.test(pathname)) {
    const id = pathname.split('/')[2]
    return [TB, EVENTS, { label: 'Détails', href: `/events/${id}` }, { label: 'Modifier' }]
  }
  if (/^\/events\/[^/]+$/.test(pathname)) {
    return [TB, EVENTS, { label: 'Détails' }]
  }
  if (pathname === '/events') return [TB, { label: 'Événements' }]

  // ── Bienfaiteur ──────────────────────────────────────────────────────────
  if (pathname === '/bienfaiteur/create') return [TB, CHARITES, { label: 'Créer' }]
  if (/^\/bienfaiteur\/[^/]+\/modify$/.test(pathname)) {
    const id = pathname.split('/')[2]
    return [TB, CHARITES, { label: 'Détails', href: `/bienfaiteur/${id}` }, { label: 'Modifier' }]
  }
  if (/^\/bienfaiteur\/[^/]+$/.test(pathname)) {
    return [TB, CHARITES, { label: 'Détails' }]
  }
  if (pathname === '/bienfaiteur') return [TB, { label: 'Charités' }]

  // ── Véhicules ────────────────────────────────────────────────────────────
  if (pathname === '/vehicules/prospection') return [TB, ASSURANCES, { label: 'Prospection' }]
  if (/^\/vehicules\/[^/]+\/edit$/.test(pathname)) {
    const id = pathname.split('/')[2]
    return [TB, ASSURANCES, { label: 'Détails', href: `/vehicules/${id}` }, { label: 'Modifier' }]
  }
  if (/^\/vehicules\/[^/]+$/.test(pathname)) {
    return [TB, ASSURANCES, { label: 'Détails' }]
  }
  if (pathname === '/vehicules') return [TB, { label: 'Assurances et prospections' }]

  // ── Historique ───────────────────────────────────────────────────────────
  if (/^\/payments-history\/[^/]+$/.test(pathname)) {
    return [TB, PAYMENTS_HISTORY, { label: 'Détails' }]
  }
  if (pathname === '/payments-history') return [TB, { label: 'Historique des paiements' }]
  if (pathname === '/bilans-financiers') return [TB, { label: 'Bilans financiers' }]
  if (pathname === '/aide') return [TB, { label: 'Centre d’aide' }]
  if (pathname === '/rapports-activite') return [TB, { label: 'Rapports d’activité' }]

  if (/^\/contracts-history\/[^/]+$/.test(pathname)) {
    return [TB, CONTRACTS_HISTORY, { label: 'Détails' }]
  }
  if (pathname === '/contracts-history') return [TB, { label: 'Historique des contrats' }]

  // ── Groupes ──────────────────────────────────────────────────────────────
  if (/^\/groups\/[^/]+$/.test(pathname)) {
    return [TB, { label: 'Groupes', href: '/groups' }, { label: 'Détails' }]
  }
  if (pathname === '/groups') return [TB, { label: 'Groupes' }]

  // ── Pages simples ────────────────────────────────────────────────────────
  if (pathname === '/calendrier') return [TB, { label: 'Calendrier' }]
  if (pathname === '/companies') return [TB, { label: 'Entreprises' }]
  if (pathname === '/geographie') return [TB, { label: 'Géographie' }]
  if (pathname === '/jobs') return [TB, { label: 'Métiers' }]
  if (pathname === '/metiers') return [TB, { label: 'Métiers' }]
  if (pathname === '/settings') return [TB, { label: 'Paramètres' }]
  if (pathname === '/boutiques') return [TB, { label: 'Boutiques' }]
  if (pathname === '/statuts') return [TB, { label: "Documents de l'association" }]
  if (pathname === '/parametres-messages') return [TB, { label: 'Modèles de messages' }]
  if (pathname === '/reinitialisation') return [TB, { label: 'Réinitialisation de la base' }]
  if (pathname === '/import-membres') return [TB, { label: 'Import membres' }]
  if (pathname === '/import-caisse-imprevue') return [TB, { label: 'Import Caisse Imprévue' }]
  if (pathname === '/import-caisse-speciale') return [TB, { label: 'Import Caisse Spéciale' }]

  // ── Fallback : reconstruction naïve à partir du pathname ────────────────
  const segments = pathname.split('/').filter(Boolean)
  if (segments.length === 0) return []
  const fallback: BreadcrumbSegment[] = [TB]
  let acc = ''
  segments.forEach((s, i) => {
    if (i === 0 && s === 'dashboard') return
    acc += `/${s}`
    const label = s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, ' ')
    const isLast = i === segments.length - 1
    fallback.push(isLast ? { label } : { label, href: acc })
  })
  return fallback
}
