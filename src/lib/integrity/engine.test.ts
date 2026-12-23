import { describe, expect, it } from "vitest";

import {
  DEFAULT_RULES,
  detectDuplicates,
  evaluateIntegrity,
  hammingDistance,
  suggestionsFor,
  type HistoryExpense,
  type IntegrityInput,
} from "@/lib/integrity/engine";

const today = new Date("2026-01-03T00:00:00.000Z");
const event = {
  startDate: new Date("2026-01-01T00:00:00.000Z"),
  endDate: new Date("2026-01-05T00:00:00.000Z"),
};

const baseExpense = {
  id: "current",
  amountPaise: 10_000,
  taxPaise: 0,
  transactionDate: new Date("2026-01-02T00:00:00.000Z"),
  invoiceNumber: null,
  vendorName: "Acme Events",
};

function historyExpense(overrides: Partial<HistoryExpense> = {}): HistoryExpense {
  return {
    id: "past",
    reference: "EXP-PAST",
    vendorName: "Past Vendor",
    amountPaise: 99_999,
    transactionDate: new Date("2025-01-01T00:00:00.000Z"),
    invoiceNumber: "OLD-INVOICE",
    status: "VERIFIED",
    submittedAt: new Date("2025-01-01T00:00:00.000Z"),
    submittedById: "user-1",
    submittedByName: "Past Organizer",
    isCorrection: false,
    receipts: [{ sha256: "past-receipt", phash: "0000000000000000" }],
    ...overrides,
  };
}

function makeInput(overrides: Partial<IntegrityInput> = {}): IntegrityInput {
  return {
    expense: { ...baseExpense },
    event,
    category: { name: "Food & Hospitality", allocatedPaise: 1_000_000, approvedPaise: 0, pendingPaise: 0 },
    currentReceipts: [{ sha256: "current-receipt", phash: "ffffffffffffffff" }],
    history: [],
    rules: DEFAULT_RULES,
    today,
    ...overrides,
  };
}

describe("hammingDistance", () => {
  it("counts differing bits in a perceptual hash", () => {
    expect(hammingDistance("ffffffffffffffff", "fffffffffffffffe")).toBe(1);
    expect(hammingDistance("0000000000000000", "ffffffffffffffff")).toBe(64);
    expect(hammingDistance(null, "ffffffffffffffff")).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("detectDuplicates", () => {
  it("detects an identical receipt file by SHA-256", () => {
    const matches = detectDuplicates(
      { ...baseExpense },
      [{ sha256: "shared-file", phash: null }],
      [historyExpense({ receipts: [{ sha256: "shared-file", phash: null }] })],
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].level).toBe("EXACT_FILE");
    expect(matches[0].score).toBe(100);
  });

  it("does not treat a visually similar receipt as a duplicate unless vendor and amount also agree", () => {
    const history = [
      historyExpense({
        vendorName: "Different Vendor",
        amountPaise: 9_000,
        receipts: [{ sha256: "other-file", phash: "ffffffffffffffff" }],
      }),
    ];
    const current = [{ sha256: "current-file", phash: "ffffffffffffffff" }];

    expect(detectDuplicates({ ...baseExpense }, current, history, 5)).toHaveLength(0);

    const matching = detectDuplicates(
      { ...baseExpense },
      current,
      [historyExpense({ vendorName: "Acme Events", amountPaise: 10_000, receipts: [{ sha256: "other-file", phash: "ffffffffffffffff" }] })],
      5,
    );
    expect(matching).toHaveLength(1);
    expect(matching[0].level).toBe("PERCEPTUAL");
  });

  it("ignores rejected and correction history", () => {
    const matches = detectDuplicates(
      { ...baseExpense },
      [{ sha256: "shared-file", phash: null }],
      [
        historyExpense({ status: "REJECTED", receipts: [{ sha256: "shared-file", phash: null }] }),
        historyExpense({ isCorrection: true, receipts: [{ sha256: "shared-file", phash: null }] }),
      ],
    );
    expect(matches).toHaveLength(0);
  });
});

describe("evaluateIntegrity", () => {
  it("marks a claim without a receipt as needing review", () => {
    const outcome = evaluateIntegrity(makeInput({ currentReceipts: [] }));
    expect(outcome.riskScore).toBe(25);
    expect(outcome.status).toBe("WARNING");
    expect(outcome.triggeredRules.map((rule) => rule.key)).toContain("MISSING_RECEIPT");
  });

  it("does not run disabled rules", () => {
    const rules = DEFAULT_RULES.map((rule) =>
      rule.key === "MISSING_RECEIPT" ? { ...rule, enabled: false } : rule,
    );
    const outcome = evaluateIntegrity(makeInput({ currentReceipts: [], rules }));
    expect(outcome.riskScore).toBe(0);
    expect(outcome.status).toBe("PASSED");
    expect(outcome.triggeredRules).toHaveLength(0);
  });

  it("flags a category that would exceed its allocation", () => {
    const outcome = evaluateIntegrity(
      makeInput({
        expense: { ...baseExpense, amountPaise: 5_000 },
        category: { name: "Food & Hospitality", allocatedPaise: 10_000, approvedPaise: 9_000, pendingPaise: 0 },
      }),
    );
    expect(outcome.riskScore).toBe(30);
    expect(outcome.status).toBe("WARNING");
    expect(outcome.triggeredRules.map((rule) => rule.key)).toContain("CATEGORY_BUDGET_EXCEEDED");
  });

  it("detects repeated invoice numbers without double-counting a duplicate", () => {
    const outcome = evaluateIntegrity(
      makeInput({
        expense: { ...baseExpense, invoiceNumber: "INV-100" },
        history: [historyExpense({ invoiceNumber: "INV-100" })],
      }),
    );
    expect(outcome.riskScore).toBe(35);
    expect(outcome.triggeredRules.map((rule) => rule.key)).toContain("REPEATED_INVOICE");
    expect(outcome.duplicates).toHaveLength(0);
  });

  it("detects a duplicate receipt and explains the match", () => {
    const outcome = evaluateIntegrity(
      makeInput({
        history: [historyExpense({ receipts: [{ sha256: "current-receipt", phash: null }] })],
      }),
    );
    expect(outcome.riskScore).toBe(50);
    expect(outcome.triggeredRules.map((rule) => rule.key)).toContain("DUPLICATE_RECEIPT");
    expect(outcome.duplicates[0].level).toBe("EXACT_FILE");
    expect(suggestionsFor(outcome)).toContain("Compare the claim with the existing expense before approving.");
  });

  it("adds a future-date signal without automatically flagging", () => {
    const outcome = evaluateIntegrity(
      // Future relative to `today`, but still inside the event window so that
      // OUTSIDE_EVENT_PERIOD does not add noise to this assertion.
      makeInput({ expense: { ...baseExpense, transactionDate: new Date("2026-01-04T12:00:00.000Z") } }),
    );
    expect(outcome.riskScore).toBe(10);
    expect(outcome.status).toBe("PASSED");
    expect(outcome.triggeredRules.map((rule) => rule.key)).toContain("FUTURE_DATED");
  });

  it("escalates combined signals to FLAGGED at the configured threshold", () => {
    const outcome = evaluateIntegrity(
      makeInput({
        expense: {
          ...baseExpense,
          taxPaise: 20_000,
          transactionDate: new Date("2026-01-04T12:00:00.000Z"),
        },
        category: { name: "Food & Hospitality", allocatedPaise: 10_000, approvedPaise: 9_000, pendingPaise: 0 },
      }),
    );
    expect(outcome.riskScore).toBe(60);
    expect(outcome.status).toBe("FLAGGED");
    expect(outcome.triggeredRules.map((rule) => rule.key)).toEqual(
      expect.arrayContaining(["CATEGORY_BUDGET_EXCEEDED", "TAX_EXCEEDS_AMOUNT", "FUTURE_DATED"]),
    );
  });

  it("always caps the risk score at 100", () => {
    const rules = DEFAULT_RULES.map((rule) => ({ ...rule, weight: 100 }));
    const outcome = evaluateIntegrity(
      makeInput({
        currentReceipts: [],
        rules,
        expense: { ...baseExpense, taxPaise: 20_000 },
        category: { name: "Food & Hospitality", allocatedPaise: 1, approvedPaise: 0, pendingPaise: 0 },
      }),
    );
    expect(outcome.riskScore).toBe(100);
    expect(outcome.status).toBe("FLAGGED");
  });
});
