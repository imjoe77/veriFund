import { differenceInCalendarDays } from "date-fns";

import { RISK_THRESHOLDS } from "@/lib/constants";
import type { VerificationStatus } from "@prisma/client";

export type RuleKey =
  | "CATEGORY_BUDGET_EXCEEDED"
  | "TRANSACTION_LIMIT"
  | "OUTSIDE_EVENT_PERIOD"
  | "REPEATED_INVOICE"
  | "MISSING_RECEIPT"
  | "UNUSUAL_AMOUNT"
  | "DUPLICATE_RECEIPT"
  | "MULTIPLE_SIMILAR_SUBMISSIONS"
  | "FUTURE_DATED"
  | "TAX_EXCEEDS_AMOUNT";

export type RuleConfig = {
  key: RuleKey;
  label: string;
  description: string;
  enabled: boolean;
  weight: number;
  params: Record<string, number>;
};

export const DEFAULT_RULES: RuleConfig[] = [
  {
    key: "CATEGORY_BUDGET_EXCEEDED",
    label: "Category budget exceeded",
    description: "The claim pushes its category beyond the allocated budget.",
    enabled: true,
    weight: 30,
    params: {},
  },
  {
    key: "TRANSACTION_LIMIT",
    label: "Above transaction limit",
    description: "Single expense is above the configured review threshold.",
    enabled: true,
    weight: 20,
    params: { maxAmountPaise: 2_500_000 },
  },
  {
    key: "OUTSIDE_EVENT_PERIOD",
    label: "Outside event spending window",
    description: "Transaction date falls outside the preparation and event window.",
    enabled: true,
    weight: 15,
    params: { prepDays: 30, postDays: 15 },
  },
  {
    key: "REPEATED_INVOICE",
    label: "Repeated invoice number",
    description: "The invoice number already appears on another claim for this event.",
    enabled: true,
    weight: 35,
    params: {},
  },
  {
    key: "MISSING_RECEIPT",
    label: "Missing supporting receipt",
    description: "No receipt image or PDF is attached to the claim.",
    enabled: true,
    weight: 25,
    params: {},
  },
  {
    key: "UNUSUAL_AMOUNT",
    label: "Unusual amount",
    description: "Amount is a statistical outlier compared with other claims on the event.",
    enabled: true,
    weight: 15,
    params: { zScore: 2, minSamples: 5 },
  },
  {
    key: "DUPLICATE_RECEIPT",
    label: "Potential duplicate receipt",
    description: "Same file, invoice or visually similar receipt was already submitted.",
    enabled: true,
    weight: 50,
    params: { perceptualDistance: 5 },
  },
  {
    key: "MULTIPLE_SIMILAR_SUBMISSIONS",
    label: "Multiple similar submissions",
    description: "Same vendor and amount submitted more than once in a short window.",
    enabled: true,
    weight: 20,
    params: { windowDays: 7 },
  },
  {
    key: "FUTURE_DATED",
    label: "Future dated transaction",
    description: "Transaction date is after today.",
    enabled: true,
    weight: 10,
    params: {},
  },
  {
    key: "TAX_EXCEEDS_AMOUNT",
    label: "Tax exceeds total",
    description: "Recorded tax is greater than the recorded total amount.",
    enabled: true,
    weight: 20,
    params: {},
  },
];

export type IntegrityExpense = {
  id: string;
  amountPaise: number;
  taxPaise: number;
  transactionDate: Date;
  invoiceNumber?: string | null;
  vendorName: string;
};

export type HistoryExpense = {
  id: string;
  reference: string;
  vendorName: string;
  amountPaise: number;
  transactionDate: Date;
  invoiceNumber?: string | null;
  status: string;
  submittedAt: Date;
  submittedById: string;
  submittedByName: string;
  isCorrection?: boolean;
  receipts: Array<{ sha256: string; phash?: string | null }>;
};

export type DuplicateLevelLike = "EXACT_FILE" | "INVOICE" | "PERCEPTUAL";

export type DuplicateCandidate = {
  matchedExpenseId: string;
  matchedReference: string;
  level: DuplicateLevelLike;
  reason: string;
  score: number;
  submittedById: string;
  submittedByName: string;
  submittedAt: Date;
};

export type TriggeredRule = {
  key: RuleKey;
  label: string;
  weight: number;
  message: string;
};

export type IntegrityInput = {
  expense: IntegrityExpense;
  event: { startDate: Date; endDate: Date };
  category: { name: string; allocatedPaise: number; approvedPaise: number; pendingPaise: number };
  currentReceipts: Array<{ sha256: string; phash?: string | null }>;
  history: HistoryExpense[];
  rules: RuleConfig[];
  today?: Date;
};

export type IntegrityOutcome = {
  status: VerificationStatus;
  riskScore: number;
  triggeredRules: TriggeredRule[];
  duplicates: DuplicateCandidate[];
  explanation: string;
};

export function normalizeInvoice(value?: string | null): string {
  return (value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function normalizeVendor(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Hamming distance between two hex encoded 64-bit perceptual hashes. */
export function hammingDistance(a?: string | null, b?: string | null): number {
  if (!a || !b) return Number.POSITIVE_INFINITY;
  if (a.length !== b.length) return Number.POSITIVE_INFINITY;
  let distance = 0;
  for (let i = 0; i < a.length; i += 1) {
    let xor = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (xor) {
      distance += xor & 1;
      xor >>= 1;
    }
  }
  return distance;
}

export function detectDuplicates(
  expense: IntegrityExpense,
  currentReceipts: Array<{ sha256: string; phash?: string | null }>,
  history: HistoryExpense[],
  perceptualDistance = 5,
): DuplicateCandidate[] {
  const matches = new Map<string, DuplicateCandidate>();
  const currentInvoice = normalizeInvoice(expense.invoiceNumber);
  const currentHashes = new Set(currentReceipts.map((receipt) => receipt.sha256));

  for (const candidate of history) {
    if (candidate.id === expense.id) continue;
    if (candidate.status === "REJECTED") continue;
    if (candidate.isCorrection) continue;

    const exact = candidate.receipts.find((receipt) => currentHashes.has(receipt.sha256));
    if (exact) {
      matches.set(`${candidate.id}:EXACT_FILE`, {
        matchedExpenseId: candidate.id,
        matchedReference: candidate.reference,
        level: "EXACT_FILE",
        reason: "Identical receipt file (SHA-256 match)",
        score: 100,
        submittedById: candidate.submittedById,
        submittedByName: candidate.submittedByName,
        submittedAt: candidate.submittedAt,
      });
      continue;
    }

    const candidateInvoice = normalizeInvoice(candidate.invoiceNumber);
    if (
      currentInvoice.length >= 3 &&
      candidateInvoice === currentInvoice &&
      (normalizeVendor(candidate.vendorName) === normalizeVendor(expense.vendorName) ||
        candidate.amountPaise === expense.amountPaise ||
        Math.abs(differenceInCalendarDays(candidate.transactionDate, expense.transactionDate)) <= 3)
    ) {
      matches.set(`${candidate.id}:INVOICE`, {
        matchedExpenseId: candidate.id,
        matchedReference: candidate.reference,
        level: "INVOICE",
        reason: `Same invoice number ${expense.invoiceNumber} with matching vendor, amount or date`,
        score: 90,
        submittedById: candidate.submittedById,
        submittedByName: candidate.submittedByName,
        submittedAt: candidate.submittedAt,
      });
      continue;
    }

    for (const current of currentReceipts) {
      if (!current.phash) continue;
      for (const other of candidate.receipts) {
        const distance = hammingDistance(current.phash, other.phash);
        if (distance > perceptualDistance) continue;
        // Document scans share a layout, so perceptual similarity alone is not
        // enough. Require the vendor and amount to agree as well.
        const vendorSimilar =
          normalizeVendor(candidate.vendorName) === normalizeVendor(expense.vendorName);
        const amountSimilar =
          Math.abs(candidate.amountPaise - expense.amountPaise) <=
          Math.max(100, Math.round(expense.amountPaise * 0.01));
        if (!vendorSimilar || !amountSimilar) continue;
        matches.set(`${candidate.id}:PERCEPTUAL`, {
          matchedExpenseId: candidate.id,
          matchedReference: candidate.reference,
          level: "PERCEPTUAL",
          reason: `Receipt images are visually similar (perceptual distance ${distance}) and match on vendor and amount`,
          score: 80,
          submittedById: candidate.submittedById,
          submittedByName: candidate.submittedByName,
          submittedAt: candidate.submittedAt,
        });
        break;
      }
    }
  }

  return Array.from(matches.values()).sort((a, b) => b.score - a.score);
}

export function evaluateIntegrity(input: IntegrityInput): IntegrityOutcome {
  const today = input.today ?? new Date();
  const rules = input.rules.filter((rule) => rule.enabled);
  const ruleByKey = new Map(rules.map((rule) => [rule.key, rule]));
  const triggered: TriggeredRule[] = [];
  const { expense, category } = input;

  const trigger = (key: RuleKey, message: string, weightOverride?: number) => {
    const rule = ruleByKey.get(key);
    if (!rule) return;
    triggered.push({
      key,
      label: rule.label,
      weight: weightOverride ?? rule.weight,
      message,
    });
  };

  const projectedCategorySpend = category.approvedPaise + category.pendingPaise + expense.amountPaise;
  if (projectedCategorySpend > category.allocatedPaise) {
    trigger(
      "CATEGORY_BUDGET_EXCEEDED",
      `Projected ${category.name} spend exceeds its allocation by ₹${(
        (projectedCategorySpend - category.allocatedPaise) /
        100
      ).toLocaleString("en-IN")}.`,
    );
  }

  const limitRule = ruleByKey.get("TRANSACTION_LIMIT");
  const limit = limitRule?.params.maxAmountPaise ?? 2_500_000;
  if (expense.amountPaise > limit) {
    trigger(
      "TRANSACTION_LIMIT",
      `Amount is above the ₹${(limit / 100).toLocaleString("en-IN")} single-transaction review threshold.`,
    );
  }

  const windowRule = ruleByKey.get("OUTSIDE_EVENT_PERIOD");
  const prepDays = windowRule?.params.prepDays ?? 30;
  const postDays = windowRule?.params.postDays ?? 15;
  const earliest = new Date(input.event.startDate);
  earliest.setDate(earliest.getDate() - prepDays);
  const latest = new Date(input.event.endDate);
  latest.setDate(latest.getDate() + postDays);
  if (expense.transactionDate < earliest || expense.transactionDate > latest) {
    trigger(
      "OUTSIDE_EVENT_PERIOD",
      `Transaction date is outside ${earliest.toDateString()} – ${latest.toDateString()}.`,
    );
  }

  if (expense.invoiceNumber) {
    const currentInvoice = normalizeInvoice(expense.invoiceNumber);
    const repeats = input.history.filter(
      (candidate) =>
        candidate.id !== expense.id &&
        candidate.status !== "REJECTED" &&
        normalizeInvoice(candidate.invoiceNumber) === currentInvoice,
    );
    if (currentInvoice.length >= 3 && repeats.length > 0) {
      trigger(
        "REPEATED_INVOICE",
        `Invoice ${expense.invoiceNumber} already appears on ${repeats.length} other claim(s).`,
      );
    }
  }

  if (input.currentReceipts.length === 0) {
    trigger("MISSING_RECEIPT", "No supporting receipt is attached to this claim.");
  }

  const comparable = input.history.filter(
    (candidate) =>
      candidate.id !== expense.id && (candidate.status === "VERIFIED" || candidate.status === "PENDING"),
  );
  const minSamples = ruleByKey.get("UNUSUAL_AMOUNT")?.params.minSamples ?? 5;
  if (comparable.length >= minSamples) {
    const mean = comparable.reduce((sum, item) => sum + item.amountPaise, 0) / comparable.length;
    const variance =
      comparable.reduce((sum, item) => sum + (item.amountPaise - mean) ** 2, 0) / comparable.length;
    const stddev = Math.sqrt(variance);
    const zScore = stddev > 0 ? (expense.amountPaise - mean) / stddev : 0;
    const threshold = ruleByKey.get("UNUSUAL_AMOUNT")?.params.zScore ?? 2;
    if (zScore > threshold) {
      trigger(
        "UNUSUAL_AMOUNT",
        `Amount is ${zScore.toFixed(1)} standard deviations above the event average.`,
      );
    }
  }

  const duplicates = detectDuplicates(
    expense,
    input.currentReceipts,
    input.history,
    ruleByKey.get("DUPLICATE_RECEIPT")?.params.perceptualDistance ?? 5,
  );
  if (duplicates.length > 0) {
    const strongest = duplicates[0];
    trigger(
      "DUPLICATE_RECEIPT",
      `${duplicates.length} potential duplicate claim(s) found. Strongest match: ${strongest.matchedReference} (${strongest.reason}).`,
    );
  }

  const windowDays = ruleByKey.get("MULTIPLE_SIMILAR_SUBMISSIONS")?.params.windowDays ?? 7;
  const similar = input.history.filter(
    (candidate) =>
      candidate.id !== expense.id &&
      candidate.status !== "REJECTED" &&
      normalizeVendor(candidate.vendorName) === normalizeVendor(expense.vendorName) &&
      candidate.amountPaise === expense.amountPaise &&
      Math.abs(differenceInCalendarDays(candidate.submittedAt, today)) <= windowDays,
  );
  if (similar.length > 0) {
    trigger(
      "MULTIPLE_SIMILAR_SUBMISSIONS",
      `${similar.length} claim(s) with the same vendor and amount were submitted in the last ${windowDays} days.`,
    );
  }

  if (expense.transactionDate.getTime() > today.getTime() + 24 * 60 * 60 * 1000) {
    trigger("FUTURE_DATED", "Transaction date is in the future.");
  }

  if (expense.taxPaise > expense.amountPaise) {
    trigger("TAX_EXCEEDS_AMOUNT", "Recorded tax is greater than the total amount.");
  }

  const riskScore = Math.min(
    100,
    triggered.reduce((sum, rule) => sum + rule.weight, 0),
  );

  const status: VerificationStatus =
    riskScore >= RISK_THRESHOLDS.flagged
      ? "FLAGGED"
      : riskScore >= RISK_THRESHOLDS.warning
        ? "WARNING"
        : "PASSED";

  const explanation =
    triggered.length === 0
      ? "All configured integrity checks passed. No anomalies were detected; human approval is still required."
      : `${triggered.length} rule(s) triggered a risk score of ${riskScore}/100. This is an indicator for human review, not a determination of fraud.`;

  return { status, riskScore, triggeredRules: triggered, duplicates, explanation };
}

export function suggestionsFor(outcome: IntegrityOutcome): string[] {
  const suggestions: string[] = [];
  const keys = new Set(outcome.triggeredRules.map((rule) => rule.key));
  if (keys.has("MISSING_RECEIPT")) suggestions.push("Request the original bill or receipt from the submitter.");
  if (keys.has("DUPLICATE_RECEIPT") || keys.has("REPEATED_INVOICE")) {
    suggestions.push("Compare the claim with the existing expense before approving.");
  }
  if (keys.has("CATEGORY_BUDGET_EXCEEDED")) {
    suggestions.push("Check remaining category budget and consider a reallocation request.");
  }
  if (keys.has("UNUSUAL_AMOUNT")) suggestions.push("Confirm the amount with the vendor or a second quote.");
  if (keys.has("OUTSIDE_EVENT_PERIOD") || keys.has("FUTURE_DATED")) {
    suggestions.push("Verify the transaction date against the invoice.");
  }
  if (suggestions.length === 0) suggestions.push("Perform a standard manual review of the receipt and claim.");
  return suggestions;
}
