import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, MapPin, Plus, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Progress } from "@/components/ui/progress";
import { Select } from "@/components/ui/select";
import { StatusBadge } from "@/components/ui/status-badge";
import { getAccessibleEvents } from "@/lib/auth/access";
import { requireUser } from "@/lib/auth/session";
import { EVENT_STATUS_LABELS } from "@/lib/constants";
import { formatDate } from "@/lib/dates";
import { formatCompactINR, formatINR, percentOf } from "@/lib/money";
import { loadEventFinancialsFor } from "@/lib/finance/snapshot";
import { pluralize } from "@/lib/utils";

export const metadata: Metadata = { title: "Events" };

export default async function EventsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  const principal = await requireUser();
  const { q, status } = await searchParams;
  const events = await getAccessibleEvents(principal);
  const financials = await Promise.all(events.map((event) => loadEventFinancialsFor(principal, event.id)));

  const query = (q ?? "").trim().toLowerCase();
  const visible = events.filter((event) => {
    if (status && event.status !== status) return false;
    if (!query) return true;
    return (
      event.name.toLowerCase().includes(query) ||
      event.location.toLowerCase().includes(query) ||
      event.description.toLowerCase().includes(query)
    );
  });

  const isViewer = principal.role === "VIEWER";
  const totalBudget = financials.reduce((sum, item) => sum + (item?.snapshot.totalBudgetPaise ?? 0), 0);
  const totalApproved = financials.reduce((sum, item) => sum + (item?.snapshot.approvedExpensePaise ?? 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Portfolio"
        title="Events"
        description={
          principal.role === "ADMIN"
            ? "Every event in the organisation with its live budget position. Create an event, allocate its budget and assign the team."
            : "Events you are assigned to. Open an event for its budget, contributions, claims and ledger."
        }
        actions={
          principal.role === "ADMIN" ? (
            <Button asChild>
              <Link href="/events/new">
                <Plus className="h-4 w-4" /> Create event
              </Link>
            </Button>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card>
          <CardContent className="p-4">
            <p className="text-[12px] font-medium text-muted-foreground">Events accessible</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{events.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[12px] font-medium text-muted-foreground">Combined budget</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{formatCompactINR(totalBudget)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[12px] font-medium text-muted-foreground">{isViewer ? "Verified expenditure" : "Approved expenditure"}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{formatCompactINR(totalApproved)}</p>
          </CardContent>
        </Card>
      </div>

      <form method="get" className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input name="q" defaultValue={q} placeholder="Search events by name, location or description" className="pl-8" />
        </div>
        <Select name="status" defaultValue={status ?? ""} className="sm:w-48" aria-label="Filter by status">
          <option value="">All statuses</option>
          {Object.entries(EVENT_STATUS_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
        <Button type="submit" variant="outline" size="sm">
          Apply filters
        </Button>
      </form>

      {visible.length === 0 ? (
        <EmptyState
          title="No events match"
          description="Adjust the filters or create a new event."
          icon={<CalendarDays className="h-5 w-5" />}
          action={
            principal.role === "ADMIN" ? (
              <Button asChild>
                <Link href="/events/new">Create event</Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visible.map((event) => {
            const data = financials.find((item) => item?.event.id === event.id)?.snapshot;
            const approved = data?.approvedExpensePaise ?? 0;
            const pending = data?.pendingExpensePaise ?? 0;
            const committed = approved + (principal.role === "VIEWER" ? 0 : pending + (data?.flaggedExpensePaise ?? 0));
            const utilization = percentOf(committed, event.totalBudgetPaise) ?? 0;
            const days = Math.ceil((event.startDate.getTime() - Date.now()) / 86_400_000);
            return (
              <Card key={event.id} className="transition-shadow hover:shadow-card-hover">
                <CardContent className="space-y-4 p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link href={`/events/${event.id}`} className="block truncate text-[15px] font-semibold hover:text-primary">
                        {event.name}
                      </Link>
                      <p className="mt-0.5 flex items-center gap-1 text-[11.5px] text-muted-foreground">
                        <MapPin className="h-3 w-3" /> {event.location}
                      </p>
                    </div>
                    <StatusBadge status={event.status} />
                  </div>

                  <div className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                    <CalendarDays className="h-3.5 w-3.5" />
                    {formatDate(event.startDate, "d MMM")} – {formatDate(event.endDate, "d MMM yyyy")}
                    {event.status === "ACTIVE" && days >= 0 && days <= 60 ? (
                      <span className="ml-auto rounded-full bg-primary/[0.06] px-2 py-0.5 text-[10.5px] font-medium text-primary">
                        {days === 0 ? "Today" : `${days} days away`}
                      </span>
                    ) : null}
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[11.5px]">
                      <span className="text-muted-foreground">
                        {formatINR(committed)} {isViewer ? "verified" : "committed"}
                      </span>
                      <span className="font-medium tabular-nums">{formatINR(event.totalBudgetPaise)}</span>
                    </div>
                    <Progress
                      value={Math.min(100, utilization)}
                      className="mt-1.5"
                      indicatorClassName={utilization > 100 ? "bg-red-500" : utilization > 85 ? "bg-amber-500" : "bg-emerald-500"}
                    />
                    <p className="mt-1 text-[10.5px] text-muted-foreground">
                      {utilization.toFixed(0)}% {isViewer ? "verified" : "committed"} · {formatINR(Math.max(0, event.totalBudgetPaise - approved))} of approved budget left
                    </p>
                  </div>

                  <div className="flex items-center justify-between border-t pt-3">
                    <span className="text-[11px] text-muted-foreground">
                      {principal.role === "VIEWER" ? pluralize(data?.categories.length ?? 0, "category", "categories") : pluralize(data?.totals.expenseCount ?? 0, "claim")}
                    </span>
                    <Button asChild variant="ghost" size="sm">
                      <Link href={`/events/${event.id}`}>Open event</Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
