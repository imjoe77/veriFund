"use server";

import { revalidatePath } from "next/cache";

import { requireUser } from "@/lib/auth/session";
import { actionFailure, str } from "@/lib/actions/helpers";
import type { ActionResult } from "@/lib/actions/types";
import { saveForecast } from "@/lib/services/forecast";

export async function runForecastAction(formData: FormData): Promise<ActionResult> {
  try {
    const principal = await requireUser();
    const eventId = str(formData, "eventId");
    if (!eventId) return { ok: false, message: "Select an event to forecast." };

    const forecast = await saveForecast(principal, eventId);
    revalidatePath("/intelligence");
    revalidatePath(`/events/${eventId}`);
    return {
      ok: true,
      message: `Forecast saved: predicted ${(forecast.predictedFinalPaise / 100).toLocaleString("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 0,
      })} with ${forecast.confidence} confidence.`,
    };
  } catch (error) {
    return actionFailure(error);
  }
}
