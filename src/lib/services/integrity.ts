import "server-only";

import { db } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { computeCategorySpend } from "@/lib/finance/calc";
import {
  DEFAULT_RULES,
  evaluateIntegrity,
  type HistoryExpense,
  type IntegrityOutcome,
  type RuleConfig,
  type RuleKey,
} from "@/lib/integrity/engine";

export async function loadRuleConfigs(): Promise<RuleConfig[]> {
  const rows = await db.verificationRule.findMany();
  if (rows.length === 0) return DEFAULT_RULES;
  const byKey = new Map(rows.map((row) => [row.key, row]));
  return DEFAULT_RULES.map((rule) => {
    const row = byKey.get(rule.key);
    if (!row) return rule;
    const params =
      row.params && typeof row.params === "object" && !Array.isArray(row.params)
        ? (row.params as Record<string, number>)
        : rule.params;
    return {
      ...rule,
      enabled: row.enabled,
      weight: row.weight,
      params: { ...rule.params, ...params },
      label: row.label || rule.label,
      description: row.description || rule.description,
    };
  });
}

export async function updateRuleConfig(
  key: RuleKey,
  input: { enabled: boolean; weight: number; params?: Record<string, unknown> },
) {
  const defaults = DEFAULT_RULES.find((rule) => rule.key === key);
  if (!defaults) throw new Error("Unknown verification rule.");
  if (input.weight < 0 || input.weight > 100) throw new Error("Rule weight must be between 0 and 100.");

  return db.verificationRule.upsert({
    where: { key },
    create: {
      key,
      label: defaults.label,
      description: defaults.description,
      enabled: input.enabled,
      weight: input.weight,
      params: (input.params ?? defaults.params) as Record<string, number>,
    },
    update: {
      enabled: input.enabled,
      weight: input.weight,
      ...(input.params ? { params: input.params as Record<string, number> } : {}),
    },
  });
}

export type VerificationRun = {
  outcome: IntegrityOutcome;
  verificationResultId: string;
};

/**
 * Re-run the full integrity engine for an expense and persist the outcome.
 * Duplicate matches are recomputed idempotently. Failures are surfaced to the
 * caller; they are never swallowed.
 */
export async function runVerificationForExpense(expenseId: string, actorId?: string): Promise<VerificationRun> {
  const expense = await db.expense.findUnique({
    where: { id: expenseId },
    include: {
      event: true,
      category: true,
      receipts: { select: { sha256: true, phash: true } },
    },
  });
  if (!expense) throw new Error("Expense not found.");

  const [rules, eventExpenses] = await Promise.all([
    loadRuleConfigs(),
    db.expense.findMany({
      where: { eventId: expense.eventId },
      select: {
        id: true,
        reference: true,
        categoryId: true,
        amountPaise: true,
        taxPaise: true,
        transactionDate: true,
        invoiceNumber: true,
        vendorName: true,
        status: true,
        submittedAt: true,
        submittedById: true,
        isCorrection: true,
        correctionOfId: true,
        submittedBy: { select: { name: true } },
        receipts: { select: { sha256: true, phash: true } },
      },
    }),
  ]);

  const others = eventExpenses.filter((item) => item.id !== expense.id);
  const spend = computeCategorySpend(
    [{ id: expense.category.id, name: expense.category.name, allocatedPaise: expense.category.allocatedPaise, plannedPaise: expense.category.plannedPaise }],
    others.filter((item) => item.categoryId === expense.categoryId),
  ).get(expense.category.id);

  const history: HistoryExpense[] = eventExpenses.map((item) => ({
    id: item.id,
    reference: item.reference,
    vendorName: item.vendorName,
    amountPaise: item.amountPaise,
    transactionDate: item.transactionDate,
    invoiceNumber: item.invoiceNumber,
    status: item.status,
    submittedAt: item.submittedAt,
    submittedById: item.submittedById,
    submittedByName: item.submittedBy.name,
    isCorrection: item.isCorrection,
    receipts: item.receipts.map((receipt) => ({ sha256: receipt.sha256, phash: receipt.phash })),
  }));

  const outcome = evaluateIntegrity({
    expense: {
      id: expense.id,
      amountPaise: expense.amountPaise,
      taxPaise: expense.taxPaise,
      transactionDate: expense.transactionDate,
      invoiceNumber: expense.invoiceNumber,
      vendorName: expense.vendorName,
    },
    event: { startDate: expense.event.startDate, endDate: expense.event.endDate },
    category: {
      name: expense.category.name,
      allocatedPaise: expense.category.allocatedPaise,
      approvedPaise: spend?.approvedPaise ?? 0,
      pendingPaise: spend?.pendingPaise ?? 0,
    },
    currentReceipts: expense.receipts.map((receipt) => ({ sha256: receipt.sha256, phash: receipt.phash })),
    history,
    rules,
  });

  const resultId = await db.$transaction(async (tx) => {
    await tx.duplicateMatch.deleteMany({ where: { expenseId: expense.id } });
    if (outcome.duplicates.length > 0) {
      await tx.duplicateMatch.createMany({
        data: outcome.duplicates.map((match) => ({
          expenseId: expense.id,
          matchedExpenseId: match.matchedExpenseId,
          level: match.level,
          reason: match.reason,
          score: match.score,
        })),
        skipDuplicates: true,
      });
    }

    const result = await tx.verificationResult.create({
      data: {
        expenseId: expense.id,
        status: outcome.status,
        riskScore: outcome.riskScore,
        triggeredRules: outcome.triggeredRules as unknown as object,
        explanation: outcome.explanation,
      },
    });

    if (expense.status !== "VERIFIED" && expense.status !== "REJECTED") {
      const nextStatus =
        outcome.status === "FLAGGED" ? "FLAGGED" : outcome.status === "WARNING" ? "UNDER_REVIEW" : "PENDING";
      await tx.expense.update({ where: { id: expense.id }, data: { status: nextStatus } });
    }

    await recordAudit(tx, {
      actorId: actorId ?? null,
      eventId: expense.eventId,
      action: "INTEGRITY_CHECK_RUN",
      entityType: "Expense",
      entityId: expense.id,
      description: `Integrity check finished with risk ${outcome.riskScore}/100 (${outcome.status}).`,
      metadata: {
        riskScore: outcome.riskScore,
        status: outcome.status,
        rules: outcome.triggeredRules.map((rule) => rule.key),
        duplicates: outcome.duplicates.length,
      },
    });

    return result.id;
  });

  return { outcome, verificationResultId: resultId };
}

export async function getVerificationForExpense(expenseId: string) {
  return db.verificationResult.findFirst({
    where: { expenseId },
    orderBy: { createdAt: "desc" },
    include: { expense: { include: { receipts: true } } },
  });
}
