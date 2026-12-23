import { describe, expect, it } from "vitest";

import {
  MAX_AMOUNT_PAISE,
  MoneyError,
  allocatePaise,
  formatCompactINR,
  formatINR,
  parseRupeesToPaise,
  paiseToCsv,
  paiseToRupeeString,
  percentOf,
  scalePaise,
  sumPaise,
} from "@/lib/money";

describe("parseRupeesToPaise", () => {
  it("parses Indian grouping, currency symbols and decimals without floating point", () => {
    expect(parseRupeesToPaise("1,00,000")).toBe(10_000_000);
    expect(parseRupeesToPaise("₹1000.5")).toBe(100_050);
    expect(parseRupeesToPaise("  Rs. 1,234.56 ")).toBe(123_456);
    expect(parseRupeesToPaise(1000)).toBe(100_000);
  });

  it("adds decimal amounts as exact integer paise", () => {
    const total = sumPaise([parseRupeesToPaise("0.1"), parseRupeesToPaise("0.2")]);
    expect(total).toBe(30);
    expect(total).not.toBe(30.000000000000004);
  });

  it("rejects invalid, negative and over-precise amounts", () => {
    expect(() => parseRupeesToPaise("-10")).toThrow(MoneyError);
    expect(() => parseRupeesToPaise("10.001")).toThrow(MoneyError);
    expect(() => parseRupeesToPaise("abc")).toThrow(MoneyError);
    expect(() => parseRupeesToPaise("")).toThrow(MoneyError);
  });

  it("enforces the maximum supported amount in paise", () => {
    expect(parseRupeesToPaise("20000000")).toBe(MAX_AMOUNT_PAISE);
    expect(() => parseRupeesToPaise("20000000.01")).toThrow(MoneyError);
  });
});

describe("formatINR", () => {
  it("formats Indian rupee grouping", () => {
    expect(formatINR(10_000_000)).toBe("₹1,00,000");
    expect(formatINR(100_050, { showPaise: true })).toBe("₹1,000.50");
    expect(formatINR(-12_345)).toBe("−₹123.45");
    expect(formatINR(12_345, { signed: true })).toBe("+₹123.45");
  });

  it("formats compact values and CSV decimals", () => {
    expect(formatCompactINR(100_000_00)).toBe("₹1.00L");
    expect(formatCompactINR(10_000_000_00)).toBe("₹1.00Cr");
    expect(paiseToRupeeString(150_050)).toBe("1500.50");
    expect(paiseToCsv(150_050)).toBe("1500.50");
  });
});

describe("allocation and percentage helpers", () => {
  it("distributes remainders deterministically", () => {
    const parts = allocatePaise(1000, [1, 1, 1]);
    expect(parts).toEqual([334, 333, 333]);
    expect(parts.reduce((sum, part) => sum + part, 0)).toBe(1000);
  });

  it("returns deterministic scaled amounts", () => {
    expect(scalePaise(10_000, 1, 3)).toBe(3333);
    expect(scalePaise(10_000, 2, 3)).toBe(6667);
  });

  it("handles zero totals without dividing by zero", () => {
    expect(percentOf(25, 200)).toBe(12.5);
    expect(percentOf(10, 0)).toBeNull();
    expect(allocatePaise(0, [1, 2])).toEqual([0, 0]);
  });

  it("guards unsafe integer totals", () => {
    expect(() => sumPaise([Number.MAX_SAFE_INTEGER, 1])).toThrow(MoneyError);
  });
});
