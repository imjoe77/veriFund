import "server-only";

import type { LedgerTransactionType, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { MoneyError } from "@/lib/money";

type DbClient = Prisma.TransactionClient | typeof db;

export type LedgerAppendInput = {
  eventId: string;
  transactionType: LedgerTransactionType;
  referenceId: string;
  /** Signed integer paise. Positive = money in, negative = money out. */
  amountPaise: number;
  description: string;
  createdById: string;
  correctionOfId?: string | null;
  metadata?: Prisma.InputJsonValue;
};

/**
 * Append a finalized ledger entry. There is deliberately no update or delete
 * API for ledger entries: corrections are appended as new entries.
 */
export async function appendLedgerEntry(client: DbClient, input: LedgerAppendInput) {
  if (!Number.isSafeInteger(input.amountPaise)) {
    throw new MoneyError("Ledger amounts must be integers in paise.");
  }
  if (!input.description.trim()) {
    throw new Error("Ledger entries require a description.");
  }
  return client.ledgerEntry.create({
    data: {
      eventId: input.eventId,
      transactionType: input.transactionType,
      referenceId: input.referenceId,
      amountPaise: input.amountPaise,
      description: input.description,
      createdById: input.createdById,
      correctionOfId: input.correctionOfId ?? null,
      metadata: input.metadata,
    },
  });
}

export type LedgerFilters = {
  transactionType?: LedgerTransactionType;
  search?: string;
  from?: Date;
  to?: Date;
  page?: number;
  pageSize?: number;
  /** Hide informational settlement rows from non-administrator views. */
  excludeSettlements?: boolean;
};

export async function getEventLedger(eventId: string, filters: LedgerFilters = {}) {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(200, Math.max(10, filters.pageSize ?? 50));

  const where: Prisma.LedgerEntryWhereInput = { eventId };
  if (filters.transactionType) where.transactionType = filters.transactionType;
  else if (filters.excludeSettlements) where.transactionType = { not: "SETTLEMENT" };
  if (filters.from || filters.to) {
    where.createdAt = {
      ...(filters.from ? { gte: filters.from } : {}),
      ...(filters.to ? { lte: filters.to } : {}),
    };
  }
  if (filters.search) {
    const search = filters.search;
    where.OR = [
      { description: { contains: search, mode: "insensitive" } },
      { referenceId: { contains: search, mode: "insensitive" } },
    ];
  }

  const [entries, total] = await Promise.all([
    db.ledgerEntry.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        createdBy: { select: { name: true, role: true } },
        correctionOf: { select: { id: true, description: true, createdAt: true } },
        _count: { select: { corrections: true } },
      },
    }),
    db.ledgerEntry.count({ where }),
  ]);

  return { entries, total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}

/**
 * Ledger totals. Settlement rows are informational cash movements for expenses
 * that were already recognised, so they are excluded from the net position.
 */
export function summarizeLedger(entries: Array<{ transactionType: LedgerTransactionType; amountPaise: number }>) {
  let contributions = 0;
  let expenses = 0;
  let corrections = 0;
  let refunds = 0;
  let settlements = 0;
  let adjustments = 0;

  for (const entry of entries) {
    switch (entry.transactionType) {
      case "CONTRIBUTION":
        contributions += entry.amountPaise;
        break;
      case "EXPENSE":
        expenses += entry.amountPaise;
        break;
      case "CORRECTION":
        corrections += entry.amountPaise;
        break;
      case "REFUND":
        refunds += entry.amountPaise;
        break;
      case "SETTLEMENT":
        settlements += entry.amountPaise;
        break;
      case "ADJUSTMENT":
        adjustments += entry.amountPaise;
        break;
    }
  }

  const approvedExpensePaise = Math.abs(expenses) + -corrections + -refunds + -adjustments;

  return {
    contributionsPaise: contributions,
    approvedExpensePaise,
    correctionsDeltaPaise: corrections,
    refundsPaise: Math.abs(refunds),
    settlementsPaise: settlements,
    adjustmentsPaise: adjustments,
    balancePaise: contributions + expenses + corrections + refunds + adjustments,
  };
}
