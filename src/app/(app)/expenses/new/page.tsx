import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, Plus, Receipt, ScanSearch, ShieldCheck } from "lucide-react";

import { ExpenseForm } from "@/components/expenses/expense-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { createExpenseAction } from "@/lib/actions/expenses";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

export const metadata: Metadata = { title: "Submit expense" };

export default async function NewExpensePage({
  searchParams,
}: {
  searchParams: Promise<{ eventId?: string }>;
}) {
  const principal = await requireUser();
  if (principal.role === "VIEWER") {
    return (
      <div className="space-y-6">
        <PageHeader title="Submit expense" backHref="/expenses" />
        <Alert variant="warning" title="Viewer accounts are read-only">
          You can review approved expenditure but cannot submit claims. Ask an administrator to upgrade your role if you need to submit expenses.
        </Alert>
      </div>
    );
  }

  const { eventId } = await searchParams;
  const events = await db.event.findMany({
    where: {
      status: { not: "ARCHIVED" },
      ...(principal.role === "ADMIN"
        ? {}
        : { members: { some: { userId: principal.id, role: "ORGANIZER" } } }),
    },
    include: { allocations: { orderBy: { name: "asc" } } },
    orderBy: [{ status: "asc" }, { startDate: "desc" }],
  });

  if (events.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="Submit expense" description="You need to be assigned as an organizer to an active event." backHref="/expenses" />
        <EmptyState
          title="No event available"
          description="Ask an administrator to assign you as an organizer. Archived events cannot accept new claims."
          icon={<CalendarDays className="h-5 w-5" />}
          action={
            <Button asChild variant="outline">
              <Link href="/events">View events</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const selected = events.find((event) => event.id === eventId) ?? events[0];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        eyebrow="New claim"
        title="Submit an expense"
        description="Attach the receipt, confirm the amount and submit. The integrity engine checks duplicates, budgets, invoice reuse and anomalies before a human reviews it."
        backHref="/expenses"
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href={`/expenses?eventId=${selected.id}`}>Event claims</Link>
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Expense details</CardTitle>
            <CardDescription>Amounts are stored as integer paise. OCR suggestions must be verified.</CardDescription>
          </CardHeader>
          <CardContent>
            <ExpenseForm
              action={createExpenseAction}
              initialEventId={selected.id}
              events={events.map((event) => ({
                id: event.id,
                name: event.name,
                status: event.status,
                categories: event.allocations.map((allocation) => ({
                  id: allocation.id,
                  name: allocation.name,
                  allocatedPaise: allocation.allocatedPaise,
                })),
              }))}
            />
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                <ScanSearch className="h-4 w-4 text-primary" /> What gets checked
              </CardTitle>
              <CardDescription>Transparent rules, each with a risk weight.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5 text-[12.5px]">
              {[
                "Duplicate receipt files (SHA-256) and perceptually similar scans",
                "Repeated invoice numbers and same vendor + amount submissions",
                "Category budget overrun and above-threshold transactions",
                "Transactions outside the event window or dated in the future",
                "Missing receipts, tax greater than total and statistical outliers",
              ].map((item) => (
                <p key={item} className="flex gap-2">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" /> {item}
                </p>
              ))}
              <p className="rounded-lg bg-muted/60 px-3 py-2 text-[11.5px] text-muted-foreground">
                A flag is a request for human attention. No automatic fraud determination is made.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                <Receipt className="h-4 w-4 text-primary" /> Available categories
              </CardTitle>
              <CardDescription>{selected.name}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-1.5 text-[12.5px]">
              {selected.allocations.length === 0 ? (
                <p className="text-muted-foreground">No categories allocated yet.</p>
              ) : (
                selected.allocations.map((allocation) => (
                  <div key={allocation.id} className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">{allocation.name}</span>
                    <span className="tabular-nums font-medium">{(allocation.allocatedPaise / 100).toLocaleString("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 })}</span>
                  </div>
                ))
              )}
              <Button asChild variant="outline" size="sm" className="mt-2 w-full">
                <Link href={`/events/${selected.id}/budget`}>
                  <Plus className="h-3.5 w-3.5" /> View full budget
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
