"use client"

import { ExternalLink } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/**
 * Sur écran tactile, Safari iOS n'affiche souvent que la première page d'un PDF
 * placé dans une <iframe>, sans défilement possible. Cette barre, invisible à la
 * souris, propose d'ouvrir le document dans un onglet.
 *
 * Ouvrir le PDF dans un onglet donne accès au téléchargement : sans la
 * permission, on se contente de prévenir que l'aperçu est limité.
 */
export function MobilePdfOpenBar({
  url,
  canOpen,
  className,
}: {
  url: string
  canOpen: boolean
  className?: string
}) {
  return (
    <div
      className={cn(
        "mb-3 hidden items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3 pointer-coarse:flex",
        className,
      )}
    >
      <p className="text-xs text-blue-800">
        Sur mobile, l&apos;aperçu peut n&apos;afficher que la première page.
      </p>
      {canOpen && (
        <Button
          type="button"
          size="sm"
          className="min-h-11 shrink-0 bg-[#234D65] text-white hover:bg-[#2c5a73]"
          onClick={() => window.open(url, "_blank", "noopener,noreferrer")}
        >
          <ExternalLink className="h-4 w-4" />
          Ouvrir le PDF
        </Button>
      )}
    </div>
  )
}
