import "server-only";

import type { ExpenseStatus, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { recordNotification } from "@/lib/notifications";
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

    await recordNotification(tx, {
      type: "EXPENSE_SUBMITTED",
      title: "Expense awaiting review",
      message: `${principal.name} submitted ${created.reference} for ₹${(created.amountPaise / 100).toLocaleString("en-IN")} — ${created.vendorName}.`,
      href: `/expenses/${created.id}`,
      eventId: input.eventId,
      actorId: principal.id,
      entityType: "Expense",
      entityId: created.id,
    });

    return created;
  });

  // Run integrity checks after the claim is committed. A failure must not lose
  // the claim; the expense remains pending and the error is surfaced to the UI.
  try {
    const verification = await runVerificationForExpense(expense.id, principal.id);
    const { outcome } = verification;
    if (outcome.status === "FLAGGED" || outcome.duplicates.length > 0) {
      await recordNotification(db, {
        type: "INTEGRITY_FLAGGED",
        title: outcome.duplicates.length > 0 ? "Possible duplicate expense" : "High-risk expense flagged",
        message: `${expense.reference} (${expense.vendorName}) scored ${outcome.riskScore}/100${outcome.duplicates.length > 0 ? ` with ${outcome.duplicates.length} duplicate match(es)` : ""}.`,
        href: `/expenses/${expense.id}`,
        eventId: expense.eventId,
        actorId: principal.id,
        entityType: "Expense",
        entityId: expense.id,
      }).catch((notificationError) => {
        console.error("Failed to record integrity notification for", expense.id, notificationError);
      });
    }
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
  if (principal.role === "VIEWER") throw new Error("Viewers cannot edit expenses.");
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

    await recordNotification(tx, {
      type: "EXPENSE_UPDATED",
      title: "Expense updated for review",
      message: `${principal.name} updated ${expense.reference} (${expense.vendorName}) to ₹${(input.amountPaise / 100).toLocaleString("en-IN")}.`,
      href: `/expenses/${expenseId}`,
      eventId: expense.eventId,
      actorId: principal.id,
      entityType: "Expense",
      entityId: expenseId,
    });
  });

  const { outcome } = await runVerificationForExpense(expenseId, principal.id);
  if (outcome.status === "FLAGGED" || outcome.duplicates.length > 0) {
    await recordNotification(db, {
      type: "INTEGRITY_FLAGGED",
      title: outcome.duplicates.length > 0 ? "Possible duplicate expense" : "High-risk expense flagged",
      message: `${expense.reference} (${expense.vendorName}) scored ${outcome.riskScore}/100${outcome.duplicates.length > 0 ? ` with ${outcome.duplicates.length} duplicate match(es)` : ""}.`,
      href: `/expenses/${expenseId}`,
      eventId: expense.eventId,
      actorId: principal.id,
      entityType: "Expense",
      entityId: expenseId,
    }).catch((notificationError) => {
      console.error("Failed to record integrity notification for", expenseId, notificationError);
    });
  }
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

    // Direct outcome notification to the submitter. Broadcast review activity
    // stays separate in the administrator feed (recipientId = null).
    if (expense.submittedById !== principal.id) {
      const amount = `₹${(expense.amountPaise / 100).toLocaleString("en-IN")}`;
      const reason = notes?.trim();
      if (decision === "APPROVE") {
        await recordNotification(tx, {
          type: "EXPENSE_APPROVED",
          title: "Your expense was approved",
          message: `${expense.reference} (${expense.vendorName}, ${amount}) was approved and posted to the ledger. A reimbursement settlement is now pending.`,
          href: `/expenses/${expenseId}`,
          eventId: expense.eventId,
          actorId: principal.id,
          recipientId: expense.submittedById,
          entityType: "Expense",
          entityId: expenseId,
        });
      } else if (decision === "REJECT") {
        await recordNotification(tx, {
          type: "EXPENSE_REJECTED",
          title: "Your expense was rejected",
          message: `${expense.reference} (${expense.vendorName}, ${amount}) was rejected.${reason ? ` Reason: ${reason}` : " No ledger entry was created."}`,
          href: `/expenses/${expenseId}`,
          eventId: expense.eventId,
          actorId: principal.id,
          recipientId: expense.submittedById,
          entityType: "Expense",
          entityId: expenseId,
        });
      } else {
        await recordNotification(tx, {
          type: "EXPENSE_CORRECTION_REQUESTED",
          title: "Correction requested on your expense",
          message: `${expense.reference} (${expense.vendorName}, ${amount}) needs a correction.${reason ? ` Reason: ${reason}` : ""} Edit the claim and resubmit it.`,
          href: `/expenses/${expenseId}`,
          eventId: expense.eventId,
          actorId: principal.id,
          recipientId: expense.submittedById,
          entityType: "Expense",
          entityId: expenseId,
        });
      }
    }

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

    if (original.submittedById !== principal.id) {
      await recordNotification(tx, {
        type: "EXPENSE_CORRECTED",
        title: "Your expense was corrected",
        message: `${original.reference} (${original.vendorName}) was corrected to ₹${(input.amountPaise / 100).toLocaleString("en-IN")}. Reason: ${input.reason}`,
        href: `/expenses/${correction.id}`,
        eventId: original.eventId,
        actorId: principal.id,
        recipientId: original.submittedById,
        entityType: "Expense",
        entityId: correction.id,
      });
    }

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

  // Event scope and the optional event filter must intersect, never replace
  // each other. An explicit eventId outside scope returns nothing.
  if (scope !== "ALL") {
    if (filters.eventId) {
      if (!scope.includes(filters.eventId)) return [];
      where.eventId = filters.eventId;
    } else {
      where.eventId = { in: scope };
    }
  } else if (filters.eventId) {
    where.eventId = filters.eventId;
  }

  // Organizers only ever see their own claims in list/register views.
  if (principal.role === "ORGANIZER") {
    if (filters.submittedById && filters.submittedById !== principal.id) return [];
    where.submittedById = principal.id;
  } else if (filters.submittedById) {
    where.submittedById = filters.submittedById;
  }

  // Viewers only ever see verified expenditure.
  if (principal.role === "VIEWER") {
    if (filters.status && filters.status !== "VERIFIED") return [];
    where.status = "VERIFIED";
  } else if (filters.status) {
    where.status = filters.status;
  }

  if (filters.categoryId) where.categoryId = filters.categoryId;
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
  // The review queue is strictly an administrator view. Returning an empty
  // queue for everyone else also prevents pending/flagged aggregates leaking.
  if (principal.role !== "ADMIN") return [];
  const scope = await getAccessibleEventIds(principal);
  if (scope !== "ALL") {
    if (eventId) {
      if (!scope.includes(eventId)) return [];
    } else if (scope.length === 0) {
      return [];
    }
  }
  return db.expense.findMany({
    where: {
      ...(eventId ? { eventId } : scope === "ALL" ? {} : { eventId: { in: scope } }),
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
