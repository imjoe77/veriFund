import os from "node:os";

import { parseRupeesToPaise } from "@/lib/money";

export type OcrFields = {
  vendorName?: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  amountPaise?: number;
  taxPaise?: number;
  confidence: number;
  engine: "tesseract";
  rawText?: string;
  notes?: string;
};

export type OcrOutcome =
  | { status: "PROCESSED"; fields: OcrFields; text: string }
  | { status: "SKIPPED" | "FAILED"; error: string; text?: string };

const NUMBER_PATTERN = /(?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d{1,2})?/g;

function cleanNumber(raw: string): string | null {
  const cleaned = raw.replace(/,/g, "");
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value <= 0) return null;
  return cleaned;
}

function toPaise(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  try {
    return parseRupeesToPaise(raw);
  } catch {
    return undefined;
  }
}

function extractAmount(lines: string[]): number | undefined {
  const priority = /(grand\s*total|total\s*amount|amount\s*(paid|due)|net\s*amount|balance\s*due|total)/i;
  const candidates: number[] = [];
  for (const line of lines) {
    if (!priority.test(line)) continue;
    const numbers = line.match(NUMBER_PATTERN) ?? [];
    for (const number of numbers) {
      const cleaned = cleanNumber(number.replace(/[₹$]/g, ""));
      if (!cleaned) continue;
      const paise = toPaise(cleaned);
      if (paise && paise > 0) candidates.push(paise);
    }
  }
  if (candidates.length > 0) return Math.max(...candidates);

  // Fallback: the largest currency-like number in the document.
  for (const line of lines) {
    if (!/[₹$]|\brs\.?\b/i.test(line)) continue;
    const numbers = line.match(NUMBER_PATTERN) ?? [];
    for (const number of numbers) {
      const paise = toPaise(cleanNumber(number));
      if (paise && paise > 0) candidates.push(paise);
    }
  }
  return candidates.length > 0 ? Math.max(...candidates) : undefined;
}

function extractVendor(lines: string[]): string | undefined {
  const excluded =
    /(invoice|tax|gst|total|amount|date|bill|receipt|cash|card|upi|thank|address|phone|email|www\.|http|gstin|cin)/i;
  for (const line of lines.slice(0, 10)) {
    const trimmed = line.replace(/[^A-Za-z0-9&.'()\-\s]/g, " ").replace(/\s+/g, " ").trim();
    if (trimmed.length < 3 || trimmed.length > 60) continue;
    if (!/[A-Za-z]{3}/.test(trimmed)) continue;
    if (excluded.test(trimmed)) continue;
    if (/^\d+$/.test(trimmed)) continue;
    return trimmed;
  }
  return undefined;
}

function extractInvoiceNumber(text: string): string | undefined {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const cleanToken = (token: string) => token.replace(/[.,;:]+$/, "");

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!/(invoice|bill|receipt)/i.test(line)) continue;
    if (/(tax invoice|thank)/i.test(line) && !/(number|no\.?|#)/i.test(line)) continue;

    const tokens = line.match(/[A-Z0-9][A-Z0-9\-\/]{2,}/gi) ?? [];
    const candidate = tokens.find(
      (token) => /\d/.test(token) && !/^(invoice|bill|receipt|number|no|date)$/i.test(token),
    );
    if (candidate) return cleanToken(candidate);

    // Label on one line, value on the next ("Invoice number" / "TV-CAT-777").
    if (/invoice\s*(no\.?|number|#|id)?/i.test(line)) {
      const nextLine = lines[index + 1] ?? "";
      const nextToken = nextLine.match(/[A-Z0-9][A-Z0-9\-\/]{2,}/i)?.[0];
      if (nextToken && /\d/.test(nextToken)) return cleanToken(nextToken);
    }
  }

  const fallback = text.match(/\b(?:INV|BILL|RCPT)[\-\/]?[A-Z0-9]*\d[A-Z0-9]*\b/i);
  return fallback ? fallback[0] : undefined;
}

function extractDate(text: string): string | undefined {
  const iso = text.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  const candidates: Array<{ day: number; month: number; year: number }> = [];
  if (iso) {
    candidates.push({ year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3]) });
  }

  const numeric = text.matchAll(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/g);
  for (const match of numeric) {
    let year = Number(match[3]);
    if (year < 100) year += 2000;
    candidates.push({ day: Number(match[1]), month: Number(match[2]), year });
  }

  const monthNames = [
    "jan",
    "feb",
    "mar",
    "apr",
    "may",
    "jun",
    "jul",
    "aug",
    "sep",
    "oct",
    "nov",
    "dec",
  ];
  const named = text.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})[a-z]*\s*,?\s*(20\d{2})\b/);
  if (named) {
    const monthIndex = monthNames.indexOf(named[2].slice(0, 3).toLowerCase());
    if (monthIndex >= 0) {
      candidates.push({ day: Number(named[1]), month: monthIndex + 1, year: Number(named[3]) });
    }
  }

  for (const candidate of candidates) {
    if (candidate.year < 2000 || candidate.year > 2100) continue;
    if (candidate.month < 1 || candidate.month > 12) continue;
    if (candidate.day < 1 || candidate.day > 31) continue;
    const date = new Date(Date.UTC(candidate.year, candidate.month - 1, candidate.day));
    if (date.getUTCMonth() + 1 !== candidate.month) continue;
    return date.toISOString().slice(0, 10);
  }
  return undefined;
}

function extractTax(lines: string[]): number | undefined {
  const taxLine = /(gst|tax|vat|cgst|sgst)/i;
  let total = 0;
  let found = false;
  for (const line of lines) {
    if (!taxLine.test(line)) continue;
    if (/gstin/i.test(line)) continue;
    // Remove percentages such as "18%" so they are never mistaken for amounts.
    const withoutPercentages = line.replace(/\d+(?:\.\d+)?\s*%/g, " ");
    const numbers = withoutPercentages.match(NUMBER_PATTERN) ?? [];
    for (const number of numbers) {
      const paise = toPaise(cleanNumber(number));
      if (paise && paise > 0) {
        total += paise;
        found = true;
        break;
      }
    }
  }
  return found ? total : undefined;
}

/** Extract fields from raw OCR text using transparent heuristics. */
export function parseReceiptText(text: string): OcrFields {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const vendorName = extractVendor(lines);
  const invoiceNumber = extractInvoiceNumber(text);
  const invoiceDate = extractDate(text);
  const amountPaise = extractAmount(lines);
  const taxPaise = extractTax(lines);

  let confidence = 0;
  if (vendorName) confidence += 0.25;
  if (invoiceNumber) confidence += 0.25;
  if (invoiceDate) confidence += 0.25;
  if (amountPaise) confidence += 0.25;

  return {
    vendorName,
    invoiceNumber,
    invoiceDate,
    amountPaise,
    taxPaise,
    confidence,
    engine: "tesseract",
    notes:
      confidence === 0
        ? "No structured fields could be read. Please enter the details manually."
        : "OCR output is a suggestion only. Verify every field before submitting.",
  };
}

type OcrWorker = {
  recognize: (input: Buffer) => Promise<{ data: { text: string } }>;
  terminate: () => Promise<unknown>;
};

const DEFAULT_OCR_TIMEOUT_MS = 20_000;
const MIN_OCR_TIMEOUT_MS = 5_000;
const MAX_OCR_TIMEOUT_MS = 55_000;

export function resolveOcrTimeoutMs(
  env: Record<string, string | undefined> = process.env,
): number {
  const parsed = Number(env.OCR_TIMEOUT_MS);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_OCR_TIMEOUT_MS;
  return Math.min(MAX_OCR_TIMEOUT_MS, Math.max(MIN_OCR_TIMEOUT_MS, Math.round(parsed)));
}

export async function extractReceiptData(buffer: Buffer, mimeType: string): Promise<OcrOutcome> {
  if (process.env.OCR_ENABLED === "false") {
    return { status: "SKIPPED", error: "OCR is disabled in this environment." };
  }
  if (mimeType === "application/pdf") {
    return {
      status: "SKIPPED",
      error:
        "PDF receipts are stored for review but OCR runs on images only. Attach a photo or enter the fields manually.",
    };
  }
  if (!mimeType.startsWith("image/")) {
    return { status: "SKIPPED", error: "Unsupported receipt format for OCR." };
  }

  const timeoutMs = resolveOcrTimeoutMs();
  const state: {
    worker: OcrWorker | null;
    workerPromise: Promise<OcrWorker> | null;
  } = { worker: null, workerPromise: null };
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () =>
          reject(
            new Error(
              `Receipt scanning timed out after ${Math.round(timeoutMs / 1000)} seconds`,
            ),
          ),
        timeoutMs,
      );
    });

    // Bound worker startup, language-data download, initialization and
    // recognition together. createWorker() can hang without rejecting if the
    // Tesseract worker fails to load its traineddata, so a per-call timeout on
    // recognize() alone is not enough to keep the upload route responsive.
    const scan = (async () => {
      const { createWorker } = await import("tesseract.js");
      const langPath = process.env.TESSDATA_PREFIX?.trim() || undefined;
      const workerPromise = createWorker(process.env.OCR_LANG || "eng", undefined, {
        // Serverless filesystems are read-only except the OS temp directory.
        cachePath: process.env.TESSERACT_CACHE_PATH?.trim() || os.tmpdir(),
        // TESSDATA_PREFIX points to a folder containing uncompressed <lang>.traineddata.
        ...(langPath ? { langPath, gzip: false } : {}),
      }) as unknown as Promise<OcrWorker>;
      state.workerPromise = workerPromise;
      const worker = await workerPromise;
      state.worker = worker;
      return worker.recognize(buffer);
    })();

    const recognition = await Promise.race([scan, timeout]);

    const text = recognition.data.text?.trim() ?? "";
    if (!text) {
      return { status: "FAILED", error: "No readable text was found on the receipt." };
    }
    return { status: "PROCESSED", fields: parseReceiptText(text), text };
  } catch (error) {
    const message = (error as Error).message;
    console.error("OCR failed:", message);
    if (/timed out/i.test(message)) {
      return {
        status: "FAILED",
        error: `${message}. Enter the details manually.`,
      };
    }
    return {
      status: "FAILED",
      error: `Receipt scanning is unavailable right now (${message}). Enter the details manually.`,
    };
  } finally {
    if (timer) clearTimeout(timer);
    if (state.worker) {
      await state.worker.terminate().catch(() => undefined);
    } else if (state.workerPromise) {
      // If worker creation finished after the timeout, terminate it so the
      // thread does not keep running in the background.
      void state.workerPromise
        .then((lateWorker) => lateWorker.terminate())
        .catch(() => undefined);
    }
  }
}
