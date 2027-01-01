import { NextResponse, type NextRequest } from "next/server";

import { db } from "@/lib/db";
import { getPrincipal } from "@/lib/auth/session";
import { getEventAccess } from "@/lib/auth/access";
import { formatDate } from "@/lib/dates";
import { paiseToCsv } from "@/lib/money";
import { recordAudit } from "@/lib/audit";
import {
  CONTRIBUTION_TYPE_LABELS,
  EXPENSE_STATUS_LABELS,
  LEDGER_TYPE_LABELS,
  SETTLEMENT_STATUS_LABELS,
} from "@/lib/constants";

export const runtime = "nodejs";

type ExportType = "expenses" | "contributions" | "ledger" | "settlements";

function escapeCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

function toCsv(headers: string[], rows: unknown[][]) {
  const lines = [headers.map(escapeCell).join(","), ...rows.map((row) => row.map(escapeCell).join(","))];
  return `\uFEFF${lines.join("\r\n")}`;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ type: string }> },
) {
  const principal = await getPrincipal();
  if (!principal) return new NextResponse("Unauthorized", { status: 401 });

  const { type } = await params;
  if (!["expenses", "contributions", "ledger", "settlements"].includes(type)) {
    return new NextResponse("Unknown export type", { status: 404 });
  }

  const eventId = request.nextUrl.searchParams.get("eventId");
  if (!eventId) return new NextResponse("eventId is required", { status: 400 });

  const access = await getEventAccess(eventId);
  if (!access) return new NextResponse("Forbidden", { status: 403 });

  const event = access.event;
  let csv = "";
  let filename = `${event.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${type}.csv`;

  const isAdmin = principal.role === "ADMIN";
  const isOrganizer = principal.role === "ORGANIZER";
  const isViewer = principal.role === "VIEWER";

  if (type === "expenses") {
    const expenses = await db.expense.findMany({
      where: {
        eventId,
        // Viewers export verified expenditure only; organizers export only the
        // claims they submitted; administrators export every event claim.
        ...(isViewer
          ? { status: "VERIFIED" as const }
          : isOrganizer
            ? { submittedById: principal.id }
            : {}),
      },
      include: {
        category: { select: { name: true } },
        submittedBy: { select: { name: true } },
        reviewedBy: { select: { name: true } },
      },
      orderBy: { transactionDate: "asc" },
    });
    const headers = [
      "Reference",
      "Vendor",
      "Category",
      "Description",
      "Amount (INR)",
      "Tax (INR)",
      "Transaction date",
      "Invoice number",
      "Status",
      "Correction of",
      "Submitted by",
      "Submitted at",
      ...(isAdmin ? ["Reviewed by"] : []),
    ];
    csv = toCsv(
      headers,
      expenses.map((expense) => [
        expense.reference,
        expense.vendorName,
        expense.category.name,
        expense.description,
        paiseToCsv(expense.amountPaise),
        paiseToCsv(expense.taxPaise),
        formatDate(expense.transactionDate),
        expense.invoiceNumber ?? "",
        EXPENSE_STATUS_LABELS[expense.status],
        expense.isCorrection ? expense.correctionOfId ?? "Yes" : "",
        expense.submittedBy.name,
        formatDate(expense.submittedAt, "dd MMM yyyy HH:mm"),
        ...(isAdmin ? [expense.reviewedBy?.name ?? ""] : []),
      ]),
    );
  }

  if (type === "contributions") {
    const contributions = await db.contribution.findMany({
      where: { eventId },
      include: { recordedBy: { select: { name: true } } },
      orderBy: { contributedAt: "asc" },
    });
    csv = toCsv(
      ["Reference", "Contributor", "Type", "Amount (INR)", "Description", "Contributed on", "Recorded by"],
      contributions.map((contribution) => [
        contribution.reference,
        contribution.contributorName,
        CONTRIBUTION_TYPE_LABELS[contribution.type],
        paiseToCsv(contribution.amountPaise),
        contribution.description ?? "",
        formatDate(contribution.contributedAt),
        contribution.recordedBy.name,
      ]),
    );
  }

  if (type === "ledger") {
    const entries = await db.ledgerEntry.findMany({
      where: {
        eventId,
        // Settlement rows are informational payout records. Only administrators
        // may see individual payouts; organizers and viewers get the financial
        // ledger without the settlement detail.
        ...(principal.role !== "ADMIN" ? { transactionType: { not: "SETTLEMENT" as const } } : {}),
      },
      include: { createdBy: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
    });
    csv = toCsv(
      ["Entry ID", "Timestamp", "Type", "Reference", "Amount (INR)", "Description", "Created by", "Correction of"],
      entries.map((entry) => [
        entry.id,
        formatDate(entry.createdAt, "dd MMM yyyy HH:mm"),
        LEDGER_TYPE_LABELS[entry.transactionType],
        entry.referenceId,
        paiseToCsv(entry.amountPaise),
        entry.description,
        entry.createdBy.name,
        entry.correctionOfId ?? "",
      ]),
    );
  }

  if (type === "settlements") {
    if (principal.role === "VIEWER") {
      return new NextResponse("Settlement exports are restricted to administrators and organizers.", {
        status: 403,
      });
    }
    const settlements = await db.settlement.findMany({
      where: {
        eventId,
        // Organizers may only export reimbursements owed to them.
        ...(principal.role === "ORGANIZER" ? { organizerId: principal.id } : {}),
      },
      include: {
        organizer: { select: { name: true, email: true } },
        expense: { select: { reference: true } },
      },
      orderBy: { requestedAt: "asc" },
    });
    csv = toCsv(
      [
        "Reference",
        "Organizer",
        "Email",
        "Expense",
        "Approved amount (INR)",
        "Status",
        "Requested",
        "Approved",
        "Paid",
      ],
      settlements.map((settlement) => [
        settlement.reference,
        settlement.organizer.name,
        settlement.organizer.email,
        settlement.expense.reference,
        paiseToCsv(settlement.approvedAmountPaise),
        SETTLEMENT_STATUS_LABELS[settlement.status],
        formatDate(settlement.requestedAt, "dd MMM yyyy"),
        settlement.approvedAt ? formatDate(settlement.approvedAt, "dd MMM yyyy") : "",
        settlement.paidAt ? formatDate(settlement.paidAt, "dd MMM yyyy") : "",
      ]),
    );
  }

  await recordAudit(db, {
    actorId: principal.id,
    eventId,
    action: "REPORT_EXPORTED",
    entityType: "Event",
    entityId: eventId,
    description: `${type} export generated.`,
    metadata: { type },
  });

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
