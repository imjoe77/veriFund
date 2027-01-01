import "server-only";

import type { Prisma, SettlementStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { recordNotification } from "@/lib/notifications";
import { appendLedgerEntry } from "@/lib/services/ledger";
import { assertEventReview } from "@/lib/auth/access";
import { getAccessibleEventIds } from "@/lib/auth/access";
import type { Principal } from "@/lib/auth/session";
import { renderReference } from "@/lib/services/references";

export async function getSettlementsForEvent(eventId: string, organizerId?: string) {
  return db.settlement.findMany({
    where: { eventId, ...(organizerId ? { organizerId } : {}) },
    include: {
      organizer: { select: { id: true, name: true, email: true } },
      expense: {
        select: {
          id: true,
          reference: true,
          vendorName: true,
          amountPaise: true,
          category: { select: { name: true } },
        },
      },
      approvedBy: { select: { name: true } },
      paidBy: { select: { name: true } },
    },
    orderBy: [{ status: "asc" }, { requestedAt: "desc" }],
  });
}

export async function getSettlementsForPrincipal(
  principal: Principal,
  filters: { eventId?: string; status?: SettlementStatus; organizerId?: string } = {},
) {
  // Viewers have no settlement workflow access.
  if (principal.role === "VIEWER") return [];
  const scope = await getAccessibleEventIds(principal);
  const where: Prisma.SettlementWhereInput = {};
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
  if (filters.status) where.status = filters.status;
  // Organizers always see only the reimbursements owed to them, regardless of
  // what the caller passes. Administrators may filter by organizer when needed.
  if (principal.role === "ORGANIZER") {
    where.organizerId = principal.id;
  } else if (filters.organizerId) {
    where.organizerId = filters.organizerId;
  }

  return db.settlement.findMany({
    where,
    include: {
      event: { select: { id: true, name: true } },
      organizer: { select: { name: true, email: true } },
      expense: { select: { id: true, reference: true, vendorName: true } },
      approvedBy: { select: { name: true } },
      paidBy: { select: { name: true } },
    },
    orderBy: { requestedAt: "desc" },
  });
}

export async function transitionSettlement(
  principal: Principal,
  settlementId: string,
  action: "APPROVE" | "PAY" | "REJECT",
  notes?: string,
) {
  const settlement = await db.settlement.findUnique({
    where: { id: settlementId },
    include: { expense: { select: { reference: true } } },
  });
  if (!settlement) throw new Error("Settlement not found.");
  await assertEventReview(settlement.eventId);

  const expectedFrom: SettlementStatus[] =
    action === "APPROVE" ? ["PENDING"] : action === "PAY" ? ["APPROVED"] : ["PENDING", "APPROVED"];
  if (!expectedFrom.includes(settlement.status)) {
    throw new Error(
      action === "PAY"
        ? "Only approved settlements can be marked as paid."
        : `A ${settlement.status.toLowerCase()} settlement cannot be ${action.toLowerCase()}d.`,
    );
  }

  return db.$transaction(async (tx) => {
    const guard = await tx.settlement.updateMany({
      where: { id: settlementId, status: settlement.status },
      data:
        action === "APPROVE"
          ? {
              status: "APPROVED",
              approvedById: principal.id,
              approvedAt: new Date(),
              notes: notes ?? settlement.notes,
            }
          : action === "PAY"
            ? {
                status: "PAID",
                paidById: principal.id,
                paidAt: new Date(),
                notes: notes ?? settlement.notes,
              }
            : { status: "REJECTED", notes: notes ?? settlement.notes },
    });
    if (guard.count === 0) {
      throw new Error("Settlement changed while you were reviewing it. Refresh and try again.");
    }

    if (action === "PAY") {
      await appendLedgerEntry(tx, {
        eventId: settlement.eventId,
        transactionType: "SETTLEMENT",
        referenceId: settlement.id,
        amountPaise: settlement.approvedAmountPaise,
        description: `Reimbursement paid for ${settlement.expense.reference} (already recognised as approved expense)`,
        createdById: principal.id,
        metadata: { informational: true, expenseReference: settlement.expense.reference },
      });
    }

    await recordAudit(tx, {
      actorId: principal.id,
      eventId: settlement.eventId,
      action: `SETTLEMENT_${action}`,
      entityType: "Settlement",
      entityId: settlement.id,
      description: `Settlement ${settlement.reference} ${action.toLowerCase()}d.`,
      metadata: { notes: notes ?? null, amountPaise: settlement.approvedAmountPaise },
    });

    if (settlement.organizerId !== principal.id) {
      const amount = `₹${(settlement.approvedAmountPaise / 100).toLocaleString("en-IN")}`;
      const reason = notes?.trim();
      const base = {
        href: `/settlements?eventId=${settlement.eventId}`,
        eventId: settlement.eventId,
        actorId: principal.id,
        recipientId: settlement.organizerId,
        entityType: "Settlement",
        entityId: settlement.id,
      };
      if (action === "APPROVE") {
        await recordNotification(tx, {
          ...base,
          type: "SETTLEMENT_APPROVED",
          title: "Your reimbursement was approved",
          message: `${settlement.reference} for ${settlement.expense.reference} (${amount}) was approved and is ready for payment.${reason ? ` Note: ${reason}` : ""}`,
        });
      } else if (action === "PAY") {
        await recordNotification(tx, {
          ...base,
          type: "SETTLEMENT_PAID",
          title: "Your reimbursement was paid",
          message: `${settlement.reference} for ${settlement.expense.reference} (${amount}) has been marked as paid.${reason ? ` Note: ${reason}` : ""}`,
        });
      } else {
        await recordNotification(tx, {
          ...base,
          type: "SETTLEMENT_REJECTED",
          title: "Your reimbursement was rejected",
          message: `${settlement.reference} for ${settlement.expense.reference} (${amount}) was rejected.${reason ? ` Reason: ${reason}` : ""}`,
        });
      }
    }

    return tx.settlement.findUniqueOrThrow({ where: { id: settlementId } });
  });
}

export async function getSettlementSummary(principal: Principal, eventId?: string) {
  const summary = {
    pending: { count: 0, amountPaise: 0 },
    approved: { count: 0, amountPaise: 0 },
    paid: { count: 0, amountPaise: 0 },
    rejected: { count: 0, amountPaise: 0 },
  };
  // Viewers have no settlement visibility, even in aggregate.
  if (principal.role === "VIEWER") return summary;

  const scope = await getAccessibleEventIds(principal);
  const where: Prisma.SettlementWhereInput = {};
  if (scope !== "ALL") {
    if (eventId) {
      if (!scope.includes(eventId)) return summary;
      where.eventId = eventId;
    } else {
      where.eventId = { in: scope };
    }
  } else if (eventId) {
    where.eventId = eventId;
  }
  // Organizers see only reimbursements owed to them, even in aggregate.
  if (principal.role === "ORGANIZER") where.organizerId = principal.id;

  const grouped = await db.settlement.groupBy({
    by: ["status"],
    where,
    _sum: { approvedAmountPaise: true },
    _count: { _all: true },
  });

  for (const row of grouped) {
    const key = row.status.toLowerCase() as keyof typeof summary;
    summary[key] = {
      count: row._count._all,
      amountPaise: row._sum.approvedAmountPaise ?? 0,
    };
  }
  return summary;
}

/** Used by the expense approval transaction. */
export async function createSettlementForExpense(
  tx: Prisma.TransactionClient,
  input: { eventId: string; organizerId: string; expenseId: string; amountPaise: number },
) {
  return tx.settlement.create({
    data: {
      reference: renderReference("SET"),
      eventId: input.eventId,
      organizerId: input.organizerId,
      expenseId: input.expenseId,
      approvedAmountPaise: input.amountPaise,
    },
  });
}
