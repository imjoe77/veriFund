import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  FileImage,
  FileText,
  History,
  Info,
  Link2,
  Receipt as ReceiptIcon,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserRound,
} from "lucide-react";

import { ReviewActions } from "@/components/expenses/review-actions";
import { ActionForm } from "@/components/ui/action-form";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Progress } from "@/components/ui/progress";
import { StatusBadge } from "@/components/ui/status-badge";
import { getEventAccess } from "@/lib/auth/access";
import { requireUser } from "@/lib/auth/session";
import { rerunIntegrityAction } from "@/lib/actions/expenses";
import { EXPENSE_STATUS_LABELS } from "@/lib/constants";
import { formatDate, formatDateTime, formatRelative } from "@/lib/dates";
import { db } from "@/lib/db";
import { getExpenseDetail } from "@/lib/services/expenses";
import { suggestionsFor, type RuleKey } from "@/lib/integrity/engine";
import { formatINR } from "@/lib/money";
import { cn, pluralize } from "@/lib/utils";

export const metadata: Metadata = { title: "Expense detail" };

type TriggeredRule = { key: RuleKey; label: string; message: string; weight: number };
type OcrFields = { vendorName?: string; invoiceNumber?: string; invoiceDate?: string; amountPaise?: number; taxPaise?: number; confidence?: number; notes?: string };

type DocumentCheckDetails = {
  status: "VERIFIED" | "REJECTED" | "UNVERIFIED";
  documentLabel: string;
  confidence: number;
  reason: string;
  signals: string[];
  provider: string;
  model: string | null;
  latencyMs: number;
};

const DOCUMENT_PROVIDER_LABELS: Record<string, string> = {
  gemini: "Gemini vision",
  openai: "OpenAI vision",
  heuristic: "Local heuristics",
  none: "Disabled",
};

function parseRules(value: unknown): TriggeredRule[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is TriggeredRule => {
    if (!item || typeof item !== "object") return false;
    const record = item as Record<string, unknown>;
    return typeof record.key === "string" && typeof record.message === "string";
  });
}

export default async function ExpenseDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string; updated?: string }>;
}) {
  const { id } = await params;
  const { created, updated } = await searchParams;
  const principal = await requireUser();
  const expense = await getExpenseDetail(id);
  if (!expense) notFound();

  const access = await getEventAccess(expense.eventId);
  if (!access) notFound();

  const isAdmin = access.canReview;
  const isEventViewer = access.isViewer || principal.role === "VIEWER";
  const isOrganizerActor = !isAdmin && !isEventViewer;
  const isOwn = expense.submittedById === principal.id;

  // Viewers only see verified claims. Organizers see their own claims in any
  // status plus other people's claims only once verified.
  if (isEventViewer && expense.status !== "VERIFIED") notFound();
  if (isOrganizerActor && !isOwn && expense.status !== "VERIFIED") notFound();

  const showIntegrity = isAdmin;
  const showReviewNotes = isAdmin || (isOrganizerActor && isOwn);
  const showReceiptOcr = isAdmin || (isOrganizerActor && isOwn);
  const showReceiptGate = isAdmin;
  const showSettlement = isAdmin || (isOrganizerActor && isOwn);
  const showCorrectionLinks = isAdmin || (isOrganizerActor && isOwn);
  const showTimeline = isAdmin || (isOrganizerActor && isOwn);
  const showRightColumn = isAdmin || (isOrganizerActor && isOwn);

  const auditLogs = isAdmin
    ? await db.auditLog.findMany({
        where: { entityType: "Expense", entityId: id },
        include: { actor: { select: { name: true, role: true } } },
        orderBy: { createdAt: "desc" },
        take: 12,
      })
    : [];

  const latest = expense.verificationResults[0];
  const rules = latest ? parseRules(latest.triggeredRules) : [];
  const suggestions = latest
    ? suggestionsFor({
        status: latest.status,
        riskScore: latest.riskScore,
        triggeredRules: rules,
        duplicates: [],
        explanation: latest.explanation,
      })
    : [];
  // Integrity re-runs are an administrator-only review control.
  const canRerun = access.canReview;
  const canEdit = isAdmin || (isOrganizerActor && isOwn);
  const openForReview = ["PENDING", "UNDER_REVIEW", "FLAGGED"].includes(expense.status);
  const riskTone = !latest
    ? "slate"
    : latest.riskScore >= 60
      ? "danger"
      : latest.riskScore >= 25
        ? "warning"
        : "success";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`${expense.event.name} · ${expense.category.name}`}
        title={`${expense.vendorName} — ${expense.reference}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={expense.status} />
            {expense.isCorrection ? <Badge variant="info">Correction record</Badge> : null}
            <span>Submitted {formatRelative(expense.submittedAt)} by {expense.submittedBy.name}</span>
          </span>
        }
        backHref={`/expenses?eventId=${expense.eventId}`}
        actions={
          <ReviewActions
            expenseId={expense.id}
            reference={expense.reference}
            status={expense.status}
            amountPaise={expense.amountPaise}
            canReview={access.canReview}
            canEdit={canEdit}
            isCorrection={expense.isCorrection}
            settlementStatus={showSettlement ? expense.settlement?.status ?? null : null}
          />
        }
      />

      {created ? <Alert variant="success" title="Claim submitted">The integrity engine has run and the claim is in the review flow.</Alert> : null}
      {updated ? <Alert variant="success" title="Claim updated">The claim was re-verified and returned to the review queue.</Alert> : null}

      {isAdmin && expense.status === "FLAGGED" ? (
        <Alert variant="danger" title="Flagged by the integrity engine">
          Risk score {latest?.riskScore ?? 0}/100. A flag is a prompt for human review, not a finding of fraud. Review the rules and evidence before deciding.
        </Alert>
      ) : null}
      {expense.status === "UNDER_REVIEW" && (isAdmin || (isOrganizerActor && isOwn)) ? (
        <Alert variant="warning" title="Correction requested">
          {expense.reviewNotes ?? "An administrator has requested a correction. The submitter can edit and resubmit this claim."}
        </Alert>
      ) : null}
      {expense.status === "REJECTED" && (isAdmin || (isOrganizerActor && isOwn)) ? (
        <Alert variant="danger" title="Claim rejected">
          {expense.reviewNotes ?? "This claim was rejected and never reached the ledger. Rejected records are immutable."}
        </Alert>
      ) : null}
      {expense.status === "VERIFIED" ? (
        isAdmin ? (
          <Alert variant="success" title="Approved and recognised in the ledger">
            {formatINR(expense.amountPaise)} was posted as expenditure. Settlement status: {expense.settlement?.status?.toLowerCase() ?? "not tracked"}. Approved amounts are immutable; use a correction record if needed.
          </Alert>
        ) : (
          <Alert variant="success" title="Verified expenditure">
            {formatINR(expense.amountPaise)} was verified and posted as expenditure.
            {showSettlement && expense.settlement
              ? ` Settlement status: ${expense.settlement.status.toLowerCase()}.`
              : ""}
          </Alert>
        )
      ) : null}

      <div className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${isAdmin ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
        <div className="surface p-4">
          <p className="text-[12px] font-medium text-muted-foreground">Claimed amount</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{formatINR(expense.amountPaise)}</p>
          <p className="mt-1 text-[11.5px] text-muted-foreground">Tax included: {formatINR(expense.taxPaise)}</p>
        </div>
        <div className="surface p-4">
          <p className="text-[12px] font-medium text-muted-foreground">Transaction date</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{formatDate(expense.transactionDate)}</p>
          <p className="mt-1 text-[11.5px] text-muted-foreground">{formatDateTime(expense.submittedAt)}</p>
        </div>
        <div className="surface p-4">
          <p className="text-[12px] font-medium text-muted-foreground">Evidence</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{expense.receipts.length}</p>
          <p className="mt-1 text-[11.5px] text-muted-foreground">
            {showReceiptOcr
              ? `${expense.receipts.filter((receipt) => receipt.ocrStatus === "PROCESSED").length} scanned with OCR`
              : "Supporting evidence"}
          </p>
        </div>
        {isAdmin ? (
          <div className="surface p-4">
            <p className="text-[12px] font-medium text-muted-foreground">Integrity risk</p>
            <p className={`mt-1 text-2xl font-semibold tabular-nums ${riskTone === "danger" ? "text-red-600" : riskTone === "warning" ? "text-amber-600" : "text-emerald-600"}`}>
              {latest ? `${latest.riskScore}/100` : "Not run"}
            </p>
            <p className="mt-1 text-[11.5px] text-muted-foreground">{latest ? `${pluralize(rules.length, "rule")} triggered` : "Re-run checks below"}</p>
          </div>
        ) : null}
      </div>

      <div className={`grid grid-cols-1 gap-4 ${showRightColumn ? "lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]" : ""}`}>
        <div className="space-y-4">
          <Card>
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle>Claim details</CardTitle>
                <CardDescription>Reference {expense.reference}</CardDescription>
              </div>
              <Button asChild variant="ghost" size="sm">
                <Link href={`/events/${expense.eventId}/budget`}>View budget</Link>
              </Button>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-1 gap-3 text-[13px] sm:grid-cols-2">
                <div>
                  <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">Vendor</dt>
                  <dd className="mt-0.5 font-medium">{expense.vendorName}</dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">Invoice number</dt>
                  <dd className="mt-0.5 font-medium">{expense.invoiceNumber ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">Category</dt>
                  <dd className="mt-0.5 font-medium">{expense.category.name}</dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">Event</dt>
                  <dd className="mt-0.5 font-medium">
                    <Link href={`/events/${expense.eventId}`} className="hover:text-primary hover:underline">
                      {expense.event.name}
                    </Link>
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">Description</dt>
                  <dd className="mt-0.5 whitespace-pre-wrap leading-relaxed">{expense.description}</dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">Submitted by</dt>
                  <dd className="mt-0.5 flex items-center gap-1.5 font-medium">
                    <UserRound className="h-3.5 w-3.5 text-muted-foreground" /> {expense.submittedBy.name}
                    {isAdmin ? (
                      <span className="text-[11px] text-muted-foreground">({expense.submittedBy.email})</span>
                    ) : null}
                  </dd>
                </div>
                {isAdmin ? (
                  <div>
                    <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">Reviewer</dt>
                    <dd className="mt-0.5 font-medium">{expense.reviewedBy?.name ?? "Not reviewed yet"}</dd>
                  </div>
                ) : null}
                {expense.reviewNotes && showReviewNotes ? (
                  <div className="sm:col-span-2 rounded-lg bg-muted/60 p-3">
                    <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">Review notes</dt>
                    <dd className="mt-0.5 leading-relaxed">{expense.reviewNotes}</dd>
                  </div>
                ) : null}
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{showReceiptOcr ? "Receipts & OCR" : "Receipts"}</CardTitle>
              <CardDescription>
                {showReceiptGate
                  ? "Files are stored privately and served through an authenticated route. Hashes support duplicate detection."
                  : "Supporting files are stored privately and served through an authenticated route."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {expense.receipts.length === 0 ? (
                <div className="rounded-lg border border-dashed px-4 py-8 text-center">
                  <FileImage className="mx-auto h-6 w-6 text-muted-foreground" />
                  <p className="mt-2 text-[13px] font-medium">No receipt attached</p>
                  <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                    {isAdmin
                      ? "The integrity engine applied the missing-receipt rule."
                      : "No supporting file is attached to this claim."}
                  </p>
                </div>
              ) : (
                expense.receipts.map((receipt) => {
                  const fields = (receipt.ocrFields ?? null) as OcrFields | null;
                  const docCheck = (receipt.documentCheck ?? null) as DocumentCheckDetails | null;
                  const isImage = receipt.mimeType.startsWith("image/");
                  return (
                    <div key={receipt.id} className="rounded-xl border p-3.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 truncate text-[13px] font-medium">
                            {isImage ? <FileImage className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
                            {receipt.fileName}
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {(receipt.sizeBytes / 1024).toFixed(0)} KB
                            {showReceiptGate ? ` · SHA-256 ${receipt.sha256.slice(0, 12)}…` : ""} · {formatRelative(receipt.createdAt)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          {showReceiptOcr ? <StatusBadge status={receipt.ocrStatus} /> : null}
                          <Button asChild variant="outline" size="sm">
                            <a href={`/api/receipts/${receipt.id}`} target="_blank" rel="noreferrer">
                              Open
                            </a>
                          </Button>
                        </div>
                      </div>

                      {showReceiptGate ? (
                        <div
                          className={cn(
                            "mt-3 rounded-lg border px-3 py-2.5",
                            receipt.documentCheckStatus === "VERIFIED"
                              ? "border-emerald-200 bg-emerald-50/60"
                              : receipt.documentCheckStatus === "REJECTED"
                                ? "border-red-200 bg-red-50/70"
                                : "border-amber-200 bg-amber-50/70",
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p
                              className={cn(
                                "flex items-center gap-1.5 text-[11.5px] font-semibold",
                                receipt.documentCheckStatus === "VERIFIED"
                                  ? "text-emerald-800"
                                  : receipt.documentCheckStatus === "REJECTED"
                                    ? "text-red-800"
                                    : "text-amber-800",
                              )}
                            >
                              {receipt.documentCheckStatus === "VERIFIED" ? (
                                <ShieldCheck className="h-3.5 w-3.5" />
                              ) : (
                                <ShieldAlert className="h-3.5 w-3.5" />
                              )}
                              {receipt.documentCheckStatus === "VERIFIED"
                                ? "Receipt authenticity gate passed"
                                : receipt.documentCheckStatus === "REJECTED"
                                  ? "Receipt authenticity gate failed"
                                  : "Receipt authenticity not automatically confirmed"}
                              {docCheck?.documentLabel ? ` · ${docCheck.documentLabel}` : ""}
                            </p>
                            {docCheck ? (
                              <span className="text-[10.5px] font-medium text-muted-foreground">
                                {DOCUMENT_PROVIDER_LABELS[docCheck.provider] ?? docCheck.provider}
                                {docCheck.model ? ` (${docCheck.model})` : ""} ·{" "}
                                {Math.round((docCheck.confidence ?? 0) * 100)}% confidence
                              </span>
                            ) : null}
                          </div>
                          {docCheck?.reason ? (
                            <p className="mt-1 text-[11.5px] leading-relaxed opacity-90">{docCheck.reason}</p>
                          ) : null}
                          {docCheck?.signals && docCheck.signals.length > 0 ? (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {docCheck.signals.map((signal, index) => (
                                <span
                                  key={`${signal}-${index}`}
                                  className="rounded-full border border-black/10 bg-white/70 px-2 py-0.5 text-[10.5px] font-medium text-foreground/80"
                                >
                                  {signal}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : null}

                      {isImage ? (
                        <a href={`/api/receipts/${receipt.id}`} target="_blank" rel="noreferrer" className="mt-3 block overflow-hidden rounded-lg border bg-muted/20">
                          {/* Receipts are authenticated and local; a plain img keeps the route simple. */}
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={`/api/receipts/${receipt.id}`} alt={`Receipt ${receipt.fileName}`} className="max-h-[420px] w-full object-contain" />
                        </a>
                      ) : null}

                      {showReceiptOcr && fields ? (
                        <div className="mt-3 rounded-lg bg-emerald-50/60 p-3">
                          <p className="flex items-center gap-1.5 text-[11.5px] font-semibold text-emerald-800">
                            <Sparkles className="h-3.5 w-3.5" /> OCR read {Math.round((fields.confidence ?? 0) * 100)}% of key fields
                          </p>
                          <dl className="mt-2 grid grid-cols-1 gap-2 text-[12px] sm:grid-cols-2">
                            <div>
                              <dt className="text-[10.5px] uppercase tracking-wide text-muted-foreground">Vendor</dt>
                              <dd>{fields.vendorName ?? "—"}</dd>
                            </div>
                            <div>
                              <dt className="text-[10.5px] uppercase tracking-wide text-muted-foreground">Invoice</dt>
                              <dd>{fields.invoiceNumber ?? "—"}</dd>
                            </div>
                            <div>
                              <dt className="text-[10.5px] uppercase tracking-wide text-muted-foreground">Date</dt>
                              <dd>{fields.invoiceDate ?? "—"}</dd>
                            </div>
                            <div>
                              <dt className="text-[10.5px] uppercase tracking-wide text-muted-foreground">Amount</dt>
                              <dd>{fields.amountPaise ? formatINR(fields.amountPaise) : "—"}</dd>
                            </div>
                          </dl>
                          {fields.notes ? <p className="mt-2 text-[11px] text-muted-foreground">{fields.notes}</p> : null}
                        </div>
                      ) : showReceiptOcr && receipt.ocrError ? (
                        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[11.5px] text-amber-800">{receipt.ocrError}</p>
                      ) : null}

                      {showReceiptOcr && receipt.ocrText ? (
                        <details className="mt-3">
                          <summary className="cursor-pointer text-[11.5px] font-medium text-muted-foreground hover:text-foreground">
                            View raw OCR text
                          </summary>
                          <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap rounded-lg bg-muted/50 p-3 text-[11px] leading-relaxed">{receipt.ocrText}</pre>
                        </details>
                      ) : null}
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          {showIntegrity ? (
          <>
          <Card>
            <CardHeader>
              <CardTitle>Duplicate analysis</CardTitle>
              <CardDescription>Exact file, invoice and perceptual image comparisons within this event.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {expense.duplicateMatches.length === 0 && expense.duplicateOf.length === 0 ? (
                <p className="flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2.5 text-[12.5px] text-emerald-800">
                  <CheckCircle2 className="h-4 w-4" /> No duplicate matches found against existing claims.
                </p>
              ) : null}

              {expense.duplicateMatches.map((match) => (
                <div key={match.id} className="rounded-lg border border-red-200 bg-red-50/40 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-[12.5px] font-semibold text-red-900">
                        {match.level.replaceAll("_", " ")} match · {match.score}% confidence
                      </p>
                      <p className="mt-0.5 text-[11.5px] text-red-800">{match.reason}</p>
                    </div>
                    <Link href={`/expenses/${match.matchedExpense.id}`} className="text-[11.5px] font-medium text-red-900 underline">
                      {match.matchedExpense.reference}
                    </Link>
                  </div>
                  <p className="mt-1 text-[11px] text-red-700">
                    {match.matchedExpense.vendorName} · {formatINR(match.matchedExpense.amountPaise)} · {match.matchedExpense.status.toLowerCase()} · submitted by {match.matchedExpense.submittedBy.name}
                  </p>
                </div>
              ))}

              {expense.duplicateOf.map((match) => (
                <div key={match.id} className="rounded-lg border border-amber-200 bg-amber-50/40 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-[12.5px] font-semibold text-amber-900">
                        This claim was matched by a later submission ({match.level.replaceAll("_", " ")})
                      </p>
                      <p className="mt-0.5 text-[11.5px] text-amber-800">{match.reason}</p>
                    </div>
                    <Link href={`/expenses/${match.expense.id}`} className="text-[11.5px] font-medium text-amber-900 underline">
                      {match.expense.reference}
                    </Link>
                  </div>
                  <p className="mt-1 text-[11px] text-amber-700">
                    {match.expense.vendorName} · {formatINR(match.expense.amountPaise)} · {match.expense.status.toLowerCase()}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Audit trail</CardTitle>
              <CardDescription>Every change to this expense, newest first.</CardDescription>
            </CardHeader>
            <CardContent className="pt-0">
              {auditLogs.length === 0 ? (
                <p className="py-4 text-[13px] text-muted-foreground">No audit entries recorded.</p>
              ) : (
                <ul className="divide-y">
                  {auditLogs.map((log) => (
                    <li key={log.id} className="py-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[12.5px] font-medium">{log.description}</p>
                        <span className="text-[11px] text-muted-foreground">{formatRelative(log.createdAt)}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {log.action} · {log.actor?.name ?? "System"}
                      </p>
                      {log.metadata ? (
                        <details className="mt-1">
                          <summary className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground">Metadata</summary>
                          <pre className="mt-1 overflow-x-auto rounded bg-muted/50 p-2 text-[10.5px]">{JSON.stringify(log.metadata, null, 2)}</pre>
                        </details>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          </>
          ) : null}
        </div>

        {showRightColumn ? (
        <div className="space-y-4">
          {showIntegrity ? (
          <>
          <Card>
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle className="flex items-center gap-1.5">
                  <ShieldAlert className="h-4 w-4 text-primary" /> Integrity report
                </CardTitle>
                <CardDescription>{latest ? `Engine run ${formatRelative(latest.createdAt)}` : "No automated check has run yet."}</CardDescription>
              </div>
              {latest ? <StatusBadge status={latest.status} /> : null}
            </CardHeader>
            <CardContent className="space-y-3">
              {latest ? (
                <>
                  <div>
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="text-muted-foreground">Risk score</span>
                      <span className="font-semibold tabular-nums">{latest.riskScore}/100</span>
                    </div>
                    <Progress
                      value={latest.riskScore}
                      className="mt-1.5"
                      indicatorClassName={latest.riskScore >= 60 ? "bg-red-500" : latest.riskScore >= 25 ? "bg-amber-500" : "bg-emerald-500"}
                    />
                  </div>
                  <p className="text-[12.5px] leading-relaxed text-muted-foreground">{latest.explanation}</p>

                  {rules.length > 0 ? (
                    <div className="space-y-2">
                      {rules.map((rule) => (
                        <div key={rule.key} className="rounded-lg border border-amber-200/70 bg-amber-50/50 p-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[12px] font-semibold text-amber-900">{rule.label}</p>
                            <Badge variant="warning">+{rule.weight}</Badge>
                          </div>
                          <p className="mt-0.5 text-[11.5px] text-amber-800">{rule.message}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-lg bg-emerald-50 px-3 py-2 text-[12px] text-emerald-800">All enabled rules passed. Human approval is still required.</p>
                  )}

                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Suggested next steps</p>
                    <ul className="mt-1.5 space-y-1">
                      {suggestions.map((suggestion) => (
                        <li key={suggestion} className="flex gap-1.5 text-[12px] text-muted-foreground">
                          <Info className="mt-0.5 h-3 w-3 shrink-0" /> {suggestion}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t pt-3">
                    <span className="text-[11px] text-muted-foreground">Human decision required</span>
                    {canRerun ? (
                      <ActionForm action={rerunIntegrityAction} submitLabel="Re-run checks" submitVariant="outline" className="space-y-0">
                        <input type="hidden" name="expenseId" value={expense.id} />
                      </ActionForm>
                    ) : null}
                  </div>
                </>
              ) : (
                <div className="space-y-3">
                  <p className="text-[12.5px] text-muted-foreground">The integrity engine has not produced a result for this claim.</p>
                  {canRerun ? (
                    <ActionForm action={rerunIntegrityAction} submitLabel="Run integrity checks" submitVariant="outline">
                      <input type="hidden" name="expenseId" value={expense.id} />
                    </ActionForm>
                  ) : null}
                </div>
              )}
            </CardContent>
          </Card>

          {expense.verificationResults.length > 1 ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-1.5">
                  <History className="h-4 w-4" /> Verification history
                </CardTitle>
                <CardDescription>Earlier engine runs for this claim.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 pt-0">
                {expense.verificationResults.slice(1).map((result) => (
                  <div key={result.id} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2">
                    <div>
                      <StatusBadge status={result.status} />
                      <p className="mt-0.5 text-[11px] text-muted-foreground">{formatDateTime(result.createdAt)}</p>
                    </div>
                    <span className="text-[12px] font-medium tabular-nums">{result.riskScore}/100</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}
          </>
          ) : null}

          {showSettlement && expense.settlement ? (
            <Card>
              <CardHeader className="flex-row items-start justify-between space-y-0">
                <div>
                  <CardTitle>Reimbursement</CardTitle>
                  <CardDescription>{expense.settlement.reference}</CardDescription>
                </div>
                <StatusBadge status={expense.settlement.status} />
              </CardHeader>
              <CardContent className="space-y-2 text-[12.5px]">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Approved amount</span>
                  <span className="font-medium tabular-nums">{formatINR(expense.settlement.approvedAmountPaise)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Requested</span>
                  <span>{formatDate(expense.settlement.requestedAt)}</span>
                </div>
                {expense.settlement.paidAt ? (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Paid</span>
                    <span>{formatDate(expense.settlement.paidAt)}</span>
                  </div>
                ) : null}
                {expense.settlement.notes ? <p className="rounded-lg bg-muted/50 px-2.5 py-2 text-[11.5px] text-muted-foreground">{expense.settlement.notes}</p> : null}
                <Button asChild variant="outline" size="sm" className="mt-1 w-full">
                  <Link href={`/settlements?eventId=${expense.eventId}`}>
                    <ArrowLeftRight className="h-3.5 w-3.5" /> Open settlements
                  </Link>
                </Button>
              </CardContent>
            </Card>
          ) : null}

          {showCorrectionLinks && expense.correctionOf ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-1.5">
                  <Link2 className="h-4 w-4" /> Corrects an earlier claim
                </CardTitle>
              </CardHeader>
              <CardContent>
                <Link href={`/expenses/${expense.correctionOf.id}`} className="text-[13px] font-medium text-primary hover:underline">
                  {expense.correctionOf.reference} · {formatINR(expense.correctionOf.amountPaise)}
                </Link>
                <p className="mt-1 text-[11.5px] text-muted-foreground">
                  The original claim and ledger entry remain unchanged. This correction appends a delta ledger entry.
                </p>
              </CardContent>
            </Card>
          ) : null}

          {showCorrectionLinks && expense.corrections.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-1.5">
                  <RefreshCw className="h-4 w-4" /> Corrections
                </CardTitle>
                <CardDescription>Later correction records for this claim.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 pt-0">
                {expense.corrections.map((correction) => (
                  <Link
                    key={correction.id}
                    href={`/expenses/${correction.id}`}
                    className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[12.5px] hover:bg-muted/40"
                  >
                    <span className="font-medium">{correction.reference}</span>
                    <span className="tabular-nums">{formatINR(correction.amountPaise)}</span>
                  </Link>
                ))}
              </CardContent>
            </Card>
          ) : null}

          {showTimeline ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                <Clock className="h-4 w-4" /> Timeline
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-[12px]">
              <div className="flex gap-2">
                <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-navy-500" />
                <div>
                  <p className="font-medium">Submitted</p>
                  <p className="text-[11px] text-muted-foreground">{formatDateTime(expense.submittedAt)}</p>
                </div>
              </div>
              {isAdmin && latest ? (
                <div className="flex gap-2">
                  <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-amber-500" />
                  <div>
                    <p className="font-medium">Integrity checks run</p>
                    <p className="text-[11px] text-muted-foreground">{formatDateTime(latest.createdAt)}</p>
                  </div>
                </div>
              ) : null}
              {expense.reviewedAt ? (
                <div className="flex gap-2">
                  <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${expense.status === "REJECTED" ? "bg-red-500" : expense.status === "VERIFIED" ? "bg-emerald-500" : "bg-navy-400"}`} />
                  <div>
                    <p className="font-medium">{EXPENSE_STATUS_LABELS[expense.status]}</p>
                    <p className="text-[11px] text-muted-foreground">{formatDateTime(expense.reviewedAt)}</p>
                  </div>
                </div>
              ) : null}
              {expense.settlement?.paidAt ? (
                <div className="flex gap-2">
                  <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-emerald-600" />
                  <div>
                    <p className="font-medium">Reimbursement paid</p>
                    <p className="text-[11px] text-muted-foreground">{formatDateTime(expense.settlement.paidAt)}</p>
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
          ) : null}
        </div>
        ) : null}
      </div>

      {isOrganizerActor && isOwn && openForReview ? (
        <Alert variant="info" title="Waiting for administrator review">
          <ReceiptIcon className="mr-1 inline h-3.5 w-3.5" /> This claim is in the review queue. You will see the outcome and any reimbursement here.
          {expense.reviewedAt ? ` Last updated ${formatRelative(expense.reviewedAt)}.` : ""}
        </Alert>
      ) : null}
    </div>
  );
}
