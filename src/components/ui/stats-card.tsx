/**
 * StatsCard - Carte stat horizontale compacte (icône + label/valeur)
 *
 * Utilise les couleurs LE KARA (bleu institutionnel et accent or)
 * Layout horizontal compact pour un design uniforme à travers l'admin.
 */

"use client";

import { cn } from "@/lib/utils";
import { useTermExplanations } from "@/hooks/useTermExplanations";
import React from "react";

interface StatsCardProps {
  title: string;
  value: number | string;
  subtitle?: string;
  color?: string;
  variant?:
    | "default"
    | "kara-blue"
    | "kara-gold"
    | "success"
    | "warning"
    | "error";
  icon: React.ComponentType<any>;
  /**
   * Carte de sélection, comme dans les demandes d'adhésion : le clic affiche
   * la liste que la carte compte, et `selected` encadre la carte active.
   */
  onClick?: () => void;
  selected?: boolean;
  /** Précision facultative sous la valeur. */
  hint?: string;
  /**
   * Ce que compte la carte, affiché quand « Afficher les explications » est
   * activé (comme les lignes du bilan financier).
   */
  description?: string;
  testId?: string;
  className?: string;
}

const variantColors: Record<NonNullable<StatsCardProps["variant"]>, string> = {
  default: "#6b7280",
  "kara-blue": "#234D65",
  "kara-gold": "#CBB171",
  success: "#10b981",
  warning: "#f59e0b",
  error: "#ef4444",
};

export function StatsCard({
  title,
  value,
  color,
  variant = "kara-blue",
  icon: Icon,
  onClick,
  selected,
  hint,
  description,
  testId,
  className,
}: StatsCardProps) {
  const resolvedColor = color ?? variantColors[variant];
  const [showDescription] = useTermExplanations();
  const classes = cn(
    "group flex w-full gap-2 rounded-xl border bg-white px-2.5 py-2 text-left shadow-sm hover:shadow-md transition-all duration-200",
    selected ? "border-[#234D65]" : "border-gray-100 hover:border-gray-200",
    onClick &&
      "cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#234D65]",
    className,
  );
  const content = (
    <>
      <div
        className="p-1.5 rounded-lg shrink-0 transition-transform duration-200 group-hover:scale-110"
        style={{ backgroundColor: `${resolvedColor}15`, color: resolvedColor }}
        aria-hidden="true"
      >
        <Icon className="w-3.5 h-3.5" />
      </div>
      <div className="min-w-0 flex-1 leading-tight">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 truncate">
          {title}
        </p>
        <p
          className="text-sm font-black text-gray-900 tabular-nums whitespace-nowrap"
          data-testid={testId ? `${testId}-value` : undefined}
        >
          {value}
        </p>
        {hint ? <p className="truncate text-[10px] text-gray-400">{hint}</p> : null}
        {showDescription && description ? (
          <p className="mt-1 whitespace-normal text-[10px] leading-snug text-gray-500">{description}</p>
        ) : null}
      </div>
    </>
  );

  return onClick ? (
    <button
      type="button"
      className={classes}
      onClick={onClick}
      aria-pressed={selected}
      data-testid={testId}
    >
      {content}
    </button>
  ) : (
    <div className={classes} data-testid={testId}>
      {content}
    </div>
  );
}
