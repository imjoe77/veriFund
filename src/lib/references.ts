import crypto from "node:crypto";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * Human readable references such as EXP-2026-7KQ2M9. A random suffix keeps
 * generation safe under concurrency; unique DB constraints are the final guard.
 */
export function generateReference(prefix: "EXP" | "CON" | "SET" | "EVT", date = new Date()): string {
  const year = date.getFullYear();
  const bytes = crypto.randomBytes(6);
  let suffix = "";
  for (let i = 0; i < 6; i += 1) {
    suffix += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return `${prefix}-${year}-${suffix}`;
}
