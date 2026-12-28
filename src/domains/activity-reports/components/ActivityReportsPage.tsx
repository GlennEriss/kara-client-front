'use client'

import { gabonDateISO } from '@/utils/gabon-date'
import { useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { AlertTriangle, CalendarRange, ChevronDown, ChevronUp, Clock, Download, Lightbulb, Loader2, NotebookPen, Pencil, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { FilterBar } from '@/components/ui/filter-bar'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ListPagination } from '@/components/ui/list-pagination'
import { PageHero } from '@/components/ui/page-hero'
import { SearchInput } from '@/components/ui/search-input'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/domains/auth/hooks/useAuth'
import { useMyAccess } from '@/hooks/useMyAccess'
import { useActivityReports } from '../hooks'
import {
  ACTIVITY_REPORT_PERIOD_LABELS,
  ACTIVITY_REPORT_PERIODS,
  ACTIVITY_REPORT_SECTIONS,
  activityReportAuthors,
  activityReportPeriodLabel,
  filledActivityReportSections,
  filterActivityReports,
  isActivityReportEditable,
  type ActivityReport,
  type ActivityReportFilters,
} from '../model'
import { ActivityReportDialog } from './ActivityReportDialog'
import { downloadActivityReportsPdf } from '../pdf'

const PAGE_SIZE = 20

const frenchDate = (value: string) => {
  const [year, month, day] = value.split('-')
  return day ? `${day}/${month}/${year}` : value
}

async function exportReports(reports: ActivityReport[], subtitle: string, fileName: string) {
  try {
    await downloadActivityReportsPdf(reports, { subtitle, fileName })
  } catch (error) {
    console.error('Export PDF des rapports impossible', error)
    toast.error('Le PDF n’a pas pu être généré.')
  }
}

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || '?'

const BADGE = 'gap-1.5 border-gray-200 bg-gray-50 px-2 py-0.5 text-[11px] font-medium'
const ACTION = 'h-9 flex-1 border-gray-200 text-xs text-gray-600 hover:border-[#234D65] hover:text-[#234D65]'

function ReportCard({ report, showAuthor, canEdit, onEdit }: { report: ActivityReport; showAuthor: boolean; canEdit: boolean; onEdit: () => void }) {
  const [expanded, setExpanded] = useState(false)
  const filled = filledActivityReportSections(report)
  const long = filled.some((section) => (report.sections[section.key] ?? '').length > 280) || filled.length > 2
  const shown = expanded ? filled : filled.slice(0, 2)
  const periodLabel = activityReportPeriodLabel(report.periodType, report.periodStart, report.periodEnd)
  return (
    <Card
      data-testid="activity-report"
      className="group rounded-2xl border border-gray-100 bg-white shadow-sm transition-all duration-200 hover:border-gray-200 hover:shadow-md"
    >
      <CardContent className="flex flex-col gap-4 p-4 md:p-5">
        <div className="flex min-w-0 items-center gap-3">
          {showAuthor ? (
            <Avatar className="size-9 shrink-0 rounded-xl">
              <AvatarFallback className="rounded-xl bg-[#234D65] text-[11px] font-semibold text-white">
                {initialsOf(report.authorName)}
              </AvatarFallback>
            </Avatar>
          ) : (
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#234D65]">
              <NotebookPen className="h-4 w-4 text-white" />
            </div>
          )}
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-gray-900" title={periodLabel}>
              {periodLabel}
            </h3>
            <p className="truncate text-xs text-gray-500">
              {showAuthor && <span className="font-medium text-gray-700">{report.authorName} · </span>}
              Écrit le {frenchDate(report.writtenOn)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className={`${BADGE} text-[#234D65]`}>
            <CalendarRange className="h-3 w-3" />
            {ACTIVITY_REPORT_PERIOD_LABELS[report.periodType]}
          </Badge>
          {report.sections.difficulties && (
            <Badge variant="outline" className={`${BADGE} border-amber-200 bg-amber-50 text-amber-800`}>
              <AlertTriangle className="h-3 w-3" /> Difficultés
            </Badge>
          )}
          {report.sections.recommendations && (
            <Badge variant="outline" className={`${BADGE} border-emerald-200 bg-emerald-50 text-emerald-800`}>
              <Lightbulb className="h-3 w-3" /> Recommandations
            </Badge>
          )}
          {report.legacy && (
            <Badge variant="outline" className={`${BADGE} text-gray-600`}>
              Ancien rapport du jour
            </Badge>
          )}
          {canEdit && (
            <Badge variant="outline" className={`${BADGE} border-sky-200 bg-sky-50 text-sky-800`}>
              <Clock className="h-3 w-3" /> Modifiable jusqu’à minuit
            </Badge>
          )}
        </div>

        <div className="space-y-2">
          {shown.map((section) => (
            <section key={section.key} className="space-y-1 rounded-xl bg-gray-50 p-3">
              <h4 className="text-[11px] font-semibold uppercase tracking-wide text-[#234D65]">{section.label}</h4>
              <p className={`whitespace-pre-wrap text-sm text-gray-700 ${expanded ? '' : 'line-clamp-4'}`}>{report.sections[section.key]}</p>
            </section>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5 border-t border-gray-100 pt-3">
          {long && (
            <Button variant="outline" className={ACTION} onClick={() => setExpanded((value) => !value)}>
              {expanded ? <ChevronUp className="mr-1 h-3.5 w-3.5" /> : <ChevronDown className="mr-1 h-3.5 w-3.5" />}
              {expanded ? 'Réduire' : `Lire tout (${filled.length} rubrique${filled.length > 1 ? 's' : ''})`}
            </Button>
          )}
          <Button
            variant="outline"
            className={ACTION}
            aria-label="Télécharger ce rapport en PDF"
            onClick={() => void exportReports([report], periodLabel, `rapport-activite-${report.periodType}-${report.periodStart}.pdf`)}
          >
            <Download className="mr-1 h-3.5 w-3.5" /> PDF
          </Button>
          {canEdit && (
            <Button variant="outline" className={ACTION} onClick={onEdit}>
              <Pencil className="mr-1 h-3.5 w-3.5" /> Corriger
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

/**
 * Section « Rapports d'activité » : chaque admin résume sa journée, sa semaine
 * ou son mois ; le super administrateur lit et filtre les rapports de tous.
 */
export function ActivityReportsPage() {
  const { user } = useAuth()
  const { isSuperAdmin } = useMyAccess()
  const router = useRouter()
  const searchParams = useSearchParams()
  const focusId = searchParams.get('rapport') ?? ''
  const { data: reports = [], isLoading, isError, refetch, isFetching } = useActivityReports()
  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState<Omit<ActivityReportFilters, 'search'>>({})
  const [page, setPage] = useState(1)
  const [dialog, setDialog] = useState<{ report: ActivityReport | null } | null>(null)
  const [exporting, setExporting] = useState(false)

  const myReports = useMemo(() => reports.filter((report) => report.authorId === user?.uid), [reports, user?.uid])
  const authors = useMemo(() => activityReportAuthors(reports), [reports])
  const filtered = useMemo(
    () => (focusId ? reports.filter((report) => report.id === focusId) : filterActivityReports(reports, { ...filters, search })),
    [reports, filters, search, focusId],
  )
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const shown = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const withRecommendations = filtered.filter((report) => report.sections.recommendations).length
  const withDifficulties = filtered.filter((report) => report.sections.difficulties).length

  const updateFilter = (key: string, value: unknown) => {
    setPage(1)
    setFilters((current) => ({ ...current, [key]: typeof value === 'string' && value ? value : undefined }))
  }
  const hasFilters = !!search || Object.values(filters).some(Boolean)

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <PageHero
        title="Rapports d’activité"
        subtitle={
          isSuperAdmin
            ? 'Les résumés de travail de toute l’équipe : journées, semaines et mois.'
            : 'Résumez votre journée, votre semaine ou votre mois de travail.'
        }
        icon={NotebookPen}
        action={
          <Button onClick={() => setDialog({ report: null })} disabled={!user?.uid}>
            <NotebookPen className="mr-2 h-4 w-4" /> Rédiger un rapport
          </Button>
        }
      />

      {focusId && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-slate-50 px-4 py-3 text-sm">
          <span>Rapport ouvert depuis une notification.</span>
          <Button size="sm" variant="outline" onClick={() => router.replace('/rapports-activite')}>
            Voir tous les rapports
          </Button>
        </div>
      )}

      {!focusId && (
        <Card>
          <CardContent className="space-y-4 p-4">
            <SearchInput
              value={search}
              onChange={(value) => {
                setSearch(value)
                setPage(1)
              }}
              placeholder="Rechercher dans les rapports (auteur, mots du texte, période…)"
            />
            <FilterBar
              variant="compact"
              values={filters}
              onChange={updateFilter}
              onReset={() => {
                setFilters({})
                setSearch('')
                setPage(1)
              }}
              filters={[
                {
                  key: 'periodType',
                  label: 'Période',
                  type: 'select',
                  placeholder: 'Toutes les périodes',
                  options: ACTIVITY_REPORT_PERIODS.map((value) => ({ value, label: ACTIVITY_REPORT_PERIOD_LABELS[value] })),
                },
                ...(isSuperAdmin
                  ? [{
                      key: 'authorId',
                      label: 'Auteur',
                      type: 'select' as const,
                      placeholder: 'Tous les auteurs',
                      options: authors.map((author) => ({ value: author.id, label: author.name })),
                    }]
                  : []),
                {
                  key: 'section',
                  label: 'Rubrique remplie',
                  type: 'select',
                  placeholder: 'Toutes les rubriques',
                  options: ACTIVITY_REPORT_SECTIONS.filter((section) => !section.required).map((section) => ({ value: section.key, label: section.label })),
                },
              ]}
            />
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <Label htmlFor="activity-reports-from" className="text-xs">Du</Label>
                <Input id="activity-reports-from" type="date" value={filters.from ?? ''} onChange={(event) => updateFilter('from', event.target.value)} className="h-9 w-44" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="activity-reports-to" className="text-xs">Au</Label>
                <Input id="activity-reports-to" type="date" value={filters.to ?? ''} onChange={(event) => updateFilter('to', event.target.value)} className="h-9 w-44" />
              </div>
              <Button variant="ghost" size="sm" onClick={() => void refetch()} disabled={isFetching}>
                <RefreshCw className={`mr-1.5 h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} /> Actualiser
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-36 w-full" />)}
        </div>
      ) : isError ? (
        <EmptyState
          title="Impossible de charger les rapports"
          description="Vérifiez la connexion puis réessayez."
          action={<Button onClick={() => void refetch()}>Réessayer</Button>}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <CalendarRange className="h-4 w-4" />
              <span>
                {filtered.length} rapport{filtered.length > 1 ? 's' : ''}
                {withRecommendations ? ` · ${withRecommendations} avec recommandations` : ''}
                {withDifficulties ? ` · ${withDifficulties} avec difficultés` : ''}
              </span>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={!filtered.length || exporting}
              onClick={async () => {
                setExporting(true)
                await exportReports(
                  filtered,
                  hasFilters ? 'Sélection filtrée' : 'Tous les rapports',
                  `rapports-activite-${gabonDateISO()}.pdf`,
                )
                setExporting(false)
              }}
            >
              {exporting ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
              Exporter la sélection (PDF)
            </Button>
          </div>
          {shown.length ? (
            <div className="space-y-3">
              {shown.map((report) => (
                <ReportCard
                  key={report.id}
                  report={report}
                  showAuthor={isSuperAdmin}
                  canEdit={report.authorId === user?.uid && isActivityReportEditable(report)}
                  onEdit={() => setDialog({ report })}
                />
              ))}
            </div>
          ) : (
            <EmptyState
              icon={NotebookPen}
              title={hasFilters ? 'Aucun rapport ne correspond' : 'Aucun rapport pour l’instant'}
              description={hasFilters ? 'Modifiez la recherche ou les filtres.' : 'Rédigez votre premier rapport pour résumer votre travail.'}
            />
          )}
          {totalPages > 1 && (
            <ListPagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPrev={() => setPage(currentPage - 1)}
              onNext={() => setPage(currentPage + 1)}
              prevDisabled={currentPage <= 1}
              nextDisabled={currentPage >= totalPages}
            />
          )}
        </>
      )}

      {dialog && user?.uid && (
        <ActivityReportDialog
          key={dialog.report?.id ?? 'new'}
          open
          onOpenChange={(open) => !open && setDialog(null)}
          authorId={user.uid}
          myReports={myReports}
          report={dialog.report}
        />
      )}
    </div>
  )
}
