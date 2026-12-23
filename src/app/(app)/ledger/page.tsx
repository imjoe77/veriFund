import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Download,
  FileSpreadsheet,
  Scale,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { LedgerTransactionType } from "@prisma/client";

import { SearchInput } from "@/components/shared/filters";
import { Alert } from "@/components/ui/alert";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { StatCard } from "@/components/ui/stat-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getAccessibleEvents } from "@/lib/auth/access";
import { requireUser } from "@/lib/auth/session";
import { LEDGER_TYPE_LABELS } from "@/lib/constants";
import { formatDate, formatDateTime } from "@/lib/dates";
import { db } from "@/lib/db";
import { formatCompactINR, formatINR } from "@/lib/money";
import { getEventLedger, summarizeLedger } from "@/lib/services/ledger";
import { pluralize } from "@/lib/utils";

export const metadata: Metadata = { title: "Ledger" };

const TYPE_KEYS = Object.keys(LEDGER_TYPE_LABELS) as LedgerTransactionType[];

const TYPE_VARIANTS: Record<LedgerTransactionType, BadgeProps["variant"]> = {
  CONTRIBUTION: "success",
  EXPENSE: "info",
  CORRECTION: "warning",
  REFUND: "muted",
  SETTLEMENT: "outline",
  ADJUSTMENT: "secondary",
};

export default async function LedgerPage({
  searchParams,
}: {
  searchParams: Promise<{ eventId?: string; type?: string; search?: string; page?: string }>;
}) {
  const principal = await requireUser();
  const { eventId, type, search, page } = await searchParams;
  const events = await getAccessibleEvents(principal);

  if (events.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Append-only record" title="Ledger" />
        <EmptyState
          title="No events available"
          description="The ledger appears once you have access to an event."
          icon={<FileSpreadsheet className="h-5 w-5" />}
        />
      </div>
    );
  }

  const selected = events.find((event) => event.id === eventId) ?? events.find((event) => event.status === "ACTIVE") ?? events[0];
  const isAdmin = principal.role === "ADMIN";
  // Settlement rows reveal individual payouts, so only administrators can see them.
  const typeKeys = isAdmin ? TYPE_KEYS : TYPE_KEYS.filter((key) => key !== "SETTLEMENT");
  const validType = type && typeKeys.includes(type as LedgerTransactionType) ? (type as LedgerTransactionType) : undefined;
  const currentPage = Math.max(1, Number.parseInt(page ?? "1", 10) || 1);

  const [pageData, allEntries] = await Promise.all([
    getEventLedger(selected.id, {
      transactionType: validType,
      search: search || undefined,
      page: currentPage,
      pageSize: 50,
      excludeSettlements: !isAdmin,
    }),
    db.ledgerEntry.findMany({
      where: {
        eventId: selected.id,
        ...(isAdmin ? {} : { transactionType: { not: "SETTLEMENT" as const } }),
      },
      select: { transactionType: true, amountPaise: true },
    }),
  ]);

  const summary = summarizeLedger(allEntries);
  const hasFilters = Boolean(validType || search);

  const buildHref = (overrides: { page?: number } = {}) => {
    const params = new URLSearchParams();
    params.set("eventId", selected.id);
    if (validType) params.set("type", validType);
    if (search) params.set("search", search);
    const nextPage = overrides.page ?? 1;
    if (nextPage > 1) params.set("page", String(nextPage));
    return `/ledger?${params.toString()}`;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Append-only record"
        title="Ledger"
        description={
          principal.role === "VIEWER"
            ? "Every recognised contribution and verified expense for this event. Entries are never edited or deleted."
            : "The immutable record of recognised money movements. Corrections and refunds are appended as new entries, never overwritten."
        }
        actions={
          <Button asChild variant="outline" size="sm">
            <a href={`/api/export/ledger?eventId=${selected.id}`}>
              <Download className="h-3.5 w-3.5" /> Export CSV
            </a>
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Contributions in"
          value={formatCompactINR(summary.contributionsPaise)}
          hint="Recorded income posted to the ledger"
          icon={<TrendingUp className="h-4 w-4" />}
          accent="emerald"
        />
        <StatCard
          label="Approved expenditure"
          value={formatCompactINR(summary.approvedExpensePaise)}
          hint={`Corrections delta ${formatINR(summary.correctionsDeltaPaise, { signed: true })}`}
          icon={<TrendingDown className="h-4 w-4" />}
          accent="indigo"
        />
        <StatCard
          label="Net position"
          value={formatCompactINR(summary.balancePaise)}
          hint="Contributions minus recognised spend"
          icon={<Scale className="h-4 w-4" />}
          accent={summary.balancePaise < 0 ? "red" : "slate"}
        />
        {isAdmin ? (
          <StatCard
            label="Settlements logged"
            value={formatCompactINR(summary.settlementsPaise)}
            hint="Informational cash movement, excluded from net position"
            icon={<FileSpreadsheet className="h-4 w-4" />}
            accent="amber"
          />
        ) : (
          <StatCard
            label="Corrections appended"
            value={formatCompactINR(Math.abs(summary.correctionsDeltaPaise))}
            hint="Adjustments posted as new entries, never edits"
            icon={<FileSpreadsheet className="h-4 w-4" />}
            accent="amber"
          />
        )}
      </div>

      <Alert variant="info" title="Immutable by design">
        Ledger entries cannot be updated or deleted. Database triggers reject any attempt, and corrections are posted as
        separate entries that reference the original.
        {isAdmin
          ? " Settlement rows are informational because the underlying expense was already recognised on approval."
          : " Individual payout records are restricted to administrators."}
      </Alert>

      <Card>
        <CardContent className="p-4">
          <form method="get" className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center">
            <Select name="eventId" defaultValue={selected.id} className="lg:w-64" aria-label="Select event">
              {events.map((event) => (
                <option key={event.id} value={event.id}>
                  {event.name}
                </option>
              ))}
            </Select>
            <Select name="type" defaultValue={validType ?? ""} className="lg:w-52" aria-label="Filter by entry type">
              <option value="">All entry types</option>
              {typeKeys.map((key) => (
                <option key={key} value={key}>
                  {LEDGER_TYPE_LABELS[key]}
                </option>
              ))}
            </Select>
            <SearchInput defaultValue={search} placeholder="Search description or reference…" />
            <Button type="submit" variant="outline" size="sm">
              Apply filters
            </Button>
            {hasFilters ? (
              <Button asChild variant="ghost" size="sm">
                <Link href={`/ledger?eventId=${selected.id}`}>Clear</Link>
              </Button>
            ) : null}
          </form>
        </CardContent>
      </Card>

      {pageData.entries.length === 0 ? (
        <EmptyState
          title={hasFilters ? "No entries match" : "No ledger entries yet"}
          description={
            hasFilters
              ? "Adjust the filters to see more of the event ledger."
              : "Contributions and approved expenses appear here as soon as they are recorded."
          }
          icon={<FileSpreadsheet className="h-5 w-5" />}
        />
      ) : (
        <Card>
          <CardHeader className="flex-row items-start justify-between space-y-0">
            <div>
              <CardTitle>{selected.name}</CardTitle>
              <CardDescription>
                {hasFilters ? `${pluralize(pageData.total, "matching entry", "matching entries")}` : pluralize(pageData.total, "entry", "entries")} · newest first · page{" "}
                {pageData.page} of {pageData.pageCount}
              </CardDescription>
            </div>
            <Badge variant="outline">{formatDate(selected.startDate, "d MMM yyyy")} – {formatDate(selected.endDate, "d MMM yyyy")}</Badge>
          </CardHeader>
          <CardContent className="pt-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Recorded by</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageData.entries.map((entry) => {
                  const linkedExpense = entry.transactionType === "EXPENSE" || entry.transactionType === "CORRECTION";
                  return (
                    <TableRow key={entry.id}>
                      <TableCell className="whitespace-nowrap align-top text-[11.5px] text-muted-foreground">
                        {formatDateTime(entry.createdAt)}
                      </TableCell>
                      <TableCell className="align-top">
                        <Badge variant={TYPE_VARIANTS[entry.transactionType]}>{LEDGER_TYPE_LABELS[entry.transactionType]}</Badge>
                      </TableCell>
                      <TableCell className="align-top">
                        <p className="text-[12.5px] font-medium">{entry.description}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          Ref{" "}
                          {linkedExpense ? (
                            <Link href={`/expenses/${entry.referenceId}`} className="font-mono hover:text-primary hover:underline">
                              {entry.referenceId.slice(0, 10)}…
                            </Link>
                          ) : (
                            <span className="font-mono">{entry.referenceId.slice(0, 10)}…</span>
                          )}
                          {entry.correctionOf ? (
                            <>
                              {" · "}
                              <span className="text-amber-700">
                                corrects entry from {formatDate(entry.correctionOf.createdAt, "d MMM yyyy")}
                              </span>
                            </>
                          ) : null}
                          {entry._count.corrections > 0 ? (
                            <>
                              {" · "}
                              <span className="text-amber-700">{pluralize(entry._count.corrections, "correction")} appended</span>
                            </>
                          ) : null}
                        </p>
                      </TableCell>
                      <TableCell className="align-top text-[12px] text-muted-foreground">
                        {entry.createdBy.name}
                        <span className="block text-[10.5px] uppercase tracking-wide text-muted-foreground/70">
                          {entry.createdBy.role.toLowerCase()}
                        </span>
                      </TableCell>
                      <TableCell
                        className={`whitespace-nowrap text-right align-top font-medium tabular-nums ${
                          entry.amountPaise < 0 ? "text-slate-700" : "text-emerald-700"
                        }`}
                      >
                        {formatINR(entry.amountPaise, { signed: true })}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>

            {pageData.pageCount > 1 ? (
              <div className="mt-4 flex items-center justify-between gap-2 border-t pt-3">
                <p className="text-[11.5px] text-muted-foreground">
                  Showing {(pageData.page - 1) * pageData.pageSize + 1}–
                  {Math.min(pageData.page * pageData.pageSize, pageData.total)} of {pageData.total}
                </p>
                <div className="flex items-center gap-1.5">
                  <Button asChild variant="outline" size="sm" className={pageData.page <= 1 ? "pointer-events-none opacity-50" : undefined}>
                    <Link href={buildHref({ page: pageData.page - 1 })}>
                      <ArrowLeft className="h-3.5 w-3.5" /> Previous
                    </Link>
                  </Button>
                  <Button
                    asChild
                    variant="outline"
                    size="sm"
                    className={pageData.page >= pageData.pageCount ? "pointer-events-none opacity-50" : undefined}
                  >
                    <Link href={buildHref({ page: pageData.page + 1 })}>
                      Next <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </Button>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
