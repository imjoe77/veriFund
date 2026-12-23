import "server-only";

import { Prisma } from "@prisma/client";
import type { ZodError } from "zod";

import type { ActionResult } from "@/lib/actions/types";
import { fieldErrors } from "@/lib/validation";

export function actionFailure(error: unknown): ActionResult {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      return { ok: false, message: "A record with these details already exists." };
    }
    if (error.code === "P2025") {
      return { ok: false, message: "The record no longer exists. Refresh the page." };
    }
    if (error.code === "P2003") {
      return { ok: false, message: "This record is still referenced by other financial data." };
    }
  }
  if (error instanceof Error) {
    return { ok: false, message: error.message };
  }
  console.error("Unexpected action error:", error);
  return { ok: false, message: "Something went wrong. Please try again." };
}

export function validationFailure(error: ZodError): ActionResult {
  const errors = fieldErrors(error);
  return {
    ok: false,
    message: error.issues[0]?.message ?? "Please review the form.",
    fieldErrors: errors,
  };
}

export function str(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

export function optionalStr(formData: FormData, key: string): string | undefined {
  const value = str(formData, key).trim();
  return value.length > 0 ? value : undefined;
}

export function allStrings(formData: FormData, key: string): string[] {
  return formData
    .getAll(key)
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0);
}
