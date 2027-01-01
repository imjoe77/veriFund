import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Mail, ShieldCheck, UserRoundCheck, Users } from "lucide-react";

import { TeamEditor } from "@/components/events/team-editor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { requireEventAccess } from "@/lib/auth/access";
import { assignMembersAction } from "@/lib/actions/events";
import { formatRelative } from "@/lib/dates";
import { db } from "@/lib/db";
import { formatINR } from "@/lib/money";

export const metadata: Metadata = { title: "Event team" };

export default async function EventTeamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await requireEventAccess(id);
  const principal = access.principal;
  const isAdmin = principal.role === "ADMIN";
  const isOrganizer = principal.role === "ORGANIZER";

  const [event, members, users, claimStats] = await Promise.all([
    db.event.findUnique({ where: { id } }),
    db.eventMember.findMany({
      where: { eventId: id },
      include: { user: { select: { id: true, name: true, email: true, role: true, isActive: true } } },
      orderBy: { createdAt: "asc" },
    }),
    access.canReview
      ? db.user.findMany({
          where: { role: { in: ["ORGANIZER", "VIEWER"] }, isActive: true },
          select: { id: true, name: true, email: true, role: true },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([]),
    // Administrators see every member's claim activity. Organizers see only
    // their own totals; viewers see no claim statistics.
    isAdmin || isOrganizer
      ? db.expense.groupBy({
          by: ["submittedById"],
          where: { eventId: id, ...(isOrganizer ? { submittedById: principal.id } : {}) },
          _count: { _all: true },
          _sum: { amountPaise: true },
        })
      : Promise.resolve([]),
  ]);
  if (!event) notFound();

  const statsById = new Map(
    claimStats.map((row) => [row.submittedById, { count: row._count._all, amountPaise: row._sum.amountPaise ?? 0 }]),
  );
  const organizers = members.filter((member) => member.role === "ORGANIZER").length;
  const viewers = members.filter((member) => member.role === "VIEWER").length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Access control"
        title={`Event team — ${event.name}`}
        description="Event access is explicit. Organizers can write financial records and see their own claims for this event; viewers get a read-only, verified-only view. Administrators retain review rights regardless of assignment."
        backHref={`/events/${id}`}
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href={`/events/${id}`}>Event overview</Link>
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Assigned members" value={members.length} icon={<Users className="h-4 w-4" />} />
        <StatCard label="Organizers" value={organizers} hint="Can submit claims and record income" accent="indigo" icon={<UserRoundCheck className="h-4 w-4" />} />
        <StatCard label="Viewers" value={viewers} hint="Verified data only" accent="slate" icon={<ShieldCheck className="h-4 w-4" />} />
      </div>

      {access.canReview ? (
        <Card>
          <CardHeader>
            <CardTitle>Manage assignments</CardTitle>
            <CardDescription>Click &ldquo;Add member&rdquo; to browse users and pick people individually, set their role, then save. Saving replaces the full team for this event.</CardDescription>
          </CardHeader>
          <CardContent>
            <TeamEditor
              eventId={id}
              action={assignMembersAction}
              users={users}
              members={members.map((member) => ({
                userId: member.userId,
                role: member.role,
                name: member.user.name,
                email: member.user.email,
              }))}
            />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Members</CardTitle>
          <CardDescription>
            {isAdmin ? "Claim activity for this event." : isOrganizer ? "Your claim activity on this event." : "People assigned to this event."}
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          {members.length === 0 ? (
            <EmptyState
              title="No team assigned"
              description="Administrators can assign organizers and viewers to this event."
              icon={<Users className="h-5 w-5" />}
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {members.map((member) => {
                const stats = statsById.get(member.userId);
                return (
                  <div key={member.id} className="rounded-xl border p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-[13.5px] font-semibold">{member.user.name}</p>
                        {isAdmin || member.userId === principal.id ? (
                          <p className="flex items-center gap-1 truncate text-[11.5px] text-muted-foreground">
                            <Mail className="h-3 w-3" /> {member.user.email}
                          </p>
                        ) : null}
                      </div>
                      <Badge variant={member.role === "ORGANIZER" ? "info" : "muted"}>{member.role.toLowerCase()}</Badge>
                    </div>
                    {isAdmin || (isOrganizer && member.userId === principal.id) ? (
                      <dl className="mt-3 grid grid-cols-2 gap-2 text-[12px]">
                        <div className="rounded-lg bg-muted/50 px-2.5 py-2">
                          <dt className="text-[10.5px] uppercase tracking-wide text-muted-foreground">Claims</dt>
                          <dd className="font-semibold tabular-nums">{stats?.count ?? 0}</dd>
                        </div>
                        <div className="rounded-lg bg-muted/50 px-2.5 py-2">
                          <dt className="text-[10.5px] uppercase tracking-wide text-muted-foreground">Claimed value</dt>
                          <dd className="font-semibold tabular-nums">{formatINR(stats?.amountPaise ?? 0)}</dd>
                        </div>
                      </dl>
                    ) : null}
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      {member.user.role.toLowerCase()} account · assigned {formatRelative(member.createdAt)}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
