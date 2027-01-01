import { NextResponse, type NextRequest } from "next/server";

import { db } from "@/lib/db";
import { getPrincipal } from "@/lib/auth/session";
import { getEventAccess } from "@/lib/auth/access";
import { readReceiptFile } from "@/lib/receipts/storage";

export const runtime = "nodejs";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const principal = await getPrincipal();
  if (!principal) return new NextResponse("Unauthorized", { status: 401 });

  const { id } = await params;
  const receipt = await db.receipt.findUnique({
    where: { id },
    include: { expense: { select: { eventId: true, status: true, submittedById: true } } },
  });
  if (!receipt) return new NextResponse("Receipt not found", { status: 404 });

  if (receipt.expense) {
    const access = await getEventAccess(receipt.expense.eventId);
    if (!access) return new NextResponse("Forbidden", { status: 403 });
    // Viewers may only inspect receipts that support verified expenditure.
    if (principal.role === "VIEWER" && receipt.expense.status !== "VERIFIED") {
      return new NextResponse("Forbidden", { status: 403 });
    }
    // Organizers may inspect receipts on their own claims in any status, or
    // receipts supporting verified claims they are allowed to view.
    if (
      principal.role === "ORGANIZER" &&
      receipt.expense.submittedById !== principal.id &&
      receipt.expense.status !== "VERIFIED"
    ) {
      return new NextResponse("Forbidden", { status: 403 });
    }
  } else if (receipt.uploadedById !== principal.id && principal.role !== "ADMIN") {
    return new NextResponse("Forbidden", { status: 403 });
  }

  if (receipt.storageProvider === "cloudinary") {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    if (!cloudName) return new NextResponse("Receipt storage is not configured", { status: 503 });
    const resource = receipt.mimeType === "application/pdf" ? "raw" : "image";
    return NextResponse.redirect(
      `https://res.cloudinary.com/${cloudName}/${resource}/upload/${receipt.storageKey}`,
    );
  }

  try {
    const buffer = await readReceiptFile(receipt);
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": receipt.mimeType,
        "Content-Length": String(buffer.length),
        "Content-Disposition": `inline; filename="${encodeURIComponent(receipt.fileName)}"`,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Receipt read failed:", error);
    return new NextResponse("Receipt file is unavailable", { status: 404 });
  }
}
