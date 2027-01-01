import "server-only";

import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { Principal } from "@/lib/auth/session";
import { computeFinancialSnapshot, type ExpenseLike, type FinancialSnapshot } from "@/lib/finance/calc";

export type EventFinancialData = {
  event: {
    id: string;
    name: string;
    description: string;
    location: string;
    startDate: Date;
    endDate: Date;
    status: import("@prisma/client").EventStatus;
    totalBudgetPaise: number;
    createdById: string;
  };
  snapshot: FinancialSnapshot;
};

export async function loadEventFinancials(eventId: string): Promise<EventFinancialData | null> {
  return loadEventFinancialsWithWhere(eventId, { eventId });
}

/**
 * Role-scoped financial snapshot:
 * - ADMIN: every claim on the event.
 * - ORGANIZER: all verified event expenditure (approved, event-level) plus
 *   only their OWN pending/flagged/rejected claims.
 * - VIEWER: verified expenditure only; zero pending/flagged.
 */
export async function loadEventFinancialsFor(
  principal: Pick<Principal, "id" | "role">,
  eventId: string,
): Promise<EventFinancialData | null> {
  const where: Prisma.ExpenseWhereInput = { eventId };
  if (principal.role === "VIEWER") {
    where.status = "VERIFIED";
  } else if (principal.role === "ORGANIZER") {
    where.OR = [{ status: "VERIFIED" }, { submittedById: principal.id }];
  }
  return loadEventFinancialsWithWhere(eventId, where);
}

async function loadEventFinancialsWithWhere(
  eventId: string,
  expenseWhere: Prisma.ExpenseWhereInput,
): Promise<EventFinancialData | null> {
  const event = await db.event.findUnique({
    where: { id: eventId },
    include: { allocations: { orderBy: { name: "asc" } } },
  });
  if (!event) return null;

  const expenses = await db.expense.findMany({
    where: expenseWhere,
    select: {
      id: true,
      categoryId: true,
      amountPaise: true,
      taxPaise: true,
      status: true,
      isCorrection: true,
      correctionOfId: true,
      transactionDate: true,
    },
  });

  const snapshot = computeFinancialSnapshot(
    event.totalBudgetPaise,
    event.allocations.map((allocation) => ({
      id: allocation.id,
      name: allocation.name,
      allocatedPaise: allocation.allocatedPaise,
      plannedPaise: allocation.plannedPaise,
    })),
    expenses as ExpenseLike[],
  );

  return {
    event: {
      id: event.id,
      name: event.name,
      description: event.description,
      location: event.location,
      startDate: event.startDate,
      endDate: event.endDate,
      status: event.status,
      totalBudgetPaise: event.totalBudgetPaise,
      createdById: event.createdById,
    },
    snapshot,
  };
}

/** Approved spend only (used by viewer-facing pages). */
export async function loadPublicEventFinancials(eventId: string): Promise<FinancialSnapshot | null> {
  const data = await loadEventFinancialsWithWhere(eventId, { eventId, status: "VERIFIED" });
  if (!data) return null;
  return data.snapshot;
}

export async function loadEventExpenses(eventId: string) {
  return db.expense.findMany({
    where: { eventId },
    include: {
      category: { select: { id: true, name: true } },
      submittedBy: { select: { id: true, name: true, role: true } },
      reviewedBy: { select: { name: true } },
      receipts: { select: { id: true, fileName: true, mimeType: true, ocrStatus: true } },
      verificationResults: { orderBy: { createdAt: "desc" }, take: 1 },
      duplicateMatches: { include: { matchedExpense: { select: { id: true, reference: true } } } },
      _count: { select: { duplicateOf: true } },
    },
    orderBy: { submittedAt: "desc" },
  });
}
