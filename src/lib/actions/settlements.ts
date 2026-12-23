"use server";

import { revalidatePath } from "next/cache";

import { requireUser } from "@/lib/auth/session";
import { actionFailure, str, validationFailure } from "@/lib/actions/helpers";
import type { ActionResult } from "@/lib/actions/types";
import { settlementActionSchema } from "@/lib/validation";
import { transitionSettlement } from "@/lib/services/settlements";

export async function settlementAction(formData: FormData): Promise<ActionResult> {
  try {
    const principal = await requireUser();
    const parsed = settlementActionSchema.safeParse({
      settlementId: formData.get("settlementId"),
      action: formData.get("action"),
      notes: formData.get("notes") ?? "",
    });
    if (!parsed.success) return validationFailure(parsed.error);

    const settlement = await transitionSettlement(
      principal,
      parsed.data.settlementId,
      parsed.data.action,
      parsed.data.notes || undefined,
    );

    revalidatePath("/settlements");
    revalidatePath(`/events/${settlement.eventId}/settlements`);
    revalidatePath(`/events/${settlement.eventId}`);
    revalidatePath("/ledger");
    revalidatePath("/dashboard");
    return {
      ok: true,
      message:
        parsed.data.action === "APPROVE"
          ? "Reimbursement approved."
          : parsed.data.action === "PAY"
            ? "Reimbursement marked as paid and recorded in the ledger."
            : "Reimbursement rejected.",
    };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function settlementNote(formData: FormData) {
  return str(formData, "notes");
}
