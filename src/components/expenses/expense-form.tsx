"use client";

import { useActionState, useEffect, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, CheckCircle2, FileText, ImagePlus, Loader2, ShieldAlert, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { SubmitButton } from "@/components/ui/action-form";
import { Alert } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/actions/types";
import { paiseToRupeeString } from "@/lib/money";
import { pluralize } from "@/lib/utils";

type EventOption = {
  id: string;
  name: string;
  status: string;
  categories: Array<{ id: string; name: string; allocatedPaise: number }>;
};

type ReceiptSummary = {
  id: string;
  fileName: string;
  ocrStatus: string;
  documentCheckStatus?: "VERIFIED" | "REJECTED" | "UNVERIFIED";
  documentType?: string | null;
};

type OcrFieldPayload = {
  vendorName?: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  amountPaise?: number;
  taxPaise?: number;
  confidence?: number;
  notes?: string;
};

type DocumentCheckPayload = {
  status: "VERIFIED" | "REJECTED" | "UNVERIFIED";
  documentLabel: string;
  confidence: number;
  reason: string;
  provider: string;
};

type RejectionNotice = { fileName: string; label: string; reason: string };

export function ExpenseForm({
  action,
  events,
  initialEventId,
  initial,
  submitLabel = "Submit expense",
  mode = "create",
}: {
  action: (formData: FormData) => Promise<ActionResult>;
  events: EventOption[];
  initialEventId?: string;
  initial?: {
    id: string;
    eventId: string;
    categoryId: string;
    vendorName: string;
    description: string;
    amountPaise: number;
    taxPaise: number;
    transactionDate: string;
    invoiceNumber?: string | null;
    receipts?: ReceiptSummary[];
  };
  submitLabel?: string;
  mode?: "create" | "edit";
}) {
  const router = useRouter();
  const [state, formAction] = useActionState<ActionResult | null, FormData>(
    async (_previous, formData) => action(formData),
    null,
  );

  const [eventId, setEventId] = useState(initial?.eventId ?? initialEventId ?? events[0]?.id ?? "");
  const selectedEvent = events.find((event) => event.id === eventId);
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? selectedEvent?.categories[0]?.id ?? "");
  const [vendorName, setVendorName] = useState(initial?.vendorName ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [amount, setAmount] = useState(initial ? paiseToRupeeString(initial.amountPaise) : "");
  const [taxAmount, setTaxAmount] = useState(initial && initial.taxPaise > 0 ? paiseToRupeeString(initial.taxPaise) : "");
  const [transactionDate, setTransactionDate] = useState(
    initial?.transactionDate ?? new Date().toISOString().slice(0, 10),
  );
  const [invoiceNumber, setInvoiceNumber] = useState(initial?.invoiceNumber ?? "");
  const [receipts, setReceipts] = useState<ReceiptSummary[]>(initial?.receipts ?? []);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [rejection, setRejection] = useState<RejectionNotice | null>(null);
  const [ocrNote, setOcrNote] = useState<string | null>(null);

  useEffect(() => {
    if (!state) return;
    if (state.ok) {
      if (state.message) toast.success(state.message);
      if (state.redirectTo) router.push(state.redirectTo);
      else router.refresh();
    } else {
      toast.error(state.message ?? "The expense could not be saved.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  function handleEventChange(nextEventId: string) {
    setEventId(nextEventId);
    const next = events.find((event) => event.id === nextEventId);
    if (!next?.categories.some((category) => category.id === categoryId)) {
      setCategoryId(next?.categories[0]?.id ?? "");
    }
    setReceipts([]);
    setOcrNote(null);
    setRejection(null);
    setUploadError(null);
  }

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) return;
    if (!eventId) {
      setUploadError("Select the event first so the receipt can be scoped correctly.");
      return;
    }
    if (receipts.length + files.length > 5) {
      setUploadError("You can attach up to 5 receipts to one expense.");
      return;
    }

    setUploading(true);
    setUploadError(null);
    setRejection(null);
    setOcrNote(null);

    for (const file of files) {
      try {
        const body = new FormData();
        body.append("eventId", eventId);
        body.append("file", file);
        const response = await fetch("/api/receipts/upload", { method: "POST", body });
        const rawBody = await response.text();
        let json: {
          code?: string;
          error?: string;
          receipt?: ReceiptSummary;
          documentCheck?: DocumentCheckPayload;
          fields?: OcrFieldPayload | null;
          ocrError?: string | null;
          warning?: string | null;
        } = {};
        try {
          if (rawBody) json = JSON.parse(rawBody);
        } catch {
          // Platform-level errors (for example a Vercel 504 timeout page) are
          // not JSON; fall back to a status-based message below.
          json = {};
        }
        if (response.status === 422 && json.code === "NOT_A_RECEIPT") {
          setRejection({
            fileName: file.name,
            label: json.documentCheck?.documentLabel ?? "another document",
            reason: json.documentCheck?.reason ?? json.error ?? "This file is not a receipt.",
          });
          continue;
        }
        if (!response.ok || !json.receipt) {
          const fallback =
            response.status === 504 || response.status === 502
              ? "The server took too long to read this receipt. Please try again or enter the details manually."
              : response.status === 413
                ? "This receipt is too large. Upload an image or PDF under 4 MB."
                : "The receipt could not be uploaded.";
          setUploadError(json.error ?? fallback);
          continue;
        }
        setReceipts((previous) => [...previous, json.receipt!]);

        if (json.warning) setUploadError(json.warning);
        if (json.fields) {
          const fields = json.fields;
          if (fields.vendorName && !vendorName) setVendorName(fields.vendorName);
          if (fields.invoiceNumber && !invoiceNumber) setInvoiceNumber(fields.invoiceNumber);
          if (fields.invoiceDate) setTransactionDate(fields.invoiceDate);
          if (fields.amountPaise && !amount) setAmount(paiseToRupeeString(fields.amountPaise));
          if (fields.taxPaise && !taxAmount) setTaxAmount(paiseToRupeeString(fields.taxPaise));
          setOcrNote(
            `Receipt scanned (${Math.round((fields.confidence ?? 0) * 100)}% field confidence). Every extracted value is a suggestion — check it against the receipt before submitting.`,
          );
        } else if (json.ocrError) {
          setOcrNote(`Receipt stored. ${json.ocrError}`);
        }
      } catch {
        setUploadError("The upload failed. Check your connection and try again.");
      }
    }

    setUploading(false);
  }

  function removeReceipt(id: string) {
    setReceipts((previous) => previous.filter((receipt) => receipt.id !== id));
  }

  const noCategories = selectedEvent && selectedEvent.categories.length === 0;

  return (
    <form action={formAction} className="space-y-5">
      {initial ? <input type="hidden" name="expenseId" value={initial.id} /> : null}
      <input type="hidden" name="receiptIds" value={JSON.stringify(receipts.map((receipt) => receipt.id))} />

      {state && !state.ok ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800">
          <p className="font-medium">{state.message ?? "Please fix the highlighted fields."}</p>
          {state.fieldErrors && Object.keys(state.fieldErrors).length > 0 ? (
            <ul className="mt-1 list-inside list-disc text-red-700">
              {Object.entries(state.fieldErrors).map(([field, message]) => (
                <li key={field}>{message}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="eventId">Event</Label>
          <Select
            id="eventId"
            name="eventId"
            value={eventId}
            onChange={(event) => handleEventChange(event.target.value)}
            required
            disabled={mode === "edit"}
          >
            {events.map((event) => (
              <option key={event.id} value={event.id}>
                {event.name}
              </option>
            ))}
          </Select>
          {mode === "edit" ? <p className="text-[11.5px] text-muted-foreground">The event cannot be changed after submission.</p> : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="categoryId">Budget category</Label>
          <Select
            id="categoryId"
            name="categoryId"
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
            required
            disabled={noCategories}
          >
            {selectedEvent?.categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </Select>
          {noCategories ? (
            <p className="text-[11.5px] text-amber-700">
              This event has no budget categories yet.{" "}
              <Link href={`/events/${eventId}/budget`} className="font-medium underline">
                Allocate the budget first
              </Link>
              .
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="transactionDate">Transaction date</Label>
          <Input
            id="transactionDate"
            name="transactionDate"
            type="date"
            value={transactionDate}
            onChange={(event) => setTransactionDate(event.target.value)}
            required
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="vendorName">Vendor / payee</Label>
          <Input
            id="vendorName"
            name="vendorName"
            value={vendorName}
            onChange={(event) => setVendorName(event.target.value)}
            placeholder="e.g. Shree Decorators"
            required
            maxLength={120}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="invoiceNumber">Invoice number</Label>
          <Input
            id="invoiceNumber"
            name="invoiceNumber"
            value={invoiceNumber}
            onChange={(event) => setInvoiceNumber(event.target.value)}
            placeholder="Optional, e.g. INV-2026-018"
            maxLength={60}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="amount">Amount (₹)</Label>
          <Input
            id="amount"
            name="amount"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="0.00"
            inputMode="decimal"
            required
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="taxAmount">GST / tax included (₹)</Label>
          <Input
            id="taxAmount"
            name="taxAmount"
            value={taxAmount}
            onChange={(event) => setTaxAmount(event.target.value)}
            placeholder="0.00"
            inputMode="decimal"
          />
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="description">Description</Label>
          <Textarea
            id="description"
            name="description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="What was purchased and why it was needed for this event."
            rows={3}
            required
            maxLength={1000}
          />
        </div>
      </div>

      <div className="rounded-xl border border-dashed bg-muted/20 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-[13px] font-semibold">
              <ShieldCheck className="h-4 w-4 text-primary" /> Receipt & OCR
            </p>
            <p className="mt-1 max-w-lg text-[12px] leading-relaxed text-muted-foreground">
              Every upload is first checked to confirm it is genuinely a receipt, invoice or payment
              proof — unrelated documents are rejected before storage. VeriFund then hashes the file,
              runs duplicate detection and can read vendor, date, invoice and amount to prefill the form.
            </p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border bg-white px-3 py-1.5 text-[12.5px] font-medium shadow-sm hover:bg-muted/60">
            {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
            {uploading ? "Verifying…" : "Upload receipt"}
            <input
              type="file"
              className="sr-only"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              multiple
              disabled={uploading || !eventId}
              onChange={handleFiles}
            />
          </label>
        </div>

        {rejection ? (
          <div className="mt-3">
            <Alert variant="danger" title="Upload rejected — not a receipt">
              <span className="font-medium">{rejection.fileName}</span> was identified as{" "}
              <span className="font-medium">{rejection.label.toLowerCase()}</span>, so it was not stored.
              {" "}
              {rejection.reason}
            </Alert>
          </div>
        ) : null}
        {uploadError ? (
          <div className="mt-3">
            <Alert variant="warning" title="Receipt notice">
              {uploadError}
            </Alert>
          </div>
        ) : null}
        {ocrNote ? (
          <div className="mt-3">
            <Alert variant="info" title="Scanned receipt">
              {ocrNote}
            </Alert>
          </div>
        ) : null}

        {receipts.length > 0 ? (
          <ul className="mt-3 space-y-2">
            {receipts.map((receipt) => (
              <li
                key={receipt.id}
                className="flex items-center gap-2 rounded-lg border bg-white px-3 py-2 text-[12.5px]"
              >
                <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{receipt.fileName}</span>
                {receipt.documentCheckStatus === "VERIFIED" ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                    <ShieldCheck className="h-3 w-3" /> Receipt verified
                  </span>
                ) : receipt.documentCheckStatus === "UNVERIFIED" ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                    <ShieldAlert className="h-3 w-3" /> Manual check
                  </span>
                ) : null}
                {receipt.ocrStatus === "PROCESSED" ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                    <Sparkles className="h-3 w-3" /> Fields read
                  </span>
                ) : (
                  <span className="text-[11px] text-muted-foreground">{receipt.ocrStatus.toLowerCase()}</span>
                )}
                <button
                  type="button"
                  onClick={() => removeReceipt(receipt.id)}
                  className="rounded p-1 text-muted-foreground hover:bg-red-50 hover:text-red-700"
                  aria-label={`Remove ${receipt.fileName}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
            <AlertCircle className="h-3.5 w-3.5" /> No receipt attached yet. Claims without a receipt are flagged for review, not blocked.
          </p>
        )}
        {receipts.length > 0 ? (
          <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" /> {pluralize(receipts.length, "receipt")} attached and hashed on upload.
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <p className="text-[11.5px] text-muted-foreground">
          Submitting records an immutable claim and runs the integrity engine. Approval is a separate administrator step.
        </p>
        <SubmitButton pendingLabel="Saving expense…">{submitLabel}</SubmitButton>
      </div>
    </form>
  );
}
