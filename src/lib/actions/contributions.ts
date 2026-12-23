"use server";

import { revalidatePath } from "next/cache";

import { requireUser } from "@/lib/auth/session";
import { actionFailure, validationFailure } from "@/lib/actions/helpers";
import type { ActionResult } from "@/lib/actions/types";
import { contributionSchema } from "@/lib/validation";
import { createContribution } from "@/lib/services/contributions";

export async function createContributionAction(formData: FormData): Promise<ActionResult> {
  try {
    const principal = await requireUser();
    const parsed = contributionSchema.safeParse({
      eventId: formData.get("eventId"),
      contributorName: formData.get("contributorName"),
      contributorEmail: formData.get("contributorEmail") ?? "",
      contributorPhone: formData.get("contributorPhone") ?? "",
      amount: formData.get("amount"),
      type: formData.get("type"),
      description: formData.get("description") ?? "",
      contributedAt: formData.get("contributedAt"),
    });
    if (!parsed.success) return validationFailure(parsed.error);

    const contribution = await createContribution(principal, {
      eventId: parsed.data.eventId,
      contributorName: parsed.data.contributorName,
      contributorEmail: parsed.data.contributorEmail || undefined,
      contributorPhone: parsed.data.contributorPhone || undefined,
      amountPaise: parsed.data.amount,
      type: parsed.data.type,
      description: parsed.data.description || undefined,
      contributedAt: parsed.data.contributedAt,
    });

    revalidatePath(`/events/${parsed.data.eventId}`);
    revalidatePath(`/events/${parsed.data.eventId}/contributions`);
    revalidatePath("/ledger");
    revalidatePath("/dashboard");
    return {
      ok: true,
      message: `Contribution ${contribution.reference} recorded and posted to the ledger.`,
      redirectTo: `/events/${parsed.data.eventId}/contributions?created=1`,
    };
  } catch (error) {
    return actionFailure(error);
  }
}
