import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, Download, FileWarning, Plus, Receipt, ScanSearch, ShieldCheck } from "lucide-react";

import { EventFilter, SearchInput } from "@/components/shared/filters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { StatCard } from "@/components/ui/stat-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getAccessibleEvents } from "@/lib/auth/access";
import { requireUser } from "@/lib/auth/session";
import { EXPENSE_STATUS_LABELS } from "@/lib/constants";
import { formatDate } from "@/lib/dates";
import { db } from "@/lib/db";
import { formatCompactINR, formatINR } from "@/lib/money";
import { listExpenses } from "@/lib/services/expenses";
import { getReviewQueue } from "@/lib/services/expenses";
import type { ExpenseStatus } from "@prisma/client";
import { pluralize } from "@/lib/utils";

export const metadata: Metadata = { title: "Expenses" };

const STATUSES = Object.keys(EXPENSE_STATUS_LABELS) as ExpenseStatus[];

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{ eventId?: string; status?: string; search?: string }>;
}) {
  const principal = await requireUser();
  const { eventId, status, search } = await searchParams;
  const events = await getAccessibleEvents(principal);

  const validStatus = status && STATUSES.includes(status as ExpenseStatus) ? (status as ExpenseStatus) : undefined;
  const [expenses, queue] = await Promise.all([
    listExpenses(principal, { eventId: eventId || undefined, status: validStatus, search: search || undefined }),
    principal.role === "ADMIN" ? getReviewQueue(principal, eventId || undefined) : Promise.resolve([]),
  ]);

  const totalValue = expenses.reduce((sum, expense) => sum + expense.amountPaise, 0);
  const flagged = expenses.filter((expense) => expense.status === "FLAGGED").length;
  const pending = expenses.filter((expense) => ["PENDING", "UNDER_REVIEW", "FLAGGED"].includes(expense.status)).length;
  const duplicates = expenses.reduce((sum, expense) => sum + expense._count.duplicateMatches, 0);
  const selectedEvent = events.find((event) => event.id === eventId);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Claims"
        title="Expenses"
        description={
          principal.role === "VIEWER"
            ? "Verified expenditure only. Every amount here has passed administrator review and is recognised in the ledger."
            : "Every submitted claim with its integrity outcome. Approval posts expenditure to the ledger and requests a reimbursement."
        }
        actions={
          <>
            {eventId ? (
              <Button asChild variant="outline" size="sm">
                <a href={`/api/export/expenses?eventId=${eventId}`}>
                  <Download className="h-3.5 w-3.5" /> Export {selectedEvent ? "this event" : "CSV"}
                </a>
              </Button>
            ) : null}
            {principal.role === "ADMIN" ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/review">
                  <ScanSearch className="h-3.5 w-3.5" /> Review queue
                  {queue.length > 0 ? <span className="ml-1 rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-800">{queue.length}</span> : null}
                </Link>
              </Button>
            ) : null}
            {principal.role !== "VIEWER" ? (
              <Button asChild variant="emerald" size="sm">
                <Link href={eventId ? `/expenses/new?eventId=${eventId}` : "/expenses/new"}>
                  <Plus className="h-3.5 w-3.5" /> Submit expense
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Claims listed" value={expenses.length} hint={formatCompactINR(totalValue) + " claimed value"} icon={<Receipt className="h-4 w-4" />} accent="indigo" />
        <StatCard
          label="Awaiting review"
          value={principal.role === "VIEWER" ? "—" : pending}
          hint={principal.role === "VIEWER" ? "Viewers see verified claims only" : `${flagged} flagged by integrity` }
          icon={<AlertTriangle className="h-4 w-4" />}
          accent="amber"
        />
        <StatCard
          label="Duplicate signals"
          value={duplicates}
          hint="Receipt, invoice or perceptual matches"
          icon={<FileWarning className="h-4 w-4" />}
          accent={duplicates > 0 ? "red" : "slate"}
        />
        <StatCard label="Review queue" value={principal.role === "ADMIN" ? queue.length : "—"} hint="Across accessible events" icon={<ShieldCheck className="h-4 w-4" />} accent="emerald" />
      </div>

      <Card>
        <CardContent className="p-4">
          <form method="get" className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center">
            <Select name="eventId" defaultValue={eventId ?? ""} className="lg:w-64" aria-label="Filter by event">
              <option value="">All accessible events</option>
              {events.map((event) => (
                <option key={event.id} value={event.id}>
                  {event.name}
                </option>
              ))}
            </Select>
            <Select name="status" defaultValue={status ?? ""} className="lg:w-48" aria-label="Filter by status">
              <option value="">All statuses</option>
              {STATUSES.map((value) => (
                <option key={value} value={value}>
                  {EXPENSE_STATUS_LABELS[value]}
                </option>
              ))}
            </Select>
            <SearchInput defaultValue={search} placeholder="Search reference, vendor, invoice…" />
            <Button type="submit" variant="outline" size="sm">
              Apply filters
            </Button>
            {eventId || status || search ? (
              <Button asChild variant="ghost" size="sm">
                <Link href="/expenses">Clear</Link>
              </Button>
            ) : null}
          </form>
        </CardContent>
      </Card>

      {expenses.length === 0 ? (
        <EmptyState
          title="No claims match"
          description="Adjust the filters or submit a new expense."
          icon={<Receipt className="h-5 w-5" />}
          action={
            principal.role !== "VIEWER" ? (
              <Button asChild>
                <Link href="/expenses/new">Submit expense</Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Card>
          <CardHeader className="flex-row items-start justify-between space-y-0">
            <div>
              <CardTitle>Claim register</CardTitle>
              <CardDescription>
                {principal.role === "VIEWER" ? "Approved claims only." : "Risk scores are indicators for review, not proof of fraud."}
              </CardDescription>
            </div>
            <Badge variant="outline">{pluralize(expenses.length, "row")}</Badge>
          </CardHeader>
          <CardContent className="pt-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Claim</TableHead>
                  <TableHead>Event / category</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Integrity</TableHead>
                  <TableHead className="text-right">Evidence</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {expenses.map((expense) => {
                  const verification = expense.verificationResults[0];
                  return (
                    <TableRow key={expense.id}>
                      <TableCell>
                        <Link href={`/expenses/${expense.id}`} className="font-medium hover:text-primary hover:underline">
                          {expense.vendorName}
                        </Link>
                        <p className="text-[11px] text-muted-foreground">
                          {expense.reference} · {expense.submittedBy.name}
                          {expense.isCorrection ? " · correction record" : ""}
                        </p>
                      </TableCell>
                      <TableCell>
                        <p className="text-[12.5px]">{expense.event.name}</p>
                        <p className="text-[11px] text-muted-foreground">{expense.category.name}</p>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-[12.5px] text-muted-foreground">{formatDate(expense.transactionDate)}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{formatINR(expense.amountPaise)}</TableCell>
                      <TableCell>
                        <StatusBadge status={expense.status} />
                      </TableCell>
                      <TableCell>
                        {verification ? (
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-14 overflow-hidden rounded-full bg-muted">
                              <div
                                className={`h-full rounded-full ${verification.riskScore >= 60 ? "bg-red-500" : verification.riskScore >= 25 ? "bg-amber-500" : "bg-emerald-500"}`}
                                style={{ width: `${Math.max(6, verification.riskScore)}%` }}
                              />
                            </div>
                            <span className="text-[11px] tabular-nums text-muted-foreground">{verification.riskScore}/100</span>
                          </div>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">Not run</span>
                        )}
                        {expense._count.duplicateMatches > 0 ? (
                          <p className="mt-0.5 text-[10.5px] font-medium text-red-600">{pluralize(expense._count.duplicateMatches, "duplicate signal")}</p>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right text-[11.5px] text-muted-foreground">
                        {pluralize(expense.receipts.length, "receipt")}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
