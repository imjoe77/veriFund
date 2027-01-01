"use server";

import { revalidatePath } from "next/cache";

import { requireAdmin, requireUser } from "@/lib/auth/session";
import { actionFailure, allStrings, optionalStr, str, validationFailure } from "@/lib/actions/helpers";
import type { ActionResult } from "@/lib/actions/types";
import { allocationSchema, eventSchema, reallocationSchema } from "@/lib/validation";
import {
  createEvent,
  decideReallocation,
  requestReallocation,
  setBudgetAllocations,
  setEventStatus,
  updateEvent,
  assignEventMembers,
  type AllocationInput,
} from "@/lib/services/events";
import { db } from "@/lib/db";

export async function createEventAction(formData: FormData): Promise<ActionResult> {
  try {
    const principal = await requireUser();
    const parsed = eventSchema.safeParse({
      name: formData.get("name"),
      description: formData.get("description"),
      location: formData.get("location"),
      startDate: formData.get("startDate"),
      endDate: formData.get("endDate"),
      totalBudget: formData.get("totalBudget"),
      status: formData.get("status") ?? "DRAFT",
    });
    if (!parsed.success) return validationFailure(parsed.error);

    const event = await createEvent(principal, {
      name: parsed.data.name,
      description: parsed.data.description,
      location: parsed.data.location,
      startDate: parsed.data.startDate,
      endDate: parsed.data.endDate,
      totalBudgetPaise: parsed.data.totalBudget,
      status: parsed.data.status,
      allocations: [],
    });

    revalidatePath("/events");
    revalidatePath("/dashboard");
    return {
      ok: true,
      message: `Event "${event.name}" created. Next, allocate the budget.`,
      redirectTo: `/events/${event.id}/budget?created=1`,
    };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function updateEventAction(formData: FormData): Promise<ActionResult> {
  try {
    const principal = await requireUser();
    const eventId = str(formData, "eventId");
    const parsed = eventSchema.safeParse({
      name: formData.get("name"),
      description: formData.get("description"),
      location: formData.get("location"),
      startDate: formData.get("startDate"),
      endDate: formData.get("endDate"),
      totalBudget: formData.get("totalBudget"),
      status: formData.get("status") ?? "DRAFT",
    });
    if (!parsed.success) return validationFailure(parsed.error);

    await updateEvent(principal, eventId, {
      name: parsed.data.name,
      description: parsed.data.description,
      location: parsed.data.location,
      startDate: parsed.data.startDate,
      endDate: parsed.data.endDate,
      totalBudgetPaise: parsed.data.totalBudget,
      status: parsed.data.status,
    });
    revalidatePath(`/events/${eventId}`);
    revalidatePath("/events");
    return { ok: true, message: "Event details updated." };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function changeEventStatusAction(formData: FormData): Promise<ActionResult> {
  try {
    const principal = await requireUser();
    const eventId = str(formData, "eventId");
    const status = str(formData, "status");
    if (!["DRAFT", "ACTIVE", "COMPLETED", "ARCHIVED"].includes(status)) {
      return { ok: false, message: "Invalid event status." };
    }
    await setEventStatus(principal, eventId, status as "DRAFT" | "ACTIVE" | "COMPLETED" | "ARCHIVED");
    revalidatePath(`/events/${eventId}`);
    revalidatePath("/events");
    revalidatePath("/dashboard");
    return { ok: true, message: `Event marked as ${status.toLowerCase()}.` };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function saveBudgetAction(formData: FormData): Promise<ActionResult> {
  try {
    const principal = await requireUser();
    const eventId = str(formData, "eventId");
    const names = allStrings(formData, "categoryName");
    const allocated = allStrings(formData, "categoryAllocated");
    const planned = allStrings(formData, "categoryPlanned");

    if (names.length === 0) return { ok: false, message: "Add at least one category." };
    if (names.length !== allocated.length || names.length !== planned.length) {
      return { ok: false, message: "Budget rows are incomplete." };
    }

    const allocations: AllocationInput[] = [];
    for (let index = 0; index < names.length; index += 1) {
      const parsed = allocationSchema.safeParse({
        name: names[index],
        allocated: allocated[index],
        planned: planned[index],
      });
      if (!parsed.success) return validationFailure(parsed.error);
      allocations.push({
        name: parsed.data.name,
        allocatedPaise: parsed.data.allocated,
        plannedPaise: parsed.data.planned,
        notes: parsed.data.notes,
      });
    }

    await setBudgetAllocations(principal, eventId, allocations);
    revalidatePath(`/events/${eventId}`);
    revalidatePath(`/events/${eventId}/budget`);
    revalidatePath("/dashboard");
    return { ok: true, message: "Budget allocations saved." };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function assignMembersAction(formData: FormData): Promise<ActionResult> {
  try {
    const principal = await requireUser();
    const eventId = str(formData, "eventId");
    const userIds = allStrings(formData, "memberUserId");
    const roles = allStrings(formData, "memberRole");
    if (userIds.length !== roles.length) return { ok: false, message: "Member rows are incomplete." };

    const members = userIds.map((userId, index) => ({
      userId,
      role: (roles[index] === "VIEWER" ? "VIEWER" : "ORGANIZER") as "VIEWER" | "ORGANIZER",
    }));

    await assignEventMembers(principal, eventId, members);
    revalidatePath(`/events/${eventId}/team`);
    revalidatePath(`/events/${eventId}`);
    return { ok: true, message: "Event team updated." };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function requestReallocationAction(formData: FormData): Promise<ActionResult> {
  try {
    const principal = await requireUser();
    const parsed = reallocationSchema.safeParse({
      eventId: formData.get("eventId"),
      fromCategoryId: formData.get("fromCategoryId"),
      toCategoryId: formData.get("toCategoryId"),
      amount: formData.get("amount"),
      reason: formData.get("reason"),
    });
    if (!parsed.success) return validationFailure(parsed.error);

    await requestReallocation(principal, {
      eventId: parsed.data.eventId,
      fromCategoryId: parsed.data.fromCategoryId,
      toCategoryId: parsed.data.toCategoryId,
      amountPaise: parsed.data.amount,
      reason: parsed.data.reason,
    });
    revalidatePath(`/events/${parsed.data.eventId}/budget`);
    return { ok: true, message: "Reallocation request submitted for administrator approval." };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function decideReallocationAction(formData: FormData): Promise<ActionResult> {
  try {
    const principal = await requireUser();
    const requestId = str(formData, "requestId");
    const decision = str(formData, "decision");
    if (decision !== "APPROVED" && decision !== "REJECTED") {
      return { ok: false, message: "Invalid decision." };
    }
    await decideReallocation(principal, requestId, decision, optionalStr(formData, "note"));
    revalidatePath("/events");
    revalidatePath("/dashboard");
    return { ok: true, message: `Reallocation ${decision.toLowerCase()}.` };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function searchUsersAction(query: string) {
  await requireAdmin();
  return db.user.findMany({
    where: {
      OR: [
        { name: { contains: query, mode: "insensitive" } },
        { email: { contains: query, mode: "insensitive" } },
      ],
    },
    select: { id: true, name: true, email: true, role: true },
    take: 10,
  });
}
