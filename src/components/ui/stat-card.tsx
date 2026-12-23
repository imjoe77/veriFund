import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";

import { cn } from "@/lib/utils";

const accents = {
  default: "bg-primary/[0.06] text-primary",
  emerald: "bg-emerald-50 text-emerald-700",
  amber: "bg-amber-50 text-amber-700",
  red: "bg-red-50 text-red-700",
  indigo: "bg-navy-50 text-navy-700",
  slate: "bg-slate-100 text-slate-600",
} as const;

export function StatCard({
  label,
  value,
  hint,
  icon,
  accent = "default",
  trend,
  className,
  valueClassName,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  accent?: keyof typeof accents;
  trend?: { direction: "up" | "down" | "flat"; label: string; tone?: "positive" | "negative" | "neutral" };
  className?: string;
  valueClassName?: string;
}) {
  const TrendIcon = trend?.direction === "up" ? ArrowUpRight : trend?.direction === "down" ? ArrowDownRight : Minus;
  return (
    <div className={cn("surface p-5", className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="pt-0.5 text-[12.5px] font-medium leading-snug text-slate-500">{label}</p>
        {icon ? (
          <span
            className={cn(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg [&_svg]:h-4 [&_svg]:w-4",
              accents[accent],
            )}
          >
            {icon}
          </span>
        ) : null}
      </div>
      <p
        className={cn(
          "mt-2 text-[24px] font-semibold leading-tight tracking-[-0.02em] tabular-nums text-slate-900",
          valueClassName,
        )}
      >
        {value}
      </p>
      {hint || trend ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-relaxed text-slate-500">
          {trend ? (
            <span
              className={cn(
                "inline-flex items-center gap-0.5 font-medium",
                trend.tone === "positive"
                  ? "text-emerald-700"
                  : trend.tone === "negative"
                    ? "text-red-600"
                    : "text-slate-500",
              )}
            >
              <TrendIcon className="h-3 w-3" />
              {trend.label}
            </span>
          ) : null}
          {hint}
        </div>
      ) : null}
    </div>
  );
}
