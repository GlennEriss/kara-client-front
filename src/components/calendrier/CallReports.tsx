'use client'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useCallReports, useMyCallReport, useSaveCallReport } from '@/hooks/useCallReports'
import { CALL_REPORT_MAX_LENGTH, isCallReportEditable, type CallReport } from '@/services/call-logs/callReport'
import { format } from 'date-fns'
import { fr } from 'date-fns/locale'
import { Download, Eye, FileText, Loader2, NotebookPen, Pencil } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { CalendarTablePagination, useCalendarPagination } from './CalendarTablePagination'
import { callReportSentLabel, downloadCallReportsPdf } from './callReportPdf'

const dayLabel = (date: string) => format(new Date(`${date}T12:00:00`), 'EEEE dd MMMM yyyy', { locale: fr })
const shortDay = (date: string) => format(new Date(`${date}T12:00:00`), 'dd/MM/yyyy')

async function exportPdf(reports: CallReport[], period: string, fileName: string) {
  try {
    await downloadCallReportsPdf(reports, { period, fileName })
    toast.success('PDF téléchargé')
  } catch (error) {
    console.error(error)
    toast.error('Impossible de générer le PDF.')
  }
}

/**
 * Bandeau du planning, pour le chargé de relance : rédiger, corriger ou relire
 * son rapport du jour sélectionné. Masqué les jours sans appel ni rapport.
 */
export function MyCallReportBar({ date, todayKey, hasPlans }: { date: string; todayKey: string; hasPlans: boolean }) {
  const isToday = date === todayKey
  const { data: report, isLoading } = useMyCallReport(date, date <= todayKey)
  const [mode, setMode] = useState<'edit' | 'view' | null>(null)

  if (date > todayKey || isLoading) return null
  if (!report && !(isToday && hasPlans)) return null

  const editable = !!report && isToday && isCallReportEditable(report)

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-[#234D65]/15 bg-[#234D65]/[0.04] p-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-2.5">
        <NotebookPen className="mt-0.5 h-5 w-5 shrink-0 text-[#234D65]" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-900">{isToday ? 'Rapport du jour' : `Rapport du ${shortDay(date)}`}</p>
          <p className="text-xs text-gray-600">
            {report
              ? `${callReportSentLabel(report)}${editable ? ' · modifiable jusqu’à minuit' : ''}`
              : 'Résumez votre journée d’appels pour le super administrateur.'}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 gap-2">
        {report && (
          <Button size="sm" variant="outline" onClick={() => setMode('view')}>
            <Eye className="h-3.5 w-3.5" /> Voir
          </Button>
        )}
        {(!report || editable) && (
          <Button size="sm" onClick={() => setMode('edit')}>
            {report ? <Pencil className="h-3.5 w-3.5" /> : <NotebookPen className="h-3.5 w-3.5" />}
            {report ? 'Modifier' : 'Rédiger le rapport'}
          </Button>
        )}
      </div>

      <CallReportEditorDialog open={mode === 'edit'} report={report ?? null} date={date} onClose={() => setMode(null)} />
      <CallReportViewDialog report={mode === 'view' ? report ?? null : null} onClose={() => setMode(null)} />
    </div>
  )
}

function CallReportEditorDialog({ open, report, date, onClose }: { open: boolean; report: CallReport | null; date: string; onClose: () => void }) {
  const [text, setText] = useState('')
  const save = useSaveCallReport()

  useEffect(() => {
    if (open) setText(report?.text ?? '')
  }, [open, report?.text])

  const trimmed = text.trim()
  const submit = () => {
    save.mutate(text, {
      onSuccess: ({ created }) => {
        toast.success(created ? 'Rapport envoyé au super administrateur' : 'Rapport modifié')
        onClose()
      },
      onError: (error) => toast.error(error instanceof Error ? error.message : 'Impossible d’enregistrer le rapport.'),
    })
  }

  return (
    <Dialog open={open} onOpenChange={(value) => !value && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{report ? 'Modifier le rapport du jour' : 'Rapport du jour'}</DialogTitle>
          <DialogDescription className="first-letter:uppercase">
            {dayLabel(date)} · vous pourrez le corriger jusqu’à minuit.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={CALL_REPORT_MAX_LENGTH}
            rows={10}
            autoFocus
            aria-label="Texte du rapport"
            placeholder="Appels passés, promesses obtenues, numéros injoignables, difficultés, membres à revoir…"
          />
          <p className="text-right text-xs text-gray-500">{text.length} / {CALL_REPORT_MAX_LENGTH}</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>Annuler</Button>
          <Button onClick={submit} disabled={!trimmed || save.isPending || trimmed === report?.text}>
            {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            {report ? 'Enregistrer' : 'Envoyer le rapport'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function CallReportViewDialog({ report, onClose }: { report: CallReport | null; onClose: () => void }) {
  return (
    <Dialog open={!!report} onOpenChange={(value) => !value && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90dvh] overflow-y-auto">
        {report && (
          <>
            <DialogHeader>
              <DialogTitle>Rapport de {report.authorName}</DialogTitle>
              <DialogDescription>
                <span className="block first-letter:uppercase">{dayLabel(report.date)}</span>
                <span className="block">{callReportSentLabel(report)}</span>
              </DialogDescription>
            </DialogHeader>
            <p className="whitespace-pre-wrap break-words rounded-lg border bg-gray-50 p-3 text-sm text-gray-800">{report.text}</p>
            <DialogFooter>
              <Button variant="outline" onClick={() => exportPdf([report], dayLabel(report.date), `rapport-relance-${report.date}.pdf`)}>
                <Download className="h-4 w-4" /> PDF
              </Button>
              <Button onClick={onClose}>Fermer</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Onglet « Rapports » du super administrateur : les rapports de la semaine affichée. */
export function CallReportsPanel({ startDate, endDate, periodLabel, focusDate }: { startDate: string; endDate: string; periodLabel: string; focusDate?: string }) {
  const { data: reports = [], isLoading, isError } = useCallReports(startDate, endDate)
  const pagination = useCalendarPagination(reports, `${startDate}:${endDate}`)
  const [selected, setSelected] = useState<CallReport | null>(null)

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-gray-600">
          {isLoading ? 'Chargement des rapports…' : `${reports.length} rapport${reports.length > 1 ? 's' : ''} sur la semaine`}
        </p>
        <Button
          size="sm"
          variant="outline"
          disabled={isLoading || reports.length === 0}
          onClick={() => exportPdf(reports, `Semaine du ${periodLabel}`, `rapports-relance-${startDate}.pdf`)}
        >
          <Download className="h-4 w-4" /> Exporter la semaine (PDF)
        </Button>
      </div>
      <div className="min-w-0 rounded-xl border border-gray-100">
        <Table topScroll floatingScroll>
          <TableHeader className="bg-gray-50">
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Chargé de relance</TableHead>
              <TableHead>Rapport</TableHead>
              <TableHead>Envoi</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow><TableCell colSpan={5} className="py-8 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></TableCell></TableRow>
            )}
            {!isLoading && isError && (
              <TableRow><TableCell colSpan={5} className="py-8 text-center text-sm text-red-600">Impossible de charger les rapports.</TableCell></TableRow>
            )}
            {!isLoading && !isError && reports.length === 0 && (
              <TableRow><TableCell colSpan={5} className="py-8 text-center text-sm text-gray-500">Aucun rapport envoyé cette semaine.</TableCell></TableRow>
            )}
            {!isLoading && pagination.items.map((report) => (
              <TableRow key={report.id} className={report.date === focusDate ? 'bg-amber-50/60' : undefined}>
                <TableCell className="whitespace-nowrap font-medium">{shortDay(report.date)}</TableCell>
                <TableCell>
                  <div className="font-medium text-gray-900">{report.authorName}</div>
                  {report.authorEmail && report.authorEmail !== report.authorName && <div className="text-xs text-gray-500">{report.authorEmail}</div>}
                </TableCell>
                <TableCell className="max-w-md">
                  <p className="line-clamp-2 whitespace-pre-line break-words text-sm text-gray-700">{report.text}</p>
                </TableCell>
                <TableCell className="whitespace-nowrap text-xs text-gray-500">{callReportSentLabel(report).replace('Envoyé le ', '')}</TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1.5">
                    <Button size="sm" variant="outline" onClick={() => setSelected(report)}>
                      <Eye className="h-3.5 w-3.5" /> Voir
                    </Button>
                    <Button size="icon-sm" variant="ghost" title="Télécharger en PDF" onClick={() => exportPdf([report], dayLabel(report.date), `rapport-relance-${report.date}.pdf`)}>
                      <FileText className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!isLoading && <CalendarTablePagination pagination={pagination} />}
      </div>
      <CallReportViewDialog report={selected} onClose={() => setSelected(null)} />
    </div>
  )
}
