import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Gauge, ScanSearch, ShieldAlert } from "lucide-react";

import { ReviewActions } from "@/components/expenses/review-actions";
import { EventFilter } from "@/components/shared/filters";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Progress } from "@/components/ui/progress";
import { StatCard } from "@/components/ui/stat-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { getAccessibleEvents } from "@/lib/auth/access";
import { requireAdmin } from "@/lib/auth/session";
import { RISK_THRESHOLDS } from "@/lib/constants";
import { formatRelative } from "@/lib/dates";
import { formatCompactINR, formatINR } from "@/lib/money";
import { getReviewQueue } from "@/lib/services/expenses";
import { loadRuleConfigs } from "@/lib/services/integrity";

export const metadata: Metadata = { title: "Integrity review" };

type TriggeredRule = { key: string; label: string; weight: number; message: string };

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ eventId?: string }>;
}) {
  const principal = await requireAdmin();
  const { eventId } = await searchParams;
  const [events, queue, rules] = await Promise.all([
    getAccessibleEvents(principal),
    getReviewQueue(principal, eventId || undefined),
    loadRuleConfigs(),
  ]);

  const flagged = queue.filter((expense) => expense.status === "FLAGGED");
  const underReview = queue.filter((expense) => expense.status === "UNDER_REVIEW");
  const totalValue = queue.reduce((sum, expense) => sum + expense.amountPaise, 0);
  const highestRisk = queue.reduce((max, expense) => Math.max(max, expense.verificationResults[0]?.riskScore ?? 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Integrity engine"
        title="Review queue"
        description="Claims awaiting a human decision. The engine scores configured rules and surfaces duplicates; it never approves or rejects on its own."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/settings/verification">
              <Gauge className="h-3.5 w-3.5" /> Rule configuration
            </Link>
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Claims in queue" value={queue.length} hint={formatCompactINR(totalValue) + " claimed value"} icon={<ScanSearch className="h-4 w-4" />} accent="indigo" />
        <StatCard label="Flagged" value={flagged.length} hint={`Risk ≥ ${RISK_THRESHOLDS.flagged}`} icon={<ShieldAlert className="h-4 w-4" />} accent={flagged.length > 0 ? "red" : "slate"} />
        <StatCard label="Corrections requested" value={underReview.length} hint="Waiting on the submitter" icon={<AlertTriangle className="h-4 w-4" />} accent="amber" />
        <StatCard label="Highest risk score" value={`${highestRisk}/100`} hint={`Warning at ${RISK_THRESHOLDS.warning}, flag at ${RISK_THRESHOLDS.flagged}`} icon={<Gauge className="h-4 w-4" />} accent={highestRisk >= 60 ? "red" : "emerald"} />
      </div>

      <Card>
        <CardContent className="p-4">
          <EventFilter events={events} eventId={eventId} allLabel="All accessible events" />
        </CardContent>
      </Card>

      {queue.length === 0 ? (
        <EmptyState
          title="Review queue is clear"
          description="No pending, under-review or flagged claims match this filter. Approved claims move to the ledger automatically."
          icon={<CheckCircle2 className="h-5 w-5" />}
        />
      ) : (
        <div className="space-y-3">
          {queue.map((expense) => {
            const verification = expense.verificationResults[0];
            const triggered = Array.isArray(verification?.triggeredRules)
              ? (verification.triggeredRules as TriggeredRule[])
              : [];
            const risk = verification?.riskScore ?? 0;
            return (
              <Card key={expense.id}>
                <CardContent className="p-4 sm:p-5">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/expenses/${expense.id}`} className="text-[15px] font-semibold hover:text-primary hover:underline">
                          {expense.vendorName}
                        </Link>
                        <StatusBadge status={expense.status} />
                        {expense.duplicateMatches.length > 0 ? <Badge variant="danger">{expense.duplicateMatches.length} duplicate match(es)</Badge> : null}
                        {expense.receipts.length === 0 ? <Badge variant="warning">No receipt</Badge> : null}
                      </div>
                      <p className="mt-1 text-[12px] text-muted-foreground">
                        {expense.reference} · {expense.event.name} · {expense.category.name} · {expense.submittedBy.name} · {formatRelative(expense.submittedAt)}
                      </p>
                      <p className="mt-1.5 text-[13px] text-muted-foreground">{expense.description}</p>

                      {triggered.length > 0 ? (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {triggered.map((rule) => (
                            <Badge key={rule.key} variant={rule.weight >= 30 ? "danger" : "warning"} title={rule.message}>
                              {rule.label} +{rule.weight}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-2.5 text-[12px] text-emerald-700">No rules triggered — standard review.</p>
                      )}

                      {verification?.explanation ? (
                        <p className="mt-2 text-[11.5px] leading-relaxed text-muted-foreground">{verification.explanation}</p>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 flex-col items-stretch gap-3 lg:w-52">
                      <div className="text-right">
                        <p className="text-xl font-semibold tabular-nums">{formatINR(expense.amountPaise)}</p>
                        <p className="text-[11px] text-muted-foreground">Tax {formatINR(expense.taxPaise)}</p>
                      </div>
                      <div>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-muted-foreground">Risk score</span>
                          <span className="font-semibold tabular-nums">{risk}/100</span>
                        </div>
                        <Progress value={risk} className="mt-1" indicatorClassName={risk >= 60 ? "bg-red-500" : risk >= 25 ? "bg-amber-500" : "bg-emerald-500"} />
                      </div>
                      <ReviewActions
                        expenseId={expense.id}
                        reference={expense.reference}
                        status={expense.status}
                        amountPaise={expense.amountPaise}
                        canReview
                        canEdit={false}
                        isCorrection={false}
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>How scoring works</CardTitle>
            <CardDescription>Enabled rules contribute their weight to a capped 0–100 risk score.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Alert variant="info" title="Thresholds">
              Below {RISK_THRESHOLDS.warning}: passes checks. {RISK_THRESHOLDS.warning}–{RISK_THRESHOLDS.flagged - 1}: needs review.
              {" "}{RISK_THRESHOLDS.flagged}+: flagged. These are review priorities, not fraud findings.
            </Alert>
            <ul className="space-y-1.5">
              {rules.map((rule) => (
                <li key={rule.key} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-[12px]">
                  <span className={rule.enabled ? "" : "text-muted-foreground line-through"}>{rule.label}</span>
                  <span className="tabular-nums text-muted-foreground">weight {rule.weight}</span>
                </li>
              ))}
            </ul>
            <Button asChild variant="outline" size="sm">
              <Link href="/settings/verification">Configure rules</Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Review guidance</CardTitle>
            <CardDescription>Consistent decisions keep the ledger defensible.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-[12.5px] text-muted-foreground">
            <p><strong className="text-foreground">Check the evidence.</strong> Compare the receipt, invoice number, vendor and amount before approving. OCR values are suggestions.</p>
            <p><strong className="text-foreground">Duplicates need context.</strong> An identical receipt can be a legitimate instalment. Compare the matched claim and ask the submitter.</p>
            <p><strong className="text-foreground">Budget overruns are not automatic rejections.</strong> Approve when valid, then request a reallocation if the category remains over.</p>
            <p><strong className="text-foreground">Correct, don’t mutate.</strong> Approved amounts are immutable. Use a correction record to append the delta to the ledger.</p>
            <p className="rounded-lg bg-muted/60 px-3 py-2 text-[11.5px]">Approval posts the expense to the ledger and creates a pending reimbursement settlement in one transaction.</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
