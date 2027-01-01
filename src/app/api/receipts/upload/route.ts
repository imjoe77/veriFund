import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";

import { db } from "@/lib/db";
import { getPrincipal } from "@/lib/auth/session";
import { getEventAccess } from "@/lib/auth/access";
import { ACCEPTED_RECEIPT_TYPES, MAX_RECEIPT_BYTES, MAX_RECEIPT_MB } from "@/lib/constants";
import { perceptualHash, sha256, sniffMime, storeReceiptFile } from "@/lib/receipts/storage";
import { extractReceiptData } from "@/lib/receipts/ocr";
import { verifyReceiptDocument } from "@/lib/receipts/document-check";
import { recordAudit } from "@/lib/audit";
import { recordNotification } from "@/lib/notifications";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const principal = await getPrincipal();
  if (!principal) {
    return NextResponse.json({ error: "Please sign in to upload receipts." }, { status: 401 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "The upload could not be read." }, { status: 400 });
  }

  const eventId = formData.get("eventId");
  const file = formData.get("file");
  if (typeof eventId !== "string" || !eventId) {
    return NextResponse.json({ error: "Select an event before uploading." }, { status: 400 });
  }
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file was provided." }, { status: 400 });
  }

  const access = await getEventAccess(eventId);
  if (!access || !access.canWrite) {
    return NextResponse.json({ error: "You cannot upload receipts for this event." }, { status: 403 });
  }

  if (file.size === 0) return NextResponse.json({ error: "The file is empty." }, { status: 400 });
  if (file.size > MAX_RECEIPT_BYTES) {
    return NextResponse.json({ error: `Receipts must be ${MAX_RECEIPT_MB} MB or smaller.` }, { status: 413 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const sniffed = sniffMime(buffer);
  if (!sniffed || !ACCEPTED_RECEIPT_TYPES.includes(sniffed as (typeof ACCEPTED_RECEIPT_TYPES)[number])) {
    return NextResponse.json(
      { error: "Upload a JPG, PNG, WebP image or a PDF receipt." },
      { status: 415 },
    );
  }

  const digest = sha256(buffer);
  const phash = sniffed === "application/pdf" ? null : await perceptualHash(buffer);

  const ocr = await extractReceiptData(buffer, sniffed);

  // First line of defence: the file must actually look like a receipt or
  // payment proof. Rejected files are never stored and never become receipts.
  const documentCheck = await verifyReceiptDocument({
    buffer,
    mimeType: sniffed,
    fileName: file.name,
    ocrText: ocr.status === "PROCESSED" ? ocr.text : null,
  });

  if (documentCheck.status === "REJECTED") {
    await recordAudit(db, {
      actorId: principal.id,
      eventId,
      action: "RECEIPT_REJECTED",
      entityType: "ReceiptUpload",
      entityId: digest,
      description: `Upload rejected: "${file.name}" was identified as ${documentCheck.documentLabel.toLowerCase()}, not a receipt.`,
      metadata: {
        fileName: file.name.slice(0, 200),
        mimeType: sniffed,
        sizeBytes: buffer.length,
        sha256: digest,
        documentType: documentCheck.documentType,
        confidence: documentCheck.confidence,
        provider: documentCheck.provider,
        model: documentCheck.model,
      },
    });

    return NextResponse.json(
      {
        code: "NOT_A_RECEIPT",
        error: `This file looks like ${documentCheck.documentLabel.toLowerCase()}, not a receipt. Upload a vendor receipt, invoice or payment proof instead.`,
        documentCheck,
      },
      { status: 422 },
    );
  }

  let stored;
  try {
    stored = await storeReceiptFile({
      buffer,
      mimeType: sniffed,
      fileName: file.name,
      sha256: digest,
    });
  } catch (error) {
    console.error("Receipt storage failed:", error);
    return NextResponse.json(
      { error: "The receipt could not be stored. Please try again or enter the details manually." },
      { status: 500 },
    );
  }

  const receipt = await db.receipt.create({
    data: {
      storageProvider: stored.storageProvider,
      storageKey: stored.storageKey,
      fileName: file.name.slice(0, 200),
      mimeType: sniffed,
      sizeBytes: buffer.length,
      sha256: digest,
      phash,
      ocrText: ocr.status === "PROCESSED" ? ocr.text.slice(0, 20_000) : null,
      ocrFields: ocr.status === "PROCESSED" ? ocr.fields : undefined,
      ocrStatus: ocr.status,
      ocrError: ocr.status === "PROCESSED" ? null : ocr.error,
      documentCheckStatus: documentCheck.status,
      documentType: documentCheck.documentType,
      documentCheck: documentCheck as unknown as Prisma.InputJsonValue,
      uploadedById: principal.id,
    },
  });

  await recordAudit(db, {
    actorId: principal.id,
    eventId,
    action: "RECEIPT_UPLOADED",
    entityType: "Receipt",
    entityId: receipt.id,
    description: `Receipt ${receipt.fileName} uploaded (${(buffer.length / 1024).toFixed(0)} KB).`,
    metadata: {
      sha256: digest,
      ocrStatus: ocr.status,
      storage: stored.storageProvider,
      documentCheckStatus: documentCheck.status,
      documentType: documentCheck.documentType,
    },
  });

  await recordNotification(db, {
    type: "RECEIPT_UPLOADED",
    title: "Receipt uploaded for review",
    message: `${principal.name} uploaded "${receipt.fileName}" for ${access.event.name} (${documentCheck.documentLabel} · ${documentCheck.status.toLowerCase()}).`,
    href: `/api/receipts/${receipt.id}`,
    eventId,
    actorId: principal.id,
    entityType: "Receipt",
    entityId: receipt.id,
  });

  const unverifiedWarning =
    documentCheck.status === "UNVERIFIED"
      ? "This document could not be confirmed as a receipt automatically. A reviewer will check it manually."
      : null;
  const warning = [stored.warning, unverifiedWarning].filter(Boolean).join(" ") || null;

  return NextResponse.json({
    receipt: {
      id: receipt.id,
      fileName: receipt.fileName,
      mimeType: receipt.mimeType,
      sizeBytes: receipt.sizeBytes,
      sha256: receipt.sha256,
      phash: receipt.phash,
      ocrStatus: receipt.ocrStatus,
      ocrError: receipt.ocrError,
      documentCheckStatus: receipt.documentCheckStatus,
      documentType: receipt.documentType,
    },
    documentCheck,
    fields: ocr.status === "PROCESSED" ? ocr.fields : null,
    ocrError: ocr.status === "PROCESSED" ? null : ocr.error,
    warning,
  });
}
