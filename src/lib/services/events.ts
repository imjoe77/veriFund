import "server-only";

import type { EventMemberRole, EventStatus, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { recordNotification } from "@/lib/notifications";
import { requireAdmin, type Principal } from "@/lib/auth/session";
import { assertEventWrite, assertEventReview, getEventAccess } from "@/lib/auth/access";
import { MAX_AMOUNT_PAISE } from "@/lib/money";

export type AllocationInput = {
  name: string;
  allocatedPaise: number;
  plannedPaise: number;
  notes?: string;
};

export type CreateEventInput = {
  name: string;
  description: string;
  location: string;
  startDate: Date;
  endDate: Date;
  totalBudgetPaise: number;
  status: EventStatus;
  allocations?: AllocationInput[];
  members?: Array<{ userId: string; role: EventMemberRole }>;
};

function assertBudget(totalBudgetPaise: number) {
  if (!Number.isSafeInteger(totalBudgetPaise) || totalBudgetPaise <= 0) {
    throw new Error("Event budget must be a positive amount.");
  }
  if (totalBudgetPaise > MAX_AMOUNT_PAISE) {
    throw new Error("Event budget is larger than the supported maximum.");
  }
}

export function validateAllocations(totalBudgetPaise: number, allocations: AllocationInput[]) {
  if (allocations.length === 0) throw new Error("Add at least one budget category.");
  const total = allocations.reduce((sum, allocation) => {
    if (!Number.isSafeInteger(allocation.allocatedPaise) || allocation.allocatedPaise < 0) {
      throw new Error("Category allocations must be positive amounts.");
    }
    if (allocation.plannedPaise < 0 || allocation.plannedPaise > allocation.allocatedPaise * 2) {
      throw new Error("Planned spend must be between zero and twice the allocation.");
    }
    return sum + allocation.allocatedPaise;
  }, 0);
  if (total > totalBudgetPaise) {
    throw new Error("Category allocations cannot exceed the total event budget.");
  }
  const names = new Set(allocations.map((allocation) => allocation.name.trim().toLowerCase()));
  if (names.size !== allocations.length) throw new Error("Category names must be unique.");
  return total;
}

export async function createEvent(principal: Principal, input: CreateEventInput) {
  if (principal.role !== "ADMIN") throw new Error("Only administrators can create events.");
  assertBudget(input.totalBudgetPaise);
  const allocations = input.allocations ?? [];
  // Events are created before categories are allocated; the budget page enforces
  // at least one category. Validate only when allocations are supplied here.
  if (allocations.length > 0) validateAllocations(input.totalBudgetPaise, allocations);

  return db.$transaction(async (tx) => {
    const event = await tx.event.create({
      data: {
        name: input.name,
        description: input.description,
        location: input.location,
        startDate: input.startDate,
        endDate: input.endDate,
        totalBudgetPaise: input.totalBudgetPaise,
        status: input.status,
        createdById: principal.id,
        allocations: {
          create: allocations.map((allocation) => ({
            name: allocation.name,
            allocatedPaise: allocation.allocatedPaise,
            plannedPaise: allocation.plannedPaise,
            notes: allocation.notes,
          })),
        },
        members: input.members?.length
          ? {
              create: input.members.map((member) => ({
                userId: member.userId,
                role: member.role,
              })),
            }
          : undefined,
      },
    });

    await recordAudit(tx, {
      actorId: principal.id,
      eventId: event.id,
      action: "EVENT_CREATED",
      entityType: "Event",
      entityId: event.id,
      description: `Event "${event.name}" created with a budget of ₹${(input.totalBudgetPaise / 100).toLocaleString("en-IN")}.`,
      metadata: { totalBudgetPaise: input.totalBudgetPaise },
    });

    return event;
  });
}

export async function updateEvent(
  principal: Principal,
  eventId: string,
  input: Omit<CreateEventInput, "allocations" | "members">,
) {
  const access = await assertEventReview(eventId);
  assertBudget(input.totalBudgetPaise);

  const approvedSpend = await db.expense.aggregate({
    where: { eventId, status: "VERIFIED" },
    _sum: { amountPaise: true },
  });
  const approved = approvedSpend._sum.amountPaise ?? 0;
  if (input.totalBudgetPaise < approved) {
    throw new Error("Total budget cannot be reduced below the approved expenditure already recorded.");
  }

  return db.$transaction(async (tx) => {
    const event = await tx.event.update({
      where: { id: eventId },
      data: {
        name: input.name,
        description: input.description,
        location: input.location,
        startDate: input.startDate,
        endDate: input.endDate,
        totalBudgetPaise: input.totalBudgetPaise,
        status: input.status,
      },
    });
    await recordAudit(tx, {
      actorId: principal.id,
      eventId,
      action: "EVENT_UPDATED",
      entityType: "Event",
      entityId: eventId,
      description: `Event details updated by ${principal.name}.`,
      metadata: {
        previousBudgetPaise: access.event.totalBudgetPaise,
        totalBudgetPaise: input.totalBudgetPaise,
        status: input.status,
      },
    });
    return event;
  });
}

export async function setEventStatus(principal: Principal, eventId: string, status: EventStatus) {
  await assertEventReview(eventId);
  return db.$transaction(async (tx) => {
    const event = await tx.event.update({ where: { id: eventId }, data: { status } });
    await recordAudit(tx, {
      actorId: principal.id,
      eventId,
      action: "EVENT_STATUS_CHANGED",
      entityType: "Event",
      entityId: eventId,
      description: `Event status changed to ${status}.`,
      metadata: { status },
    });
    return event;
  });
}

/**
 * Replace the event's category budget plan. The sum of allocations must not
 * exceed the event budget and no category can be reduced below approved spend.
 */
export async function setBudgetAllocations(
  principal: Principal,
  eventId: string,
  allocations: AllocationInput[],
) {
  const access = await assertEventReview(eventId);
  validateAllocations(access.event.totalBudgetPaise, allocations);

  return db.$transaction(async (tx) => {
    const existing = await tx.budgetAllocation.findMany({
      where: { eventId },
      include: {
        _count: { select: { expenses: true } },
      },
    });
    const existingByName = new Map(existing.map((item) => [item.name.toLowerCase(), item]));
    const incomingNames = new Set(allocations.map((allocation) => allocation.name.toLowerCase()));

    for (const allocation of existing) {
      if (incomingNames.has(allocation.name.toLowerCase())) continue;
      if (allocation._count.expenses > 0) {
        throw new Error(
          `Category "${allocation.name}" has expenses and cannot be removed. Set its allocation instead.`,
        );
      }
    }

    for (const allocation of allocations) {
      const match = existingByName.get(allocation.name.toLowerCase());
      if (match) {
        const approved = await tx.expense.aggregate({
          where: { categoryId: match.id, status: "VERIFIED" },
          _sum: { amountPaise: true },
        });
        const approvedAmount = approved._sum.amountPaise ?? 0;
        if (allocation.allocatedPaise < approvedAmount) {
          throw new Error(
            `"${allocation.name}" cannot be allocated less than its approved spend of ₹${(approvedAmount / 100).toLocaleString("en-IN")}.`,
          );
        }
        await tx.budgetAllocation.update({
          where: { id: match.id },
          data: {
            allocatedPaise: allocation.allocatedPaise,
            plannedPaise: allocation.plannedPaise,
            notes: allocation.notes,
          },
        });
      } else {
        await tx.budgetAllocation.create({
          data: {
            eventId,
            name: allocation.name,
            allocatedPaise: allocation.allocatedPaise,
            plannedPaise: allocation.plannedPaise,
            notes: allocation.notes,
          },
        });
      }
    }

    await tx.budgetAllocation.deleteMany({
      where: {
        eventId,
        name: { notIn: allocations.map((allocation) => allocation.name) },
        expenses: { none: {} },
      },
    });

    await recordAudit(tx, {
      actorId: principal.id,
      eventId,
      action: "BUDGET_ALLOCATED",
      entityType: "Event",
      entityId: eventId,
      description: `Budget allocations updated across ${allocations.length} categories.`,
      metadata: {
        allocations: allocations.map((allocation) => ({
          name: allocation.name,
          allocatedPaise: allocation.allocatedPaise,
          plannedPaise: allocation.plannedPaise,
        })),
      },
    });
  });
}

export async function assignEventMembers(
  principal: Principal,
  eventId: string,
  members: Array<{ userId: string; role: EventMemberRole }>,
) {
  await assertEventReview(eventId);
  return db.$transaction(async (tx) => {
    await tx.eventMember.deleteMany({ where: { eventId } });
    if (members.length > 0) {
      await tx.eventMember.createMany({
        data: members.map((member) => ({ eventId, userId: member.userId, role: member.role })),
        skipDuplicates: true,
      });
    }
    await recordAudit(tx, {
      actorId: principal.id,
      eventId,
      action: "MEMBERS_UPDATED",
      entityType: "Event",
      entityId: eventId,
      description: `Event team updated (${members.length} member(s)).`,
      metadata: { members },
    });
  });
}

export type ReallocationInput = {
  eventId: string;
  fromCategoryId: string;
  toCategoryId: string;
  amountPaise: number;
  reason: string;
};

export async function requestReallocation(principal: Principal, input: ReallocationInput) {
  const access = await assertEventWrite(input.eventId);
  if (input.fromCategoryId === input.toCategoryId) {
    throw new Error("Choose two different categories.");
  }
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new Error("Reallocation amount must be positive.");
  }

  const categories = await db.budgetAllocation.findMany({
    where: { eventId: input.eventId, id: { in: [input.fromCategoryId, input.toCategoryId] } },
  });
  if (categories.length !== 2) throw new Error("Budget categories do not belong to this event.");
  const from = categories.find((category) => category.id === input.fromCategoryId)!;
  if (from.allocatedPaise < input.amountPaise) {
    throw new Error("The source category does not have enough allocation.");
  }

  return db.$transaction(async (tx) => {
    const request = await tx.reallocationRequest.create({
      data: {
        eventId: input.eventId,
        fromCategoryId: input.fromCategoryId,
        toCategoryId: input.toCategoryId,
        amountPaise: input.amountPaise,
        reason: input.reason,
        requestedById: access.principal.id,
      },
    });
    await recordAudit(tx, {
      actorId: principal.id,
      eventId: input.eventId,
      action: "REALLOCATION_REQUESTED",
      entityType: "ReallocationRequest",
      entityId: request.id,
      description: `Reallocation of ₹${(input.amountPaise / 100).toLocaleString("en-IN")} requested from ${from.name}.`,
      metadata: { amountPaise: input.amountPaise },
    });

    const to = categories.find((category) => category.id === input.toCategoryId)!;
    await recordNotification(tx, {
      type: "REALLOCATION_REQUESTED",
      title: "Budget reallocation requested",
      message: `${principal.name} requested ₹${(input.amountPaise / 100).toLocaleString("en-IN")} moved from ${from.name} to ${to.name}.`,
      href: `/events/${input.eventId}`,
      eventId: input.eventId,
      actorId: principal.id,
      entityType: "ReallocationRequest",
      entityId: request.id,
    });
    return request;
  });
}

export async function decideReallocation(
  principal: Principal,
  requestId: string,
  decision: "APPROVED" | "REJECTED",
  note?: string,
) {
  const request = await db.reallocationRequest.findUnique({ where: { id: requestId } });
  if (!request) throw new Error("Reallocation request not found.");
  await assertEventReview(request.eventId);
  if (request.status !== "PENDING") throw new Error("This request has already been decided.");

  return db.$transaction(async (tx) => {
    const categories = await tx.budgetAllocation.findMany({
      where: { id: { in: [request.fromCategoryId, request.toCategoryId] } },
    });
    const from = categories.find((category) => category.id === request.fromCategoryId)!;
    const to = categories.find((category) => category.id === request.toCategoryId)!;

    if (decision === "APPROVED") {
      const approvedSpend = await tx.expense.aggregate({
        where: { categoryId: from.id, status: "VERIFIED" },
        _sum: { amountPaise: true },
      });
      if (from.allocatedPaise - request.amountPaise < (approvedSpend._sum.amountPaise ?? 0)) {
        throw new Error("Source category would fall below its approved spend.");
      }
      await tx.budgetAllocation.update({
        where: { id: from.id },
        data: { allocatedPaise: { decrement: request.amountPaise } },
      });
      await tx.budgetAllocation.update({
        where: { id: to.id },
        data: { allocatedPaise: { increment: request.amountPaise } },
      });
    }

    const updated = await tx.reallocationRequest.update({
      where: { id: requestId },
      data: {
        status: decision,
        decidedById: principal.id,
        decidedAt: new Date(),
        decisionNote: note,
      },
    });

    await recordAudit(tx, {
      actorId: principal.id,
      eventId: request.eventId,
      action: decision === "APPROVED" ? "REALLOCATION_APPROVED" : "REALLOCATION_REJECTED",
      entityType: "ReallocationRequest",
      entityId: requestId,
      description:
        decision === "APPROVED"
          ? `Reallocated ₹${(request.amountPaise / 100).toLocaleString("en-IN")} from ${from.name} to ${to.name}.`
          : "Reallocation request rejected.",
      metadata: {
        amountPaise: request.amountPaise,
        from: from.name,
        to: to.name,
        note: note ?? null,
      },
    });

    if (request.requestedById !== principal.id) {
      const reason = note?.trim();
      const amount = `₹${(request.amountPaise / 100).toLocaleString("en-IN")}`;
      await recordNotification(tx, {
        type: decision === "APPROVED" ? "REALLOCATION_APPROVED" : "REALLOCATION_REJECTED",
        title: decision === "APPROVED" ? "Your reallocation was approved" : "Your reallocation was rejected",
        message:
          decision === "APPROVED"
            ? `${amount} was moved from ${from.name} to ${to.name}.${reason ? ` Note: ${reason}` : ""}`
            : `Your request to move ${amount} from ${from.name} to ${to.name} was rejected.${reason ? ` Reason: ${reason}` : ""}`,
        href: `/events/${request.eventId}/budget`,
        eventId: request.eventId,
        actorId: principal.id,
        recipientId: request.requestedById,
        entityType: "ReallocationRequest",
        entityId: requestId,
      });
    }

    return updated;
  });
}

export async function getEventTeam(eventId: string) {
  const access = await getEventAccess(eventId);
  if (!access) throw new Error("Event not found.");
  return db.eventMember.findMany({
    where: { eventId },
    include: { user: { select: { id: true, name: true, email: true, role: true } } },
    orderBy: { createdAt: "asc" },
  });
}

export async function listEventsForAdmin() {
  await requireAdmin();
  return db.event.findMany({
    orderBy: { startDate: "desc" },
    include: {
      _count: { select: { expenses: true, members: true, contributions: true } },
    },
  });
}

export type EventWithRelations = Prisma.EventGetPayload<{
  include: {
    allocations: true;
    members: { include: { user: true } };
  };
}>;
