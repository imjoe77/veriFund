import * as React from "react";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";

import { cn } from "@/lib/utils";

const styles = {
  info: "border-navy-200/80 bg-navy-50/80 text-navy-900 [&_svg]:text-navy-600",
  success: "border-emerald-200/80 bg-emerald-50/70 text-emerald-900 [&_svg]:text-emerald-600",
  warning: "border-amber-200/80 bg-amber-50/80 text-amber-900 [&_svg]:text-amber-600",
  danger: "border-red-200/80 bg-red-50/80 text-red-900 [&_svg]:text-red-600",
} as const;

const icons = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: XCircle,
} as const;

export function Alert({
  variant = "info",
  title,
  children,
  className,
  action,
}: {
  variant?: keyof typeof styles;
  title?: string;
  children?: React.ReactNode;
  className?: string;
  action?: React.ReactNode;
}) {
  const Icon = icons[variant];
  return (
    <div
      className={cn(
        "flex gap-3 rounded-[10px] border p-3.5 text-sm shadow-[0_1px_2px_rgba(15,23,42,0.03)]",
        styles[variant],
        className,
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        {title ? <p className="text-[13px] font-semibold leading-snug">{title}</p> : null}
        {children ? (
          <div className={cn("text-[12.5px] leading-relaxed", title && "mt-1 opacity-90")}>{children}</div>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
