"use client"

import { Dialog } from "@/components/ui/dialog"
import { ModalBody, ModalContent, ModalHeader } from "@/components/ui/modal"
import { cn } from "@/lib/utils"
import { format } from "date-fns"
import { fr } from "date-fns/locale"
import { AlertCircle, CheckCircle2, ChevronRight, Clock, type LucideIcon } from "lucide-react"
import type { ReactNode } from "react"

/** Couleur d'une échéance dans le calendrier (même échelle pour tous les modules). */
export type DayItemColor = "green" | "orange" | "yellow" | "red" | "gray"

export const DAY_ITEM_COLORS: Record<
  DayItemColor,
  { bg: string; border: string; badge: string; text: string; icon: LucideIcon }
> = {
  green: {
    bg: "bg-gradient-to-r from-emerald-50 to-green-50",
    border: "border-emerald-200",
    badge: "bg-emerald-500",
    text: "text-emerald-700",
    icon: CheckCircle2,
  },
  orange: {
    bg: "bg-gradient-to-r from-orange-50 to-amber-50",
    border: "border-orange-200",
    badge: "bg-orange-500",
    text: "text-orange-700",
    icon: Clock,
  },
  yellow: {
    bg: "bg-gradient-to-r from-amber-50 to-yellow-50",
    border: "border-amber-200",
    badge: "bg-amber-500",
    text: "text-amber-700",
    icon: Clock,
  },
  red: {
    bg: "bg-gradient-to-r from-red-50 to-rose-50",
    border: "border-red-200",
    badge: "bg-red-500",
    text: "text-red-700",
    icon: AlertCircle,
  },
  gray: {
    bg: "bg-gradient-to-r from-gray-50 to-slate-50",
    border: "border-gray-200",
    badge: "bg-gray-400",
    text: "text-gray-600",
    icon: Clock,
  },
}

const GROUP_COLORS = {
  blue: { icon: "bg-blue-100 text-blue-600", count: "bg-blue-100 text-blue-700" },
  purple: { icon: "bg-purple-100 text-purple-600", count: "bg-purple-100 text-purple-700" },
  amber: { icon: "bg-amber-100 text-amber-600", count: "bg-amber-100 text-amber-700" },
}

export type DayGroupColor = keyof typeof GROUP_COLORS

interface DayDetailsModalProps {
  isOpen: boolean
  onClose: () => void
  date: Date
  icon: LucideIcon
  /** Ligne sous la date : « 3 versements à traiter ». */
  subtitle: ReactNode
  totals: { total: number; paid: number; remaining: number }
  showAmounts: boolean
  children: ReactNode
}

/**
 * Modale d'un jour du calendrier, sur la modale partagée du site. L'en-tête
 * (date, totaux, progression) reste fixe ; la liste occupe toute la hauteur
 * restante et défile, quelle que soit la taille de l'écran.
 */
export function DayDetailsModal({ isOpen, onClose, date, icon, subtitle, totals, showAmounts, children }: DayDetailsModalProps) {
  const progress = totals.total > 0 ? (totals.paid / totals.total) * 100 : 0
  const stats = [
    { label: "Total", value: totals.total, valueClass: "text-[#234D65]" },
    { label: "Payé", value: totals.paid, valueClass: "text-emerald-700" },
    { label: "Reste", value: totals.remaining, valueClass: "text-amber-700" },
  ]

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <ModalContent size="xl" data-testid="calendar-day-modal">
        <ModalHeader
          icon={icon}
          title={<span className="capitalize">{format(date, "EEEE d MMMM yyyy", { locale: fr })}</span>}
          description={subtitle}
        />

        <div className="shrink-0 space-y-3 border-b border-gray-100 px-4 py-3 sm:px-6 sm:py-4">
          {showAmounts && (
            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              {stats.map((stat) => (
                <div key={stat.label} className="rounded-xl border border-gray-100 bg-white p-2.5 sm:p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">{stat.label}</p>
                  <p className={cn("mt-0.5 break-words text-sm font-bold tabular-nums sm:text-base", stat.valueClass)}>
                    {stat.value.toLocaleString("fr-FR")}{" "}
                    <span className="text-[10px] font-normal text-gray-400">FCFA</span>
                  </p>
                </div>
              ))}
            </div>
          )}
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs text-gray-500">
              <span>Progression</span>
              <span className="font-semibold tabular-nums text-gray-700">{Math.round(progress)}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-gray-100">
              <div className="h-full rounded-full bg-emerald-500 transition-all duration-500" style={{ width: `${progress}%` }} />
            </div>
          </div>
        </div>

        <ModalBody>{children}</ModalBody>
      </ModalContent>
    </Dialog>
  )
}

interface DayItemGroupProps {
  label: string
  icon: LucideIcon
  color: DayGroupColor
  count: number
  children: ReactNode
}

/** Groupe d'échéances (type de caisse, fréquence, mode de règlement). */
export function DayItemGroup({ label, icon: Icon, color, count, children }: DayItemGroupProps) {
  const colors = GROUP_COLORS[color]
  return (
    <div>
      <div className="mb-3 flex items-center gap-2">
        <div className={cn("flex h-8 w-8 items-center justify-center rounded-lg", colors.icon)}>
          <Icon className="h-4 w-4" />
        </div>
        <h3 className="text-sm font-semibold text-gray-900">{label}</h3>
        <span className={cn("rounded-full px-2 py-0.5 text-xs", colors.count)}>{count}</span>
      </div>
      <div className="space-y-2">{children}</div>
    </div>
  )
}

interface DayItemCardProps {
  color: DayItemColor
  /** Icône à la place des initiales (capital, commission, échéance refusée…). */
  icon?: LucideIcon
  title: string
  status: ReactNode
  onClick: () => void
  /** Lignes sous le nom : montant, mois, numéro d'échéance… */
  children?: ReactNode
}

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase() || "?"

/**
 * Une échéance du jour, au style des cartes du site : fond blanc, bord clair,
 * avatar à initiales et statut en pastille colorée. Un clic ouvre son détail.
 */
export function DayItemCard({ color, icon: Icon, title, status, onClick, children }: DayItemCardProps) {
  const colors = DAY_ITEM_COLORS[color]
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group w-full rounded-2xl border bg-white p-4 text-left shadow-sm transition-all duration-200 hover:border-gray-200 hover:shadow-md",
        color === "red" ? "border-red-200" : "border-gray-100"
      )}
    >
      <div className="flex items-center gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#234D65] text-xs font-semibold text-white">
          {Icon ? <Icon className="h-4 w-4" /> : initialsOf(title)}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-gray-900">{title}</p>
          <span className={cn("mt-0.5 flex items-center gap-1.5 text-xs font-semibold", colors.text)}>
            <span className={cn("h-2 w-2 shrink-0 rounded-full", colors.badge)} />
            {status}
          </span>
          {children}
        </div>
        <ChevronRight className="h-5 w-5 shrink-0 text-gray-300 transition-all group-hover:translate-x-0.5 group-hover:text-gray-500" />
      </div>
    </button>
  )
}
