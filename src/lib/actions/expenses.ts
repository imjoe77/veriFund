"use server";

import { revalidatePath } from "next/cache";

import { requireUser } from "@/lib/auth/session";
import { getEventAccess } from "@/lib/auth/access";
import { actionFailure, str, validationFailure } from "@/lib/actions/helpers";
import type { ActionResult } from "@/lib/actions/types";
import { correctionSchema, expenseSchema, reviewSchema } from "@/lib/validation";
import {
  createExpense,
  createExpenseCorrection,
  getExpenseDetail,
  reviewExpense,
  updateExpense,
} from "@/lib/services/expenses";
import { runVerificationForExpense } from "@/lib/services/integrity";
import { db } from "@/lib/db";

function parseReceiptIds(formData: FormData): string[] {
  const raw = str(formData, "receiptIds");
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((value): value is string => typeof value === "string").slice(0, 5);
  } catch {
    return [];
  }
}

async function revalidateExpense(eventId: string, expenseId: string) {
  revalidatePath(`/events/${eventId}`);
  revalidatePath(`/events/${eventId}/expenses`);
  revalidatePath(`/expenses/${expenseId}`);
  revalidatePath("/expenses");
  revalidatePath("/review");
  revalidatePath("/dashboard");
  revalidatePath("/ledger");
  revalidatePath("/settlements");
  revalidatePath("/intelligence");
}

export async function createExpenseAction(formData: FormData): Promise<ActionResult> {
  try {
    const principal = await requireUser();
    const parsed = expenseSchema.safeParse({
      eventId: formData.get("eventId"),
      categoryId: formData.get("categoryId"),
      vendorName: formData.get("vendorName"),
      description: formData.get("description"),
      amount: formData.get("amount"),
      taxAmount: formData.get("taxAmount") ?? "0",
      transactionDate: formData.get("transactionDate"),
      invoiceNumber: formData.get("invoiceNumber") ?? "",
    });
    if (!parsed.success) return validationFailure(parsed.error);

    const expense = await createExpense(principal, {
      eventId: parsed.data.eventId,
      categoryId: parsed.data.categoryId,
      vendorName: parsed.data.vendorName,
      description: parsed.data.description,
      amountPaise: parsed.data.amount,
      taxPaise: parsed.data.taxAmount,
      transactionDate: parsed.data.transactionDate,
      invoiceNumber: parsed.data.invoiceNumber || undefined,
      receiptIds: parseReceiptIds(formData),
    });

    await revalidateExpense(expense.eventId, expense.id);
    return {
      ok: true,
      message: `Expense ${expense.reference} submitted. Integrity checks are attached to the claim.`,
      redirectTo: `/expenses/${expense.id}?created=1`,
    };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function updateExpenseAction(formData: FormData): Promise<ActionResult> {
  try {
    const principal = await requireUser();
    const expenseId = str(formData, "expenseId");
    const parsed = expenseSchema.safeParse({
      eventId: formData.get("eventId"),
      categoryId: formData.get("categoryId"),
      vendorName: formData.get("vendorName"),
      description: formData.get("description"),
      amount: formData.get("amount"),
      taxAmount: formData.get("taxAmount") ?? "0",
      transactionDate: formData.get("transactionDate"),
      invoiceNumber: formData.get("invoiceNumber") ?? "",
    });
    if (!parsed.success) return validationFailure(parsed.error);

    const expense = await updateExpense(principal, expenseId, {
      eventId: parsed.data.eventId,
      categoryId: parsed.data.categoryId,
      vendorName: parsed.data.vendorName,
      description: parsed.data.description,
      amountPaise: parsed.data.amount,
      taxPaise: parsed.data.taxAmount,
      transactionDate: parsed.data.transactionDate,
      invoiceNumber: parsed.data.invoiceNumber || undefined,
      receiptIds: parseReceiptIds(formData),
    });

    await revalidateExpense(expense.eventId, expense.id);
    return {
      ok: true,
      message: "Expense updated and re-verified.",
      redirectTo: `/expenses/${expense.id}?updated=1`,
    };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function reviewExpenseAction(formData: FormData): Promise<ActionResult> {
  try {
    const principal = await requireUser();
    const parsed = reviewSchema.safeParse({
      expenseId: formData.get("expenseId"),
      decision: formData.get("decision"),
      notes: formData.get("notes") ?? "",
    });
    if (!parsed.success) return validationFailure(parsed.error);

    const expense = await reviewExpense(
      principal,
      parsed.data.expenseId,
      parsed.data.decision,
      parsed.data.notes || undefined,
    );
    await revalidateExpense(expense.eventId, expense.id);

    return {
      ok: true,
      message:
        parsed.data.decision === "APPROVE"
          ? `Expense approved. ${expense.reference} has been posted to the ledger and a reimbursement is pending.`
          : parsed.data.decision === "REJECT"
            ? "Expense rejected. No ledger entry was created."
            : "Correction requested from the submitter.",
    };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function correctExpenseAction(formData: FormData): Promise<ActionResult> {
  try {
    const principal = await requireUser();
    const parsed = correctionSchema.safeParse({
      expenseId: formData.get("expenseId"),
      amount: formData.get("amount"),
      reason: formData.get("reason"),
    });
    if (!parsed.success) return validationFailure(parsed.error);

    const correction = await createExpenseCorrection(principal, {
      expenseId: parsed.data.expenseId,
      amountPaise: parsed.data.amount,
      reason: parsed.data.reason,
    });
    await revalidateExpense(correction.eventId, correction.id);
    revalidatePath(`/expenses/${parsed.data.expenseId}`);
    return {
      ok: true,
      message: `Correction ${correction.reference} recorded. The original expense remains unchanged.`,
      redirectTo: `/expenses/${correction.id}?created=1`,
    };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function rerunIntegrityAction(formData: FormData): Promise<ActionResult> {
  try {
    const principal = await requireUser();
    const expenseId = str(formData, "expenseId");
    const expense = await db.expense.findUnique({ where: { id: expenseId } });
    if (!expense) return { ok: false, message: "Expense not found." };
    const access = await getEventAccess(expense.eventId);
    // Integrity checks are an administrator review control only.
    if (!access || !access.canReview) {
      return { ok: false, message: "You do not have permission to re-run checks for this expense." };
    }
    const { outcome } = await runVerificationForExpense(expenseId, principal.id);
    revalidatePath(`/expenses/${expenseId}`);
    revalidatePath("/review");
    return {
      ok: true,
      message: `Integrity checks re-run: risk ${outcome.riskScore}/100 (${outcome.status.toLowerCase()}).`,
    };
  } catch (error) {
    return actionFailure(error);
  }
}
