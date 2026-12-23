/**
 * Receipt document gate.
 *
 * Before a file is accepted as an expense receipt it is classified by a
 * vision model (Gemini, OpenAI or OpenRouter) or, when no key is configured, by
 * transparent local heuristics over the OCR text. Anything that is clearly
 * not a receipt / invoice / payment proof is rejected before it is stored.
 *
 * This module intentionally avoids importing `server-only` so the pure
 * helpers can be unit tested. It must never be imported from client code.
 */

export type DocumentCheckStatus = "VERIFIED" | "REJECTED" | "UNVERIFIED";
export type DocumentCheckProvider = "gemini" | "openai" | "openrouter" | "heuristic" | "none";

export type DocumentVerdict = {
  status: DocumentCheckStatus;
  isReceipt: boolean | null;
  documentType: string;
  documentLabel: string;
  confidence: number;
  reason: string;
  signals: string[];
  provider: DocumentCheckProvider;
  model: string | null;
  checkedAt: string;
  latencyMs: number;
};

export type RawDocumentVerdict = {
  isReceipt: boolean;
  documentType: string;
  documentLabel: string;
  confidence: number;
  reason: string;
  signals: string[];
};

export type DocumentCheckConfig = {
  provider: DocumentCheckProvider;
  apiKey: string | null;
  model: string | null;
  timeoutMs: number;
  rejectThreshold: number;
  failClosed: boolean;
  reason?: string;
};

export type DocumentCheckInput = {
  buffer: Buffer;
  mimeType: string;
  fileName?: string;
  ocrText?: string | null;
};

const DEFAULT_MODELS: Record<"gemini" | "openai" | "openrouter", string> = {
  gemini: "gemini-2.5-flash",
  openai: "gpt-4o-mini",
  // Free vision model on OpenRouter (image input, JSON-friendly). Override with OPENROUTER_MODEL.
  openrouter: "google/gemma-4-31b-it:free",
};

// Free OpenRouter endpoints that accept image input, tried in order when the
// primary free model is rate-limited (429) or its upstream is unavailable (5xx).
// `openrouter/free` is OpenRouter's own auto-router across available free models.
const OPENROUTER_FREE_FALLBACK_MODELS = [
  "google/gemma-4-31b-it:free",
  "google/gemma-4-26b-a4b-it:free",
  "nvidia/nemotron-3.5-super-vl:free",
  "particle-ai/particle-1:free",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  "openrouter/free",
];

/**
 * Ordered OpenRouter models to try for one document check. The configured model
 * always goes first. When it is a free model, the other free vision endpoints
 * are appended so a shared-pool 429/503 on one model does not disable the gate.
 * Set OPENROUTER_FALLBACK=false to disable, or OPENROUTER_FALLBACK_MODELS as a
 * comma-separated list to add more.
 */
export function openRouterModelCandidates(
  primary: string | null | undefined,
  env: Record<string, string | undefined> = process.env,
): string[] {
  const first = primary?.trim() || DEFAULT_MODELS.openrouter;
  const candidates = [first];
  if (env.OPENROUTER_FALLBACK?.trim().toLowerCase() === "false") return candidates;
  const isFreePrimary = first.endsWith(":free") || first === "openrouter/free";
  const explicit = (env.OPENROUTER_FALLBACK_MODELS || "")
    .split(",")
    .map((model) => model.trim())
    .filter(Boolean);
  const extras = [...(isFreePrimary ? OPENROUTER_FREE_FALLBACK_MODELS : []), ...explicit];
  for (const model of extras) {
    if (!candidates.includes(model)) candidates.push(model);
  }
  return candidates;
}

const PROVIDER_LABELS: Record<DocumentCheckProvider, string> = {
  gemini: "Gemini vision",
  openai: "OpenAI vision",
  openrouter: "OpenRouter vision",
  heuristic: "Local heuristics",
  none: "Disabled",
};

export function documentCheckProviderLabel(provider: DocumentCheckProvider): string {
  return PROVIDER_LABELS[provider] ?? provider;
}

const DOCUMENT_CHECK_PROMPT = `You are VeriFund's receipt gatekeeper. VeriFund only accepts real expense receipts and proof-of-payment documents. Examine the attached file carefully and decide whether it is a receipt-type financial document (isReceipt=true) or some other document (isReceipt=false).

ACCEPT as isReceipt=true: vendor receipts, cash receipts, tax/GST invoices, bills, cash memos, expense vouchers, and payment confirmations (UPI, card or bank transfer receipts) that show a merchant/payee, an amount and usually a date. A document titled "Invoice" or "Bill" from a vendor that itemises goods or services and a total is acceptable.

REJECT as isReceipt=false: resumes/CVs, identity or proof documents (Aadhaar, PAN, passport, driving licence, student/employee ID, voter ID), academic records (marksheets, transcripts, grade cards, certificates, admit cards), admission/offer/appointment letters, quotations, estimates, proforma invoices, purchase orders, contracts/agreements, bank statements/passbooks, cancelled cheques, chat screenshots, selfies, personal photos, memes, blank or illegible pages, or any document that is not evidence of a financial transaction.

Be strict: if the document is not clearly a receipt, invoice or payment proof, return isReceipt=false. If it is a receipt, list only evidence you can actually see (vendor name, invoice/receipt number, total amount, date, GSTIN). Do not invent details.

Return only JSON matching this shape:
{"isReceipt": boolean, "documentType": "short_snake_case_label", "documentLabel": "Short human label", "confidence": number between 0 and 1, "reason": "one concise sentence", "signals": ["up to 5 short strings of visible evidence"]}

Useful documentType values: tax_invoice, cash_receipt, payment_confirmation, expense_bill, resume, marksheet, id_card, certificate, letter, quotation, bank_statement, contract, photo, unknown.`;

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

function readNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Resolve the active document-check strategy.
 *
 * RECEIPT_AI_PROVIDER:
 *   auto (default) -> Gemini if GEMINI_API_KEY, else OpenAI if OPENAI_API_KEY,
 *                     else OpenRouter if OPENROUTER_API_KEY, else local heuristics
 *   gemini | openai | openrouter -> that provider when its key is present,
 *                     otherwise heuristics
 *   heuristic       -> never call a network model
 *   none            -> skip the gate and mark uploads UNVERIFIED
 */
export function resolveDocumentCheckConfig(
  env: Record<string, string | undefined> = process.env,
): DocumentCheckConfig {
  const timeoutMs = clamp(readNumber(env.RECEIPT_AI_TIMEOUT_MS, 20_000), 3_000, 45_000);
  const rejectThreshold = clamp(readNumber(env.RECEIPT_AI_REJECT_CONFIDENCE, 0.55), 0, 1);
  const failClosed = env.RECEIPT_AI_FAIL_CLOSED === "true";
  const requested = (env.RECEIPT_AI_PROVIDER || "auto").trim().toLowerCase();
  const geminiKey = env.GEMINI_API_KEY?.trim();
  const openaiKey = env.OPENAI_API_KEY?.trim();
  const openrouterKey = env.OPENROUTER_API_KEY?.trim();
  const modelOverride = env.RECEIPT_AI_MODEL?.trim() || null;
  const openrouterModel = env.OPENROUTER_MODEL?.trim() || modelOverride || DEFAULT_MODELS.openrouter;

  if (env.RECEIPT_AI_ENABLED === "false" || requested === "none") {
    return {
      provider: "none",
      apiKey: null,
      model: null,
      timeoutMs,
      rejectThreshold,
      failClosed,
      reason: "AI document verification is disabled.",
    };
  }

  if (requested === "heuristic") {
    return {
      provider: "heuristic",
      apiKey: null,
      model: null,
      timeoutMs,
      rejectThreshold,
      failClosed,
      reason: "Local heuristic document check is enabled.",
    };
  }

  if (requested === "gemini") {
    return geminiKey
      ? { provider: "gemini", apiKey: geminiKey, model: modelOverride || DEFAULT_MODELS.gemini, timeoutMs, rejectThreshold, failClosed }
      : { provider: "heuristic", apiKey: null, model: null, timeoutMs, rejectThreshold, failClosed, reason: "GEMINI_API_KEY is not set; using local heuristics." };
  }

  if (requested === "openai") {
    return openaiKey
      ? { provider: "openai", apiKey: openaiKey, model: modelOverride || DEFAULT_MODELS.openai, timeoutMs, rejectThreshold, failClosed }
      : { provider: "heuristic", apiKey: null, model: null, timeoutMs, rejectThreshold, failClosed, reason: "OPENAI_API_KEY is not set; using local heuristics." };
  }

  if (requested === "openrouter") {
    return openrouterKey
      ? { provider: "openrouter", apiKey: openrouterKey, model: openrouterModel, timeoutMs, rejectThreshold, failClosed }
      : { provider: "heuristic", apiKey: null, model: null, timeoutMs, rejectThreshold, failClosed, reason: "OPENROUTER_API_KEY is not set; using local heuristics." };
  }

  if (geminiKey) {
    return { provider: "gemini", apiKey: geminiKey, model: modelOverride || DEFAULT_MODELS.gemini, timeoutMs, rejectThreshold, failClosed };
  }
  if (openaiKey) {
    return { provider: "openai", apiKey: openaiKey, model: modelOverride || DEFAULT_MODELS.openai, timeoutMs, rejectThreshold, failClosed };
  }
  if (openrouterKey) {
    return { provider: "openrouter", apiKey: openrouterKey, model: openrouterModel, timeoutMs, rejectThreshold, failClosed };
  }
  return {
    provider: "heuristic",
    apiKey: null,
    model: null,
    timeoutMs,
    rejectThreshold,
    failClosed,
    reason: "No AI provider key is configured; using local heuristics.",
  };
}

// ---------------------------------------------------------------------------
// Heuristic fallback (no network)
// ---------------------------------------------------------------------------

type NonReceiptRule = { type: string; label: string; regex: RegExp };
type ReceiptRule = { type: string; label: string; regex: RegExp };

const STRONG_NON_RECEIPT_RULES: NonReceiptRule[] = [
  {
    type: "resume",
    label: "Resume / CV",
    regex: /\b(curriculum\s+vitae|resume|work\s+experience|professional\s+experience|education\s*:|academic\s+qualifications?|technical\s+skills|references\s*:)\b/i,
  },
  {
    type: "id_card",
    label: "Identity document",
    regex: /\b(aadhaar|aadhar|pan\s+card|permanent\s+account\s+number|passport|driving\s+licen[cs]e|voter\s+id|ration\s+card|student\s+id|employee\s+id)\b/i,
  },
  {
    type: "marksheet",
    label: "Academic marksheet / transcript",
    regex: /\b(marksheet|mark\s*sheet|marks\s*card|statement\s+of\s+marks|transcript|grade\s+card|semester|roll\s*(no|number)|examination\s+result|board\s+of\s+(secondary|higher|examinations))\b/i,
  },
  {
    type: "certificate",
    label: "Certificate",
    regex: /\b(certificate\s+of|degree\s+certificate|provisional\s+certificate|bonafide|participation\s+certificate|merit\s+certificate)\b/i,
  },
  {
    type: "admit_card",
    label: "Admit card / hall ticket",
    regex: /\b(admit\s+card|hall\s+ticket|exam\s+admit)\b/i,
  },
  {
    type: "letter",
    label: "Letter",
    regex: /\b(offer\s+letter|admission\s+letter|appointment\s+letter|joining\s+letter|recommendation\s+letter|bonafide\s+letter)\b/i,
  },
  {
    type: "quotation",
    label: "Quotation / estimate / proforma",
    regex: /\b(quotation|quote\s+no|estimate|proforma\s+invoice|purchase\s+order|p\.?o\.?\s*(no|number))\b/i,
  },
  {
    type: "bank_statement",
    label: "Bank statement",
    regex: /\b(bank\s+statement|account\s+statement|statement\s+of\s+account|passbook)\b/i,
  },
  {
    type: "contract",
    label: "Contract / agreement",
    regex: /\b(service\s+agreement|rental\s+agreement|contract\s+agreement|memorandum\s+of\s+understanding)\b/i,
  },
];

const RECEIPT_RULES: ReceiptRule[] = [
  { type: "tax_invoice", label: "Tax invoice", regex: /\b(tax\s+invoice|gst\s+invoice|invoice)\b/i },
  { type: "cash_receipt", label: "Bill / cash memo", regex: /\b(bill|cash\s+memo|invoice\s+no|bill\s+no)\b/i },
  { type: "cash_receipt", label: "Receipt", regex: /\b(receipt|payment\s+receipt|acknowledgement)\b/i },
  { type: "payment_confirmation", label: "Paid", regex: /\b(paid|payment\s+received|amount\s+paid|received\s+with\s+thanks)\b/i },
  { type: "expense_bill", label: "Total", regex: /\b(grand\s+total|total\s+amount|net\s+amount|balance\s+due|subtotal|total)\b/i },
  { type: "tax_invoice", label: "GST / tax", regex: /\b(gstin|gst|cgst|sgst|igst|hsn|sac)\b/i },
  { type: "payment_confirmation", label: "Payment method", regex: /\b(upi|neft|imps|rtgs|transaction\s+id|utr|payment\s+mode)\b/i },
  { type: "expense_bill", label: "Vendor / merchant", regex: /\b(vendor|merchant|seller|billed\s+by|sold\s+by)\b/i },
];

export type HeuristicDocumentResult = {
  isReceipt: boolean | null;
  documentType: string;
  documentLabel: string;
  confidence: number;
  reason: string;
  signals: string[];
};

export function heuristicDocumentCheck(ocrText: string | null | undefined): HeuristicDocumentResult {
  const text = (ocrText ?? "").replace(/\s+/g, " ").trim();
  if (text.length < 8) {
    return {
      isReceipt: null,
      documentType: "unknown",
      documentLabel: "Unrecognised document",
      confidence: 0,
      reason: "There was not enough readable text to verify this document automatically.",
      signals: [],
    };
  }

  const nonReceiptMatches = STRONG_NON_RECEIPT_RULES.filter((rule) => rule.regex.test(text));
  const receiptMatches = RECEIPT_RULES.filter((rule) => rule.regex.test(text));

  if (nonReceiptMatches.length > 0) {
    const primary = nonReceiptMatches[0];
    return {
      isReceipt: false,
      documentType: primary.type,
      documentLabel: primary.label,
      confidence: 0.85,
      reason: `The scanned text matches ${nonReceiptMatches.map((rule) => rule.label.toLowerCase()).join(", ")} rather than a receipt or invoice.`,
      signals: nonReceiptMatches.map((rule) => rule.label).slice(0, 5),
    };
  }

  if (receiptMatches.length >= 2) {
    const types = new Set(receiptMatches.map((rule) => rule.type));
    const documentType = types.has("tax_invoice") ? "tax_invoice" : types.has("payment_confirmation") ? "payment_confirmation" : "cash_receipt";
    const documentLabel =
      documentType === "tax_invoice" ? "Tax invoice" : documentType === "payment_confirmation" ? "Payment confirmation" : "Cash receipt";
    const confidence = clamp(0.55 + receiptMatches.length * 0.06, 0.55, 0.9);
    return {
      isReceipt: true,
      documentType,
      documentLabel,
      confidence,
      reason: `The scanned text contains receipt signals: ${receiptMatches.map((rule) => rule.label.toLowerCase()).join(", ")}.`,
      signals: Array.from(new Set(receiptMatches.map((rule) => rule.label))).slice(0, 5),
    };
  }

  return {
    isReceipt: null,
    documentType: "unknown",
    documentLabel: "Unrecognised document",
    confidence: 0,
    reason: "The scanned text does not contain enough receipt signals to verify it automatically.",
    signals: receiptMatches.map((rule) => rule.label).slice(0, 5),
  };
}

// ---------------------------------------------------------------------------
// AI response parsing
// ---------------------------------------------------------------------------

function parseJsonObject(input: string): unknown {
  const trimmed = input.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("The AI response did not contain a JSON object.");
  }
  return JSON.parse(trimmed.slice(start, end + 1));
}

function sanitizeType(value: unknown): string {
  const text = String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return text || "unknown";
}

function humanizeType(type: string): string {
  return type
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/** Parse and validate the model's JSON response. Exported for unit tests. */
export function parseDocumentVerdict(input: string | unknown): RawDocumentVerdict {
  const parsed = typeof input === "string" ? parseJsonObject(input) : input;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("The AI response was not a JSON object.");
  }
  const record = parsed as Record<string, unknown>;
  if (typeof record.isReceipt !== "boolean") {
    throw new Error("The AI response did not include a boolean isReceipt.");
  }

  const documentType = sanitizeType(record.documentType);
  const label = typeof record.documentLabel === "string" ? record.documentLabel.trim().slice(0, 80) : "";
  const confidenceValue = Number(record.confidence);
  const confidence = Number.isFinite(confidenceValue) ? clamp(confidenceValue, 0, 1) : 0.5;
  const reason = typeof record.reason === "string" && record.reason.trim() ? record.reason.trim().slice(0, 500) : record.isReceipt ? "The document appears to be a receipt." : "The document does not appear to be a receipt.";
  const signals = Array.isArray(record.signals)
    ? record.signals
        .map((signal) => String(signal).trim())
        .filter(Boolean)
        .slice(0, 5)
        .map((signal) => signal.slice(0, 120))
    : [];

  return {
    isReceipt: record.isReceipt,
    documentType,
    documentLabel: label || humanizeType(documentType),
    confidence,
    reason,
    signals,
  };
}

export function decideDocumentStatus(
  verdict: Pick<RawDocumentVerdict, "isReceipt" | "confidence">,
  rejectThreshold: number,
): DocumentCheckStatus {
  if (verdict.isReceipt) return "VERIFIED";
  return verdict.confidence >= rejectThreshold ? "REJECTED" : "UNVERIFIED";
}

function buildVerdict(
  raw: RawDocumentVerdict,
  config: DocumentCheckConfig,
  provider: DocumentCheckProvider,
  model: string | null,
  latencyMs: number,
): DocumentVerdict {
  return {
    status: decideDocumentStatus(raw, config.rejectThreshold),
    isReceipt: raw.isReceipt,
    documentType: raw.documentType,
    documentLabel: raw.documentLabel,
    confidence: raw.confidence,
    reason: raw.reason,
    signals: raw.signals,
    provider,
    model,
    checkedAt: new Date().toISOString(),
    latencyMs,
  };
}

function heuristicVerdict(ocrText: string | null | undefined, config: DocumentCheckConfig, prefix?: string): DocumentVerdict {
  const heuristic = heuristicDocumentCheck(ocrText);
  const reason = prefix ? `${prefix} ${heuristic.reason}` : heuristic.reason;
  if (heuristic.isReceipt === null) {
    return {
      status: "UNVERIFIED",
      isReceipt: null,
      documentType: heuristic.documentType,
      documentLabel: heuristic.documentLabel,
      confidence: heuristic.confidence,
      reason,
      signals: heuristic.signals,
      provider: "heuristic",
      model: null,
      checkedAt: new Date().toISOString(),
      latencyMs: 0,
    };
  }
  const raw: RawDocumentVerdict = {
    isReceipt: heuristic.isReceipt,
    documentType: heuristic.documentType,
    documentLabel: heuristic.documentLabel,
    confidence: heuristic.confidence,
    reason,
    signals: heuristic.signals,
  };
  return buildVerdict(raw, config, "heuristic", null, 0);
}

// ---------------------------------------------------------------------------
// Provider calls
// ---------------------------------------------------------------------------

function safeErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/key=[^&\s]+/gi, "key=***").slice(0, 300);
}

type GeminiPayload = {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  promptFeedback?: { blockReason?: string };
};

async function checkWithGemini(config: DocumentCheckConfig, input: DocumentCheckInput): Promise<RawDocumentVerdict> {
  const base64 = input.buffer.toString("base64");
  const fileName = input.fileName ? `The uploaded file is named "${input.fileName}". ` : "";
  const body = {
    contents: [
      {
        role: "user",
        parts: [
          { text: `${DOCUMENT_CHECK_PROMPT}\n\n${fileName}Treat the file content as authoritative; file names can be misleading.` },
          { inlineData: { mimeType: input.mimeType, data: base64 } },
        ],
      },
    ],
    generationConfig: {
      temperature: 0,
      maxOutputTokens: 700,
      responseMimeType: "application/json",
    },
  };

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.model || DEFAULT_MODELS.gemini)}:generateContent?key=${encodeURIComponent(config.apiKey || "")}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.timeoutMs),
    },
  );

  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 240);
    throw new Error(`Gemini API returned ${response.status}${detail ? `: ${detail}` : ""}`);
  }

  const json = (await response.json()) as GeminiPayload;
  const text = json.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
  if (!text.trim()) {
    throw new Error(json.promptFeedback?.blockReason ? `Gemini blocked the request (${json.promptFeedback.blockReason}).` : "Gemini returned an empty response.");
  }
  return parseDocumentVerdict(text);
}

type OpenAiPayload = {
  choices?: Array<{ message?: { content?: string } }>;
  error?: { message?: string };
};

async function checkWithOpenAi(config: DocumentCheckConfig, input: DocumentCheckInput): Promise<RawDocumentVerdict> {
  if (input.mimeType === "application/pdf") {
    throw new Error("OpenAI vision cannot read PDF files; use an image or configure Gemini.");
  }

  const fileName = input.fileName ? `The uploaded file is named "${input.fileName}". ` : "";
  const body = {
    model: config.model || DEFAULT_MODELS.openai,
    temperature: 0,
    max_tokens: 700,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: "You are a strict receipt gatekeeper. Reply with valid JSON only." },
      {
        role: "user",
        content: [
          { type: "text", text: `${DOCUMENT_CHECK_PROMPT}\n\n${fileName}Treat the file content as authoritative; file names can be misleading.` },
          { type: "image_url", image_url: { url: `data:${input.mimeType};base64,${input.buffer.toString("base64")}`, detail: "high" } },
        ],
      },
    ],
  };

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey || ""}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(config.timeoutMs),
  });

  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 240);
    throw new Error(`OpenAI API returned ${response.status}${detail ? `: ${detail}` : ""}`);
  }

  const json = (await response.json()) as OpenAiPayload;
  const text = json.choices?.[0]?.message?.content ?? "";
  if (!text.trim()) {
    throw new Error(json.error?.message || "OpenAI returned an empty response.");
  }
  return parseDocumentVerdict(text);
}

type OpenRouterPayload = {
  choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> | null } }>;
  error?: { message?: string; code?: number | string };
};

class OpenRouterHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "OpenRouterHttpError";
    this.status = status;
  }
}

/** Auth/validation errors will not be fixed by trying another model. */
function isRetryableOpenRouterError(error: unknown): boolean {
  if (error instanceof OpenRouterHttpError) {
    return ![400, 401, 403, 404].includes(error.status);
  }
  // Network errors, timeouts and unparseable replies may succeed on another model.
  return true;
}

const OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";

/**
 * OpenRouter exposes an OpenAI-compatible chat API in front of many models,
 * including free vision models such as google/gemma-4-31b-it:free.
 * Free endpoints do not reliably support `response_format`, so the prompt asks
 * for raw JSON and the response parser extracts it.
 */
async function checkWithOpenRouter(
  config: DocumentCheckConfig,
  input: DocumentCheckInput,
  model: string = config.model || DEFAULT_MODELS.openrouter,
): Promise<RawDocumentVerdict> {
  const fileName = input.fileName ? `The uploaded file is named "${input.fileName}". ` : "";
  const body = {
    model,
    temperature: 0,
    max_tokens: 800,
    messages: [
      { role: "system", content: "You are a strict receipt gatekeeper. Reply with valid JSON only." },
      {
        role: "user",
        content: [
          { type: "text", text: `${DOCUMENT_CHECK_PROMPT}\n\n${fileName}Treat the file content as authoritative; file names can be misleading.` },
          { type: "image_url", image_url: { url: `data:${input.mimeType};base64,${input.buffer.toString("base64")}` } },
        ],
      },
    ],
  };

  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000";
  const response = await fetch(OPENROUTER_CHAT_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey || ""}`,
      "HTTP-Referer": appUrl,
      "X-Title": "VeriFund",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(config.timeoutMs),
  });

  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 240);
    throw new OpenRouterHttpError(response.status, `OpenRouter API returned ${response.status}${detail ? `: ${detail}` : ""}`);
  }

  const json = (await response.json()) as OpenRouterPayload;
  if (json.error?.message) {
    const code = typeof json.error.code === "number" ? json.error.code : null;
    throw new OpenRouterHttpError(code ?? 502, `OpenRouter API error: ${String(json.error.message).slice(0, 200)}`);
  }
  const content = json.choices?.[0]?.message?.content ?? "";
  const text = typeof content === "string" ? content : content.map((part) => part.text ?? "").join("");
  if (!text.trim()) {
    throw new Error("OpenRouter returned an empty response.");
  }
  return parseDocumentVerdict(text);
}

/** Pull the upstream provider's message out of an OpenRouter error body. */
function briefOpenRouterError(error: unknown): string {
  const message = safeErrorMessage(error).replace(/\s+/g, " ").trim();
  const jsonStart = message.indexOf("{");
  if (jsonStart !== -1) {
    try {
      const body = JSON.parse(message.slice(jsonStart)) as {
        error?: { message?: string; metadata?: { raw?: string } };
      };
      const raw = body.error?.metadata?.raw;
      if (typeof raw === "string" && raw.trim()) {
        try {
          const inner = JSON.parse(raw) as { error?: { message?: string } };
          if (inner.error?.message) return `OpenRouter error: ${inner.error.message.slice(0, 120)}`;
        } catch {
          return `OpenRouter error: ${raw.replace(/\s+/g, " ").slice(0, 120)}`;
        }
      }
      if (body.error?.message) return `OpenRouter error: ${body.error.message.slice(0, 120)}`;
    } catch {
      // Not a JSON error body; fall through to the plain message.
    }
  }
  return message.length > 150 ? `${message.slice(0, 147)}…` : message;
}

/**
 * Try the configured OpenRouter model, then the other free vision models when
 * an endpoint is rate-limited or unavailable, all within one overall deadline.
 */
async function checkWithOpenRouterWithFallback(
  config: DocumentCheckConfig,
  input: DocumentCheckInput,
  deadline: number,
): Promise<{ raw: RawDocumentVerdict; model: string }> {
  if (!input.mimeType.startsWith("image/")) {
    throw new Error("OpenRouter vision models accept image files only; upload a JPG/PNG/WebP or configure Gemini for PDFs.");
  }

  const candidates = openRouterModelCandidates(config.model);
  const failures: Array<{ status: number | null; error: unknown }> = [];
  let lastError: unknown = null;

  for (const model of candidates) {
    const remaining = deadline - Date.now();
    if (remaining < 1_500) break;
    // Leave room for another model if this one stalls instead of failing fast.
    const attemptTimeout = Math.min(remaining, Math.max(8_000, Math.round(config.timeoutMs * 0.6)));
    try {
      const raw = await checkWithOpenRouter({ ...config, timeoutMs: attemptTimeout }, input, model);
      if (failures.length > 0) {
        console.warn(`Receipt document check: OpenRouter fell back to ${model} after ${failures.length} unavailable model(s).`);
      }
      return { raw, model };
    } catch (error) {
      lastError = error;
      failures.push({ status: error instanceof OpenRouterHttpError ? error.status : null, error });
      if (!isRetryableOpenRouterError(error)) break;
    }
  }

  if (failures.length <= 1 && lastError instanceof Error) throw lastError;

  const statusCounts = new Map<number, number>();
  for (const failure of failures) {
    if (failure.status !== null) statusCounts.set(failure.status, (statusCounts.get(failure.status) ?? 0) + 1);
  }
  const parts: string[] = [];
  if (statusCounts.size > 0) {
    parts.push(
      [...statusCounts.entries()]
        .map(([code, count]) => `HTTP ${code} on ${count} model${count === 1 ? "" : "s"}`)
        .join(", "),
    );
  }
  const detail = lastError ? briefOpenRouterError(lastError) : "";
  if (detail) parts.push(detail);
  throw new Error(
    `OpenRouter free models are unavailable right now (${failures.length} tried${parts.length ? `: ${parts.join("; ")}` : ""})`.slice(0, 280),
  );
}

/**
 * Run the receipt gate. Rejections must be handled by the caller before the
 * file is stored or a Receipt row is created.
 */
export async function verifyReceiptDocument(input: DocumentCheckInput): Promise<DocumentVerdict> {
  const config = resolveDocumentCheckConfig();

  if (config.provider === "none") {
    return {
      status: "UNVERIFIED",
      isReceipt: null,
      documentType: "unverified",
      documentLabel: "Document check disabled",
      confidence: 0,
      reason: config.reason || "AI document verification is disabled.",
      signals: [],
      provider: "none",
      model: null,
      checkedAt: new Date().toISOString(),
      latencyMs: 0,
    };
  }

  if (config.provider === "heuristic") {
    return heuristicVerdict(input.ocrText, config, config.reason);
  }

  const startedAt = Date.now();
  try {
    let raw: RawDocumentVerdict;
    let model: string | null = config.model;
    if (config.provider === "gemini") {
      raw = await checkWithGemini(config, input);
    } else if (config.provider === "openrouter") {
      const result = await checkWithOpenRouterWithFallback(config, input, startedAt + config.timeoutMs);
      raw = result.raw;
      model = result.model;
    } else {
      raw = await checkWithOpenAi(config, input);
    }
    return buildVerdict(raw, config, config.provider, model, Date.now() - startedAt);
  } catch (error) {
    const message = safeErrorMessage(error);
    console.error("Receipt document AI check failed:", message);

    if (config.failClosed) {
      return {
        status: "REJECTED",
        isReceipt: false,
        documentType: "unverified",
        documentLabel: "Document check failed",
        confidence: 0,
        reason: `The AI document check failed and fail-closed mode is enabled: ${message}`,
        signals: [],
        provider: config.provider,
        model: config.model,
        checkedAt: new Date().toISOString(),
        latencyMs: Date.now() - startedAt,
      };
    }

    return heuristicVerdict(
      input.ocrText,
      config,
      `AI document check was unavailable (${message}); a local heuristic check was used instead.`,
    );
  }
}
