import "server-only";

import type { ExpenseStatus, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { assertEventWrite, assertEventReview, getAccessibleEventIds, getEventAccess } from "@/lib/auth/access";
import type { Principal } from "@/lib/auth/session";
import { appendLedgerEntry } from "@/lib/services/ledger";
import { createSettlementForExpense } from "@/lib/services/settlements";
import { runVerificationForExpense } from "@/lib/services/integrity";
import { generateReference } from "@/lib/references";
import { MAX_AMOUNT_PAISE } from "@/lib/money";

export type ExpenseInput = {
  eventId: string;
  categoryId: string;
  vendorName: string;
  description: string;
  amountPaise: number;
  taxPaise: number;
  transactionDate: Date;
  invoiceNumber?: string;
  receiptIds?: string[];
};

function validateAmounts(amountPaise: number, taxPaise: number) {
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw new Error("Expense amount must be a positive value.");
  }
  if (amountPaise > MAX_AMOUNT_PAISE) throw new Error("Expense amount is larger than supported.");
  if (!Number.isSafeInteger(taxPaise) || taxPaise < 0) throw new Error("Tax amount is invalid.");
  if (taxPaise > amountPaise) throw new Error("Tax cannot exceed the total expense amount.");
}

async function assertCategoryBelongs(eventId: string, categoryId: string) {
  const category = await db.budgetAllocation.findFirst({ where: { id: categoryId, eventId } });
  if (!category) throw new Error("Selected budget category does not belong to this event.");
  return category;
}

export async function createExpense(principal: Principal, input: ExpenseInput) {
  const access = await assertEventWrite(input.eventId);
  if (access.event.status === "ARCHIVED") throw new Error("Archived events are read-only.");
  validateAmounts(input.amountPaise, input.taxPaise);
  await assertCategoryBelongs(input.eventId, input.categoryId);

  const reference = generateReference("EXP", input.transactionDate);
  const receiptIds = input.receiptIds ?? [];

  const expense = await db.$transaction(async (tx) => {
    const created = await tx.expense.create({
      data: {
        reference,
        eventId: input.eventId,
        categoryId: input.categoryId,
        vendorName: input.vendorName,
        description: input.description,
        amountPaise: input.amountPaise,
        taxPaise: input.taxPaise,
        transactionDate: input.transactionDate,
        invoiceNumber: input.invoiceNumber?.trim() || null,
        submittedById: principal.id,
      },
    });

    if (receiptIds.length > 0) {
      const linked = await tx.receipt.updateMany({
        where: { id: { in: receiptIds }, uploadedById: principal.id, expenseId: null },
        data: { expenseId: created.id },
      });
      if (linked.count !== receiptIds.length) {
        throw new Error("One or more receipts are no longer available. Re-upload and try again.");
      }
    }

    await recordAudit(tx, {
      actorId: principal.id,
      eventId: input.eventId,
      action: "EXPENSE_SUBMITTED",
      entityType: "Expense",
      entityId: created.id,
      description: `Expense ${created.reference} submitted for ₹${(created.amountPaise / 100).toLocaleString("en-IN")}.`,
      metadata: { reference: created.reference, categoryId: created.categoryId },
    });

    return created;
  });

  // Run integrity checks after the claim is committed. A failure must not lose
  // the claim; the expense remains pending and the error is surfaced to the UI.
  try {
    await runVerificationForExpense(expense.id, principal.id);
  } catch (error) {
    console.error("Integrity check failed for", expense.id, error);
    await recordAudit(db, {
      actorId: principal.id,
      eventId: input.eventId,
      action: "INTEGRITY_CHECK_FAILED",
      entityType: "Expense",
      entityId: expense.id,
      description: `Integrity check could not complete: ${(error as Error).message}`,
    }).catch(() => undefined);
    throw new Error(
      "Expense was saved, but the integrity engine could not complete. It is pending manual review.",
    );
  }

  return db.expense.findUniqueOrThrow({ where: { id: expense.id } });
}

export async function updateExpense(principal: Principal, expenseId: string, input: ExpenseInput) {
  const expense = await db.expense.findUnique({ where: { id: expenseId } });
  if (!expense) throw new Error("Expense not found.");
  const access = await getEventAccess(expense.eventId);
  if (!access) throw new Error("Expense not found.");
  if (!access.canReview && expense.submittedById !== principal.id) {
    throw new Error("You can only edit your own expenses.");
  }
  if (expense.status === "VERIFIED" || expense.status === "REJECTED") {
    throw new Error("Approved or rejected expenses are immutable. Use a correction record instead.");
  }
  if (expense.isCorrection) throw new Error("Correction records cannot be edited.");
  if (access.event.status === "ARCHIVED") throw new Error("Archived events are read-only.");

  validateAmounts(input.amountPaise, input.taxPaise);
  if (input.eventId !== expense.eventId) throw new Error("Expense event cannot be changed.");
  await assertCategoryBelongs(input.eventId, input.categoryId);

  await db.$transaction(async (tx) => {
    await tx.expense.update({
      where: { id: expenseId },
      data: {
        categoryId: input.categoryId,
        vendorName: input.vendorName,
        description: input.description,
        amountPaise: input.amountPaise,
        taxPaise: input.taxPaise,
        transactionDate: input.transactionDate,
        invoiceNumber: input.invoiceNumber?.trim() || null,
        status: "PENDING",
        reviewNotes: null,
      },
    });

    if (input.receiptIds) {
      await tx.receipt.updateMany({
        where: { expenseId, id: { notIn: input.receiptIds } },
        data: { expenseId: null },
      });
      await tx.receipt.updateMany({
        where: { id: { in: input.receiptIds }, uploadedById: principal.id, OR: [{ expenseId: null }, { expenseId }] },
        data: { expenseId },
      });
    }

    await recordAudit(tx, {
      actorId: principal.id,
      eventId: expense.eventId,
      action: "EXPENSE_UPDATED",
      entityType: "Expense",
      entityId: expenseId,
      description: `Expense ${expense.reference} updated before approval.`,
      metadata: {
        previousAmountPaise: expense.amountPaise,
        amountPaise: input.amountPaise,
        previousStatus: expense.status,
      },
    });
  });

  await runVerificationForExpense(expenseId, principal.id);
  return db.expense.findUniqueOrThrow({ where: { id: expenseId } });
}

export type ReviewDecision = "APPROVE" | "REJECT" | "REQUEST_CORRECTION";

/**
 * Administrator review. Guards with a conditional update so two concurrent
 * approvals can never both post a ledger entry or settlement.
 */
export async function reviewExpense(
  principal: Principal,
  expenseId: string,
  decision: ReviewDecision,
  notes?: string,
) {
  const expense = await db.expense.findUnique({
    where: { id: expenseId },
    include: { category: true },
  });
  if (!expense) throw new Error("Expense not found.");
  await assertEventReview(expense.eventId);

  if (expense.status === "VERIFIED" || expense.status === "REJECTED") {
    throw new Error("This expense has already been finalized.");
  }
  if (decision === "APPROVE" && !notes && expense.status === "FLAGGED") {
    // Allowed, but the audit log records that a flagged claim was approved.
  }

  return db.$transaction(async (tx) => {
    const guard = await tx.expense.updateMany({
      where: { id: expenseId, status: { in: ["PENDING", "UNDER_REVIEW", "FLAGGED"] } },
      data:
        decision === "APPROVE"
          ? {
              status: "VERIFIED",
              reviewedById: principal.id,
              reviewedAt: new Date(),
              reviewNotes: notes ?? expense.reviewNotes,
            }
          : decision === "REJECT"
            ? {
                status: "REJECTED",
                reviewedById: principal.id,
                reviewedAt: new Date(),
                reviewNotes: notes ?? null,
              }
            : {
                status: "UNDER_REVIEW",
                reviewedById: principal.id,
                reviewedAt: new Date(),
                reviewNotes: notes ?? "Correction requested by administrator.",
              },
    });

    if (guard.count === 0) {
      throw new Error("Expense was already reviewed by another administrator. Refresh and try again.");
    }

    if (decision === "APPROVE") {
      await appendLedgerEntry(tx, {
        eventId: expense.eventId,
        transactionType: "EXPENSE",
        referenceId: expense.id,
        amountPaise: -expense.amountPaise,
        description: `Approved expense ${expense.reference} — ${expense.vendorName} (${expense.category.name})`,
        createdById: principal.id,
        metadata: {
          reference: expense.reference,
          invoiceNumber: expense.invoiceNumber,
          category: expense.category.name,
          submittedById: expense.submittedById,
        },
      });

      const existingSettlement = await tx.settlement.findUnique({ where: { expenseId } });
      if (!existingSettlement) {
        await createSettlementForExpense(tx, {
          eventId: expense.eventId,
          organizerId: expense.submittedById,
          expenseId: expense.id,
          amountPaise: expense.amountPaise,
        });
      }
    }

    await recordAudit(tx, {
      actorId: principal.id,
      eventId: expense.eventId,
      action: `EXPENSE_${decision}`,
      entityType: "Expense",
      entityId: expenseId,
      description:
        decision === "APPROVE"
          ? `Expense ${expense.reference} approved for ₹${(expense.amountPaise / 100).toLocaleString("en-IN")}.`
          : decision === "REJECT"
            ? `Expense ${expense.reference} rejected.`
            : `Correction requested for expense ${expense.reference}.`,
      metadata: {
        notes: notes ?? null,
        amountPaise: expense.amountPaise,
        riskScore: undefined,
      },
    });

    return tx.expense.findUniqueOrThrow({ where: { id: expenseId } });
  });
}

export type CorrectionInput = { expenseId: string; amountPaise: number; reason: string };

/**
 * Corrections never mutate an approved expense. A new immutable correction
 * record is appended and the ledger receives a delta entry referencing the
 * original ledger entry.
 */
export async function createExpenseCorrection(principal: Principal, input: CorrectionInput) {
  if (principal.role !== "ADMIN") throw new Error("Only administrators can approve corrections.");
  const original = await db.expense.findUnique({
    where: { id: input.expenseId },
    include: { settlement: true },
  });
  if (!original) throw new Error("Expense not found.");
  await assertEventReview(original.eventId);
  if (original.isCorrection) throw new Error("Correction records cannot be corrected again.");
  if (original.status !== "VERIFIED") throw new Error("Only approved expenses can be corrected.");
  if (original.settlement?.status === "PAID") {
    throw new Error("The reimbursement for this expense is already paid. Record a refund instead.");
  }
  validateAmounts(input.amountPaise, 0);
  if (input.amountPaise === original.amountPaise) throw new Error("Correction amount is unchanged.");

  const delta = input.amountPaise - original.amountPaise;

  return db.$transaction(async (tx) => {
    const originalLedger = await tx.ledgerEntry.findFirst({
      where: { eventId: original.eventId, referenceId: original.id, transactionType: "EXPENSE" },
    });
    if (!originalLedger) throw new Error("Original ledger entry not found; cannot append a correction.");

    const correction = await tx.expense.create({
      data: {
        reference: generateReference("EXP"),
        eventId: original.eventId,
        categoryId: original.categoryId,
        vendorName: original.vendorName,
        description: `Correction of ${original.reference}: ${input.reason}`,
        amountPaise: input.amountPaise,
        taxPaise: 0,
        transactionDate: original.transactionDate,
        invoiceNumber: original.invoiceNumber,
        status: "VERIFIED",
        submittedById: original.submittedById,
        reviewedById: principal.id,
        reviewedAt: new Date(),
        reviewNotes: input.reason,
        isCorrection: true,
        correctionOfId: original.id,
      },
    });

    await appendLedgerEntry(tx, {
      eventId: original.eventId,
      transactionType: "CORRECTION",
      referenceId: correction.id,
      amountPaise: delta,
      description: `Correction ${original.reference} → ₹${(input.amountPaise / 100).toLocaleString("en-IN")} (${input.reason})`,
      createdById: principal.id,
      correctionOfId: originalLedger.id,
      metadata: {
        originalExpenseId: original.id,
        correctionExpenseId: correction.id,
        deltaPaise: delta,
      },
    });

    if (original.settlement) {
      await tx.settlement.update({
        where: { id: original.settlement.id },
        data: { approvedAmountPaise: input.amountPaise },
      });
    }

    await recordAudit(tx, {
      actorId: principal.id,
      eventId: original.eventId,
      action: "EXPENSE_CORRECTED",
      entityType: "Expense",
      entityId: correction.id,
      description: `Correction of ${original.reference} from ₹${(original.amountPaise / 100).toLocaleString("en-IN")} to ₹${(input.amountPaise / 100).toLocaleString("en-IN")}.`,
      metadata: { originalExpenseId: original.id, deltaPaise: delta, reason: input.reason },
    });

    return correction;
  });
}

export type ExpenseFilters = {
  eventId?: string;
  status?: ExpenseStatus;
  categoryId?: string;
  search?: string;
  submittedById?: string;
};

export async function listExpenses(principal: Principal, filters: ExpenseFilters = {}) {
  const scope = await getAccessibleEventIds(principal);
  const where: Prisma.ExpenseWhereInput = {};
  if (scope !== "ALL") where.eventId = { in: scope };
  if (filters.eventId) where.eventId = filters.eventId;
  if (filters.status) where.status = filters.status;
  if (filters.categoryId) where.categoryId = filters.categoryId;
  if (filters.submittedById) where.submittedById = filters.submittedById;
  if (principal.role === "VIEWER") where.status = "VERIFIED";
  if (filters.search) {
    where.OR = [
      { reference: { contains: filters.search, mode: "insensitive" } },
      { vendorName: { contains: filters.search, mode: "insensitive" } },
      { invoiceNumber: { contains: filters.search, mode: "insensitive" } },
      { description: { contains: filters.search, mode: "insensitive" } },
    ];
  }

  return db.expense.findMany({
    where,
    include: {
      event: { select: { id: true, name: true } },
      category: { select: { name: true } },
      submittedBy: { select: { name: true } },
      receipts: { select: { id: true } },
      verificationResults: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true, riskScore: true } },
      _count: { select: { duplicateMatches: true } },
    },
    orderBy: { submittedAt: "desc" },
    take: 200,
  });
}

export async function getExpenseDetail(expenseId: string) {
  return db.expense.findUnique({
    where: { id: expenseId },
    include: {
      event: { select: { id: true, name: true, startDate: true, endDate: true, status: true } },
      category: true,
      submittedBy: { select: { id: true, name: true, email: true, role: true } },
      reviewedBy: { select: { name: true } },
      receipts: true,
      settlement: true,
      correctionOf: { select: { id: true, reference: true, amountPaise: true } },
      corrections: { select: { id: true, reference: true, amountPaise: true, createdAt: true } },
      verificationResults: { orderBy: { createdAt: "desc" } },
      duplicateMatches: {
        include: {
          matchedExpense: {
            select: {
              id: true,
              reference: true,
              vendorName: true,
              amountPaise: true,
              status: true,
              submittedAt: true,
              submittedBy: { select: { name: true } },
            },
          },
        },
      },
      duplicateOf: {
        include: {
          expense: {
            select: {
              id: true,
              reference: true,
              vendorName: true,
              amountPaise: true,
              status: true,
              submittedAt: true,
              submittedBy: { select: { name: true } },
            },
          },
        },
      },
    },
  });
}

export async function getReviewQueue(principal: Principal, eventId?: string) {
  // Viewers have no review role; returning an empty queue also prevents
  // pending/flagged amounts from leaking into aggregate dashboard widgets.
  if (principal.role === "VIEWER") return [];
  const scope = await getAccessibleEventIds(principal);
  return db.expense.findMany({
    where: {
      ...(scope === "ALL" ? {} : { eventId: { in: scope } }),
      ...(eventId ? { eventId } : {}),
      status: { in: ["PENDING", "UNDER_REVIEW", "FLAGGED"] },
    },
    include: {
      event: { select: { id: true, name: true } },
      category: { select: { name: true } },
      submittedBy: { select: { name: true } },
      receipts: { select: { id: true } },
      verificationResults: { orderBy: { createdAt: "desc" }, take: 1 },
      duplicateMatches: { select: { id: true } },
    },
    orderBy: [{ status: "desc" }, { submittedAt: "asc" }],
    take: 100,
  });
}
