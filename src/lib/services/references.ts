import { generateReference } from "@/lib/references";

/** Shared reference helper for settlement creation inside transactions. */
export function renderReference(prefix: "SET" | "EXP" | "CON" | "EVT") {
  return generateReference(prefix);
}
