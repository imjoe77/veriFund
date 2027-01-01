import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BarChart3, Banknote, Download, FileSpreadsheet, Printer, Receipt, Wallet } from "lucide-react";
import type { ContributionType, ExpenseStatus, SettlementStatus } from "@prisma/client";

import { CashflowChart, CategorySpendChart, UtilizationDonut } from "@/components/charts/finance-charts";
import { PrintButton } from "@/components/shared/print-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Progress } from "@/components/ui/progress";
import { Select } from "@/components/ui/select";
import { StatCard } from "@/components/ui/stat-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getAccessibleEvents } from "@/lib/auth/access";
import { requireUser } from "@/lib/auth/session";
import { CONTRIBUTION_TYPE_LABELS, EXPENSE_STATUS_LABELS, SETTLEMENT_STATUS_LABELS } from "@/lib/constants";
import { formatDate, formatRelative } from "@/lib/dates";
import { db } from "@/lib/db";
import { settlementTotals } from "@/lib/finance/calc";
import { loadEventFinancialsFor } from "@/lib/finance/snapshot";
import { formatCompactINR, formatINR, percentOf } from "@/lib/money";
import { pluralize } from "@/lib/utils";

export const metadata: Metadata = { title: "Reports" };

const CONTRIBUTION_KEYS = Object.keys(CONTRIBUTION_TYPE_LABELS) as ContributionType[];
const EXPENSE_KEYS = Object.keys(EXPENSE_STATUS_LABELS) as ExpenseStatus[];
const SETTLEMENT_KEYS = Object.keys(SETTLEMENT_STATUS_LABELS) as SettlementStatus[];

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ eventId?: string }>;
}) {
  const principal = await requireUser();
  const { eventId } = await searchParams;
  const events = await getAccessibleEvents(principal);

  if (events.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Reporting" title="Reports" />
        <EmptyState
          title="No events available"
          description="Reports are generated per event once you have access."
          icon={<FileSpreadsheet className="h-5 w-5" />}
        />
      </div>
    );
  }

  const selected = events.find((event) => event.id === eventId) ?? events.find((event) => event.status === "ACTIVE") ?? events[0];
  const isViewer = principal.role === "VIEWER";
  const isAdmin = principal.role === "ADMIN";
  const isOrganizer = principal.role === "ORGANIZER";

  const [financial, contributionRows, expenseRows, ledgerEntries, forecast, settlements] = await Promise.all([
    loadEventFinancialsFor(principal, selected.id),
    db.contribution.groupBy({
      by: ["type"],
      where: { eventId: selected.id },
      _sum: { amountPaise: true },
      _count: { _all: true },
    }),
    db.expense.groupBy({
      by: ["status"],
      where: {
        eventId: selected.id,
        // Viewers see verified claims only; organizers see only their own
        // claims; administrators see every claim on the event.
        ...(isViewer ? { status: "VERIFIED" as const } : isOrganizer ? { submittedById: principal.id } : {}),
      },
      _sum: { amountPaise: true },
      _count: { _all: true },
    }),
    db.ledgerEntry.findMany({
      where: {
        eventId: selected.id,
        // Individual settlement payouts are administrator-only.
        ...(isAdmin ? {} : { transactionType: { not: "SETTLEMENT" as const } }),
      },
      orderBy: { createdAt: "asc" },
      select: { transactionType: true, amountPaise: true, createdAt: true },
    }),
    isAdmin
      ? db.budgetForecast.findFirst({ where: { eventId: selected.id }, orderBy: { createdAt: "desc" } })
      : Promise.resolve(null),
    isViewer
      ? Promise.resolve([])
      : db.settlement.findMany({
          where: {
            eventId: selected.id,
            // Organizers only see reimbursements owed to them.
            ...(isOrganizer ? { organizerId: principal.id } : {}),
          },
          select: { approvedAmountPaise: true, status: true },
        }),
  ]);

  if (!financial) notFound();
  const { snapshot } = financial;

  const byType = Object.fromEntries(
    CONTRIBUTION_KEYS.map((key) => [
      key,
      { count: 0, amountPaise: 0 },
    ]),
  ) as Record<ContributionType, { count: number; amountPaise: number }>;
  for (const row of contributionRows) {
    byType[row.type] = { count: row._count._all, amountPaise: row._sum.amountPaise ?? 0 };
  }
  const contributionTotal = CONTRIBUTION_KEYS.reduce((sum, key) => sum + byType[key].amountPaise, 0);

  const byStatus = Object.fromEntries(
    EXPENSE_KEYS.map((key) => [key, { count: 0, amountPaise: 0 }]),
  ) as Record<ExpenseStatus, { count: number; amountPaise: number }>;
  for (const row of expenseRows) {
    byStatus[row.status] = { count: row._count._all, amountPaise: row._sum.amountPaise ?? 0 };
  }

  const settlement = settlementTotals(settlements);
  const settledByStatus = settlements.reduce<Record<SettlementStatus, { count: number; amountPaise: number }>>(
    (acc, row) => {
      acc[row.status].count += 1;
      acc[row.status].amountPaise += row.approvedAmountPaise;
      return acc;
    },
    {
      PENDING: { count: 0, amountPaise: 0 },
      APPROVED: { count: 0, amountPaise: 0 },
      PAID: { count: 0, amountPaise: 0 },
      REJECTED: { count: 0, amountPaise: 0 },
    },
  );

  const categoryData = snapshot.categories.map((category) => ({
    name: category.name,
    allocated: category.allocatedPaise,
    approved: category.approvedPaise,
    pending: isViewer ? 0 : category.pendingPaise + category.flaggedPaise,
    remaining: Math.max(
      0,
      category.allocatedPaise - category.approvedPaise - (isViewer ? 0 : category.pendingPaise + category.flaggedPaise),
    ),
  }));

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
  const cashflowData = Array.from(monthMap.values()).slice(-12);

  const committed = snapshot.approvedExpensePaise + (isViewer ? 0 : snapshot.pendingExpensePaise + snapshot.flaggedExpensePaise);
  const netPosition = contributionTotal - snapshot.approvedExpensePaise;
  const utilization = percentOf(snapshot.approvedExpensePaise, snapshot.totalBudgetPaise) ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reporting & exports"
        title={`Report — ${selected.name}`}
        description={
          isViewer
            ? "A printable summary of verified income and expenditure for this event. Pending, flagged and rejected claims are excluded."
            : isOrganizer
              ? "A printable summary of event budget, contributions and your claims, reimbursements and approved expenditure. Export any register as CSV."
              : "A printable, auditable summary of budget, contributions, expenditure, settlements and forecast. Export any register as CSV."
        }
        actions={
          <>
            <PrintButton />
            <Button asChild variant="outline" size="sm">
              <a href={`/api/export/expenses?eventId=${selected.id}`}>
                <Download className="h-3.5 w-3.5" /> Expenses
              </a>
            </Button>
            <Button asChild variant="outline" size="sm">
              <a href={`/api/export/contributions?eventId=${selected.id}`}>
                <Download className="h-3.5 w-3.5" /> Contributions
              </a>
            </Button>
            <Button asChild variant="outline" size="sm">
              <a href={`/api/export/ledger?eventId=${selected.id}`}>
                <Download className="h-3.5 w-3.5" /> Ledger
              </a>
            </Button>
            {!isViewer ? (
              <Button asChild variant="outline" size="sm">
                <a href={`/api/export/settlements?eventId=${selected.id}`}>
                  <Download className="h-3.5 w-3.5" /> Settlements
                </a>
              </Button>
            ) : null}
          </>
        }
      />

      <Card className="no-print">
        <CardContent className="p-4">
          <form method="get" className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <Select name="eventId" defaultValue={selected.id} className="sm:w-72" aria-label="Select event">
              {events.map((event) => (
                <option key={event.id} value={event.id}>
                  {event.name}
                </option>
              ))}
            </Select>
            <Button type="submit" variant="outline" size="sm">
              Generate report
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href={`/events/${selected.id}`}>Event overview</Link>
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={selected.status} />
        <Badge variant="outline">{selected.location}</Badge>
        <Badge variant="outline">
          {formatDate(selected.startDate, "d MMM yyyy")} – {formatDate(selected.endDate, "d MMM yyyy")}
        </Badge>
        {forecast && !isViewer ? (
          <Badge variant={forecast.predictedOverrunPaise > 0 ? "danger" : "success"}>
            Forecast {formatINR(forecast.predictedFinalPaise)}
            {forecast.predictedOverrunPaise > 0 ? ` · ${formatINR(forecast.predictedOverrunPaise)} over` : " · within budget"}
          </Badge>
        ) : null}
        <Badge variant="muted">
          <Printer className="h-3 w-3" /> Use print / save as PDF for a board pack
        </Badge>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total event budget"
          value={formatCompactINR(selected.totalBudgetPaise)}
          hint={`${formatINR(snapshot.totalAllocatedPaise)} allocated across ${snapshot.categories.length} categories`}
          icon={<Wallet className="h-4 w-4" />}
          accent="indigo"
        />
        <StatCard
          label={isViewer ? "Verified expenditure" : "Approved expenditure"}
          value={formatCompactINR(snapshot.approvedExpensePaise)}
          hint={`${utilization}% of budget used`}
          icon={<Receipt className="h-4 w-4" />}
          accent="emerald"
        />
        <StatCard
          label="Contributions recorded"
          value={formatCompactINR(contributionTotal)}
          hint={`${formatINR(netPosition, { signed: true })} net position`}
          icon={<Banknote className="h-4 w-4" />}
          accent="slate"
        />
        {isViewer ? (
          <StatCard
            label="Remaining budget"
            value={formatCompactINR(Math.max(0, snapshot.remainingBudgetPaise))}
            hint="Budget minus verified spend"
            icon={<BarChart3 className="h-4 w-4" />}
            accent="emerald"
          />
        ) : (
          <StatCard
            label={isOrganizer ? "Your pending claims" : "Pending commitments"}
            value={formatCompactINR(snapshot.pendingExpensePaise + snapshot.flaggedExpensePaise)}
            hint={
              isOrganizer
                ? `${formatINR(snapshot.flaggedExpensePaise)} of yours flagged · ${formatINR(settlement.approvedUnpaidPaise + settlement.pendingPaise)} of your reimbursements unsettled`
                : `${formatINR(snapshot.flaggedExpensePaise)} flagged · ${formatINR(settlement.approvedUnpaidPaise + settlement.pendingPaise)} unsettled`
            }
            icon={<BarChart3 className="h-4 w-4" />}
            accent="amber"
          />
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Budget versus actual</CardTitle>
            <CardDescription>
              {isViewer
                ? "Verified spend against each category allocation."
                : "Approved, committed and remaining allocation for every category."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {categoryData.length > 0 ? (
              <CategorySpendChart data={categoryData} />
            ) : (
              <p className="py-12 text-center text-sm text-muted-foreground">No categories have been allocated.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Utilisation summary</CardTitle>
            <CardDescription>Approved and committed spend against the event budget.</CardDescription>
          </CardHeader>
          <CardContent>
            <UtilizationDonut
              approved={snapshot.approvedExpensePaise}
              pending={isViewer ? 0 : snapshot.pendingExpensePaise + snapshot.flaggedExpensePaise}
              remaining={Math.max(0, snapshot.remainingBudgetPaise)}
            />
            <dl className="mt-4 space-y-2 text-[12.5px]">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Committed spend</dt>
                <dd className="font-medium tabular-nums">{formatINR(isViewer ? snapshot.approvedExpensePaise : committed)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Unallocated budget</dt>
                <dd className={`font-medium tabular-nums ${snapshot.unallocatedPaise < 0 ? "text-red-600" : ""}`}>
                  {formatINR(snapshot.unallocatedPaise)}
                </dd>
              </div>
              <div className="flex justify-between gap-3 border-t pt-2">
                <dt className="text-muted-foreground">Net ledger position</dt>
                <dd className="font-semibold tabular-nums">{formatINR(netPosition, { signed: true })}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Category performance</CardTitle>
          <CardDescription>Allocation, planned spend, actuals and variance by category.</CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Category</TableHead>
                <TableHead className="text-right">Allocated</TableHead>
                <TableHead className="text-right">Planned</TableHead>
                <TableHead className="text-right">Approved</TableHead>
                {!isViewer ? <TableHead className="text-right">Pending</TableHead> : null}
                <TableHead className="text-right">Variance</TableHead>
                <TableHead className="w-36">Utilisation</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {snapshot.categories.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={isViewer ? 6 : 7} className="py-8 text-center text-sm text-muted-foreground">
                    No categories allocated for this event.
                  </TableCell>
                </TableRow>
              ) : (
                snapshot.categories.map((category) => {
                  const pending = isViewer ? 0 : category.pendingPaise + category.flaggedPaise;
                  const variance = category.allocatedPaise - category.approvedPaise;
                  const percent = percentOf(category.approvedPaise + pending, category.allocatedPaise) ?? 0;
                  return (
                    <TableRow key={category.id}>
                      <TableCell>
                        <p className="font-medium">{category.name}</p>
                        {category.overAllocated ? <span className="text-[11px] font-medium text-red-600">Over allocation</span> : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatINR(category.allocatedPaise)}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">{formatINR(category.plannedPaise)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatINR(category.approvedPaise)}</TableCell>
                      {!isViewer ? <TableCell className="text-right tabular-nums text-amber-700">{formatINR(pending)}</TableCell> : null}
                      <TableCell className={`text-right tabular-nums ${variance < 0 ? "font-medium text-red-600" : "text-emerald-700"}`}>
                        {formatINR(variance, { signed: true })}
                      </TableCell>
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

      {cashflowData.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Income and expenditure trend</CardTitle>
            <CardDescription>Monthly contributions received against approved expenditure from the ledger.</CardDescription>
          </CardHeader>
          <CardContent>
            <CashflowChart data={cashflowData} />
          </CardContent>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Contributions by source</CardTitle>
            <CardDescription>{formatINR(contributionTotal)} recorded across {pluralize(Object.values(byType).reduce((sum, item) => sum + item.count, 0), "entry", "entries")}.</CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Source type</TableHead>
                  <TableHead className="text-right">Entries</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Share</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {CONTRIBUTION_KEYS.map((key) => (
                  <TableRow key={key}>
                    <TableCell className="text-[12.5px]">{CONTRIBUTION_TYPE_LABELS[key]}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{byType[key].count}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatINR(byType[key].amountPaise)}</TableCell>
                    <TableCell className="text-right text-[11.5px] tabular-nums text-muted-foreground">
                      {percentOf(byType[key].amountPaise, contributionTotal) ?? 0}%
                    </TableCell>
                  </TableRow>
                ))}
                <TableRow>
                  <TableCell className="font-medium">Total</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{Object.values(byType).reduce((sum, item) => sum + item.count, 0)}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{formatINR(contributionTotal)}</TableCell>
                  <TableCell className="text-right text-[11.5px] tabular-nums">100%</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Expenditure by status</CardTitle>
            <CardDescription>
              {isViewer
                ? "Verified claims only."
                : isOrganizer
                  ? "Your claims on this event by review status."
                  : "Every claim on the event by review status."}
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Claims</TableHead>
                  <TableHead className="text-right">Value</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {EXPENSE_KEYS.filter((key) => !isViewer || key === "VERIFIED").map((key) => (
                  <TableRow key={key}>
                    <TableCell>
                      <StatusBadge status={key} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{byStatus[key].count}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatINR(byStatus[key].amountPaise)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      {!isViewer ? (
      <div className={isAdmin ? "grid grid-cols-1 gap-4 lg:grid-cols-2" : "grid grid-cols-1 gap-4"}>
        <Card>
          <CardHeader>
            <CardTitle>{isOrganizer ? "Your settlement position" : "Settlement position"}</CardTitle>
            <CardDescription>
              {isOrganizer
                ? "Reimbursements requested for your approved claims on this event."
                : "Reimbursements requested for approved claims on this event."}
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Count</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {SETTLEMENT_KEYS.map((key) => (
                  <TableRow key={key}>
                    <TableCell>
                      <StatusBadge status={key} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{settledByStatus[key].count}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatINR(settledByStatus[key].amountPaise)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="mt-3 grid grid-cols-1 gap-2 text-[12px] text-muted-foreground sm:grid-cols-2">
              <p>Approved unpaid: <span className="font-medium text-foreground">{formatINR(settlement.approvedUnpaidPaise)}</span></p>
              <p>{isOrganizer ? "Paid to you" : "Paid to organizers"}: <span className="font-medium text-foreground">{formatINR(settlement.paidPaise)}</span></p>
            </div>
          </CardContent>
        </Card>

        {isAdmin ? (
        <Card>
          <CardHeader className="flex-row items-start justify-between space-y-0">
            <div>
              <CardTitle>Forecast snapshot</CardTitle>
              <CardDescription>The latest saved prediction for this event.</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href={`/intelligence?eventId=${selected.id}`}>Open</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {forecast ? (
              <div className="space-y-3">
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <p className="text-2xl font-semibold tabular-nums">{formatINR(forecast.predictedFinalPaise)}</p>
                    <p className="text-[12px] text-muted-foreground">
                      Predicted final spend · {forecast.confidence} confidence · saved {formatRelative(forecast.createdAt)}
                    </p>
                  </div>
                  <Badge variant={forecast.predictedOverrunPaise > 0 ? "danger" : "success"}>
                    {forecast.predictedOverrunPaise > 0 ? `${formatINR(forecast.predictedOverrunPaise)} overrun` : "Within budget"}
                  </Badge>
                </div>
                <div className="rounded-lg bg-muted/60 p-3 text-[11.5px] text-muted-foreground">
                  Method: {forecast.method.replaceAll("_", " ").toLowerCase()} · Budget {formatINR(selected.totalBudgetPaise)}.
                  Forecasts are explainable projections, not guarantees.
                </div>
              </div>
            ) : (
              <EmptyState
                title="No saved forecast"
                description="Run and save a forecast from the intelligence page to include it in this report."
                icon={<BarChart3 className="h-5 w-5" />}
                action={
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/intelligence?eventId=${selected.id}`}>Open intelligence</Link>
                  </Button>
                }
              />
            )}
          </CardContent>
        </Card>
        ) : null}
      </div>
      ) : null}

      <p className="text-[11px] text-muted-foreground">
        Generated from the VeriFund append-only ledger. Amounts are shown in Indian Rupees and stored as integer paise. Report
        generated on {formatDate(new Date())}.
      </p>
    </div>
  );
}
