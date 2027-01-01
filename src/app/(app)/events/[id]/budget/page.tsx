import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, CheckCircle2, GitPullRequest, Wallet, XCircle } from "lucide-react";

import { BudgetEditor } from "@/components/events/budget-editor";
import { ActionDialog } from "@/components/ui/action-dialog";
import { ActionForm } from "@/components/ui/action-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { StatCard } from "@/components/ui/stat-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { Textarea } from "@/components/ui/textarea";
import { requireEventAccess } from "@/lib/auth/access";
import { decideReallocationAction, requestReallocationAction, saveBudgetAction } from "@/lib/actions/events";
import { formatDate } from "@/lib/dates";
import { db } from "@/lib/db";
import { loadEventFinancialsFor } from "@/lib/finance/snapshot";
import { formatCompactINR, formatINR } from "@/lib/money";

export const metadata: Metadata = { title: "Budget allocation" };

export default async function EventBudgetPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const { id } = await params;
  const { created } = await searchParams;
  const access = await requireEventAccess(id);
  const principal = access.principal;
  const isAdmin = principal.role === "ADMIN";
  const isOrganizer = principal.role === "ORGANIZER";
  const financial = await loadEventFinancialsFor(principal, id);
  if (!financial) notFound();
  const { event, snapshot } = financial;

  const [allocations, requests] = await Promise.all([
    db.budgetAllocation.findMany({ where: { eventId: id }, orderBy: { name: "asc" } }),
    isAdmin || isOrganizer
      ? db.reallocationRequest.findMany({
          where: { eventId: id, ...(isOrganizer ? { requestedById: principal.id } : {}) },
          include: {
            fromCategory: { select: { name: true } },
            toCategory: { select: { name: true } },
            requestedBy: { select: { name: true } },
            decidedBy: { select: { name: true } },
          },
          orderBy: [{ status: "asc" }, { createdAt: "desc" }],
        })
      : Promise.resolve([]),
  ]);

  const notesById = new Map(allocations.map((allocation) => [allocation.id, allocation.notes]));
  const categoryRows = snapshot.categories
    .map((category) => ({
      ...category,
      notes: notesById.get(category.id) ?? "",
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const pendingRequests = requests.filter((request) => request.status === "PENDING");

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Budget"
        title={`Allocate the budget — ${event.name}`}
        description={`${formatDate(event.startDate, "d MMM yyyy")} – ${formatDate(event.endDate, "d MMM yyyy")}. Allocate the ₹${(event.totalBudgetPaise / 100).toLocaleString("en-IN")} envelope across categories. Allocations can never fall below approved spend.`}
        backHref={`/events/${id}`}
        actions={
          <>
            {access.canReview ? (
              <Button asChild variant="outline" size="sm">
                <Link href={`/intelligence?eventId=${id}`}>
                  Forecast <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            ) : null}
            <Button asChild size="sm">
              <Link href={`/events/${id}`}>Event overview</Link>
            </Button>
          </>
        }
      />

      {created ? (
        <Alert variant="success" title="Event created">
          Allocate the budget below. The default template splits the full budget across five common event categories — adjust it before saving.
        </Alert>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Event budget" value={formatCompactINR(event.totalBudgetPaise)} icon={<Wallet className="h-4 w-4" />} accent="indigo" />
        <StatCard label="Allocated" value={formatCompactINR(snapshot.totalAllocatedPaise)} hint={`${snapshot.categories.length} categories`} />
        <StatCard
          label="Unallocated"
          value={formatCompactINR(snapshot.unallocatedPaise)}
          hint={snapshot.unallocatedPaise < 0 ? "Over the event budget" : "Available to assign"}
          accent={snapshot.unallocatedPaise < 0 ? "red" : "slate"}
        />
        <StatCard label="Approved spend" value={formatCompactINR(snapshot.approvedExpensePaise)} hint={`${snapshot.utilizationPercent ?? 0}% of budget`} accent="emerald" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Category plan</CardTitle>
          <CardDescription>
            {access.canReview
              ? "Save the plan to create or update categories. The sum of allocations must stay within the event budget."
              : "Read-only view. Only administrators can change allocations; request a reallocation below."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <BudgetEditor
            eventId={id}
            totalBudgetPaise={event.totalBudgetPaise}
            action={saveBudgetAction}
            canEdit={access.canReview}
            categories={categoryRows.map((category) => ({
              id: category.id,
              name: category.name,
              allocatedPaise: category.allocatedPaise,
              plannedPaise: category.plannedPaise,
              notes: category.notes,
              approvedPaise: category.approvedPaise,
              expenseCount: category.expenseCount,
            }))}
          />
        </CardContent>
      </Card>

      {access.canWrite ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Request a reallocation</CardTitle>
              <CardDescription>
                Move allocation from one category to another. An administrator must approve it before allocations change.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {snapshot.categories.length < 2 ? (
                <p className="text-[13px] text-muted-foreground">At least two categories are required to request a reallocation.</p>
              ) : (
                <ActionForm action={requestReallocationAction} submitLabel="Submit request" pendingLabel="Submitting…">
                  <input type="hidden" name="eventId" value={id} />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="fromCategoryId">Move from</Label>
                      <Select id="fromCategoryId" name="fromCategoryId" required defaultValue="">
                        <option value="" disabled>
                          Select source
                        </option>
                        {snapshot.categories.map((category) => (
                          <option key={category.id} value={category.id}>
                            {category.name} ({formatINR(category.allocatedPaise - category.approvedPaise)} free)
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="toCategoryId">Move to</Label>
                      <Select id="toCategoryId" name="toCategoryId" required defaultValue="">
                        <option value="" disabled>
                          Select destination
                        </option>
                        {snapshot.categories.map((category) => (
                          <option key={category.id} value={category.id}>
                            {category.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="amount">Amount (₹)</Label>
                      <Input id="amount" name="amount" inputMode="decimal" placeholder="0.00" required />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="reason">Reason</Label>
                      <Textarea id="reason" name="reason" rows={2} required maxLength={500} placeholder="Why does the destination category need more budget?" />
                    </div>
                  </div>
                </ActionForm>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Reallocation history</CardTitle>
              <CardDescription>Requests are decided by administrators and recorded in the audit trail.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5 pt-0">
              {requests.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-muted-foreground">No reallocation requests yet.</p>
              ) : (
                requests.slice(0, 6).map((request) => (
                  <div key={request.id} className="rounded-lg border p-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[12.5px] font-medium">
                        {formatINR(request.amountPaise)} · {request.fromCategory.name} → {request.toCategory.name}
                      </p>
                      <StatusBadge status={request.status} />
                    </div>
                    <p className="mt-1 text-[11.5px] text-muted-foreground">{request.reason}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Requested by {request.requestedBy.name} · {formatDate(request.createdAt, "d MMM yyyy")}
                      {request.decidedBy ? ` · decided by ${request.decidedBy.name}` : ""}
                    </p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {access.canReview && pendingRequests.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Pending decisions</CardTitle>
            <CardDescription>Approving moves allocation immediately. Approval fails if the source would drop below approved spend.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 pt-0">
            {pendingRequests.map((request) => (
              <div key={request.id} className="flex flex-col gap-3 rounded-lg border p-3.5 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium">
                    {formatINR(request.amountPaise)} from {request.fromCategory.name} to {request.toCategory.name}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-muted-foreground">{request.reason}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {request.requestedBy.name} · {formatDate(request.createdAt, "d MMM yyyy")}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <ActionDialog
                    trigger={
                      <Button size="sm" variant="emerald">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                      </Button>
                    }
                    title="Approve reallocation"
                    description={`Move ${formatINR(request.amountPaise)} from ${request.fromCategory.name} to ${request.toCategory.name}.`}
                    action={decideReallocationAction}
                    submitLabel="Approve"
                    submitVariant="emerald"
                  >
                    <input type="hidden" name="requestId" value={request.id} />
                    <input type="hidden" name="decision" value="APPROVED" />
                    <div className="space-y-1.5">
                      <Label htmlFor={`realloc-note-${request.id}`}>Decision note (optional)</Label>
                      <Textarea id={`realloc-note-${request.id}`} name="note" rows={2} maxLength={500} />
                    </div>
                  </ActionDialog>
                  <ActionDialog
                    trigger={
                      <Button size="sm" variant="ghost" className="text-red-700 hover:bg-red-50">
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </Button>
                    }
                    title="Reject reallocation"
                    description="No allocation changes. The requester can submit a new request."
                    action={decideReallocationAction}
                    submitLabel="Reject"
                    submitVariant="destructive"
                  >
                    <input type="hidden" name="requestId" value={request.id} />
                    <input type="hidden" name="decision" value="REJECTED" />
                    <div className="space-y-1.5">
                      <Label htmlFor={`realloc-reject-${request.id}`}>Reason</Label>
                      <Textarea id={`realloc-reject-${request.id}`} name="note" rows={2} required maxLength={500} />
                    </div>
                  </ActionDialog>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Alert variant="info" title="Allocation rules">
        <ul className="list-inside list-disc space-y-1">
          <li>The sum of category allocations cannot exceed the event budget.</li>
          <li>A category with claims cannot be removed or reduced below its approved spend.</li>
          <li>Planned spend informs the forecast and must be between zero and twice the allocation.</li>
          <li>All changes are written to the append-only audit trail with the acting administrator.</li>
        </ul>
        <p className="mt-2 inline-flex items-center gap-1 text-[12px] font-medium">
          <GitPullRequest className="h-3.5 w-3.5" /> Reallocations keep an explicit request and decision history.
        </p>
      </Alert>
    </div>
  );
}
