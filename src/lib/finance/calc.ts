/**
 * Pure financial calculation helpers. No database or framework imports so the
 * logic can be unit tested and reused by server components and services.
 */

export type ExpenseStatusLike = "PENDING" | "UNDER_REVIEW" | "VERIFIED" | "FLAGGED" | "REJECTED";

export type ExpenseLike = {
  id: string;
  categoryId: string;
  amountPaise: number;
  taxPaise?: number;
  status: ExpenseStatusLike;
  isCorrection: boolean;
  correctionOfId?: string | null;
  transactionDate?: Date;
};

export type CategoryLike = {
  id: string;
  name: string;
  allocatedPaise: number;
  plannedPaise: number;
};

export type CategorySpend = {
  approvedPaise: number;
  pendingPaise: number;
  flaggedPaise: number;
  rejectedPaise: number;
  expenseCount: number;
};

export type CategoryBreakdown = CategoryLike &
  CategorySpend & {
    /** approved + pending commitments */
    committedPaise: number;
    remainingPaise: number;
    utilizationPercent: number | null;
    overAllocated: boolean;
  };

export type FinancialSnapshot = {
  totalBudgetPaise: number;
  totalAllocatedPaise: number;
  unallocatedPaise: number;
  approvedExpensePaise: number;
  pendingExpensePaise: number;
  flaggedExpensePaise: number;
  remainingBudgetPaise: number;
  utilizationPercent: number | null;
  categories: CategoryBreakdown[];
  totals: CategorySpend;
};

export const PENDING_PROBABILITY = {
  PENDING: 0.6,
  UNDER_REVIEW: 0.5,
  FLAGGED: 0.3,
  VERIFIED: 1,
  REJECTED: 0,
} as const;

export function buildExpenseDeltas(expenses: ExpenseLike[]) {
  const byId = new Map(expenses.map((expense) => [expense.id, expense]));
  return expenses.map((expense) => {
    if (!expense.isCorrection || !expense.correctionOfId) {
      return { expense, effectivePaise: expense.amountPaise };
    }
    const original = byId.get(expense.correctionOfId);
    return {
      expense,
      effectivePaise: expense.amountPaise - (original?.amountPaise ?? 0),
    };
  });
}

/**
 * Compute per-category spend. Corrections are counted as the delta between the
 * corrected amount and the original expense, so the original is never
 * double counted and history remains intact.
 */
export function computeCategorySpend(
  categories: CategoryLike[],
  expenses: ExpenseLike[],
): Map<string, CategorySpend> {
  const result = new Map<string, CategorySpend>();
  for (const category of categories) {
    result.set(category.id, {
      approvedPaise: 0,
      pendingPaise: 0,
      flaggedPaise: 0,
      rejectedPaise: 0,
      expenseCount: 0,
    });
  }

  const deltas = buildExpenseDeltas(expenses);
  for (const { expense, effectivePaise } of deltas) {
    const bucket = result.get(expense.categoryId);
    if (!bucket) continue;
    bucket.expenseCount += 1;
    switch (expense.status) {
      case "VERIFIED":
        bucket.approvedPaise += effectivePaise;
        break;
      case "PENDING":
      case "UNDER_REVIEW":
        bucket.pendingPaise += effectivePaise;
        break;
      case "FLAGGED":
        bucket.flaggedPaise += effectivePaise;
        break;
      case "REJECTED":
        bucket.rejectedPaise += effectivePaise;
        break;
    }
  }

  return result;
}

export function computeFinancialSnapshot(
  totalBudgetPaise: number,
  categories: CategoryLike[],
  expenses: ExpenseLike[],
): FinancialSnapshot {
  const spendMap = computeCategorySpend(categories, expenses);

  const breakdown: CategoryBreakdown[] = categories.map((category) => {
    const spend = spendMap.get(category.id) ?? {
      approvedPaise: 0,
      pendingPaise: 0,
      flaggedPaise: 0,
      rejectedPaise: 0,
      expenseCount: 0,
    };
    const committed = spend.approvedPaise + spend.pendingPaise + spend.flaggedPaise;
    return {
      ...category,
      ...spend,
      committedPaise: committed,
      remainingPaise: category.allocatedPaise - spend.approvedPaise,
      utilizationPercent:
        category.allocatedPaise === 0
          ? null
          : Math.round((spend.approvedPaise / category.allocatedPaise) * 1000) / 10,
      overAllocated: spend.approvedPaise > category.allocatedPaise,
    };
  });

  const totals = breakdown.reduce<CategorySpend>(
    (acc, category) => ({
      approvedPaise: acc.approvedPaise + category.approvedPaise,
      pendingPaise: acc.pendingPaise + category.pendingPaise,
      flaggedPaise: acc.flaggedPaise + category.flaggedPaise,
      rejectedPaise: acc.rejectedPaise + category.rejectedPaise,
      expenseCount: acc.expenseCount + category.expenseCount,
    }),
    { approvedPaise: 0, pendingPaise: 0, flaggedPaise: 0, rejectedPaise: 0, expenseCount: 0 },
  );

  const totalAllocatedPaise = categories.reduce((sum, category) => sum + category.allocatedPaise, 0);
  const remainingBudgetPaise = totalBudgetPaise - totals.approvedPaise;

  return {
    totalBudgetPaise,
    totalAllocatedPaise,
    unallocatedPaise: totalBudgetPaise - totalAllocatedPaise,
    approvedExpensePaise: totals.approvedPaise,
    pendingExpensePaise: totals.pendingPaise,
    flaggedExpensePaise: totals.flaggedPaise,
    remainingBudgetPaise,
    utilizationPercent:
      totalBudgetPaise === 0 ? null : Math.round((totals.approvedPaise / totalBudgetPaise) * 1000) / 10,
    categories: breakdown,
    totals,
  };
}

/** Expected value of claims still under review, weighted by review likelihood. */
export function expectedPendingPaise(expenses: ExpenseLike[]): number {
  const deltas = buildExpenseDeltas(expenses);
  return Math.round(
    deltas.reduce((sum, { expense, effectivePaise }) => {
      if (expense.isCorrection) return sum;
      return sum + effectivePaise * PENDING_PROBABILITY[expense.status];
    }, 0),
  );
}

export function settlementTotals(
  settlements: Array<{ approvedAmountPaise: number; status: "PENDING" | "APPROVED" | "PAID" | "REJECTED" }>,
) {
  return settlements.reduce(
    (acc, settlement) => {
      if (settlement.status === "PAID") acc.paidPaise += settlement.approvedAmountPaise;
      else if (settlement.status === "APPROVED") acc.approvedUnpaidPaise += settlement.approvedAmountPaise;
      else if (settlement.status === "PENDING") acc.pendingPaise += settlement.approvedAmountPaise;
      return acc;
    },
    { paidPaise: 0, approvedUnpaidPaise: 0, pendingPaise: 0 },
  );
}
