import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Banknote, Download, Plus } from "lucide-react";

import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { StatCard } from "@/components/ui/stat-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { requireEventAccess } from "@/lib/auth/access";
import { createContributionAction } from "@/lib/actions/contributions";
import { CONTRIBUTION_TYPE_LABELS } from "@/lib/constants";
import { toDateInputValue } from "@/lib/dates";
import { formatDate } from "@/lib/dates";
import { formatCompactINR, formatINR, percentOf } from "@/lib/money";
import { listContributions } from "@/lib/services/contributions";
import { db } from "@/lib/db";
import { pluralize } from "@/lib/utils";

export const metadata: Metadata = { title: "Contributions" };

export default async function ContributionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ search?: string }>;
}) {
  const { id } = await params;
  const { search } = await searchParams;
  const access = await requireEventAccess(id);
  const [event, contributions] = await Promise.all([
    db.event.findUnique({ where: { id } }),
    listContributions(id, { search }),
  ]);
  if (!event) notFound();

  const total = contributions.reduce((sum, contribution) => sum + contribution.amountPaise, 0);
  const byType = Object.entries(CONTRIBUTION_TYPE_LABELS).map(([type, label]) => ({
    type,
    label,
    amount: contributions.filter((contribution) => contribution.type === type).reduce((sum, contribution) => sum + contribution.amountPaise, 0),
  }));
  const topType = byType.reduce((best, item) => (item.amount > best.amount ? item : best), byType[0]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Income"
        title={`Contributions — ${event.name}`}
        description="Every contribution is posted to the append-only ledger immediately. Corrections and refunds are separate ledger entries."
        backHref={`/events/${id}`}
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <a href={`/api/export/contributions?eventId=${id}`}>
                <Download className="h-3.5 w-3.5" /> Export CSV
              </a>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href={`/ledger?eventId=${id}`}>View ledger</Link>
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Total contributions" value={formatCompactINR(total)} hint={`${pluralize(contributions.length, "entry", "entries")}`} icon={<Banknote className="h-4 w-4" />} accent="emerald" />
        <StatCard label="Largest source type" value={topType?.label ?? "—"} hint={topType ? formatINR(topType.amount) : "No contributions"} accent="indigo" />
        <StatCard
          label="Share of event budget"
          value={`${percentOf(total, event.totalBudgetPaise) ?? 0}%`}
          hint={`Budget ${formatINR(event.totalBudgetPaise)}`}
          accent="slate"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader className="flex-col gap-3 space-y-0 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle>Contribution register</CardTitle>
              <CardDescription>Newest first. Reference numbers are generated deterministically.</CardDescription>
            </div>
            <form method="get" className="flex w-full items-center gap-2 sm:w-auto">
              <Input name="search" defaultValue={search} placeholder="Search contributor or reference" className="h-8 min-w-0 flex-1 text-[12px] sm:w-52 sm:flex-none" />
              <Button type="submit" variant="outline" size="sm">
                Search
              </Button>
            </form>
          </CardHeader>
          <CardContent className="pt-0">
            {contributions.length === 0 ? (
              <EmptyState
                title="No contributions recorded"
                description={access.canWrite ? "Use the form to record the first contribution." : "Contributions will appear here once recorded."}
                icon={<Banknote className="h-5 w-5" />}
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Contributor</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Recorded by</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {contributions.map((contribution) => (
                    <TableRow key={contribution.id}>
                      <TableCell>
                        <p className="font-medium">{contribution.contributorName}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {contribution.reference}
                          {contribution.description ? ` · ${contribution.description}` : ""}
                        </p>
                      </TableCell>
                      <TableCell className="text-[12.5px] text-muted-foreground">{CONTRIBUTION_TYPE_LABELS[contribution.type]}</TableCell>
                      <TableCell className="whitespace-nowrap text-[12.5px] text-muted-foreground">{formatDate(contribution.contributedAt)}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{formatINR(contribution.amountPaise)}</TableCell>
                      <TableCell className="text-[12.5px] text-muted-foreground">{contribution.recordedBy.name}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          {access.canWrite ? (
            <Card>
              <CardHeader>
                <CardTitle>Record a contribution</CardTitle>
                <CardDescription>Posts a positive ledger entry in the same transaction.</CardDescription>
              </CardHeader>
              <CardContent>
                <ActionForm action={createContributionAction} submitLabel="Record contribution" pendingLabel="Recording…">
                  <input type="hidden" name="eventId" value={id} />
                  <div className="space-y-1.5">
                    <Label htmlFor="contributorName">Contributor</Label>
                    <Input id="contributorName" name="contributorName" placeholder="Name of sponsor, donor or organizer" required maxLength={120} />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="amount">Amount (₹)</Label>
                      <Input id="amount" name="amount" inputMode="decimal" placeholder="0.00" required />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="contributedAt">Received on</Label>
                      <Input id="contributedAt" name="contributedAt" type="date" defaultValue={toDateInputValue(new Date())} required />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="type">Source type</Label>
                    <Select id="type" name="type" defaultValue="SPONSORSHIP">
                      {Object.entries(CONTRIBUTION_TYPE_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="contributorEmail">Email (optional)</Label>
                      <Input id="contributorEmail" name="contributorEmail" type="email" placeholder="sponsor@company.com" />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="contributorPhone">Phone (optional)</Label>
                      <Input id="contributorPhone" name="contributorPhone" placeholder="+91 …" />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="description">Description (optional)</Label>
                    <Textarea id="description" name="description" rows={2} maxLength={500} placeholder="Purpose, instalment or receipt reference." />
                  </div>
                </ActionForm>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>Read-only access</CardTitle>
                <CardDescription>Viewers can see contributions but cannot record them.</CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-[13px] text-muted-foreground">
                  Ask an organizer or administrator to record income. Every entry is tied to the person who recorded it.
                </p>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>By source</CardTitle>
              <CardDescription>Distribution of recorded income.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {byType.map((item) => (
                <div key={item.type}>
                  <div className="flex items-center justify-between text-[12.5px]">
                    <span className="text-muted-foreground">{item.label}</span>
                    <span className="tabular-nums font-medium">{formatINR(item.amount)}</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-emerald-500" style={{ width: `${total === 0 ? 0 : (item.amount / total) * 100}%` }} />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
