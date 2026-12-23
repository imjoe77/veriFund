import type {
  ContributionType,
  EventStatus,
  ExpenseStatus,
  LedgerTransactionType,
  ReallocationStatus,
  Role,
  SettlementStatus,
  VerificationStatus,
} from "@prisma/client";

export const APP_NAME = "VeriFund";
export const APP_TAGLINE = "Smart event finance, verified.";

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: "Administrator",
  ORGANIZER: "Organizer",
  VIEWER: "Viewer",
};

export const EVENT_STATUS_LABELS: Record<EventStatus, string> = {
  DRAFT: "Draft",
  ACTIVE: "Active",
  COMPLETED: "Completed",
  ARCHIVED: "Archived",
};

export const EXPENSE_STATUS_LABELS: Record<ExpenseStatus, string> = {
  PENDING: "Pending",
  UNDER_REVIEW: "Under review",
  VERIFIED: "Verified",
  FLAGGED: "Flagged",
  REJECTED: "Rejected",
};

export const SETTLEMENT_STATUS_LABELS: Record<SettlementStatus, string> = {
  PENDING: "Pending",
  APPROVED: "Approved",
  PAID: "Paid",
  REJECTED: "Rejected",
};

export const VERIFICATION_STATUS_LABELS: Record<VerificationStatus, string> = {
  PENDING: "Not verified",
  PASSED: "Passed checks",
  WARNING: "Needs review",
  FLAGGED: "Flagged",
};

export const CONTRIBUTION_TYPE_LABELS: Record<ContributionType, string> = {
  ORGANIZER: "Organizer contribution",
  SPONSORSHIP: "Sponsorship",
  INSTITUTIONAL: "Institutional funding",
  DONATION: "Donation",
  OTHER: "Other source",
};

export const LEDGER_TYPE_LABELS: Record<LedgerTransactionType, string> = {
  CONTRIBUTION: "Contribution",
  EXPENSE: "Approved expense",
  CORRECTION: "Correction",
  REFUND: "Refund",
  SETTLEMENT: "Settlement",
  ADJUSTMENT: "Adjustment",
};

export const REALLOCATION_STATUS_LABELS: Record<ReallocationStatus, string> = {
  PENDING: "Pending approval",
  APPROVED: "Approved",
  REJECTED: "Rejected",
};

export const DEFAULT_CATEGORIES = [
  { name: "Decoration", share: 0.2 },
  { name: "Food & Hospitality", share: 0.3 },
  { name: "Marketing", share: 0.15 },
  { name: "Technical", share: 0.25 },
  { name: "Transportation", share: 0.1 },
] as const;

// Vercel Functions cap request bodies at 4.5 MB (Hobby plan), so receipts are
// capped at 4 MB to return a clear validation error instead of a platform 413.
export const MAX_RECEIPT_MB = 4;
export const MAX_RECEIPT_BYTES = MAX_RECEIPT_MB * 1024 * 1024;
export const ACCEPTED_RECEIPT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const;

/** Risk thresholds used by the integrity engine. */
export const RISK_THRESHOLDS = {
  warning: 25,
  flagged: 60,
} as const;
