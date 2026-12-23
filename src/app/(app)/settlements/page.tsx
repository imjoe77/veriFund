import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftRight, Banknote, CheckCircle2, Clock, Download, ShieldCheck, XCircle } from "lucide-react";
import type { SettlementStatus } from "@prisma/client";

import { SettlementActions } from "@/components/settlements/settlement-actions";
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
import { SETTLEMENT_STATUS_LABELS } from "@/lib/constants";
import { formatDate } from "@/lib/dates";
import { formatCompactINR, formatINR } from "@/lib/money";
import { getSettlementSummary, getSettlementsForPrincipal } from "@/lib/services/settlements";
import { pluralize } from "@/lib/utils";

export const metadata: Metadata = { title: "Settlements" };

const STATUS_KEYS = Object.keys(SETTLEMENT_STATUS_LABELS) as SettlementStatus[];

type SummaryBucket = { count: number; amountPaise: number };

export default async function SettlementsPage({
  searchParams,
}: {
  searchParams: Promise<{ eventId?: string; status?: string }>;
}) {
  const principal = await requireUser();
  const { eventId, status } = await searchParams;
  const events = await getAccessibleEvents(principal);

  if (events.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Reimbursements" title="Settlements" />
        <EmptyState
          title="No events available"
          description="Settlements appear once you have access to an event with approved claims."
          icon={<ArrowLeftRight className="h-5 w-5" />}
        />
      </div>
    );
  }

  const selectedEvent = eventId ? events.find((event) => event.id === eventId) : undefined;
  const validStatus = status && STATUS_KEYS.includes(status as SettlementStatus) ? (status as SettlementStatus) : undefined;
  const isViewer = principal.role === "VIEWER";
  const canReview = principal.role === "ADMIN";

  // Organizers see their own reimbursements; administrators see every settlement
  // in scope. Viewers receive aggregate figures only.
  const rows = isViewer
    ? []
    : await getSettlementsForPrincipal(principal, {
        eventId: eventId || undefined,
        organizerId: principal.role === "ORGANIZER" ? principal.id : undefined,
      });

  const visible = validStatus ? rows.filter((row) => row.status === validStatus) : rows;

  let summary: Record<SettlementStatus, SummaryBucket>;
  if (isViewer) {
    const aggregates = await getSettlementSummary(principal, eventId || undefined);
    summary = {
      PENDING: aggregates.pending,
      APPROVED: aggregates.approved,
      PAID: aggregates.paid,
      REJECTED: aggregates.rejected,
    };
  } else {
    summary = rows.reduce<Record<SettlementStatus, SummaryBucket>>(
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
  }

  const outstanding = summary.PENDING.amountPaise + summary.APPROVED.amountPaise;
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reimbursements"
        title="Settlements"
        description={
          isViewer
            ? "Aggregate reimbursement figures for approved expenditure. Individual organizer payouts are not itemised for viewer accounts."
            : principal.role === "ADMIN"
              ? "Approve and pay organizer reimbursements. Payment appends an informational ledger entry because the expense was already recognised on approval."
              : "Reimbursements owed to you for approved claims. Administrators approve and mark settlements as paid."
        }
        actions={
          eventId && !isViewer ? (
            <Button asChild variant="outline" size="sm">
              <a href={`/api/export/settlements?eventId=${eventId}`}>
                <Download className="h-3.5 w-3.5" /> Export CSV
              </a>
            </Button>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Pending approval"
          value={formatCompactINR(summary.PENDING.amountPaise)}
          hint={`${pluralize(summary.PENDING.count, "request")} waiting`}
          icon={<Clock className="h-4 w-4" />}
          accent="amber"
        />
        <StatCard
          label="Approved, not paid"
          value={formatCompactINR(summary.APPROVED.amountPaise)}
          hint={`${summary.APPROVED.count} ready for payout`}
          icon={<Banknote className="h-4 w-4" />}
          accent="indigo"
        />
        <StatCard
          label="Reimbursed"
          value={formatCompactINR(summary.PAID.amountPaise)}
          hint={`${pluralize(summary.PAID.count, "paid settlement")}`}
          icon={<CheckCircle2 className="h-4 w-4" />}
          accent="emerald"
        />
        <StatCard
          label="Still outstanding"
          value={formatCompactINR(outstanding)}
          hint={`${summary.REJECTED.count} rejected · ${formatINR(summary.REJECTED.amountPaise)} declined`}
          icon={<XCircle className="h-4 w-4" />}
          accent={outstanding > 0 ? "red" : "slate"}
        />
      </div>

      <Card>
        <CardContent className="p-4">
          <form method="get" className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <Select name="eventId" defaultValue={eventId ?? ""} className="sm:w-64" aria-label="Filter by event">
              <option value="">All accessible events</option>
              {events.map((event) => (
                <option key={event.id} value={event.id}>
                  {event.name}
                </option>
              ))}
            </Select>
            <Select name="status" defaultValue={validStatus ?? ""} className="sm:w-48" aria-label="Filter by status">
              <option value="">All statuses</option>
              {STATUS_KEYS.map((key) => (
                <option key={key} value={key}>
                  {SETTLEMENT_STATUS_LABELS[key]}
                </option>
              ))}
            </Select>
            <Button type="submit" variant="outline" size="sm">
              Apply filters
            </Button>
            {eventId || validStatus ? (
              <Button asChild variant="ghost" size="sm">
                <Link href="/settlements">Clear</Link>
              </Button>
            ) : null}
          </form>
        </CardContent>
      </Card>

      {isViewer ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-primary" /> Aggregate view
            </CardTitle>
            <CardDescription>
              Reimbursement totals are visible so you can understand cash position, but organizer identities and individual
              payout records are restricted to administrators and the organizer concerned.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {STATUS_KEYS.map((key) => (
                <div key={key} className="rounded-lg border p-3">
                  <div className="flex items-center justify-between">
                    <StatusBadge status={key} />
                    <span className="text-[11.5px] text-muted-foreground">{pluralize(summary[key].count, "record")}</span>
                  </div>
                  <p className="mt-2 text-lg font-semibold tabular-nums">{formatINR(summary[key].amountPaise)}</p>
                  <p className="text-[11px] text-muted-foreground">{SETTLEMENT_STATUS_LABELS[key]}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : visible.length === 0 ? (
        <EmptyState
          title={validStatus ? "No settlements with this status" : "No settlements yet"}
          description={
            validStatus
              ? "Choose another status or clear the filters."
              : "A settlement is created automatically when a claim is approved. Nothing is waiting for payout."
          }
          icon={<ArrowLeftRight className="h-5 w-5" />}
        />
      ) : (
        <Card>
          <CardHeader className="flex-row items-start justify-between space-y-0">
            <div>
              <CardTitle>{selectedEvent ? selectedEvent.name : "All accessible events"}</CardTitle>
              <CardDescription>
                {pluralize(visible.length, "settlement")} · newest first. Approval and payment are separate audited steps.
              </CardDescription>
            </div>
            <Badge variant="outline">{principal.role === "ORGANIZER" ? "My reimbursements" : "All organizers"}</Badge>
          </CardHeader>
          <CardContent className="pt-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Settlement</TableHead>
                  {!selectedEvent ? <TableHead>Event</TableHead> : null}
                  <TableHead>Organizer</TableHead>
                  <TableHead>Expense</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Decision</TableHead>
                  {canReview ? <TableHead className="text-right">Actions</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((settlement) => (
                  <TableRow key={settlement.id}>
                    <TableCell className="align-top">
                      <p className="font-mono text-[11.5px] font-medium">{settlement.reference}</p>
                      <p className="text-[11px] text-muted-foreground">Requested {formatDate(settlement.requestedAt, "d MMM yyyy")}</p>
                      {settlement.notes ? (
                        <p className="mt-1 max-w-[220px] truncate text-[10.5px] text-muted-foreground" title={settlement.notes}>
                          {settlement.notes}
                        </p>
                      ) : null}
                    </TableCell>
                    {!selectedEvent ? (
                      <TableCell className="align-top text-[12.5px]">
                        <Link href={`/events/${settlement.event.id}`} className="hover:text-primary hover:underline">
                          {settlement.event.name}
                        </Link>
                      </TableCell>
                    ) : null}
                    <TableCell className="align-top">
                      <p className="text-[12.5px] font-medium">{settlement.organizer.name}</p>
                      <p className="text-[11px] text-muted-foreground">{settlement.organizer.email}</p>
                    </TableCell>
                    <TableCell className="align-top">
                      <Link href={`/expenses/${settlement.expense.id}`} className="text-[12px] hover:text-primary hover:underline">
                        {settlement.expense.vendorName}
                      </Link>
                      <p className="font-mono text-[10.5px] text-muted-foreground">{settlement.expense.reference}</p>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right align-top font-medium tabular-nums">
                      {formatINR(settlement.approvedAmountPaise)}
                    </TableCell>
                    <TableCell className="align-top">
                      <StatusBadge status={settlement.status} />
                    </TableCell>
                    <TableCell className="align-top text-[11px] text-muted-foreground">
                      {settlement.status === "PAID" && settlement.paidAt ? (
                        <>
                          <p>
                            Paid {formatDate(settlement.paidAt, "d MMM yyyy")}
                            {settlement.paidBy ? ` · ${settlement.paidBy.name}` : ""}
                          </p>
                          {settlement.approvedAt ? <p>Approved {formatDate(settlement.approvedAt, "d MMM yyyy")}</p> : null}
                        </>
                      ) : settlement.status === "APPROVED" && settlement.approvedAt ? (
                        <p>
                          Approved {formatDate(settlement.approvedAt, "d MMM yyyy")}
                          {settlement.approvedBy ? ` · ${settlement.approvedBy.name}` : ""}
                        </p>
                      ) : (
                        <p>{SETTLEMENT_STATUS_LABELS[settlement.status]}</p>
                      )}
                    </TableCell>
                    {canReview ? (
                      <TableCell className="align-top text-right">
                        <SettlementActions
                          settlementId={settlement.id}
                          reference={settlement.reference}
                          status={settlement.status}
                          amountPaise={settlement.approvedAmountPaise}
                          canReview={canReview}
                        />
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
