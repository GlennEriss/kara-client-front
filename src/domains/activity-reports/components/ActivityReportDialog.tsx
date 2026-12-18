'use client'

import { useMemo, useState, type FormEvent } from 'react'
import { Loader2, NotebookPen } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ModalBody, ModalContent, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useSaveActivityReport } from '../hooks'
import {
  ACTIVITY_REPORT_LOCKED_MESSAGE,
  ACTIVITY_REPORT_PERIOD_LABELS,
  ACTIVITY_REPORT_PERIODS,
  ACTIVITY_REPORT_SECTION_MAX_LENGTH,
  ACTIVITY_REPORT_SECTIONS,
  activityReportId,
  activityReportPeriod,
  activityReportPeriodLabel,
  activityReportToday,
  isActivityReportEditable,
  isValidDateKey,
  type ActivityReport,
  type ActivityReportPeriod,
  type ActivityReportSectionKey,
} from '../model'

const DATE_LABELS: Record<ActivityReportPeriod, string> = {
  day: 'Jour concerné',
  week: 'Un jour de la semaine concernée',
  month: 'Un jour du mois concerné',
}

const emptySections = () =>
  Object.fromEntries(ACTIVITY_REPORT_SECTIONS.map((section) => [section.key, ''])) as Record<ActivityReportSectionKey, string>

interface ActivityReportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  authorId: string
  /** Rapports du compte connecté, pour retrouver celui de la période choisie. */
  myReports: ActivityReport[]
  /** Rapport à corriger : sa période ne change pas. */
  report?: ActivityReport | null
}

/**
 * Rédaction d'un rapport d'activité, rubrique par rubrique. Choisir une
 * période qui a déjà un rapport le reprend pour le corriger (le jour même).
 */
export function ActivityReportDialog({ open, onOpenChange, authorId, myReports, report }: ActivityReportDialogProps) {
  const today = activityReportToday()
  const [periodType, setPeriodType] = useState<ActivityReportPeriod>(report?.periodType ?? 'day')
  const [date, setDate] = useState(report?.periodStart ?? today)
  const [sections, setSections] = useState<Record<ActivityReportSectionKey, string>>(() => ({
    ...emptySections(),
    ...(report?.sections ?? {}),
  }))
  const [loadedId, setLoadedId] = useState(report?.id ?? '')
  const save = useSaveActivityReport()

  const period = useMemo(() => (isValidDateKey(date) ? activityReportPeriod(periodType, date) : null), [periodType, date])
  const existing = period
    ? myReports.find((item) => !item.legacy && item.id === activityReportId(authorId, periodType, period.start))
    : undefined
  const locked = !!existing && !isActivityReportEditable(existing)
  const future = !!period && period.start > today

  // Une période qui a déjà un rapport : on le reprend une seule fois.
  if (existing && existing.id !== loadedId) {
    setLoadedId(existing.id)
    setSections({ ...emptySections(), ...existing.sections })
  } else if (!existing && loadedId && !report) {
    // Retour sur une période sans rapport : on ne recopie pas l'ancien texte.
    setLoadedId('')
    setSections(emptySections())
  }

  const close = () => {
    if (save.isPending) return
    onOpenChange(false)
  }

  const canSubmit = !save.isPending && !locked && !future && !!period && !!sections.done.trim()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!canSubmit) return
    try {
      const { created } = await save.mutateAsync({ periodType, date, sections })
      toast.success(created ? 'Rapport envoyé.' : 'Rapport corrigé.')
      onOpenChange(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Le rapport n’a pas pu être enregistré.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <ModalContent size="lg">
        <ModalHeader
          icon={NotebookPen}
          title={report ? 'Corriger le rapport' : 'Rédiger un rapport d’activité'}
          description="Résumez votre travail rubrique par rubrique. Le rapport se corrige seulement le jour où il est écrit."
        />
        <ModalBody>
          <form id="activity-report-form" onSubmit={submit} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="activity-report-period">Période</Label>
                <Select value={periodType} onValueChange={(value) => setPeriodType(value as ActivityReportPeriod)} disabled={!!report || save.isPending}>
                  <SelectTrigger id="activity-report-period">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ACTIVITY_REPORT_PERIODS.map((value) => (
                      <SelectItem key={value} value={value}>
                        {ACTIVITY_REPORT_PERIOD_LABELS[value]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="activity-report-date">{DATE_LABELS[periodType]}</Label>
                <Input
                  id="activity-report-date"
                  type="date"
                  value={date}
                  max={today}
                  disabled={!!report || save.isPending}
                  onChange={(event) => setDate(event.target.value)}
                />
              </div>
            </div>

            {period && (
              <div className="rounded-lg bg-slate-50 p-3 text-sm">
                <p className="text-slate-500">Rapport pour</p>
                <p className="font-semibold text-slate-900">{activityReportPeriodLabel(periodType, period.start, period.end)}</p>
              </div>
            )}
            {future && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">Cette période n’a pas encore commencé.</div>
            )}
            {existing && !locked && !report && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                Vous avez déjà un rapport pour cette période : vos modifications le remplaceront.
              </div>
            )}
            {locked && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{ACTIVITY_REPORT_LOCKED_MESSAGE}</div>
            )}

            {ACTIVITY_REPORT_SECTIONS.map((section) => {
              const value = sections[section.key]
              const tooLong = value.length > ACTIVITY_REPORT_SECTION_MAX_LENGTH
              return (
                <div key={section.key} className="space-y-2">
                  <Label htmlFor={`activity-report-${section.key}`}>
                    {section.label}
                    {section.required ? <span className="text-red-600"> *</span> : <span className="font-normal text-gray-500"> (facultatif)</span>}
                  </Label>
                  <Textarea
                    id={`activity-report-${section.key}`}
                    value={value}
                    placeholder={section.hint}
                    rows={section.required ? 5 : 3}
                    disabled={locked || save.isPending}
                    className="resize-y"
                    onChange={(event) => setSections((current) => ({ ...current, [section.key]: event.target.value }))}
                  />
                  <p className={`text-xs ${tooLong ? 'text-red-600' : 'text-gray-500'}`}>
                    {value.length}/{ACTIVITY_REPORT_SECTION_MAX_LENGTH} caractères
                  </p>
                </div>
              )
            })}
          </form>
        </ModalBody>
        <ModalFooter>
          <Button type="button" variant="outline" onClick={close} disabled={save.isPending}>
            Annuler
          </Button>
          <Button
            type="submit"
            form="activity-report-form"
            disabled={!canSubmit}
            className="bg-[#234D65] hover:bg-[#1b3b4d] text-white"
          >
            {save.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Enregistrement…
              </>
            ) : existing ? (
              'Enregistrer les corrections'
            ) : (
              'Envoyer le rapport'
            )}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Dialog>
  )
}
