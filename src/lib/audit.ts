import "server-only";

import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

export type AuditInput = {
  actorId?: string | null;
  eventId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  description: string;
  metadata?: Prisma.InputJsonValue;
};

type DbClient = Prisma.TransactionClient | typeof db;

/** Append an audit record. Must be called inside the same transaction as the mutation. */
export async function recordAudit(client: DbClient, input: AuditInput) {
  return client.auditLog.create({
    data: {
      actorId: input.actorId ?? null,
      eventId: input.eventId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      description: input.description,
      metadata: input.metadata,
    },
  });
}
