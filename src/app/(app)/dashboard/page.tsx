import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  CalendarDays,
  FileCheck2,
  Plus,
  Receipt,
  ScanSearch,
  TrendingUp,
  Wallet,
} from "lucide-react";

import { CashflowChart, CategorySpendChart, UtilizationDonut } from "@/components/charts/finance-charts";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Progress } from "@/components/ui/progress";
import { StatCard } from "@/components/ui/stat-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getAccessibleEvents } from "@/lib/auth/access";
import { requireUser } from "@/lib/auth/session";
import { formatDate, formatRelative } from "@/lib/dates";
import { formatCompactINR, formatINR, percentOf } from "@/lib/money";
import { db } from "@/lib/db";
import { loadEventFinancialsFor } from "@/lib/finance/snapshot";
import { getReviewQueue } from "@/lib/services/expenses";
import { getSettlementSummary } from "@/lib/services/settlements";
import { pluralize } from "@/lib/utils";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const principal = await requireUser();
  const events = await getAccessibleEvents(principal);

  if (events.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Overview"
          title="Financial overview"
          description="No events are assigned to your account yet."
        />
        <EmptyState
          title="No accessible events"
          description={
            principal.role === "ADMIN"
              ? "Create the first event to start recording contributions and verifying expenses."
              : "Ask an administrator to assign you to an event. Once assigned, its finances appear here."
          }
          icon={<CalendarDays className="h-5 w-5" />}
          action={
            principal.role === "ADMIN" ? (
              <Button asChild>
                <Link href="/events/new">
                  <Plus className="h-4 w-4" /> Create event
                </Link>
              </Button>
            ) : undefined
          }
        />
      </div>
    );
  }

  const eventIds = events.map((event) => event.id);
  const [financials, contributionsAgg, queue, settlementSummary, ledgerEntries, recentLedger, reallocations, forecasts, mySettlements, myPendingClaimCount] =
    await Promise.all([
      Promise.all(events.map((event) => loadEventFinancialsFor(principal, event.id))),
      db.contribution.aggregate({ where: { eventId: { in: eventIds } }, _sum: { amountPaise: true }, _count: { _all: true } }),
      principal.role === "ADMIN" ? getReviewQueue(principal) : Promise.resolve([]),
      getSettlementSummary(principal),
      db.ledgerEntry.findMany({
        where: { eventId: { in: eventIds } },
        orderBy: { createdAt: "asc" },
        select: { amountPaise: true, transactionType: true, createdAt: true },
      }),
      db.ledgerEntry.findMany({
        where: {
          eventId: { in: eventIds },
          // Individual settlement payouts are administrator-only.
          ...(principal.role !== "ADMIN" ? { transactionType: { not: "SETTLEMENT" as const } } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: 7,
        include: { event: { select: { id: true, name: true } }, createdBy: { select: { name: true } } },
      }),
      principal.role === "ADMIN"
        ? db.reallocationRequest.findMany({
            where: { eventId: { in: eventIds }, status: "PENDING" },
            include: { event: { select: { id: true, name: true } }, fromCategory: true, toCategory: true },
            orderBy: { createdAt: "asc" },
            take: 5,
          })
        : Promise.resolve([]),
      principal.role === "ADMIN"
        ? db.budgetForecast.findMany({
            where: { eventId: { in: eventIds } },
            orderBy: { createdAt: "desc" },
            distinct: ["eventId"],
          })
        : Promise.resolve([]),
      principal.role === "ORGANIZER"
        ? db.settlement.groupBy({
            by: ["status"],
            where: { eventId: { in: eventIds }, organizerId: principal.id },
            _sum: { approvedAmountPaise: true },
            _count: { _all: true },
          })
        : Promise.resolve([]),
      principal.role === "ORGANIZER"
        ? db.expense.count({
            where: {
              eventId: { in: eventIds },
              submittedById: principal.id,
              status: { in: ["PENDING", "UNDER_REVIEW", "FLAGGED"] },
            },
          })
        : Promise.resolve(0),
    ]);

  const snapshots = financials.filter((item): item is NonNullable<typeof item> => Boolean(item));
  const totalBudget = snapshots.reduce((sum, item) => sum + item.snapshot.totalBudgetPaise, 0);
  const approved = snapshots.reduce((sum, item) => sum + item.snapshot.approvedExpensePaise, 0);
  const pending = snapshots.reduce((sum, item) => sum + item.snapshot.pendingExpensePaise, 0);
  const flagged = snapshots.reduce((sum, item) => sum + item.snapshot.flaggedExpensePaise, 0);
  const contributions = contributionsAgg._sum.amountPaise ?? 0;
  const remaining = totalBudget - approved;
  const utilization = percentOf(approved, totalBudget);

  const categoryMap = new Map<string, { name: string; allocated: number; approved: number; pending: number }>();
  for (const item of snapshots) {
    for (const category of item.snapshot.categories) {
      const current = categoryMap.get(category.name) ?? { name: category.name, allocated: 0, approved: 0, pending: 0 };
      current.allocated += category.allocatedPaise;
      current.approved += category.approvedPaise;
      current.pending += category.pendingPaise + category.flaggedPaise;
      categoryMap.set(category.name, current);
    }
  }
  const categoryData = Array.from(categoryMap.values())
    .map((category) => ({
      name: category.name,
      allocated: category.allocated,
      approved: category.approved,
      pending: principal.role === "VIEWER" ? 0 : category.pending,
      remaining: Math.max(0, category.allocated - category.approved - (principal.role === "VIEWER" ? 0 : category.pending)),
    }))
    .sort((a, b) => b.allocated - a.allocated)
    .slice(0, 8);

  const monthMap = new Map<string, { label: string; contributions: number; expenses: number; balance: number }>();
  let runningBalance = 0;
  for (const entry of ledgerEntries) {
    const key = `${entry.createdAt.getFullYear()}-${String(entry.createdAt.getMonth() + 1).padStart(2, "0")}`;
    const bucket = monthMap.get(key) ?? {
      label: formatDate(entry.createdAt, "MMM yy"),
      contributions: 0,
      expenses: 0,
      balance: 0,
    };
    if (entry.transactionType === "CONTRIBUTION") {
      bucket.contributions += entry.amountPaise;
      runningBalance += entry.amountPaise;
    } else if (entry.transactionType !== "SETTLEMENT") {
      const spend = -entry.amountPaise;
      if (spend >= 0) bucket.expenses += spend;
      runningBalance += entry.amountPaise;
    }
    bucket.balance = runningBalance;
    monthMap.set(key, bucket);
  }
  const cashflowData = Array.from(monthMap.values()).slice(-9);

  const overAllocated = Array.from(categoryMap.values()).filter(
    (category) => category.allocated > 0 && category.approved + category.pending > category.allocated,
  );
  const forecastOverruns = principal.role === "ADMIN" ? forecasts.filter((forecast) => forecast.predictedOverrunPaise > 0) : [];
  const flaggedQueue = queue.filter((expense) => expense.status === "FLAGGED");
  const activeEvents = events.filter((event) => event.status === "ACTIVE");
  const myPending = mySettlements.find((row) => row.status === "PENDING")?._sum.approvedAmountPaise ?? 0;
  const myApproved = mySettlements.find((row) => row.status === "APPROVED")?._sum.approvedAmountPaise ?? 0;
  const myPaid = mySettlements.find((row) => row.status === "PAID")?._sum.approvedAmountPaise ?? 0;

  const alerts: Array<{ tone: "warning" | "danger" | "info" | "success"; title: string; body: string; href?: string }> = [];
  if (principal.role === "ADMIN" && (flagged > 0 || flaggedQueue.length > 0)) {
    alerts.push({
      tone: "danger",
      title: flaggedQueue.length ? `${pluralize(flaggedQueue.length, "claim")} flagged by integrity checks` : "Some claims flagged by integrity checks",
      body: `${formatINR(flagged)} of flagged claims is waiting for a human decision. Flagged does not mean fraudulent — it means review.`,
      href: "/review",
    });
  }
  if (settlementSummary.pending.count > 0 && principal.role !== "VIEWER") {
    alerts.push({
      tone: "warning",
      title:
        principal.role === "ORGANIZER"
          ? `${pluralize(settlementSummary.pending.count, "reimbursement")} of yours awaiting approval`
          : `${pluralize(settlementSummary.pending.count, "reimbursement")} awaiting approval`,
      body:
        principal.role === "ORGANIZER"
          ? `${formatINR(settlementSummary.pending.amountPaise)} of your approved claims has not been settled yet.`
          : `${formatINR(settlementSummary.pending.amountPaise)} of approved spend has not been settled yet.`,
      href: "/settlements",
    });
  }
  if (principal.role !== "VIEWER" && overAllocated.length > 0) {
    alerts.push({
      tone: "warning",
      title: `${overAllocated.length} category(ies) over their allocation`,
      body: `${overAllocated.slice(0, 3).map((category) => category.name).join(", ")} are above their planned budget once ${principal.role === "ORGANIZER" ? "your pending claims are" : "pending claims are"} included.`,
      href: principal.role === "ADMIN" ? `/intelligence?eventId=${eventIds[0]}` : undefined,
    });
  }
  for (const forecast of forecastOverruns.slice(0, 2)) {
    const event = events.find((candidate) => candidate.id === forecast.eventId);
    alerts.push({
      tone: "warning",
      title: `Forecast overrun on ${event?.name ?? "an event"}`,
      body: `Predicted final spend exceeds the budget by ${formatINR(forecast.predictedOverrunPaise)}.`,
      href: `/intelligence?eventId=${forecast.eventId}`,
    });
  }
  if (alerts.length === 0) {
    alerts.push({
      tone: "success",
      title: "No financial exceptions right now",
      body:
        principal.role === "ADMIN"
          ? "The review queue is clear, categories are within allocation and saved forecasts show no overrun."
          : principal.role === "ORGANIZER"
            ? "Your claims, reimbursements and assigned-event budgets have no exceptions right now."
            : "All displayed amounts are verified and within the event budget.",
    });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Overview"
        title={principal.role === "VIEWER" ? "Verified event finances" : "Financial overview"}
        description={
          principal.role === "ADMIN"
            ? "Every event, every claim and every ledger movement in one place. Approved spend is recognised immediately; pending claims are shown as commitments."
            : principal.role === "ORGANIZER"
              ? "Your assigned events, your claims and the reimbursements owed to you. Amounts update as administrators review claims."
              : "A read-only view of approved income and expenditure for the events you can access. Pending and rejected claims are hidden."
        }
        actions={
          <>
            {principal.role !== "VIEWER" ? (
              <Button asChild variant="emerald" size="sm">
                <Link href="/expenses/new">
                  <Receipt className="h-3.5 w-3.5" /> Submit expense
                </Link>
              </Button>
            ) : null}
            {principal.role === "ADMIN" ? (
              <>
                <Button asChild variant="outline" size="sm">
                  <Link href="/review">
                    <ScanSearch className="h-3.5 w-3.5" /> Review queue
                    {queue.length > 0 ? (
                      <span className="ml-1 rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-800">{queue.length}</span>
                    ) : null}
                  </Link>
                </Button>
                <Button asChild size="sm">
                  <Link href="/events/new">
                    <Plus className="h-3.5 w-3.5" /> New event
                  </Link>
                </Button>
              </>
            ) : null}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total managed budget"
          value={formatCompactINR(totalBudget)}
          hint={`${pluralize(activeEvents.length, "active event")} of ${events.length}`}
          icon={<Wallet className="h-4 w-4" />}
          accent="indigo"
        />
        <StatCard
          label={principal.role === "VIEWER" ? "Verified expenditure" : "Approved expenditure"}
          value={formatCompactINR(approved)}
          hint={`${utilization ?? 0}% of total budget`}
          icon={<FileCheck2 className="h-4 w-4" />}
          accent="emerald"
          trend={{ direction: "up", label: `${formatINR(remaining)} left`, tone: remaining < 0 ? "negative" : "positive" }}
        />
        {principal.role === "VIEWER" ? (
          <StatCard
            label="Recorded contributions"
            value={formatCompactINR(contributions)}
            hint={`${contributionsAgg._count._all} contribution entries`}
            icon={<TrendingUp className="h-4 w-4" />}
            accent="slate"
          />
        ) : (
          <StatCard
            label="Pending commitments"
            value={formatCompactINR(pending + flagged)}
            hint={
              principal.role === "ADMIN"
                ? `${pluralize(queue.length, "claim")} awaiting review · ${formatINR(flagged)} flagged`
                : `${pluralize(myPendingClaimCount, "claim")} of your claims awaiting review`
            }
            icon={<AlertTriangle className="h-4 w-4" />}
            accent="amber"
          />
        )}
        <StatCard
          label={principal.role === "VIEWER" ? "Balance available" : "Reimbursements pending"}
          value={formatCompactINR(principal.role === "VIEWER" ? remaining : settlementSummary.pending.amountPaise)}
          hint={
            principal.role === "VIEWER"
              ? `Budget minus verified spend`
              : `${settlementSummary.pending.count} pending · ${settlementSummary.approved.count} approved unpaid`
          }
          icon={<Banknote className="h-4 w-4" />}
          accent={principal.role === "VIEWER" ? "slate" : "red"}
        />
      </div>

      {principal.role === "ORGANIZER" ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatCard label="My claims pending payout" value={formatINR(myPending)} hint="Waiting for admin approval" accent="amber" />
          <StatCard label="Approved, not yet paid" value={formatINR(myApproved)} hint="Ready for payment" accent="indigo" />
          <StatCard label="Reimbursed to me" value={formatINR(myPaid)} hint="Paid settlements" accent="emerald" />
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader className="flex-row items-start justify-between space-y-0">
            <div>
              <CardTitle>Budget versus actual by category</CardTitle>
              <CardDescription>Approved and committed spend stacked against the allocated budget across accessible events.</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/reports">
                Reports <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            {categoryData.length > 0 ? (
              <CategorySpendChart data={categoryData} />
            ) : (
              <p className="py-12 text-center text-sm text-muted-foreground">No budget categories have been allocated yet.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Budget utilisation</CardTitle>
            <CardDescription>Across all events you can access.</CardDescription>
          </CardHeader>
          <CardContent>
            <UtilizationDonut approved={approved} pending={principal.role === "VIEWER" ? 0 : pending + flagged} remaining={Math.max(0, remaining)} />
            <dl className="mt-4 space-y-2 text-[12.5px]">
              <div className="flex items-center justify-between">
                <dt className="flex items-center gap-1.5 text-muted-foreground">
                  <span className="h-2 w-2 rounded-full bg-navy-800" /> Approved
                </dt>
                <dd className="tabular-nums font-medium">{formatINR(approved)}</dd>
              </div>
              {principal.role !== "VIEWER" ? (
                <div className="flex items-center justify-between">
                  <dt className="flex items-center gap-1.5 text-muted-foreground">
                    <span className="h-2 w-2 rounded-full bg-amber-500" /> Pending / flagged
                  </dt>
                  <dd className="tabular-nums font-medium">{formatINR(pending + flagged)}</dd>
                </div>
              ) : null}
              <div className="flex items-center justify-between">
                <dt className="flex items-center gap-1.5 text-muted-foreground">
                  <span className="h-2 w-2 rounded-full bg-emerald-600" /> Available
                </dt>
                <dd className="tabular-nums font-medium">{formatINR(Math.max(0, remaining))}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex-row items-start justify-between space-y-0">
          <div>
            <CardTitle>Events</CardTitle>
            <CardDescription>Spend is recognised only after administrator approval.</CardDescription>
          </div>
          <Button asChild variant="ghost" size="sm">
            <Link href="/events">
              All events <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent className="pt-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Event</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Dates</TableHead>
                <TableHead className="text-right">Budget</TableHead>
                <TableHead className="text-right">Approved</TableHead>
                <TableHead className="w-40">Utilisation</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {events.slice(0, 7).map((event) => {
                const data = snapshots.find((item) => item.event.id === event.id);
                const eventApproved = data?.snapshot.approvedExpensePaise ?? 0;
                const eventPending =
                  principal.role === "VIEWER"
                    ? 0
                    : (data?.snapshot.pendingExpensePaise ?? 0) + (data?.snapshot.flaggedExpensePaise ?? 0);
                const percent = percentOf(eventApproved + eventPending, event.totalBudgetPaise) ?? 0;
                return (
                  <TableRow key={event.id}>
                    <TableCell>
                      <Link href={`/events/${event.id}`} className="font-medium hover:text-primary hover:underline">
                        {event.name}
                      </Link>
                      <p className="text-[11.5px] text-muted-foreground">{event.location}</p>
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={event.status} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-[12.5px] text-muted-foreground">
                      {formatDate(event.startDate, "d MMM")} – {formatDate(event.endDate, "d MMM yyyy")}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatINR(event.totalBudgetPaise)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatINR(eventApproved)}</TableCell>
                    <TableCell>
                      <Progress value={Math.min(100, percent)} indicatorClassName={percent > 100 ? "bg-red-500" : percent > 85 ? "bg-amber-500" : "bg-emerald-500"} />
                      <span className="mt-1 block text-[10.5px] tabular-nums text-muted-foreground">{percent.toFixed(0)}% committed</span>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button asChild variant="ghost" size="sm">
                        <Link href={`/events/${event.id}`}>Open</Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {cashflowData.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Income and expenditure trend</CardTitle>
            <CardDescription>Monthly contributions received compared with approved expenditure across accessible events.</CardDescription>
          </CardHeader>
          <CardContent>
            <CashflowChart data={cashflowData} />
          </CardContent>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader className="flex-row items-start justify-between space-y-0">
            <div>
              <CardTitle>Recent ledger activity</CardTitle>
              <CardDescription>The append-only record of recognised money movements.</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/ledger">
                Open ledger <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="pt-0">
            {recentLedger.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">No ledger entries yet.</p>
            ) : (
              <ul className="divide-y">
                {recentLedger.map((entry) => (
                  <li key={entry.id} className="flex items-start gap-3 py-2.5">
                    <span
                      className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold uppercase ${
                        entry.amountPaise < 0 ? "bg-primary/[0.06] text-primary" : "bg-emerald-50 text-emerald-700"
                      }`}
                    >
                      {entry.transactionType.slice(0, 2)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] font-medium">{entry.description}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {entry.event.name} · {entry.createdBy.name} · {formatRelative(entry.createdAt)}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 text-[12.5px] font-medium tabular-nums ${
                        entry.amountPaise < 0 ? "text-slate-700" : "text-emerald-700"
                      }`}
                    >
                      {formatINR(entry.amountPaise, { signed: true })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Attention needed</CardTitle>
              <CardDescription>
                {principal.role === "ADMIN"
                  ? "Signals generated from the ledger, integrity engine and forecasts."
                  : principal.role === "ORGANIZER"
                    ? "Signals generated from the ledger, your claims and your reimbursements."
                    : "Signals generated from the ledger and approved budget."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {alerts.map((alert, index) => (
                <Alert key={`${alert.title}-${index}`} variant={alert.tone} title={alert.title}>
                  <p>{alert.body}</p>
                  {alert.href ? (
                    <Link href={alert.href} className="mt-1 inline-flex items-center gap-1 font-medium underline">
                      Review <ArrowRight className="h-3 w-3" />
                    </Link>
                  ) : null}
                </Alert>
              ))}
            </CardContent>
          </Card>

          {principal.role === "ADMIN" && queue.length > 0 ? (
            <Card>
              <CardHeader className="flex-row items-start justify-between space-y-0">
                <div>
                  <CardTitle>Review queue</CardTitle>
                  <CardDescription>Oldest claims first.</CardDescription>
                </div>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/review">Open</Link>
                </Button>
              </CardHeader>
              <CardContent className="pt-0">
                <ul className="divide-y">
                  {queue.slice(0, 4).map((expense) => (
                    <li key={expense.id} className="flex items-center gap-2 py-2.5">
                      <div className="min-w-0 flex-1">
                        <Link href={`/expenses/${expense.id}`} className="block truncate text-[12.5px] font-medium hover:underline">
                          {expense.vendorName}
                        </Link>
                        <p className="text-[11px] text-muted-foreground">
                          {expense.event.name} · {expense.category.name}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[12.5px] font-medium tabular-nums">{formatINR(expense.amountPaise)}</p>
                        <StatusBadge status={expense.status} className="mt-0.5" />
                      </div>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          {principal.role === "ADMIN" && reallocations.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Reallocation requests</CardTitle>
                <CardDescription>Budget moves requested by organizers.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5 pt-0">
                {reallocations.map((request) => (
                  <div key={request.id} className="rounded-lg border p-3">
                    <p className="text-[12.5px] font-medium">
                      {request.event.name}: {formatINR(request.amountPaise)} from {request.fromCategory.name} to {request.toCategory.name}
                    </p>
                    <p className="mt-1 text-[11.5px] text-muted-foreground">{request.reason}</p>
                    <Link href={`/events/${request.eventId}/budget`} className="mt-1.5 inline-flex items-center gap-1 text-[11.5px] font-medium text-primary hover:underline">
                      Decide <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
