import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { ExpenseForm } from "@/components/expenses/expense-form";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { updateExpenseAction } from "@/lib/actions/expenses";
import { getEventAccess } from "@/lib/auth/access";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { toDateInputValue } from "@/lib/dates";
import { getExpenseDetail } from "@/lib/services/expenses";

export const metadata: Metadata = { title: "Edit expense" };

export default async function EditExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const principal = await requireUser();
  const expense = await getExpenseDetail(id);
  if (!expense) notFound();

  const access = await getEventAccess(expense.eventId);
  if (!access) notFound();
  // Viewers can never edit claims, including their own (viewers cannot submit).
  if (principal.role === "VIEWER") redirect(`/expenses/${id}`);
  if (expense.status === "VERIFIED" || expense.status === "REJECTED" || expense.isCorrection) {
    redirect(`/expenses/${id}`);
  }
  if (!access.canReview && expense.submittedById !== principal.id) {
    redirect(`/expenses/${id}`);
  }

  const [event, categories] = await Promise.all([
    db.event.findUnique({ where: { id: expense.eventId }, select: { id: true, name: true } }),
    db.budgetAllocation.findMany({ where: { eventId: expense.eventId }, orderBy: { name: "asc" } }),
  ]);
  if (!event) notFound();

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        eyebrow={`${event.name} · ${expense.reference}`}
        title="Edit claim"
        description="Editing re-runs the integrity engine and returns the claim to the review queue. Approved or rejected claims cannot be edited."
        backHref={`/expenses/${id}`}
      />

      <Alert variant="warning" title="Corrections after approval">
        If this claim is already approved, it is immutable. Ask an administrator to record a correction instead of editing history.
      </Alert>

      <Card>
        <CardContent className="p-5">
          <ExpenseForm
            action={updateExpenseAction}
            mode="edit"
            submitLabel="Save changes & re-verify"
            initialEventId={expense.eventId}
            events={[
              {
                id: event.id,
                name: event.name,
                status: expense.event.status,
                categories: categories.map((category) => ({
                  id: category.id,
                  name: category.name,
                  allocatedPaise: category.allocatedPaise,
                })),
              },
            ]}
            initial={{
              id: expense.id,
              eventId: expense.eventId,
              categoryId: expense.categoryId,
              vendorName: expense.vendorName,
              description: expense.description,
              amountPaise: expense.amountPaise,
              taxPaise: expense.taxPaise,
              transactionDate: toDateInputValue(expense.transactionDate),
              invoiceNumber: expense.invoiceNumber,
              receipts: expense.receipts.map((receipt) => ({
                id: receipt.id,
                fileName: receipt.fileName,
                ocrStatus: receipt.ocrStatus,
              })),
            }}
          />
        </CardContent>
      </Card>
    </div>
  );
}
