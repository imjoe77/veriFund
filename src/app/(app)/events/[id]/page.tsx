import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  BarChart3,
  CalendarDays,
  FileSpreadsheet,
  MapPin,
  Pencil,
  Plus,
  Receipt,
  ScanSearch,
  Users,
  Wallet,
} from "lucide-react";

import { CategorySpendChart, UtilizationDonut } from "@/components/charts/finance-charts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Progress } from "@/components/ui/progress";
import { StatCard } from "@/components/ui/stat-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireEventAccess } from "@/lib/auth/access";
import { CONTRIBUTION_TYPE_LABELS, REALLOCATION_STATUS_LABELS } from "@/lib/constants";
import { formatDate, formatRelative } from "@/lib/dates";
import { db } from "@/lib/db";
import { settlementTotals } from "@/lib/finance/calc";
import { loadEventFinancialsFor } from "@/lib/finance/snapshot";
import { formatCompactINR, formatINR, percentOf } from "@/lib/money";
import { getSettlementsForEvent } from "@/lib/services/settlements";
import { pluralize } from "@/lib/utils";

export const metadata: Metadata = { title: "Event overview" };

export default async function EventOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await requireEventAccess(id);
  const principal = access.principal;
  const isAdmin = principal.role === "ADMIN";
  const isOrganizer = principal.role === "ORGANIZER";
  const isViewer = principal.role === "VIEWER";

  const financial = await loadEventFinancialsFor(principal, id);
  if (!financial) notFound();
  const { event, snapshot } = financial;

  const [
    members,
    contributionsAgg,
    recentContributions,
    recentExpenses,
    reallocations,
    forecast,
    settlements,
    queueCount,
    ownOpenClaimCount,
  ] = await Promise.all([
      db.eventMember.findMany({ where: { eventId: id }, include: { user: { select: { id: true, name: true, email: true, role: true } } }, orderBy: { createdAt: "asc" } }),
      db.contribution.aggregate({ where: { eventId: id }, _sum: { amountPaise: true }, _count: { _all: true } }),
      db.contribution.findMany({ where: { eventId: id }, include: { recordedBy: { select: { name: true } } }, orderBy: { contributedAt: "desc" }, take: 5 }),
      db.expense.findMany({
        where: {
          eventId: id,
          // Viewers see verified expenditure only. Organizers see only their own
          // claims here (their claim register), never other people's pending,
          // rejected, flagged or risk data. Administrators see everything.
          ...(isViewer
            ? { status: "VERIFIED" as const }
            : isOrganizer
              ? { submittedById: principal.id }
              : {}),
        },
        include: {
          category: { select: { name: true } },
          submittedBy: { select: { name: true } },
          receipts: { select: { id: true } },
          // Risk and duplicate signals are rendered only for administrators.
          verificationResults: { orderBy: { createdAt: "desc" }, take: 1, select: { riskScore: true, status: true } },
          _count: { select: { duplicateMatches: true } },
        },
        orderBy: { submittedAt: "desc" },
        take: 8,
      }),
      isAdmin || isOrganizer
        ? db.reallocationRequest.findMany({
            where: { eventId: id, ...(isOrganizer ? { requestedById: principal.id } : {}) },
            include: { fromCategory: { select: { name: true } }, toCategory: { select: { name: true } } },
            orderBy: { createdAt: "desc" },
            take: 4,
          })
        : Promise.resolve([]),
      isAdmin ? db.budgetForecast.findFirst({ where: { eventId: id }, orderBy: { createdAt: "desc" } }) : Promise.resolve(null),
      isViewer
        ? Promise.resolve([])
        : getSettlementsForEvent(id, isOrganizer ? principal.id : undefined),
      access.canReview
        ? db.expense.count({ where: { eventId: id, status: { in: ["PENDING", "UNDER_REVIEW", "FLAGGED"] } } })
        : Promise.resolve(0),
      isOrganizer
        ? db.expense.count({
            where: { eventId: id, submittedById: principal.id, status: { in: ["PENDING", "UNDER_REVIEW", "FLAGGED"] } },
          })
        : Promise.resolve(0),
    ]);

  const contributions = contributionsAgg._sum.amountPaise ?? 0;
  const settlement = settlementTotals(settlements);
  const utilization = snapshot.utilizationPercent ?? 0;
  const categoryData = snapshot.categories.map((category) => ({
    name: category.name,
    allocated: category.allocatedPaise,
    approved: category.approvedPaise,
    pending: category.pendingPaise + category.flaggedPaise,
    remaining: Math.max(0, category.allocatedPaise - category.approvedPaise - category.pendingPaise - category.flaggedPaise),
  }));
  const daysToEvent = Math.ceil((event.startDate.getTime() - Date.now()) / 86_400_000);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`${event.location} · ${formatDate(event.startDate, "d MMM")} – ${formatDate(event.endDate, "d MMM yyyy")}`}
        title={event.name}
        description={event.description}
        backHref="/events"
        actions={
          <>
            {access.canReview ? (
              <Button asChild variant="outline" size="sm">
                <Link href={`/events/${id}/edit`}>
                  <Pencil className="h-3.5 w-3.5" /> Edit event
                </Link>
              </Button>
            ) : null}
            <Button asChild variant="outline" size="sm">
              <Link href={`/events/${id}/budget`}>
                <Wallet className="h-3.5 w-3.5" /> Budget
              </Link>
            </Button>
            {isAdmin ? (
              <Button asChild variant="outline" size="sm">
                <Link href={`/intelligence?eventId=${id}`}>
                  <BarChart3 className="h-3.5 w-3.5" /> Intelligence
                </Link>
              </Button>
            ) : null}
            {access.canWrite ? (
              <Button asChild variant="emerald" size="sm">
                <Link href={`/expenses/new?eventId=${id}`}>
                  <Receipt className="h-3.5 w-3.5" /> Submit expense
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={event.status} />
        <Badge variant="outline">
          <CalendarDays className="h-3 w-3" /> {daysToEvent > 0 ? `${daysToEvent} days to go` : daysToEvent === 0 ? "Event day" : "Event finished"}
        </Badge>
        <Badge variant="outline">
          <MapPin className="h-3 w-3" /> {event.location}
        </Badge>
        {access.canReview && queueCount > 0 ? (
          <Badge variant="warning">
            <ScanSearch className="h-3 w-3" /> {pluralize(queueCount, "claim")} waiting for review
          </Badge>
        ) : null}
        {forecast && forecast.predictedOverrunPaise > 0 ? (
          <Badge variant="danger">
            <AlertTriangle className="h-3 w-3" /> Forecast overrun {formatINR(forecast.predictedOverrunPaise)}
          </Badge>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total budget"
          value={formatCompactINR(event.totalBudgetPaise)}
          hint={`${formatINR(snapshot.totalAllocatedPaise)} allocated to ${snapshot.categories.length} categories`}
          icon={<Wallet className="h-4 w-4" />}
          accent="indigo"
        />
        <StatCard
          label={isViewer ? "Verified expenditure" : "Approved expenditure"}
          value={formatCompactINR(snapshot.approvedExpensePaise)}
          hint={`${utilization}% of budget`}
          icon={<Receipt className="h-4 w-4" />}
          accent="emerald"
          trend={{ direction: "up", label: `${formatINR(snapshot.remainingBudgetPaise)} left`, tone: snapshot.remainingBudgetPaise < 0 ? "negative" : "positive" }}
        />
        {principal.role === "VIEWER" ? (
          <StatCard
            label="Contributions recorded"
            value={formatCompactINR(contributions)}
            hint={`${contributionsAgg._count._all} entries`}
            icon={<Banknote className="h-4 w-4" />}
            accent="slate"
          />
        ) : (
          <StatCard
            label="Pending commitments"
            value={formatCompactINR(snapshot.pendingExpensePaise + snapshot.flaggedExpensePaise)}
            hint={`${pluralize(isOrganizer ? ownOpenClaimCount : snapshot.totals.expenseCount, "claim")} · ${formatINR(snapshot.flaggedExpensePaise)} flagged`}
            icon={<AlertTriangle className="h-4 w-4" />}
            accent="amber"
          />
        )}
        <StatCard
          label={principal.role === "VIEWER" ? "Ledger balance" : "Settlements outstanding"}
          value={formatCompactINR(principal.role === "VIEWER" ? contributions - snapshot.approvedExpensePaise : settlement.pendingPaise + settlement.approvedUnpaidPaise)}
          hint={principal.role === "VIEWER" ? "Contributions minus verified spend" : `${formatINR(settlement.paidPaise)} already reimbursed`}
          icon={<Banknote className="h-4 w-4" />}
          accent={principal.role === "VIEWER" ? "slate" : "red"}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader className="flex-row items-start justify-between space-y-0">
            <div>
              <CardTitle>Category budget versus spend</CardTitle>
              <CardDescription>
                {isViewer
                  ? "Verified spend and remaining allocation for each category."
                  : isOrganizer
                    ? "Verified event spend, your own pending claims and remaining allocation for each category."
                    : "Approved, pending and remaining allocation for each category."}
              </CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href={`/events/${id}/budget`}>
                Manage <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            {categoryData.length > 0 ? <CategorySpendChart data={categoryData} /> : <p className="py-12 text-center text-sm text-muted-foreground">No categories allocated yet.</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Budget health</CardTitle>
            <CardDescription>{isViewer ? "Verified spend only." : "Approved plus committed spend."}</CardDescription>
          </CardHeader>
          <CardContent>
            <UtilizationDonut
              approved={snapshot.approvedExpensePaise}
              pending={principal.role === "VIEWER" ? 0 : snapshot.pendingExpensePaise + snapshot.flaggedExpensePaise}
              remaining={Math.max(0, snapshot.remainingBudgetPaise)}
            />
            <dl className="mt-4 space-y-2 text-[12.5px]">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Allocated to categories</dt>
                <dd className="tabular-nums font-medium">{formatINR(snapshot.totalAllocatedPaise)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Unallocated budget</dt>
                <dd className={snapshot.unallocatedPaise < 0 ? "tabular-nums font-medium text-red-600" : "tabular-nums font-medium"}>
                  {formatINR(snapshot.unallocatedPaise)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Contributions</dt>
                <dd className="tabular-nums font-medium">{formatINR(contributions)}</dd>
              </div>
              <div className="flex justify-between gap-3 border-t pt-2">
                <dt className="text-muted-foreground">Net ledger position</dt>
                <dd className="tabular-nums font-semibold">{formatINR(contributions - snapshot.approvedExpensePaise, { signed: true })}</dd>
              </div>
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button asChild size="sm" variant="outline" className="flex-1">
                <Link href={`/reports?eventId=${id}`}>
                  <FileSpreadsheet className="h-3.5 w-3.5" /> Reports
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline" className="flex-1">
                <Link href={`/ledger?eventId=${id}`}>
                  Ledger <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex-row items-start justify-between space-y-0">
          <div>
            <CardTitle>Budget allocation</CardTitle>
            <CardDescription>Approved spend can never exceed a category allocation without an approved reallocation.</CardDescription>
          </div>
          <Button asChild variant="ghost" size="sm">
            <Link href={`/events/${id}/budget`}>Open budget</Link>
          </Button>
        </CardHeader>
        <CardContent className="pt-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Category</TableHead>
                <TableHead className="text-right">Allocated</TableHead>
                <TableHead className="text-right">Planned</TableHead>
                <TableHead className="text-right">Approved</TableHead>
                {principal.role !== "VIEWER" ? <TableHead className="text-right">Pending</TableHead> : null}
                <TableHead className="w-36">Utilisation</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {snapshot.categories.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={principal.role === "VIEWER" ? 5 : 6} className="py-8 text-center text-sm text-muted-foreground">
                    No budget categories yet. {access.canReview ? "Allocate the budget to start submitting claims." : "An administrator will allocate the budget."}
                  </TableCell>
                </TableRow>
              ) : (
                snapshot.categories.map((category) => {
                  const percent = category.utilizationPercent ?? 0;
                  return (
                    <TableRow key={category.id}>
                      <TableCell>
                        <p className="font-medium">{category.name}</p>
                        {category.overAllocated ? <span className="text-[11px] font-medium text-red-600">Over allocation</span> : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatINR(category.allocatedPaise)}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">{formatINR(category.plannedPaise)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatINR(category.approvedPaise)}</TableCell>
                      {principal.role !== "VIEWER" ? (
                        <TableCell className="text-right tabular-nums text-amber-700">{formatINR(category.pendingPaise + category.flaggedPaise)}</TableCell>
                      ) : null}
                      <TableCell>
                        <Progress value={Math.min(100, percent)} indicatorClassName={percent > 100 ? "bg-red-500" : percent > 85 ? "bg-amber-500" : "bg-emerald-500"} />
                        <span className="mt-1 block text-[10.5px] tabular-nums text-muted-foreground">{percent.toFixed(0)}%</span>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader className="flex-row items-start justify-between space-y-0">
            <div>
              <CardTitle>{isAdmin ? "Recent claims" : isOrganizer ? "Your recent claims" : "Verified expenditure"}</CardTitle>
              <CardDescription>
                {isViewer
                  ? "Verified expenditure only."
                  : isOrganizer
                    ? "Claims you submitted on this event."
                    : "Latest submissions across the event."}
              </CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href={`/expenses?eventId=${id}`}>
                {isAdmin ? "All claims" : isOrganizer ? "My claims" : "Verified claims"} <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="pt-0">
            {recentExpenses.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">No claims recorded yet.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Vendor</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Evidence</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recentExpenses.map((expense) => (
                    <TableRow key={expense.id}>
                      <TableCell>
                        <Link href={`/expenses/${expense.id}`} className="font-medium hover:text-primary hover:underline">
                          {expense.vendorName}
                        </Link>
                        <p className="text-[11px] text-muted-foreground">{expense.submittedBy.name} · {formatRelative(expense.submittedAt)}</p>
                      </TableCell>
                      <TableCell className="text-[12.5px] text-muted-foreground">{expense.category.name}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatINR(expense.amountPaise)}</TableCell>
                      <TableCell>
                        <StatusBadge status={expense.status} />
                      </TableCell>
                      <TableCell className="text-right text-[11.5px] text-muted-foreground">
                        {pluralize(expense.receipts.length, "receipt")}
                        {isAdmin && expense._count.duplicateMatches > 0 ? (
                          <span className="ml-1 font-medium text-red-600">· {pluralize(expense._count.duplicateMatches, "duplicate flag")}</span>
                        ) : null}
                        {isAdmin && expense.verificationResults[0] ? (
                          <span className="block">risk {expense.verificationResults[0].riskScore}/100</span>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle>Contributions</CardTitle>
                <CardDescription>{formatINR(contributions)} recorded</CardDescription>
              </div>
              <Button asChild variant="ghost" size="sm">
                <Link href={`/events/${id}/contributions`}>Manage</Link>
              </Button>
            </CardHeader>
            <CardContent className="pt-0">
              {recentContributions.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-muted-foreground">No contributions yet.</p>
              ) : (
                <ul className="divide-y">
                  {recentContributions.map((contribution) => (
                    <li key={contribution.id} className="flex items-center gap-2 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12.5px] font-medium">{contribution.contributorName}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {CONTRIBUTION_TYPE_LABELS[contribution.type]} · {formatDate(contribution.contributedAt, "d MMM")}
                        </p>
                      </div>
                      <span className="text-[12.5px] font-medium tabular-nums text-emerald-700">{formatINR(contribution.amountPaise)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Event team</CardTitle>
              <CardDescription>{pluralize(members.length, "member")} assigned.</CardDescription>
            </CardHeader>
            <CardContent className="pt-0">
              {members.length === 0 ? (
                <p className="py-4 text-[13px] text-muted-foreground">No organizers or viewers assigned.</p>
              ) : (
                <ul className="space-y-2.5">
                  {members.slice(0, 5).map((member) => (
                    <li key={member.id} className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-[12.5px] font-medium">{member.user.name}</p>
                        {isAdmin || member.userId === principal.id ? (
                          <p className="truncate text-[11px] text-muted-foreground">{member.user.email}</p>
                        ) : null}
                      </div>
                      <Badge variant={member.role === "ORGANIZER" ? "info" : "muted"}>{member.role.toLowerCase()}</Badge>
                    </li>
                  ))}
                </ul>
              )}
              <Button asChild variant="outline" size="sm" className="mt-3 w-full">
                <Link href={`/events/${id}/team`}>
                  <Users className="h-3.5 w-3.5" /> View team
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      {(reallocations.length > 0 || forecast) ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {reallocations.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Budget reallocations</CardTitle>
                <CardDescription>Requests to move allocation between categories.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5 pt-0">
                {reallocations.map((request) => (
                  <div key={request.id} className="rounded-lg border p-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[12.5px] font-medium">
                        {formatINR(request.amountPaise)} from {request.fromCategory.name} to {request.toCategory.name}
                      </p>
                      <StatusBadge status={request.status} />
                    </div>
                    <p className="mt-1 text-[11.5px] text-muted-foreground">{request.reason}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">{REALLOCATION_STATUS_LABELS[request.status]} · {formatRelative(request.createdAt)}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}

          {forecast ? (
            <Card>
              <CardHeader className="flex-row items-start justify-between space-y-0">
                <div>
                  <CardTitle>Latest forecast</CardTitle>
                  <CardDescription>Saved {formatRelative(forecast.createdAt)} · {forecast.confidence} confidence</CardDescription>
                </div>
                <Button asChild variant="ghost" size="sm">
                  <Link href={`/intelligence?eventId=${id}`}>Open</Link>
                </Button>
              </CardHeader>
              <CardContent className="pt-0">
                <p className="text-2xl font-semibold tabular-nums">{formatINR(forecast.predictedFinalPaise)}</p>
                <p className="mt-1 text-[12.5px] text-muted-foreground">
                  Predicted final spend against a budget of {formatINR(event.totalBudgetPaise)}.
                </p>
                {forecast.predictedOverrunPaise > 0 ? (
                  <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-red-50 px-2.5 py-1.5 text-[12px] font-medium text-red-700">
                    <AlertTriangle className="h-3.5 w-3.5" /> {formatINR(forecast.predictedOverrunPaise)} predicted overrun
                  </p>
                ) : (
                  <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[12px] font-medium text-emerald-700">
                    Within budget with {formatINR(event.totalBudgetPaise - forecast.predictedFinalPaise)} headroom
                  </p>
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {recentExpenses.length === 0 && snapshot.totals.expenseCount === 0 ? (
        <EmptyState
          title="No claims yet"
          description={access.canWrite ? "Submit the first expense and the integrity engine will check it immediately." : "Claims will appear here once organizers submit them."}
          icon={<Receipt className="h-5 w-5" />}
          action={access.canWrite ? <Button asChild><Link href={`/expenses/new?eventId=${id}`}><Plus className="h-4 w-4" /> Submit expense</Link></Button> : undefined}
        />
      ) : null}
    </div>
  );
}
