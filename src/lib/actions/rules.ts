"use server";

import { revalidatePath } from "next/cache";

import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { actionFailure, str } from "@/lib/actions/helpers";
import type { ActionResult } from "@/lib/actions/types";
import { updateRuleConfig } from "@/lib/services/integrity";
import { recordAudit } from "@/lib/audit";
import type { RuleKey } from "@/lib/integrity/engine";

export async function updateVerificationRuleAction(formData: FormData): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    const key = str(formData, "key") as RuleKey;
    const enabled = str(formData, "enabled") === "on" || str(formData, "enabled") === "true";
    const weight = Number(str(formData, "weight"));
    const maxAmount = str(formData, "maxAmount");

    if (!Number.isInteger(weight) || weight < 0 || weight > 100) {
      return { ok: false, message: "Weight must be a whole number between 0 and 100." };
    }

    const existing = await db.verificationRule.findUnique({ where: { key } });
    const currentParams =
      existing?.params && typeof existing.params === "object" && !Array.isArray(existing.params)
        ? (existing.params as Record<string, number>)
        : {};

    let params = currentParams;
    if (maxAmount) {
      const rupees = Number(maxAmount);
      if (!Number.isFinite(rupees) || rupees <= 0) {
        return { ok: false, message: "Transaction limit must be a positive amount." };
      }
      params = { ...params, maxAmountPaise: Math.round(rupees * 100) };
    }

    await updateRuleConfig(key, { enabled, weight, params });
    await recordAudit(db, {
      actorId: admin.id,
      action: "VERIFICATION_RULE_UPDATED",
      entityType: "VerificationRule",
      entityId: key,
      description: `Integrity rule ${key} updated (${enabled ? "enabled" : "disabled"}, weight ${weight}).`,
      metadata: { params },
    });
    revalidatePath("/settings/verification");
    return { ok: true, message: "Verification rule updated." };
  } catch (error) {
    return actionFailure(error);
  }
}
