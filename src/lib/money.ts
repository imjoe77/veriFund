/**
 * Money utilities.
 *
 * Every monetary value in VeriFund is stored and manipulated as an integer
 * number of paise (1 rupee = 100 paise). JavaScript floating point arithmetic
 * is never used for financial calculations. Parsing and formatting are done
 * with string / integer operations.
 */

export const PAISE_PER_RUPEE = 100;

/** Rs 2,00,00,000 — comfortably below the PostgreSQL INT upper bound. */
export const MAX_AMOUNT_PAISE = 2_000_000_000;

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoneyError";
  }
}

/**
 * Parse a user supplied rupee amount into integer paise.
 * Accepts "1,00,000", "₹1000.50", "1000.5", 1000.
 * Rejects negative values, more than two decimal places and absurd sizes.
 */
export function parseRupeesToPaise(input: string | number): number {
  if (typeof input === "number") {
    if (!Number.isFinite(input)) throw new MoneyError("Amount must be a finite number.");
    input = input.toString();
  }

  const cleaned = String(input)
    .trim()
    .replace(/[₹,\s]/g, "")
    .replace(/^rs\.?/i, "");

  if (cleaned === "") throw new MoneyError("Amount is required.");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new MoneyError("Enter a valid positive amount with at most 2 decimal places.");
  }

  const [rupeePart, paisePart = ""] = cleaned.split(".");
  const paise = BigInt(rupeePart) * BigInt(PAISE_PER_RUPEE) + BigInt(paisePart.padEnd(2, "0"));

  if (paise > BigInt(MAX_AMOUNT_PAISE)) {
    throw new MoneyError("Amount is larger than the maximum supported value.");
  }
  return Number(paise);
}

/** Parse an amount that may legitimately be zero (tax, planned spend). */
export function parseRupeesToPaiseAllowZero(input: string | number | null | undefined): number {
  if (input === null || input === undefined || String(input).trim() === "") return 0;
  return parseRupeesToPaise(input);
}

/** Convert integer paise into a plain rupee string (no separators, e.g. "1500.50"). */
export function paiseToRupeeString(paise: number): string {
  assertPaise(paise);
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(paise);
  const rupees = Math.trunc(abs / PAISE_PER_RUPEE);
  const fraction = abs % PAISE_PER_RUPEE;
  return `${sign}${rupees}.${fraction.toString().padStart(2, "0")}`;
}

const inrFormatter = new Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 0,
});

const inrFormatterWithPaise = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Format integer paise as Indian Rupees, e.g. 10000000 -> "₹1,00,000".
 * The integer rupee part is formatted by Intl; paise are appended as a
 * string so no floating point conversion is involved.
 */
export function formatINR(paise: number, options: { showPaise?: boolean; signed?: boolean } = {}): string {
  assertPaise(paise);
  const { showPaise = false, signed = false } = options;
  const negative = paise < 0;
  const abs = Math.abs(paise);
  const rupees = Math.trunc(abs / PAISE_PER_RUPEE);
  const fraction = abs % PAISE_PER_RUPEE;

  const body = showPaise
    ? `${inrFormatter.format(rupees)}.${fraction.toString().padStart(2, "0")}`
    : fraction > 0 && rupees < 1000
      ? `${inrFormatter.format(rupees)}.${fraction.toString().padStart(2, "0")}`
      : inrFormatter.format(rupees);

  const prefix = negative ? "−" : signed && paise > 0 ? "+" : "";
  return `${prefix}₹${body}`;
}

/** ₹12.5L / ₹1.2Cr style compact formatting for KPI cards. */
export function formatCompactINR(paise: number): string {
  assertPaise(paise);
  const sign = paise < 0 ? "−" : "";
  const rupees = Math.abs(paise) / PAISE_PER_RUPEE;
  if (Math.abs(paise) >= 10_000_000_00) {
    // >= 1 crore (1,00,00,000 rupees)
    return `${sign}₹${(rupees / 10_000_000).toFixed(2)}Cr`;
  }
  if (Math.abs(paise) >= 100_000_00) {
    // >= 1 lakh (1,00,000 rupees)
    return `${sign}₹${(rupees / 100_000).toFixed(2)}L`;
  }
  if (Math.abs(paise) >= 1_000_00) {
    return `${sign}₹${(rupees / 1_000).toFixed(1)}K`;
  }
  return formatINR(paise);
}

/** Format a paise amount for CSV export as a plain decimal rupee value. */
export function paiseToCsv(paise: number): string {
  return paiseToRupeeString(paise);
}

/** Total of paise values, guarding against unsafe integer overflow. */
export function sumPaise(values: Array<number | null | undefined>): number {
  let total = 0;
  for (const value of values) {
    if (value === null || value === undefined) continue;
    assertPaise(value);
    total += value;
    if (!Number.isSafeInteger(total)) throw new MoneyError("Amount total exceeds safe integer range.");
  }
  return total;
}

/** Percentage of part/total, returned as a number with one decimal. Null if total is 0. */
export function percentOf(part: number, total: number, digits = 1): number | null {
  if (total === 0) return null;
  const factor = 10 ** digits;
  return Math.round((part / total) * 100 * factor) / factor;
}

/** Multiply an integer paise amount by a rational weight and round half up. */
export function scalePaise(paise: number, numerator: number, denominator: number): number {
  assertPaise(paise);
  if (denominator === 0) throw new MoneyError("Cannot scale by zero.");
  return Math.round((paise * numerator) / denominator);
}

/** Distribute an amount across weights with deterministic remainder handling. */
export function allocatePaise(total: number, weights: number[]): number[] {
  assertPaise(total);
  const weightTotal = weights.reduce((sum, w) => sum + Math.max(0, w), 0);
  if (weightTotal === 0) return weights.map(() => 0);
  const raw = weights.map((w) => Math.floor((total * Math.max(0, w)) / weightTotal));
  let remainder = total - raw.reduce((sum, v) => sum + v, 0);
  for (let i = 0; remainder > 0 && i < raw.length; i = (i + 1) % raw.length) {
    raw[i] += 1;
    remainder -= 1;
  }
  return raw;
}

function assertPaise(value: number) {
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError("Monetary values must be integers in paise.");
  }
}
