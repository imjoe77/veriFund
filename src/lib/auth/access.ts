import "server-only";

import { db } from "@/lib/db";
import { getPrincipal, requireUser, type Principal } from "@/lib/auth/session";
import { notFound } from "next/navigation";
import type { Event, EventMemberRole, Prisma } from "@prisma/client";

export type EventAccess = {
  principal: Principal;
  event: Event;
  isAdmin: boolean;
  /** May create contributions, submit expenses, request reallocations. */
  canWrite: boolean;
  /** May approve/reject expenses, budgets, settlements. */
  canReview: boolean;
  /** Read-only member of the event (viewer role). */
  isViewer: boolean;
};

/**
 * Resolve access to a single event. Administrators can access every event.
 * Organizers / viewers must be explicitly assigned via EventMember.
 */
export async function getEventAccess(eventId: string): Promise<EventAccess | null> {
  const principal = await getPrincipal();
  if (!principal) return null;

  const event = await db.event.findUnique({ where: { id: eventId } });
  if (!event) return null;

  if (principal.role === "ADMIN") {
    return {
      principal,
      event,
      isAdmin: true,
      canWrite: true,
      canReview: true,
      isViewer: false,
    };
  }

  const membership = await db.eventMember.findUnique({
    where: { eventId_userId: { eventId, userId: principal.id } },
  });
  if (!membership) return null;

  const isOrganizer = membership.role === "ORGANIZER";
  return {
    principal,
    event,
    isAdmin: false,
    canWrite: isOrganizer,
    canReview: false,
    isViewer: !isOrganizer,
  };
}

export async function requireEventAccess(eventId: string): Promise<EventAccess> {
  const principal = await requireUser();
  const access = await getEventAccess(eventId);
  if (!access) notFound();
  return access;
}

/** Throwing variant used by server actions / services. */
export async function assertEventWrite(eventId: string): Promise<EventAccess> {
  const access = await requireEventAccess(eventId);
  if (!access.canWrite) {
    throw new Error("You do not have permission to modify this event.");
  }
  return access;
}

export async function assertEventReview(eventId: string): Promise<EventAccess> {
  const access = await requireEventAccess(eventId);
  if (!access.canReview) {
    throw new Error("Only administrators can review financial records for this event.");
  }
  return access;
}

/** Events visible to the current principal. */
export async function getAccessibleEventIds(principal: Principal): Promise<string[] | "ALL"> {
  if (principal.role === "ADMIN") return "ALL";
  const memberships = await db.eventMember.findMany({
    where: { userId: principal.id },
    select: { eventId: true },
  });
  return memberships.map((m) => m.eventId);
}

export async function getAccessibleEvents(principal: Principal) {
  if (principal.role === "ADMIN") {
    return db.event.findMany({ orderBy: { startDate: "desc" } });
  }
  return db.event.findMany({
    where: { members: { some: { userId: principal.id } } },
    orderBy: { startDate: "desc" },
  });
}

export function eventScope(principal: Principal, eventIds: string[] | "ALL"): Prisma.EventWhereInput {
  if (eventIds === "ALL") return {};
  void principal;
  return { id: { in: eventIds } };
}

export type MembershipInput = { userId: string; role: EventMemberRole };
