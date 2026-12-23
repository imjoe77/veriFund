import { describe, expect, it } from "vitest";

import {
  computeFinancialSnapshot,
  expectedPendingPaise,
  settlementTotals,
  type CategoryLike,
  type ExpenseLike,
} from "@/lib/finance/calc";

const categories: CategoryLike[] = [
  { id: "food", name: "Food & Hospitality", allocatedPaise: 100_000, plannedPaise: 80_000 },
  { id: "marketing", name: "Marketing", allocatedPaise: 50_000, plannedPaise: 20_000 },
];

const expenses: ExpenseLike[] = [
  { id: "e0", categoryId: "food", amountPaise: 20_000, status: "VERIFIED", isCorrection: false },
  {
    id: "e1",
    categoryId: "food",
    amountPaise: 25_000,
    status: "VERIFIED",
    isCorrection: true,
    correctionOfId: "e0",
  },
  { id: "e2", categoryId: "food", amountPaise: 10_000, status: "PENDING", isCorrection: false },
  { id: "e3", categoryId: "marketing", amountPaise: 5_000, status: "FLAGGED", isCorrection: false },
  { id: "e4", categoryId: "marketing", amountPaise: 7_000, status: "REJECTED", isCorrection: false },
];

describe("computeFinancialSnapshot", () => {
  it("counts corrections as a delta so the original is never double counted", () => {
    const snapshot = computeFinancialSnapshot(200_000, categories, expenses);

    const food = snapshot.categories.find((category) => category.id === "food")!;
    expect(food.approvedPaise).toBe(25_000); // 20,000 original + 5,000 correction delta
    expect(food.pendingPaise).toBe(10_000);
    expect(food.committedPaise).toBe(35_000);
    expect(food.remainingPaise).toBe(75_000);
    expect(food.utilizationPercent).toBe(25);

    expect(snapshot.approvedExpensePaise).toBe(25_000);
    expect(snapshot.pendingExpensePaise).toBe(10_000);
    expect(snapshot.flaggedExpensePaise).toBe(5_000);
    expect(snapshot.totals.rejectedPaise).toBe(7_000);
  });

  it("reports unallocated budget, remaining budget and utilisation", () => {
    const snapshot = computeFinancialSnapshot(200_000, categories, expenses);

    expect(snapshot.totalAllocatedPaise).toBe(150_000);
    expect(snapshot.unallocatedPaise).toBe(50_000);
    expect(snapshot.remainingBudgetPaise).toBe(175_000);
    expect(snapshot.utilizationPercent).toBe(12.5);
  });

  it("flags a category when approved spend exceeds its allocation", () => {
    const snapshot = computeFinancialSnapshot(100_000, categories, [
      { id: "x", categoryId: "marketing", amountPaise: 60_000, status: "VERIFIED", isCorrection: false },
    ]);
    const marketing = snapshot.categories.find((category) => category.id === "marketing")!;
    expect(marketing.overAllocated).toBe(true);
    expect(marketing.utilizationPercent).toBe(120);
  });
});

describe("expectedPendingPaise", () => {
  it("weights unresolved claims and skips correction rows", () => {
    // 20,000 verified + 10,000 pending * 0.6 + 5,000 flagged * 0.3 + rejected * 0
    expect(expectedPendingPaise(expenses)).toBe(27_500);
  });
});

describe("settlementTotals", () => {
  it("separates paid, approved-unpaid and pending reimbursements", () => {
    const totals = settlementTotals([
      { approvedAmountPaise: 1_000, status: "PENDING" },
      { approvedAmountPaise: 2_000, status: "APPROVED" },
      { approvedAmountPaise: 3_000, status: "PAID" },
      { approvedAmountPaise: 4_000, status: "REJECTED" },
    ]);
    expect(totals).toEqual({ pendingPaise: 1_000, approvedUnpaidPaise: 2_000, paidPaise: 3_000 });
  });
});
