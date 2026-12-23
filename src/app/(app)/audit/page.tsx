import type { Metadata } from "next";
import Link from "next/link";
import { Activity, ArrowLeft, ArrowRight, Filter, History, ShieldCheck, Users } from "lucide-react";
import type { Prisma } from "@prisma/client";

import { SearchInput } from "@/components/shared/filters";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { StatCard } from "@/components/ui/stat-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireAdmin } from "@/lib/auth/session";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { db } from "@/lib/db";
import { pluralize } from "@/lib/utils";

export const metadata: Metadata = { title: "Audit trail" };

const PAGE_SIZE = 50;

function actionVariant(action: string): BadgeProps["variant"] {
  if (/(REJECT|DEACTIVAT|FAILED|REVOKED|DELETE)/.test(action)) return "danger";
  if (/(APPROVE|PAID|VERIFIED|LOGIN|CREATED|PASSED|REGISTERED|ACTIVATED)/.test(action)) return "success";
  if (/(UPDATE|CHANGED|CORRECTION|REALLOCAT|RULES)/.test(action)) return "warning";
  if (/(INTEGRITY|CHECK|RUN|EXPORT)/.test(action)) return "info";
  return "outline";
}

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ eventId?: string; action?: string; search?: string; page?: string }>;
}) {
  await requireAdmin();
  const { eventId, action, search, page } = await searchParams;

  const currentPage = Math.max(1, Number.parseInt(page ?? "1", 10) || 1);

  const where: Prisma.AuditLogWhereInput = {};
  if (eventId) where.eventId = eventId;
  if (action) where.action = action;
  if (search) {
    where.OR = [
      { description: { contains: search, mode: "insensitive" } },
      { entityType: { contains: search, mode: "insensitive" } },
      { action: { contains: search, mode: "insensitive" } },
      { actor: { is: { name: { contains: search, mode: "insensitive" } } } },
      { event: { is: { name: { contains: search, mode: "insensitive" } } } },
    ];
  }

  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const [events, actionRows, logs, total, allCount, recentCount, actorRows, integrityCount] = await Promise.all([
    db.event.findMany({ select: { id: true, name: true }, orderBy: { startDate: "desc" } }),
    db.auditLog.findMany({ distinct: ["action"], select: { action: true }, orderBy: { action: "asc" } }),
    db.auditLog.findMany({
      where,
      include: {
        actor: { select: { name: true, role: true } },
        event: { select: { id: true, name: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (currentPage - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    db.auditLog.count({ where }),
    db.auditLog.count(),
    db.auditLog.count({ where: { createdAt: { gte: since24h } } }),
    db.auditLog.findMany({ distinct: ["actorId"], select: { actorId: true } }),
    db.auditLog.count({ where: { action: "INTEGRITY_CHECK_RUN" } }),
  ]);

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const activeActors = actorRows.filter((row) => row.actorId !== null).length;
  const hasFilters = Boolean(eventId || action || search);

  const buildHref = (nextPage: number) => {
    const params = new URLSearchParams();
    if (eventId) params.set("eventId", eventId);
    if (action) params.set("action", action);
    if (search) params.set("search", search);
    if (nextPage > 1) params.set("page", String(nextPage));
    const query = params.toString();
    return query ? `/audit?${query}` : "/audit";
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Audit trail"
        description="Every privileged action is appended to an immutable audit log inside the same transaction as the change it records. Use it to reconstruct who approved, paid, corrected or exported what."
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Audit records" value={allCount} hint={`${total} match current filters`} icon={<History className="h-4 w-4" />} accent="indigo" />
        <StatCard label="Last 24 hours" value={recentCount} hint="Actions recorded today" icon={<Activity className="h-4 w-4" />} accent="emerald" />
        <StatCard label="Actors" value={activeActors} hint="Distinct signed-in users recorded" icon={<Users className="h-4 w-4" />} accent="amber" />
        <StatCard label="Integrity checks" value={integrityCount} hint="Engine runs recorded" icon={<ShieldCheck className="h-4 w-4" />} accent="slate" />
      </div>

      <Card>
        <CardContent className="p-4">
          <form method="get" className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center">
            <Select name="eventId" defaultValue={eventId ?? ""} className="lg:w-56" aria-label="Filter by event">
              <option value="">All events</option>
              {events.map((event) => (
                <option key={event.id} value={event.id}>
                  {event.name}
                </option>
              ))}
            </Select>
            <Select name="action" defaultValue={action ?? ""} className="lg:w-56" aria-label="Filter by action">
              <option value="">All actions</option>
              {actionRows.map((row) => (
                <option key={row.action} value={row.action}>
                  {row.action.replaceAll("_", " ").toLowerCase()}
                </option>
              ))}
            </Select>
            <SearchInput defaultValue={search} placeholder="Search description, actor, event…" />
            <Button type="submit" variant="outline" size="sm">
              <Filter className="h-3.5 w-3.5" /> Apply
            </Button>
            {hasFilters ? (
              <Button asChild variant="ghost" size="sm">
                <Link href="/audit">Clear</Link>
              </Button>
            ) : null}
          </form>
        </CardContent>
      </Card>

      {logs.length === 0 ? (
        <EmptyState
          title={hasFilters ? "No audit records match" : "No audit records yet"}
          description={hasFilters ? "Try a different action, event or search term." : "Actions are recorded as soon as users sign in and make changes."}
          icon={<History className="h-5 w-5" />}
        />
      ) : (
        <Card>
          <CardHeader className="flex-row items-start justify-between space-y-0">
            <div>
              <CardTitle>Activity log</CardTitle>
              <CardDescription>
                {pluralize(total, "record")} · newest first · page {currentPage} of {pageCount}
              </CardDescription>
            </div>
            <Badge variant="outline">Immutable</Badge>
          </CardHeader>
          <CardContent className="pt-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Actor</TableHead>
                  <TableHead>Event / entity</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell className="whitespace-nowrap align-top text-[11.5px] text-muted-foreground">
                      {formatDateTime(log.createdAt)}
                      <span className="block text-[10.5px]">{formatRelative(log.createdAt)}</span>
                    </TableCell>
                    <TableCell className="align-top">
                      <Badge variant={actionVariant(log.action)}>{log.action.replaceAll("_", " ").toLowerCase()}</Badge>
                    </TableCell>
                    <TableCell className="align-top">
                      <p className="text-[12.5px]">{log.description}</p>
                      {log.metadata ? (
                        <details className="mt-1">
                          <summary className="cursor-pointer text-[10.5px] text-muted-foreground hover:text-foreground">Metadata</summary>
                          <pre className="mt-1 max-w-md overflow-x-auto rounded-md bg-muted/60 p-2 text-[10px] leading-relaxed">
                            {JSON.stringify(log.metadata, null, 2)}
                          </pre>
                        </details>
                      ) : null}
                    </TableCell>
                    <TableCell className="align-top text-[12px]">
                      {log.actor ? (
                        <>
                          <p className="font-medium">{log.actor.name}</p>
                          <p className="text-[10.5px] uppercase tracking-wide text-muted-foreground">{log.actor.role.toLowerCase()}</p>
                        </>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">System</span>
                      )}
                    </TableCell>
                    <TableCell className="align-top text-[11.5px] text-muted-foreground">
                      {log.event ? (
                        <Link href={`/events/${log.event.id}`} className="block hover:text-primary hover:underline">
                          {log.event.name}
                        </Link>
                      ) : (
                        <span>No event</span>
                      )}
                      <span className="block font-mono text-[10.5px]">
                        {log.entityType} · {log.entityId.slice(0, 10)}…
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            {pageCount > 1 ? (
              <div className="mt-4 flex items-center justify-between gap-2 border-t pt-3">
                <p className="text-[11.5px] text-muted-foreground">
                  Showing {(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, total)} of {total}
                </p>
                <div className="flex items-center gap-1.5">
                  <Button asChild variant="outline" size="sm" className={currentPage <= 1 ? "pointer-events-none opacity-50" : undefined}>
                    <Link href={buildHref(currentPage - 1)}>
                      <ArrowLeft className="h-3.5 w-3.5" /> Previous
                    </Link>
                  </Button>
                  <Button asChild variant="outline" size="sm" className={currentPage >= pageCount ? "pointer-events-none opacity-50" : undefined}>
                    <Link href={buildHref(currentPage + 1)}>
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
