'use client'

import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Ban, CalendarClock, CalendarX, Heart, Star, UserCheck, UserMinus, Users, X } from 'lucide-react'
import type {
  MembersSituation,
  MembersTabCounts,
  MembersTypeTab,
} from '../../services/MembershipsListService'

interface MembershipsListTabsProps {
  activeTab: MembersTypeTab
  onTabChange: (tab: MembersTypeTab) => void
  situation: MembersSituation
  onSituationChange: (situation: MembersSituation) => void
  /** Nombres par onglet et par pastille ; absents tant que les membres ne sont pas chargés. */
  counts?: MembersTabCounts
  /** Nombre de membres affichés par la liste, pour la phrase récapitulative. */
  resultCount?: number
}

type Icon = React.ComponentType<{ className?: string }>

const TYPE_TABS: Array<{ value: MembersTypeTab; label: string; icon: Icon; hint: string }> = [
  { value: 'all', label: 'Tous', icon: Users, hint: 'Tous les types de membre.' },
  { value: 'adherents', label: 'Adhérents', icon: UserCheck, hint: 'Membres de type adhérent.' },
  { value: 'bienfaiteurs', label: 'Bienfaiteurs', icon: Heart, hint: 'Membres de type bienfaiteur.' },
  { value: 'sympathisants', label: 'Sympathisants', icon: Users, hint: 'Membres de type sympathisant.' },
]

const SITUATIONS: Array<{ value: MembersSituation; label: string; icon: Icon; hint: string }> = [
  { value: 'abonnement-valide', label: 'Abonnement valide', icon: UserCheck, hint: 'Abonnement en cours, y compris ceux qui expirent bientôt.' },
  {
    value: 'expire-bientot',
    label: 'Expire bientôt',
    icon: CalendarClock,
    hint: 'Abonnement encore valide qui se termine dans les 30 jours : à relancer pour le renouvellement.',
  },
  { value: 'abonnement-expire', label: 'Abonnement expiré', icon: CalendarX, hint: 'A eu un abonnement, aujourd’hui terminé : à renouveler.' },
  { value: 'sans-abonnement', label: 'Sans abonnement', icon: UserMinus, hint: 'N’a jamais eu d’abonnement.' },
  {
    value: 'avec-etoiles',
    label: 'Avec étoiles',
    icon: Star,
    hint: 'Au moins une étoile de charité en cours (une étoile dure six ans), les plus étoilés d’abord.',
  },
  { value: 'desactives', label: 'Désactivés', icon: Ban, hint: 'Comptes désactivés par un administrateur.' },
]

const formatCount = (value: number) => value.toLocaleString('fr-FR')

const TYPE_PHRASES: Record<MembersTypeTab, string> = {
  all: 'tous les membres',
  adherents: 'les adhérents',
  bienfaiteurs: 'les bienfaiteurs',
  sympathisants: 'les sympathisants',
}

const SITUATION_PHRASES: Record<MembersSituation, string> = {
  all: '',
  'abonnement-valide': 'qui ont un abonnement valide',
  'expire-bientot': 'dont l’abonnement se termine dans les 30 jours',
  'abonnement-expire': 'dont l’abonnement est expiré',
  'sans-abonnement': 'qui n’ont jamais eu d’abonnement',
  'avec-etoiles': 'qui ont au moins une étoile',
  desactives: 'dont le compte est désactivé',
}

/** « Vous voyez les bienfaiteurs dont l'abonnement est expiré » : ce que la liste affiche, en clair. */
export function membersSelectionSentence(type: MembersTypeTab, situation: MembersSituation): string {
  return ['Vous voyez', TYPE_PHRASES[type], SITUATION_PHRASES[situation]].filter(Boolean).join(' ')
}

/**
 * Filtres rattachés à la liste : le type de membre en onglets classeur (comme
 * les autres sections) et, en dessous, les autres listes en pastilles. Un seul
 * choix est actif à la fois : choisir une pastille désélectionne l'onglet, choisir
 * un onglet éteint la pastille. Une phrase dit en clair ce que la liste affiche.
 */
export function MembershipsListTabs({ activeTab, onTabChange, situation, onSituationChange, counts, resultCount }: MembershipsListTabsProps) {
  const filtered = activeTab !== 'all' || situation !== 'all'
  // Un seul choix à la fois : une pastille active désélectionne les onglets.
  const shownTab = situation === 'all' ? activeTab : ''
  const chooseTab = (tab: MembersTypeTab) => {
    if (situation !== 'all') onSituationChange('all')
    onTabChange(tab)
  }
  const chooseSituation = (value: MembersSituation) => {
    if (value !== 'all' && activeTab !== 'all') onTabChange('all')
    onSituationChange(value)
  }
  const typeCount = (tab: MembersTypeTab) => counts?.types[tab]
  const situationCount = (value: MembersSituation) =>
    !counts || (value === 'avec-etoiles' && !counts.starsKnown) ? undefined : counts.situations[value]

  return (
    <div className="space-y-3" data-testid="memberships-list-tabs">
      <Tabs value={shownTab} onValueChange={(value) => chooseTab(value as MembersTypeTab)}>
        {/* Mobile/Tablet : pastilles défilantes */}
        <div className="lg:hidden">
          <div className="flex gap-2 overflow-x-auto no-scrollbar py-2 px-1 touch-pan-x">
            {TYPE_TABS.map((tab) => {
              const Icon = tab.icon
              const isActive = shownTab === tab.value
              const count = typeCount(tab.value)
              return (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => chooseTab(tab.value)}
                  title={tab.hint}
                  className={`shrink-0 inline-flex items-center gap-2 px-4 py-2.5 rounded-full border-2 font-semibold text-sm whitespace-nowrap transition-all duration-200 ${
                    isActive
                      ? 'bg-[#234D65] text-white border-[#234D65] shadow-lg shadow-[#234D65]/20'
                      : 'bg-gray-100 text-gray-700 border-gray-200 hover:bg-gray-200'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{tab.label}</span>
                  {count !== undefined && (
                    <span
                      className={`ml-1 px-2 py-0.5 rounded-full text-xs font-bold min-w-[24px] text-center ${
                        isActive ? 'bg-white/25 text-white' : 'bg-white text-gray-700'
                      }`}
                    >
                      {formatCount(count)}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>

        {/* Desktop : onglets classeur, comme les autres sections */}
        <div className="hidden lg:block border-b border-gray-200">
          <TabsList className="relative flex w-full flex-wrap bg-transparent p-0 h-auto gap-1">
            {TYPE_TABS.map((tab) => {
              const Icon = tab.icon
              const count = typeCount(tab.value)
              return (
                <TabsTrigger
                  key={tab.value}
                  value={tab.value}
                  data-testid={`memberships-list-tab-${tab.value}`}
                  title={tab.hint}
                  className="group shrink-0 min-w-[110px] px-4 py-2.5 text-sm rounded-t-lg rounded-b-none border-x border-t border-gray-200 bg-gray-50/70 font-semibold text-gray-600 transition-all data-[state=active]:z-10 data-[state=active]:bg-white data-[state=active]:text-[#234D65] data-[state=active]:border-[#234D65] data-[state=active]:shadow-none hover:bg-gray-100 hover:text-[#234D65]"
                >
                  <span className="flex items-center gap-2">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="whitespace-nowrap">{tab.label}</span>
                    {count !== undefined && (
                      <span className="ml-1 min-w-[24px] px-2 py-0.5 text-center text-xs font-semibold rounded-full bg-gray-200/80 text-gray-700 group-data-[state=active]:bg-[#234D65]/10 group-data-[state=active]:text-[#234D65] shrink-0">
                        {formatCount(count)}
                      </span>
                    )}
                  </span>
                </TabsTrigger>
              )
            })}
          </TabsList>
        </div>
      </Tabs>

      {/* Autres listes : un clic ouvre la liste (et désélectionne l'onglet), un second clic revient à « Tous » */}
      <div className="flex items-center gap-3" role="group" aria-label="Autres listes">
        <span className="hidden shrink-0 text-sm font-medium text-gray-500 lg:inline">Autres listes :</span>
        <div className="flex flex-1 gap-2 overflow-x-auto no-scrollbar px-1 py-0.5 touch-pan-x lg:flex-wrap lg:overflow-visible lg:px-0">
          {SITUATIONS.map((item) => {
            const Icon = item.icon
            const isActive = situation === item.value
            const count = situationCount(item.value)
            return (
              <button
                key={item.value}
                type="button"
                aria-pressed={isActive}
                data-testid={`memberships-list-situation-${item.value}`}
                onClick={() => chooseSituation(isActive ? 'all' : item.value)}
                title={isActive ? `${item.hint} Cliquer à nouveau pour revenir à tous les membres.` : item.hint}
                className={`shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                  isActive
                    ? 'border-[#234D65] bg-[#234D65] text-white'
                    : 'border-gray-200 bg-white text-gray-600 hover:border-[#234D65]/40 hover:text-[#234D65]'
                }`}
              >
                {isActive ? <X className="h-3.5 w-3.5 shrink-0" /> : <Icon className="h-3.5 w-3.5 shrink-0" />}
                <span>{item.label}</span>
                {count !== undefined && (
                  <span
                    className={`ml-0.5 min-w-[20px] rounded-full px-1.5 py-px text-center text-[11px] font-bold ${
                      isActive ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-700'
                    }`}
                  >
                    {formatCount(count)}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* Ce que la liste affiche, en une phrase */}
      <div
        className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700"
        data-testid="memberships-list-selection"
        aria-live="polite"
      >
        <span>
          {membersSelectionSentence(activeTab, situation)}
          {resultCount !== undefined && (
            <>
              {' : '}
              <span className="font-semibold text-gray-900">
                {formatCount(resultCount)} membre{resultCount > 1 ? 's' : ''}
              </span>
            </>
          )}
          .
        </span>
        {filtered && (
          <button
            type="button"
            onClick={() => {
              onTabChange('all')
              onSituationChange('all')
            }}
            className="inline-flex items-center gap-1 text-sm font-medium text-[#234D65] hover:underline"
          >
            <X className="h-3.5 w-3.5" /> Tout afficher
          </button>
        )}
      </div>
    </div>
  )
}
