import "server-only";

import type { ContributionType, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { assertEventWrite } from "@/lib/auth/access";
import { appendLedgerEntry } from "@/lib/services/ledger";
import { generateReference } from "@/lib/references";
import type { Principal } from "@/lib/auth/session";
import { MAX_AMOUNT_PAISE } from "@/lib/money";

export type ContributionInput = {
  eventId: string;
  contributorName: string;
  contributorEmail?: string;
  contributorPhone?: string;
  amountPaise: number;
  type: ContributionType;
  description?: string;
  contributedAt: Date;
};

export async function createContribution(principal: Principal, input: ContributionInput) {
  const access = await assertEventWrite(input.eventId);
  if (access.event.status === "ARCHIVED") throw new Error("Archived events cannot accept contributions.");
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new Error("Contribution amount must be a positive value.");
  }
  if (input.amountPaise > MAX_AMOUNT_PAISE) throw new Error("Contribution amount is too large.");

  const reference = generateReference("CON", input.contributedAt);

  return db.$transaction(async (tx) => {
    const contribution = await tx.contribution.create({
      data: {
        reference,
        eventId: input.eventId,
        contributorName: input.contributorName,
        contributorEmail: input.contributorEmail || null,
        contributorPhone: input.contributorPhone || null,
        amountPaise: input.amountPaise,
        type: input.type,
        description: input.description || null,
        contributedAt: input.contributedAt,
        recordedById: principal.id,
      },
    });

    await appendLedgerEntry(tx, {
      eventId: input.eventId,
      transactionType: "CONTRIBUTION",
      referenceId: contribution.id,
      amountPaise: contribution.amountPaise,
      description: `Contribution from ${contribution.contributorName} (${contribution.type.toLowerCase()})`,
      createdById: principal.id,
      metadata: { reference: contribution.reference, type: contribution.type },
    });

    await recordAudit(tx, {
      actorId: principal.id,
      eventId: input.eventId,
      action: "CONTRIBUTION_RECORDED",
      entityType: "Contribution",
      entityId: contribution.id,
      description: `₹${(contribution.amountPaise / 100).toLocaleString("en-IN")} contribution recorded from ${contribution.contributorName}.`,
      metadata: { reference: contribution.reference, type: contribution.type },
    });

    return contribution;
  });
}

export async function listContributions(eventId: string, filters: { search?: string } = {}) {
  const where: Prisma.ContributionWhereInput = { eventId };
  if (filters.search) {
    where.OR = [
      { contributorName: { contains: filters.search, mode: "insensitive" } },
      { reference: { contains: filters.search, mode: "insensitive" } },
      { description: { contains: filters.search, mode: "insensitive" } },
    ];
  }
  return db.contribution.findMany({
    where,
    include: { recordedBy: { select: { name: true, role: true } } },
    orderBy: { contributedAt: "desc" },
  });
}
