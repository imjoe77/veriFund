import type { EventStatus, ExpenseStatus, SettlementStatus, VerificationStatus, Role } from "@prisma/client";

import { Badge, type BadgeProps } from "@/components/ui/badge";
import {
  EVENT_STATUS_LABELS,
  EXPENSE_STATUS_LABELS,
  SETTLEMENT_STATUS_LABELS,
  VERIFICATION_STATUS_LABELS,
} from "@/lib/constants";
import { cn } from "@/lib/utils";

type StatusInput =
  | EventStatus
  | ExpenseStatus
  | SettlementStatus
  | VerificationStatus
  | Role
  | "PAID"
  | string;

type BadgeVariant = NonNullable<BadgeProps["variant"]>;

const VARIANTS: Record<string, BadgeVariant> = {
  DRAFT: "muted",
  ACTIVE: "success",
  COMPLETED: "info",
  ARCHIVED: "muted",
  PENDING: "warning",
  UNDER_REVIEW: "info",
  VERIFIED: "success",
  PASSED: "success",
  WARNING: "warning",
  FLAGGED: "danger",
  REJECTED: "muted",
  APPROVED: "info",
  PAID: "success",
  ADMIN: "default",
  ORGANIZER: "info",
  VIEWER: "muted",
  SKIPPED: "muted",
  PROCESSED: "success",
  FAILED: "danger",
};

const DOTS: Record<BadgeVariant, string> = {
  default: "bg-primary-foreground/80",
  secondary: "bg-slate-500",
  outline: "bg-slate-400",
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  danger: "bg-red-500",
  info: "bg-navy-500",
  muted: "bg-slate-400",
};

const LABELS: Record<string, string> = {
  ...EVENT_STATUS_LABELS,
  ...EXPENSE_STATUS_LABELS,
  ...SETTLEMENT_STATUS_LABELS,
  ...VERIFICATION_STATUS_LABELS,
  SKIPPED: "OCR skipped",
  PROCESSED: "Extracted",
  FAILED: "OCR failed",
};

export function StatusBadge({ status, className }: { status: StatusInput; className?: string }) {
  const key = String(status);
  const variant = VARIANTS[key] ?? "outline";
  return (
    <Badge variant={variant} className={cn("pl-2 pr-2.5", className)}>
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", DOTS[variant])} aria-hidden />
      {LABELS[key] ?? key.replaceAll("_", " ").toLowerCase()}
    </Badge>
  );
}
